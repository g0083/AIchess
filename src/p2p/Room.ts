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
  turn?: 'w' | 'b';
  hostColor?: 'w' | 'b';
  sentAt?: number;
  clockPresetId?: string;
  reset?: boolean;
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

export class Room {
  readonly code: string;
  readonly role: Role;
  readonly displayName: string;
  private room: RoomInternal;
  private h: RoomHandlers;
  private _status: RoomStatus = 'idle';
  private peers = new Map<string, Peer>();
  private opponentId: string | null = null;

  private act!: {
    hello: Action<{ name: string; spectator: boolean; reply?: boolean }>;
    move: Action<{ from: string; to: string; promotion?: string }>;
    state: Action<AuthState>;
    chat: Action<{ text: string }>;
    resign: Action<Empty>;
    draw: Action<{ action: OfferAction }>;
    rematch: Action<{ action: OfferAction }>;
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
      req: this.room.makeAction('req'),
    };

    this.room.onPeerJoin = (id) => this.handleJoin(id);
    this.room.onPeerLeave = (id) => this.handleLeave(id);

    this.act.hello.onMessage = (data, meta) => {
      if (this.opponentId === null && !data?.spectator) {
        this.opponentId = meta.peerId;
      }
      const prev = this.peers.get(meta.peerId);
      const peer: Peer = {
        id: meta.peerId,
        name: String(data?.name ?? 'ゲスト').slice(0, 24),
        spectator: Boolean(data?.spectator) || (this.opponentId !== null && meta.peerId !== this.opponentId),
      };
      this.peers.set(meta.peerId, peer);
      const changed = !prev || prev.name !== peer.name || prev.spectator !== peer.spectator;
      if (changed && meta.peerId === this.opponentId) {
        this.h.onRenamed?.(peer);
      }
      // Reply once so both sides learn each other's names without looping.
      if (!data?.reply) {
        this.sendHello(meta.peerId, true);
      }
      if (this.peers.size > 0 && this._status !== 'connected') {
        this.setStatus('connected');
      }
    };

    this.act.move.onMessage = (data, meta) => {
      if (this.role !== 'host' || meta.peerId !== this.opponentId) return;
      this.h.onMoveProposal?.(String(data?.from), String(data?.to), data?.promotion);
    };

    this.act.state.onMessage = (data, meta) => {
      if (this.role === 'host') return;
      if (this.opponentId === null) this.opponentId = meta.peerId;
      if (meta.peerId !== this.opponentId) return;
      this.h.onState?.(data);
    };

    this.act.chat.onMessage = (data, meta) => {
      if (meta.peerId !== this.opponentId) return;
      const text = String(data?.text ?? '').slice(0, 500);
      if (text) this.h.onChat?.(meta.peerId, this.peerName(meta.peerId), text);
    };

    this.act.resign.onMessage = (_d, meta) => {
      if (meta.peerId !== this.opponentId) return;
      this.h.onResign?.(meta.peerId);
    };

    this.act.draw.onMessage = (data, meta) => {
      if (meta.peerId !== this.opponentId) return;
      const action = data?.action;
      if (action === 'offer' || action === 'accept' || action === 'decline') {
        this.h.onDraw?.(action, meta.peerId);
      }
    };

    this.act.rematch.onMessage = (data, meta) => {
      if (meta.peerId !== this.opponentId) return;
      const action = data?.action;
      if (action === 'offer' || action === 'accept' || action === 'decline') {
        this.h.onRematch?.(action, meta.peerId);
      }
    };

    this.act.req.onMessage = (_d, meta) => {
      if (this.role !== 'host') return;
      if (this.opponentId !== null && meta.peerId !== this.opponentId) return;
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

  peerList(): Peer[] {
    return [...this.peers.values()];
  }

  peerCount(): number {
    return this.peers.size;
  }

  peerName(id: string): string {
    return this.peers.get(id)?.name ?? 'ゲスト';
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
    this.setStatus(this.peers.size > 0 ? 'connected' : 'failed', msg || undefined);
  }

  private handleJoin(id: string) {
    if (this.opponentId === null) {
      this.opponentId = id;
    }
    const peer: Peer = {
      id,
      name: '接続中',
      spectator: id !== this.opponentId,
    };
    this.peers.set(id, peer);
    this.sendHello(id, false);
    this.setStatus('connected');
    if (id === this.opponentId) {
      this.h.onPeerJoin?.(peer);
    }
  }

  private handleLeave(id: string) {
    this.peers.delete(id);
    const wasOpponent = id === this.opponentId;
    if (wasOpponent) {
      this.opponentId = null;
      this.h.onPeerLeave?.(id);
    }
    if (this.peers.size === 0 && this._status !== 'closed') {
      this.setStatus(wasOpponent ? 'reconnecting' : 'idle');
    }
  }

  private sendHello(target?: string, reply?: boolean) {
    this.safeSend(
      this.act.hello,
      reply ? { name: this.displayName, spectator: false, reply: true } : { name: this.displayName, spectator: false },
      target,
    );
  }

  // --- outbound messages --------------------------------------------------
  sendMove(from: string, to: string, promotion?: string) {
    this.safeSend(this.act.move, { from, to, promotion }, this.opponentId ?? undefined);
  }

  /** Host only: broadcast the authoritative position. */
  sendState(state: AuthState, target?: string) {
    if (this.role !== 'host') return;
    this.safeSend(this.act.state, state, target ?? this.opponentId ?? undefined);
  }

  sendChat(text: string) {
    this.safeSend(this.act.chat, { text: text.slice(0, 500) }, this.opponentId ?? undefined);
  }

  sendResign() {
    this.safeSend(this.act.resign, {}, this.opponentId ?? undefined);
  }

  sendDraw(action: OfferAction) {
    this.safeSend(this.act.draw, { action }, this.opponentId ?? undefined);
  }

  sendRematch(action: OfferAction) {
    this.safeSend(this.act.rematch, { action }, this.opponentId ?? undefined);
  }

  /** Guest only: ask the host to resend the current position. */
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
    this.act.req.onMessage = null;
    this.peers.clear();
    this.opponentId = null;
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