/**
 * The P2P game controller: owns the Room, the authoritative position and the
 * clock, and exposes a small surface for the UI.
 *
 * Host-authoritative sync: a guest never mutates its own position from a
 * remote move. It sends a proposal; the host validates it with chess.js and
 * broadcasts the resulting state, which the guest adopts wholesale.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Color, type Square } from 'chess.js';
import { Room, type AuthState, type Peer, type RoomStatus } from './Room';
import { Clock, clockById, type ClockConfig } from '../chess/clock';
import type { GradedMove } from '../chess/session';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const CHAT_LIMIT = 80;
const RECONNECT_GRACE_SECONDS = 60;

export type OfferState = 'none' | 'sent' | 'received';
export type HostSideChoice = 'w' | 'b' | 'random';

export interface ChatLine {
  id: number;
  name: string;
  text: string;
  mine: boolean;
}

export interface P2PApi {
  ready: boolean;
  status: RoomStatus;
  statusText: string;
  statusDetail?: string;
  peer: Peer | null;
  pingMs: number | null;
  myColor: Color;
  hostColor: Color;
  spectatorCount: number;
  isSpectator: boolean;
  reconnectSecondsLeft: number | null;
  fen: string;
  displayFen: string;
  turn: Color;
  dests: Record<string, string[]>;
  lastMove: [Square, Square] | null;
  inCheck: Color | null;
  moves: GradedMove[];
  cursor: number;
  setCursor: (i: number) => void;
  myTurn: boolean;
  finished: boolean;
  finishedReason: string;
  chat: ChatLine[];
  unreadChat: number;
  clearUnreadChat: () => void;
  sendChat: (text: string) => void;
  /** Applies or proposes a move from the given squares. */
  play: (from: string, to: string, promotion?: string) => void;
  resign: () => void;
  offerDraw: () => void;
  acceptDraw: () => void;
  declineDraw: () => void;
  drawOfferState: OfferState;
  requestTakeback: () => void;
  acceptTakeback: () => void;
  declineTakeback: () => void;
  takebackState: OfferState;
  requestRematch: () => void;
  acceptRematch: () => void;
  declineRematch: () => void;
  rematchState: OfferState;
  restart: () => void;
  clockRead: (c: Color) => number;
  close: () => void;
}

export interface UseP2POptions {
  code: string;
  role: 'host' | 'guest';
  myName: string;
  hostSide?: HostSideChoice;
  clock: ClockConfig;
  clockPresetId?: string;
  onFinish?: (result: '1-0' | '0-1' | '1/2-1/2', moves: GradedMove[], reason: string) => void;
}

interface GuestClockSync {
  wMs: number;
  bMs: number;
  turn: Color;
  syncedAt: number;
  running: boolean;
  untimed: boolean;
}

const STATUS_TEXT: Record<RoomStatus, string> = {
  idle: '相手を待っています',
  connecting: '接続しています…',
  connected: '接続しました',
  reconnecting: '相手の再接続を待っています',
  failed: '接続できませんでした',
  closed: '切断しました',
};

function sanitizeChat(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 500);
}

function resolveHostSide(choice?: HostSideChoice): Color {
  if (choice === 'b') return 'b';
  if (choice === 'random') return Math.random() < 0.5 ? 'w' : 'b';
  return 'w';
}

export function useP2P(opts: UseP2POptions): P2PApi {
  const { code, role, myName } = opts;

  const chessRef = useRef(new Chess());
  const clockRef = useRef<Clock>(new Clock(opts.clock));
  const clockCfgRef = useRef(opts.clock);
  clockCfgRef.current = opts.clock;
  const clockPresetIdRef = useRef(opts.clockPresetId);
  clockPresetIdRef.current = opts.clockPresetId;
  const onFinishRef = useRef(opts.onFinish);
  onFinishRef.current = opts.onFinish;

  const roomRef = useRef<Room | null>(null);
  const movesRef = useRef<GradedMove[]>([]);
  const savedRef = useRef(false);
  const chatIdRef = useRef(0);
  const clockSyncRef = useRef<GuestClockSync | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hadConnectedRef = useRef(false);

  const [hostColor, setHostColor] = useState<Color>(() =>
    role === 'host' ? resolveHostSide(opts.hostSide) : 'w',
  );
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<RoomStatus>('idle');
  const [statusDetail, setStatusDetail] = useState<string | undefined>();
  const [peer, setPeer] = useState<Peer | null>(null);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [spectatorCount, setSpectatorCount] = useState(0);
  const [isSpectator, setIsSpectator] = useState(false);
  const [reconnectSecondsLeft, setReconnectSecondsLeft] = useState<number | null>(null);
  const [fen, setFen] = useState(chessRef.current.fen());
  const [moves, setMoves] = useState<GradedMove[]>([]);
  const [cursor, setCursor] = useState(0);
  const [finished, setFinished] = useState(false);
  const [finishedReason, setFinishedReason] = useState('');
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [drawOfferState, setDrawOfferState] = useState<OfferState>('none');
  const [takebackState, setTakebackState] = useState<OfferState>('none');
  const [rematchState, setRematchState] = useState<OfferState>('none');
  const [clockGen, setClockGen] = useState(0);
  const [, setTicks] = useState(0);

  const hostColorRef = useRef<Color>(hostColor);
  hostColorRef.current = hostColor;
  const myColor: Color = role === 'host' ? hostColor : hostColor === 'w' ? 'b' : 'w';
  const myColorRef = useRef<Color>(myColor);
  myColorRef.current = myColor;

  const readyRef = useRef(ready);
  readyRef.current = ready;
  const finishedRef = useRef(finished);
  finishedRef.current = finished;
  const isSpectatorRef = useRef(isSpectator);
  isSpectatorRef.current = isSpectator;
  const drawOfferStateRef = useRef(drawOfferState);
  drawOfferStateRef.current = drawOfferState;
  const takebackStateRef = useRef(takebackState);
  takebackStateRef.current = takebackState;
  const rematchStateRef = useRef(rematchState);
  rematchStateRef.current = rematchState;

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      clearInterval(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    setReconnectSecondsLeft(null);
  }, []);

  const buildAuthState = useCallback((reset?: boolean): AuthState => {
    clockRef.current.refresh();
    const wRem = clockRef.current.read('w').remaining;
    const bRem = clockRef.current.read('b').remaining;
    const last = movesRef.current[movesRef.current.length - 1];
    return {
      fen: chessRef.current.fen(),
      ply: movesRef.current.length,
      lastMove: last ? `${last.from}${last.to}` : null,
      moves: movesRef.current.map((m) => m.san),
      wMs: Number.isFinite(wRem) ? Math.round(wRem) : undefined,
      bMs: Number.isFinite(bRem) ? Math.round(bRem) : undefined,
      turn: chessRef.current.turn(),
      hostColor: hostColorRef.current,
      sentAt: Date.now(),
      clockPresetId: clockPresetIdRef.current,
      spectatorCount: roomRef.current?.spectatorCount() ?? 0,
      ...(reset ? { reset: true } : {}),
    };
  }, []);

  /** Applies a validated move locally and records it. */
  const commit = useCallback((from: string, to: string, promotion?: string) => {
    const c = chessRef.current;
    const candidates = c.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
    if (candidates.length === 0) return false;
    const legal =
      (promotion ? candidates.find((m) => m.promotion === promotion) : undefined) ?? candidates[0];
    const mv = c.move({ from, to, promotion: legal.promotion });
    if (!mv) return false;
    const next = c.fen();
    const rec: GradedMove = {
      ply: movesRef.current.length + 1,
      san: mv.san,
      from: mv.from as Square,
      to: mv.to as Square,
      piece: mv.piece,
      captured: (mv as { captured?: typeof mv.piece }).captured,
      color: mv.color,
      fen: next,
      castle: mv.flags.includes('k') || mv.flags.includes('q'),
      enPassant: mv.flags.includes('e'),
    };
    movesRef.current = [...movesRef.current, rec];
    setMoves(movesRef.current);
    setFen(next);
    setCursor(movesRef.current.length);
    clockRef.current.onMovePlayed(mv.color);
    clockRef.current.turn(c.turn());
    return true;
  }, []);

  /** Host-only: rewind 1 or 2 plies so the requester gets their turn back, then broadcast. */
  const applyTakeback = useCallback(
    (requesterColor: Color) => {
      if (role !== 'host' || movesRef.current.length === 0) return;
      const curTurn = chessRef.current.turn();
      const wantUndo = curTurn === requesterColor ? 2 : 1;
      const undoCount = Math.min(wantUndo, movesRef.current.length);
      const keep = movesRef.current.slice(0, movesRef.current.length - undoCount);

      const replay = new Chess();
      const rebuilt: GradedMove[] = [];
      for (const item of keep) {
        const mv = replay.move(item.san);
        if (!mv) break;
        rebuilt.push({
          ply: rebuilt.length + 1,
          san: mv.san,
          from: mv.from as Square,
          to: mv.to as Square,
          piece: mv.piece,
          captured: (mv as { captured?: typeof mv.piece }).captured,
          color: mv.color,
          fen: replay.fen(),
          castle: mv.flags.includes('k') || mv.flags.includes('q'),
          enPassant: mv.flags.includes('e'),
        });
      }

      chessRef.current = replay;
      movesRef.current = rebuilt;
      setMoves(rebuilt);
      setFen(replay.fen());
      setCursor(rebuilt.length);
      setTakebackState('none');
      setDrawOfferState('none');
      clockRef.current.turn(replay.turn());
      roomRef.current?.sendState(buildAuthState(true));
    },
    [role, buildAuthState],
  );

  const finishGame = useCallback(
    (winner: Color | 'draw', reason: string) => {
      if (savedRef.current) return;
      savedRef.current = true;
      finishedRef.current = true;
      clearReconnectTimer();
      setFinished(true);
      setFinishedReason(reason);
      setDrawOfferState('none');
      setTakebackState('none');
      clockRef.current.stop();
      if (clockSyncRef.current) {
        clockSyncRef.current = { ...clockSyncRef.current, running: false };
      }
      const result: '1-0' | '0-1' | '1/2-1/2' =
        winner === 'draw' ? '1/2-1/2' : winner === 'w' ? '1-0' : '0-1';
      onFinishRef.current?.(result, movesRef.current, reason);
    },
    [clearReconnectTimer],
  );

  const restartWithOption = useCallback(
    (swapSides: boolean) => {
      if (swapSides) {
        const nextHostColor: Color = hostColorRef.current === 'w' ? 'b' : 'w';
        hostColorRef.current = nextHostColor;
        myColorRef.current = role === 'host' ? nextHostColor : nextHostColor === 'w' ? 'b' : 'w';
        setHostColor(nextHostColor);
      }
      clearReconnectTimer();
      chessRef.current = new Chess();
      movesRef.current = [];
      savedRef.current = false;
      finishedRef.current = false;
      clockSyncRef.current = null;
      setMoves([]);
      setCursor(0);
      setFen(chessRef.current.fen());
      setFinished(false);
      setFinishedReason('');
      setDrawOfferState('none');
      setTakebackState('none');
      setRematchState('none');
      clockRef.current.dispose();
      clockRef.current = new Clock(clockCfgRef.current);
      setClockGen((g) => g + 1);
      if (readyRef.current) {
        clockRef.current.start();
      }
      if (role === 'host') {
        roomRef.current?.sendState(buildAuthState(true));
      }
    },
    [role, buildAuthState, clearReconnectTimer],
  );

  const restart = useCallback(() => {
    restartWithOption(false);
  }, [restartWithOption]);

  // --- room lifecycle ----------------------------------------------------
  useEffect(() => {
    if (!code) return;
    hadConnectedRef.current = false;
    isSpectatorRef.current = false;
    setIsSpectator(false);
    setSpectatorCount(0);

    const room = new Room(code, role, myName, {
      onStatus: (s, detail) => {
        setStatus(s);
        setStatusDetail(detail);
        if (s === 'connected') {
          hadConnectedRef.current = true;
          setReady(true);
        }
      },
      onRenamed: setPeer,
      onSpectatorCount: (count) => {
        setSpectatorCount(count);
        if (role === 'host') {
          room.sendState(buildAuthState(false));
        }
      },
      onSpectatorAssigned: (flag) => {
        isSpectatorRef.current = flag;
        setIsSpectator(flag);
      },
      onPeerJoin: (p) => {
        const wasReconnecting = reconnectTimerRef.current !== null;
        hadConnectedRef.current = true;
        clearReconnectTimer();
        setPeer(p);
        setReady(true);
        setStatusDetail(undefined);
        if (role === 'host') {
          if (!finishedRef.current) {
            if (wasReconnecting) {
              clockRef.current.resume(chessRef.current.turn());
            } else if (clockRef.current.runningSide() === null) {
              clockRef.current.start();
            }
          }
          room.sendState(buildAuthState(false), p.id);
        } else {
          room.requestState();
        }
      },
      onPeerLeave: () => {
        setPeer(null);
        setReady(false);
        setDrawOfferState('none');
        setTakebackState('none');
        setRematchState('none');
        if (hadConnectedRef.current && !finishedRef.current) {
          clockRef.current.pause();
          if (clockSyncRef.current && clockSyncRef.current.running) {
            const sync = clockSyncRef.current;
            const elapsed = performance.now() - sync.syncedAt;
            clockSyncRef.current = {
              ...sync,
              wMs:
                sync.turn === 'w' && Number.isFinite(sync.wMs)
                  ? Math.max(0, sync.wMs - elapsed)
                  : sync.wMs,
              bMs:
                sync.turn === 'b' && Number.isFinite(sync.bMs)
                  ? Math.max(0, sync.bMs - elapsed)
                  : sync.bMs,
              syncedAt: performance.now(),
              running: false,
            };
          }
          clearReconnectTimer();
          let left = RECONNECT_GRACE_SECONDS;
          setReconnectSecondsLeft(left);
          reconnectTimerRef.current = setInterval(() => {
            left -= 1;
            if (left <= 0) {
              clearReconnectTimer();
              setStatus('idle');
              setStatusDetail('相手の再接続がタイムアウトしました');
            } else {
              setReconnectSecondsLeft(left);
            }
          }, 1000);
        }
      },
      onMoveProposal: (from, to, promotion) => {
        if (role !== 'host') return;
        if (
          finishedRef.current ||
          drawOfferStateRef.current !== 'none' ||
          takebackStateRef.current !== 'none'
        ) {
          return;
        }
        const guestColor: Color = hostColorRef.current === 'w' ? 'b' : 'w';
        if (chessRef.current.turn() !== guestColor) return;
        if (commit(from, to, promotion)) {
          room.sendState(buildAuthState(false));
        }
      },
      onState: (state) => {
        if (state.hostColor === 'w' || state.hostColor === 'b') {
          hostColorRef.current = state.hostColor;
          myColorRef.current =
            role === 'host' ? state.hostColor : state.hostColor === 'w' ? 'b' : 'w';
          setHostColor(state.hostColor);
        }

        if (typeof state.spectatorCount === 'number') {
          setSpectatorCount(state.spectatorCount);
        }

        if (state.reset) {
          savedRef.current = false;
          finishedRef.current = false;
          setFinished(false);
          setFinishedReason('');
          setDrawOfferState('none');
          setTakebackState('none');
          setRematchState('none');
        }

        let synced = false;
        if (Array.isArray(state.moves)) {
          const replay = new Chess();
          const rebuilt: GradedMove[] = [];
          let ok = true;
          for (const san of state.moves) {
            try {
              const mv = replay.move(san);
              if (!mv) {
                ok = false;
                break;
              }
              rebuilt.push({
                ply: rebuilt.length + 1,
                san: mv.san,
                from: mv.from as Square,
                to: mv.to as Square,
                piece: mv.piece,
                captured: (mv as { captured?: typeof mv.piece }).captured,
                color: mv.color,
                fen: replay.fen(),
                castle: mv.flags.includes('k') || mv.flags.includes('q'),
                enPassant: mv.flags.includes('e'),
              });
            } catch {
              ok = false;
              break;
            }
          }
          if (ok && replay.fen() === state.fen) {
            chessRef.current = replay;
            movesRef.current = rebuilt;
            setMoves(rebuilt);
            setFen(replay.fen());
            setCursor(rebuilt.length);
            synced = true;
          }
        }

        if (!synced) {
          try {
            chessRef.current.load(state.fen);
          } catch {
            return;
          }
          setFen(state.fen);
          setCursor(movesRef.current.length);
        }

        const presetUntimed =
          state.clockPresetId !== undefined && clockById(state.clockPresetId).mode === 'untimed';
        const untimed =
          presetUntimed ||
          (state.wMs === undefined &&
            state.bMs === undefined &&
            clockCfgRef.current.mode === 'untimed');
        if (untimed || (typeof state.wMs === 'number' && typeof state.bMs === 'number')) {
          clockSyncRef.current = {
            wMs: typeof state.wMs === 'number' ? state.wMs : Infinity,
            bMs: typeof state.bMs === 'number' ? state.bMs : Infinity,
            turn: state.turn ?? chessRef.current.turn(),
            syncedAt: performance.now(),
            running: !finishedRef.current,
            untimed,
          };
        }
      },
      onChat: (_id, name, text) => {
        const clean = sanitizeChat(text);
        if (!clean) return;
        setChat((prev) => [
          ...prev.slice(-(CHAT_LIMIT - 1)),
          { id: ++chatIdRef.current, name, text: clean, mine: false },
        ]);
        setUnreadChat((n) => n + 1);
      },
      onResign: () => finishGame(myColorRef.current, '相手が投了しました'),
      onDraw: (action) => {
        if (finishedRef.current || isSpectatorRef.current) return;
        if (action === 'offer') {
          setDrawOfferState('received');
        } else if (action === 'accept') {
          setDrawOfferState('none');
          finishGame('draw', '合意');
        } else if (action === 'decline') {
          setDrawOfferState('none');
        }
      },
      onTakeback: (action) => {
        if (finishedRef.current || isSpectatorRef.current) return;
        if (action === 'offer') {
          setTakebackState('received');
        } else if (action === 'accept') {
          setTakebackState('none');
          if (role === 'host') {
            applyTakeback(hostColorRef.current);
          }
        } else if (action === 'decline') {
          setTakebackState('none');
        }
      },
      onRematch: (action) => {
        if (!finishedRef.current || isSpectatorRef.current) return;
        if (action === 'offer') {
          setRematchState('received');
        } else if (action === 'accept') {
          restartWithOption(true);
        } else if (action === 'decline') {
          setRematchState('none');
        }
      },
      onRequestState: (peerId) => {
        room.sendState(buildAuthState(false), peerId);
      },
    });
    roomRef.current = room;

    let reqTimer: ReturnType<typeof setTimeout> | null = null;
    if (role === 'guest') {
      reqTimer = setTimeout(() => room.requestState(), 700);
    }

    return () => {
      if (reqTimer !== null) clearTimeout(reqTimer);
      clearReconnectTimer();
      room.close();
      roomRef.current = null;
      clockRef.current.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, role, myName]);

  // Clock: start on connect and keep ticking for display.
  useEffect(() => {
    const c = clockRef.current;
    const unsub = c.subscribe(
      () => {
        c.refresh();
        setTicks((n) => n + 1);
      },
      (side) => {
        if (role === 'host') {
          finishGame(side === 'w' ? 'b' : 'w', '時間切れ');
        }
      },
    );
    if (readyRef.current && !finishedRef.current && c.runningSide() === null) {
      c.start();
    }
    return unsub;
  }, [finishGame, role, clockGen]);

  useEffect(() => {
    if (ready && !finished && clockRef.current.runningSide() === null) {
      clockRef.current.start();
    }
  }, [ready, finished]);

  // Ping, so the player can see the link quality.
  useEffect(() => {
    if (!peer || status !== 'connected') return;
    let cancelled = false;
    const run = async () => {
      const ms = await roomRef.current?.ping(peer.id);
      if (!cancelled) setPingMs(ms ?? null);
    };
    void run();
    const id = setInterval(run, 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [peer, status]);

  // Automatic endings, checked whenever the position changes.
  useEffect(() => {
    if (finished) return;
    const c = chessRef.current;
    if (c.isCheckmate()) finishGame(c.turn() === 'w' ? 'b' : 'w', 'チェックメイト');
    else if (c.isStalemate()) finishGame('draw', 'ステイルメイト');
    else if (c.isInsufficientMaterial()) finishGame('draw', '決着不能');
    else if (c.isThreefoldRepetition()) finishGame('draw', '三回同一局面');
    else if (c.isDraw()) finishGame('draw', '50手ルール');
  }, [fen, finished, finishGame]);

  // --- player actions ----------------------------------------------------
  const onMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      if (
        finished ||
        isSpectator ||
        drawOfferState !== 'none' ||
        takebackState !== 'none' ||
        !ready
      ) {
        return;
      }
      if (role === 'host') {
        if (chessRef.current.turn() !== myColorRef.current) return;
        if (commit(from, to, promotion)) {
          roomRef.current?.sendState(buildAuthState(false));
        }
      } else {
        // Validate locally for feedback, but do not mutate: the host decides.
        const c = new Chess(fen);
        if (c.turn() !== myColorRef.current) return;
        const candidates = c.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
        const legal =
          (promotion ? candidates.find((m) => m.promotion === promotion) : undefined) ?? candidates[0];
        if (legal) roomRef.current?.sendMove(from, to, legal.promotion);
      }
    },
    [finished, isSpectator, drawOfferState, takebackState, ready, role, fen, commit, buildAuthState],
  );

  const clearUnreadChat = useCallback(() => {
    setUnreadChat(0);
  }, []);

  const sendChat = useCallback(
    (text: string) => {
      if (!readyRef.current || isSpectatorRef.current) return;
      const t = sanitizeChat(text);
      if (!t) return;
      roomRef.current?.sendChat(t);
      setUnreadChat(0);
      setChat((prev) => [
        ...prev.slice(-(CHAT_LIMIT - 1)),
        { id: ++chatIdRef.current, name: myName, text: t, mine: true },
      ]);
    },
    [myName],
  );

  const resign = useCallback(() => {
    if (finishedRef.current || isSpectatorRef.current) return;
    roomRef.current?.sendResign();
    finishGame(myColorRef.current === 'w' ? 'b' : 'w', '投了');
  }, [finishGame]);

  const offerDraw = useCallback(() => {
    if (
      finishedRef.current ||
      !readyRef.current ||
      isSpectatorRef.current ||
      drawOfferStateRef.current !== 'none'
    ) {
      return;
    }
    roomRef.current?.sendDraw('offer');
    setDrawOfferState('sent');
  }, []);

  const acceptDraw = useCallback(() => {
    if (finishedRef.current || isSpectatorRef.current || drawOfferStateRef.current !== 'received') {
      return;
    }
    roomRef.current?.sendDraw('accept');
    setDrawOfferState('none');
    finishGame('draw', '合意');
  }, [finishGame]);

  const declineDraw = useCallback(() => {
    if (drawOfferStateRef.current === 'received') {
      roomRef.current?.sendDraw('decline');
    }
    setDrawOfferState('none');
  }, []);

  const requestTakeback = useCallback(() => {
    if (
      finishedRef.current ||
      !readyRef.current ||
      isSpectatorRef.current ||
      takebackStateRef.current !== 'none' ||
      movesRef.current.length === 0
    ) {
      return;
    }
    roomRef.current?.sendTakeback('offer');
    setTakebackState('sent');
  }, []);

  const acceptTakeback = useCallback(() => {
    if (finishedRef.current || isSpectatorRef.current || takebackStateRef.current !== 'received') {
      return;
    }
    roomRef.current?.sendTakeback('accept');
    setTakebackState('none');
    if (role === 'host') {
      const guestColor: Color = hostColorRef.current === 'w' ? 'b' : 'w';
      applyTakeback(guestColor);
    }
  }, [role, applyTakeback]);

  const declineTakeback = useCallback(() => {
    if (takebackStateRef.current === 'received') {
      roomRef.current?.sendTakeback('decline');
    }
    setTakebackState('none');
  }, []);

  const requestRematch = useCallback(() => {
    if (
      !finishedRef.current ||
      !readyRef.current ||
      isSpectatorRef.current ||
      rematchStateRef.current !== 'none'
    ) {
      return;
    }
    roomRef.current?.sendRematch('offer');
    setRematchState('sent');
  }, []);

  const acceptRematch = useCallback(() => {
    if (!finishedRef.current || isSpectatorRef.current || rematchStateRef.current !== 'received') {
      return;
    }
    roomRef.current?.sendRematch('accept');
    restartWithOption(true);
  }, [restartWithOption]);

  const declineRematch = useCallback(() => {
    if (rematchStateRef.current === 'received') {
      roomRef.current?.sendRematch('decline');
    }
    setRematchState('none');
  }, []);

  const displayFen = useMemo(() => {
    if (moves.length === 0) return fen;
    if (cursor <= 0) return START_FEN;
    const clamped = Math.min(cursor, moves.length);
    return moves[clamped - 1]?.fen ?? fen;
  }, [moves, cursor, fen]);

  const viewingLatest = cursor >= moves.length;

  const dests = useMemo(() => {
    const out: Record<string, string[]> = {};
    const c = new Chess(fen);
    const canMove =
      !isSpectator &&
      c.turn() === myColor &&
      !finished &&
      drawOfferState === 'none' &&
      takebackState === 'none' &&
      ready &&
      viewingLatest;
    if (canMove) {
      for (const m of c.moves({ verbose: true })) (out[m.from] ??= []).push(m.to);
    }
    return out;
  }, [fen, isSpectator, myColor, finished, drawOfferState, takebackState, ready, viewingLatest]);

  const lastMove = useMemo(() => {
    if (cursor <= 0) return null;
    const m = moves[Math.min(cursor, moves.length) - 1];
    return m ? ([m.from, m.to] as [Square, Square]) : null;
  }, [moves, cursor]);

  const c = useMemo(() => new Chess(displayFen), [displayFen]);
  const liveTurn = useMemo(() => new Chess(fen).turn(), [fen]);
  const inCheck = c.inCheck() ? c.turn() : null;
  const myTurn =
    !isSpectator &&
    liveTurn === myColor &&
    !finished &&
    drawOfferState === 'none' &&
    takebackState === 'none' &&
    ready &&
    viewingLatest;

  const clockRead = useCallback(
    (side: Color): number => {
      if (role === 'guest' && clockSyncRef.current) {
        const sync = clockSyncRef.current;
        if (sync.untimed) return Infinity;
        const base = side === 'w' ? sync.wMs : sync.bMs;
        if (!Number.isFinite(base)) return Infinity;
        if (sync.running && !finishedRef.current && sync.turn === side) {
          return Math.max(0, base - (performance.now() - sync.syncedAt));
        }
        return Math.max(0, base);
      }
      return clockRef.current.read(side).remaining;
    },
    [role],
  );

  const close = useCallback(() => {
    clearReconnectTimer();
    roomRef.current?.close();
    clockRef.current.dispose();
  }, [clearReconnectTimer]);

  return {
    ready,
    status,
    statusText: STATUS_TEXT[status],
    statusDetail,
    peer,
    pingMs,
    myColor,
    hostColor,
    spectatorCount,
    isSpectator,
    reconnectSecondsLeft,
    fen,
    displayFen,
    turn: liveTurn,
    dests,
    lastMove,
    inCheck,
    moves,
    cursor,
    setCursor,
    myTurn,
    finished,
    finishedReason,
    chat,
    unreadChat,
    clearUnreadChat,
    sendChat,
    play: onMove,
    resign,
    offerDraw,
    acceptDraw,
    declineDraw,
    drawOfferState,
    requestTakeback,
    acceptTakeback,
    declineTakeback,
    takebackState,
    requestRematch,
    acceptRematch,
    declineRematch,
    rematchState,
    restart,
    clockRead,
    close,
  };
}
