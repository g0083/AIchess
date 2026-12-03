/**
 * P2P room over Trystero (WebRTC, no server of our own).
 *
 * Nostr is the primary relay strategy because it has hundreds of public
 * relays; BitTorrent trackers are the fallback so a flaky relay cannot take
 * the whole room down.
 *
 * SYNC MODEL: the host is authoritative. The guest never mutates its own
 * position from a remote move; it sends a *proposal*, the host validates it
 * with chess.js and broadcasts the resulting FEN. That makes divergence
 * structurally impossible rather than something we have to detect afterwards.
 */
import { joinRoom, selfId } from 'trystero/nostr';
import type { Color } from 'chess.js';
import { getRelayConfig } from '../config/site';
import { P2P_APP_ID } from './roomCodes';

export type Role = 'host' | 'guest';
export type RoomStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'closed';
export type OfferAction = 'offer' | 'accept' | 'decline';

export interface Peer {
  id: string;
  name: string;
  spectator: boolean;
}

export interface AuthState {
  fen: string;
  ply: number;
  lastMove: string | null;
  moves: string[];
  wMs?: number;
  bMs?: number;
  wPeriods?: number;
  bPeriods?: number;
  clockPaused?: boolean;
  turn?: 'w' | 'b';
  hostColor?: 'w' | 'b';
  sentAt?: number;
  clockPresetId?: string;
  spectatorCount?: number;
  reset?: boolean;
  result?: { winner: Color | null; reason: string } | null;
}

export interface RoomHandlers {
  onStatus?: (status: RoomStatus, detail?: string) => void;
  onPeerJoin?: (peer: Peer) => void;
  onPeerLeave?: (peerId: string) => void;
  /** Host-side: the guest proposed a move. Validate and answer with onState. */
  onMoveProposal?: (from: string, to: string, promotion?: string) => void;
  /** Guest-side: the authoritative position arrived. */
  onState?: (state: AuthState) => void;
  onChat?: (peerId: string, name: string, text: string) => void;
  onResign?: (peerId: string) => void;
  onDraw?: (action: OfferAction, peerId: string) => void;
  onRematch?: (action: OfferAction, peerId: string) => void;
  onTakeback?: (action: OfferAction, peerId: string) => void;
  onSpectatorCount?: (count: number) => void;
  onSpectatorAssigned?: (isSpectator: boolean) => void;
  /** Host-side: a (re)joining peer wants the current position. */
  onRequestState?: (peerId: string) => void;
  onRenamed?: (peer: Peer) => void;
}

/* The trystero types are structurally typed; a local shape keeps the library's
   internals from leaking into the rest of the app. */
interface Action<T = unknown> {
  send: (data: T, options?: { target?: string }) => Promise<void> | void;
  onMessage: ((data: T, meta: { peerId: string }) => void) | null;
}
interface RoomInternal {
  makeAction: <T>(name: string) => Action<T>;
  onPeerJoin: ((id: string) => void) | null;
  onPeerLeave: ((id: string) => void) | null;
  ping: (id: string) => Promise<number>;
  leave: () => Promise<void> | void;
}

type Empty = Record<string, never>;

interface HelloPayload {
  name: string;
  spectator: boolean;
  reply?: boolean;
  assignedSpectator?: boolean;
  role?: Role;
}

export class Room {
  readonly code: string;
  readonly role: Role;
  readonly displayName: string;
  private room: RoomInternal;
  private h: RoomHandlers;
  private _status: RoomStatus = 'idle';
  private peers = new Map<string, Peer>();
  private spectators = new Set<string>();
  private pendingPeers = new Set<string>();
  private opponentId: string | null = null;
  private reservedOpponentName: string | null = null;
  private opponentReconnectGrace = false;
  private _isSpectator = false;
  private confirmedPlayer = false;

  private act!: {
    hello: Action<HelloPayload>;
    move: Action<{ from: string; to: string; promotion?: string }>;
    state: Action<AuthState>;
    chat: Action<{ text: string }>;
    resign: Action<Empty>;
    draw: Action<{ action: OfferAction }>;
    rematch: Action<{ action: OfferAction }>;
    takeback: Action<{ action: OfferAction }>;
    req: Action<Empty>;
  };

  constructor(code: string, role: Role, displayName: string, handlers: RoomHandlers = {}) {
    this.code = code.toUpperCase();
    this.role = role;
    this.displayName = displayName;
    this.h = handlers;
    this.setStatus('connecting');

    const relayCfg = getRelayConfig();
    const joinConfig: Record<string, unknown> = { appId: P2P_APP_ID };
    if (relayCfg.relays && relayCfg.relays.length > 0) {
      joinConfig.relayUrls = relayCfg.relays;
      joinConfig.relayConfig = { urls: relayCfg.relays };
    }
    if (relayCfg.iceServers && relayCfg.iceServers.length > 0) {
      joinConfig.rtcConfig = { iceServers: relayCfg.iceServers };
    }

    this.room = joinRoom(
      joinConfig as Parameters<typeof joinRoom>[0],
      this.code,
      { onJoinError: (details) => this.onRelayError(details) },
    ) as unknown as RoomInternal;

    this.act = {
      hello: this.room.makeAction('hello'),
      move: this.room.makeAction('move'),
      state: this.room.makeAction('state'),
      chat: this.room.makeAction('chat'),
      resign: this.room.makeAction('resign'),
      draw: this.room.makeAction('draw'),
      rematch: this.room.makeAction('rematch'),
      takeback: this.room.makeAction('takeback'),
      req: this.room.makeAction('req'),
    };

    this.room.onPeerJoin = (id) => this.handleJoin(id);
    this.room.onPeerLeave = (id) => this.handleLeave(id);

    this.act.hello.onMessage = (data, meta) => {
      if (this.role === 'host') {
        const incomingName = String(data?.name ?? '').slice(0, 24);
        const alreadySpectator = this.spectators.has(meta.peerId);
        const wasPending = this.pendingPeers.delete(meta.peerId);
        let promotedOpponent = false;

        // Existing spectators can never be promoted to opponent.
        if (this.opponentId === null && !alreadySpectator && !data?.spectator) {
          if (this.opponentReconnectGrace) {
            const nameMatches =
              this.reservedOpponentName === null ||
              (incomingName.length > 0 && incomingName === this.reservedOpponentName);
            if (nameMatches) {
              this.opponentId = meta.peerId;
              this.opponentReconnectGrace = false;
              this.reservedOpponentName = null;
              promotedOpponent = true;
            }
          } else {
            this.opponentId = meta.peerId;
            promotedOpponent = wasPending;
          }
        }

        const isSpec =
          alreadySpectator ||
          Boolean(data?.spectator) ||
          this.opponentId === null ||
          meta.peerId !== this.opponentId;
        const prev = this.peers.get(meta.peerId);
        const peer: Peer = {
          id: meta.peerId,
          name: incomingName || (isSpec ? '観戦者' : 'ゲスト'),
          spectator: isSpec,
        };
        this.peers.set(meta.peerId, peer);
        this.syncSpectatorEntry(meta.peerId, isSpec);

        const changed = !prev || prev.name !== peer.name || prev.spectator !== peer.spectator;
        if (changed && meta.peerId === this.opponentId) {
          this.h.onRenamed?.(peer);
        }
        if (!data?.reply || promotedOpponent || wasPending) {
          this.sendHello(meta.peerId, true, isSpec);
        }
        if (promotedOpponent) {
          this.setStatus('connected');
          this.h.onPeerJoin?.(peer);
        } else if (isSpec) {
          this.h.onRequestState?.(meta.peerId);
        } else if (this.opponentId !== null && this._status !== 'connected') {
          this.setStatus('connected');
        }
      } else {
        if (data?.role === 'host') {
          this.opponentId = meta.peerId;
          if (data.assignedSpectator === true) {
            this.setSpectator(true);
          } else if (data.assignedSpectator === false) {
            this.confirmedPlayer = true;
            this.setSpectator(false);
          }
        } else if (this.opponentId === null && !data?.spectator && !this.spectators.has(meta.peerId)) {
          this.opponentId = meta.peerId;
        }

        const isSpec =
          Boolean(data?.spectator) ||
          (data?.role !== 'host' && this.opponentId !== null && meta.peerId !== this.opponentId);
        const prev = this.peers.get(meta.peerId);
        const peer: Peer = {
          id: meta.peerId,
          name: String(data?.name ?? 'ゲスト').slice(0, 24),
          spectator: isSpec,
        };
        this.peers.set(meta.peerId, peer);
        this.syncSpectatorEntry(meta.peerId, Boolean(data?.spectator));

        if (!this.confirmedPlayer && !this._isSpectator) {
          const activePlayers = [...this.peers.values()].filter((p) => !p.spectator).length;
          if (activePlayers >= 2) {
            this.setSpectator(true);
          }
        }

        const changed = !prev || prev.name !== peer.name || prev.spectator !== peer.spectator;
        if (changed && meta.peerId === this.opponentId) {
          this.h.onRenamed?.(peer);
        }
        // Reply once so both sides learn each other's names without looping.
        if (!data?.reply) {
          this.sendHello(meta.peerId, true);
        }
        if (this.opponentId !== null && this._status !== 'connected') {
          this.setStatus('connected');
        }
      }
    };

    this.act.move.onMessage = (data, meta) => {
      if (this.role !== 'host' || meta.peerId !== this.opponentId || this.spectators.has(meta.peerId)) {
        return;
      }
      this.h.onMoveProposal?.(String(data?.from), String(data?.to), data?.promotion);
    };

    this.act.state.onMessage = (data, meta) => {
      if (this.role === 'host') return;
      if (this.opponentId === null) this.opponentId = meta.peerId;
      if (!this._isSpectator && meta.peerId !== this.opponentId) return;
      this.h.onState?.(data);
    };

    this.act.chat.onMessage = (data, meta) => {
      if (meta.peerId !== this.opponentId || this.spectators.has(meta.peerId)) return;
      const text = String(data?.text ?? '').slice(0, 500);
      if (text) this.h.onChat?.(meta.peerId, this.peerName(meta.peerId), text);
    };

    this.act.resign.onMessage = (_d, meta) => {
      if (meta.peerId !== this.opponentId || this.spectators.has(meta.peerId)) return;
      this.h.onResign?.(meta.peerId);
    };

    this.act.draw.onMessage = (data, meta) => {
      if (meta.peerId !== this.opponentId || this.spectators.has(meta.peerId)) return;
      const action = data?.action;
      if (action === 'offer' || action === 'accept' || action === 'decline') {
        this.h.onDraw?.(action, meta.peerId);
      }
    };

    this.act.rematch.onMessage = (data, meta) => {
      if (meta.peerId !== this.opponentId || this.spectators.has(meta.peerId)) return;
      const action = data?.action;
      if (action === 'offer' || action === 'accept' || action === 'decline') {
        this.h.onRematch?.(action, meta.peerId);
      }
    };

    this.act.takeback.onMessage = (data, meta) => {
      if (meta.peerId !== this.opponentId || this.spectators.has(meta.peerId)) return;
      const action = data?.action;
      if (action === 'offer' || action === 'accept' || action === 'decline') {
        this.h.onTakeback?.(action, meta.peerId);
      }
    };

    this.act.req.onMessage = (_d, meta) => {
      if (this.role !== 'host') return;
      this.h.onRequestState?.(meta.peerId);
    };

    // Announce to whoever is already in the room.
    this.sendHello();
  }

  get status(): RoomStatus {
    return this._status;
  }

  get selfId(): string {
    return selfId;
  }

  get isSpectator(): boolean {
    return this._isSpectator;
  }

  peerList(): Peer[] {
    return [...this.peers.values()];
  }

  peerCount(): number {
    return this.peers.size;
  }

  spectatorCount(): number {
    return this.spectators.size;
  }

  peerName(id: string): string {
    return this.peers.get(id)?.name ?? 'ゲスト';
  }

  /** Clears the opponent reconnect reservation (e.g. after timeout). */
  clearOpponentGrace() {
    this.opponentReconnectGrace = false;
    this.reservedOpponentName = null;
  }

  /** Round-trip time in ms, or null when the peer is unreachable. */
  async ping(peerId: string): Promise<number | null> {
    try {
      return Math.round(await this.room.ping(peerId));
    } catch {
      return null;
    }
  }

  private setStatus(s: RoomStatus, detail?: string) {
    this._status = s;
    this.h.onStatus?.(s, detail);
  }

  private setSpectator(flag: boolean) {
    if (this._isSpectator === flag) return;
    this._isSpectator = flag;
    this.h.onSpectatorAssigned?.(flag);
  }

  private syncSpectatorEntry(id: string, isSpec: boolean) {
    const had = this.spectators.has(id);
    if (isSpec && !had) {
      this.spectators.add(id);
      this.h.onSpectatorCount?.(this.spectators.size);
    } else if (!isSpec && had) {
      this.spectators.delete(id);
      this.h.onSpectatorCount?.(this.spectators.size);
    }
  }

  private safeSend<T>(action: Action<T>, data: T, target?: string) {
    if (this._status === 'closed') return;
    try {
      const res = action.send(data, target ? { target } : undefined);
      if (res && typeof res.catch === 'function') {
        res.catch(() => {
          /* peer disconnected or channel closed */
        });
      }
    } catch {
      /* ignore synchronous send failure */
    }
  }

  private onRelayError(details: unknown) {
    let msg: string;
    if (details && typeof details === 'object' && 'error' in details) {
      const errVal = (details as { error: unknown }).error;
      msg = errVal instanceof Error ? errVal.message : String(errVal ?? '');
    } else if (details instanceof Error) {
      msg = details.message;
    } else {
      msg = String(details ?? '');
    }
    const nextStatus: RoomStatus =
      this.opponentId !== null
        ? 'connected'
        : this.opponentReconnectGrace
          ? 'reconnecting'
          : 'failed';
    this.setStatus(nextStatus, msg || undefined);
  }

  private handleJoin(id: string) {
    if (this.role === 'host') {
      // During reconnect grace, wait for hello to verify whether this is the returning opponent.
      if (this.opponentId === null && this.opponentReconnectGrace) {
        this.pendingPeers.add(id);
        this.peers.set(id, { id, name: '接続中', spectator: true });
        this.sendHello(id, false);
        return;
      }

      if (this.opponentId === null && !this.spectators.has(id)) {
        this.opponentId = id;
      }
      const isSpec = id !== this.opponentId;
      const peer: Peer = {
        id,
        name: isSpec ? '観戦者' : '接続中',
        spectator: isSpec,
      };
      this.peers.set(id, peer);
      this.syncSpectatorEntry(id, isSpec);
      this.sendHello(id, false, isSpec);
      if (!isSpec) {
        this.setStatus('connected');
        this.h.onPeerJoin?.(peer);
      } else {
        this.h.onRequestState?.(id);
      }
      return;
    }

    if (this.opponentId === null) {
      this.opponentId = id;
    }
    const peer: Peer = {
      id,
      name: '接続中',
      spectator: id !== this.opponentId,
    };
    this.peers.set(id, peer);
    if (!this.confirmedPlayer && this.peers.size >= 2) {
      this.setSpectator(true);
    }
    this.sendHello(id, false);
    if (id === this.opponentId) {
      this.setStatus('connected');
      this.h.onPeerJoin?.(peer);
    }
  }

  private handleLeave(id: string) {
    const leavingPeer = this.peers.get(id);
    this.peers.delete(id);
    this.pendingPeers.delete(id);
    const wasSpectator = this.spectators.delete(id);
    if (wasSpectator) {
      this.h.onSpectatorCount?.(this.spectators.size);
    }
    const wasOpponent = id === this.opponentId;
    if (wasOpponent) {
      this.opponentId = null;
      if (this.role === 'host') {
        this.opponentReconnectGrace = true;
        if (leavingPeer && leavingPeer.name && leavingPeer.name !== '接続中') {
          this.reservedOpponentName = leavingPeer.name;
        }
      }
      this.h.onPeerLeave?.(id);
      if (this._status !== 'closed') {
        this.setStatus('reconnecting');
      }
      return;
    }
    if (this.peers.size === 0 && this._status !== 'closed') {
      this.setStatus('idle');
    }
  }

  private sendHello(target?: string, reply?: boolean, assignedSpectator?: boolean) {
    const payload: HelloPayload = {
      name: this.displayName,
      spectator: this._isSpectator,
      role: this.role,
      ...(reply ? { reply: true } : {}),
      ...(this.role === 'host' && assignedSpectator !== undefined ? { assignedSpectator } : {}),
    };
    this.safeSend(this.act.hello, payload, target);
  }

  // --- outbound messages --------------------------------------------------
  sendMove(from: string, to: string, promotion?: string) {
    if (this._isSpectator) return;
    this.safeSend(this.act.move, { from, to, promotion }, this.opponentId ?? undefined);
  }

  /** Host only: broadcast the authoritative position to all peers (including spectators). */
  sendState(state: AuthState, target?: string) {
    if (this.role !== 'host') return;
    this.safeSend(this.act.state, state, target);
  }

  sendChat(text: string) {
    if (this._isSpectator) return;
    this.safeSend(this.act.chat, { text: text.slice(0, 500) }, this.opponentId ?? undefined);
  }

  sendResign() {
    if (this._isSpectator) return;
    this.safeSend(this.act.resign, {}, this.opponentId ?? undefined);
  }

  sendDraw(action: OfferAction) {
    if (this._isSpectator) return;
    this.safeSend(this.act.draw, { action }, this.opponentId ?? undefined);
  }

  sendRematch(action: OfferAction) {
    if (this._isSpectator) return;
    this.safeSend(this.act.rematch, { action }, this.opponentId ?? undefined);
  }

  sendTakeback(action: OfferAction) {
    if (this._isSpectator) return;
    this.safeSend(this.act.takeback, { action }, this.opponentId ?? undefined);
  }

  /** Guest or spectator: ask the host to resend the current position. */
  requestState() {
    if (this.role !== 'guest') return;
    this.safeSend(this.act.req, {}, this.opponentId ?? undefined);
  }

  close() {
    if (this._status === 'closed') return;
    this.room.onPeerJoin = null;
    this.room.onPeerLeave = null;
    this.act.hello.onMessage = null;
    this.act.move.onMessage = null;
    this.act.state.onMessage = null;
    this.act.chat.onMessage = null;
    this.act.resign.onMessage = null;
    this.act.draw.onMessage = null;
    this.act.rematch.onMessage = null;
    this.act.takeback.onMessage = null;
    this.act.req.onMessage = null;
    this.peers.clear();
    this.spectators.clear();
    this.pendingPeers.clear();
    this.opponentId = null;
    this.reservedOpponentName = null;
    this.opponentReconnectGrace = false;
    this._isSpectator = false;
    this.confirmedPlayer = false;
    try {
      const res = this.room.leave();
      if (res && typeof res.catch === 'function') {
        res.catch(() => {
          /* already gone */
        });
      }
    } catch {
      /* already gone */
    }
    this.setStatus('closed');
  }
}