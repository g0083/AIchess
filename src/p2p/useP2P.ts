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
import { Clock, clockById, type ClockConfig, type SideClockState } from '../chess/clock';
import type { GradedMove } from '../chess/session';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const CHAT_LIMIT = 80;
const RECONNECT_GRACE_SECONDS = 60;
const HOST_SESSION_PREFIX = 'aichess:p2p:host:';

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
  winner: Color | null;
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
  close: (clearSession?: boolean) => void;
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

interface ClockSnapshot {
  wMs?: number;
  bMs?: number;
  wPeriods?: number;
  bPeriods?: number;
}

interface GameResult {
  winner: Color | null;
  reason: string;
}

interface PersistedHostState {
  roomCode: string;
  hostColor: Color;
  moves: string[];
  clockPresetId?: string;
  wMs?: number;
  bMs?: number;
  wPeriods?: number;
  bPeriods?: number;
  finished: boolean;
  result?: GameResult | null;
  clockSnapshots?: ClockSnapshot[];
}

interface GuestClockSync {
  wMs: number;
  bMs: number;
  wPeriods?: number;
  bPeriods?: number;
  clockPaused: boolean;
  mode: ClockConfig['mode'];
  periodMs: number;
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

function hostSessionKey(code: string): string {
  return `${HOST_SESSION_PREFIX}${code.toUpperCase()}`;
}

function readHostSession(code: string): PersistedHostState | null {
  if (!code || typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(hostSessionKey(code));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedHostState>;
    if (
      !parsed ||
      parsed.roomCode !== code.toUpperCase() ||
      (parsed.hostColor !== 'w' && parsed.hostColor !== 'b') ||
      !Array.isArray(parsed.moves)
    ) {
      return null;
    }
    return {
      roomCode: parsed.roomCode,
      hostColor: parsed.hostColor,
      moves: parsed.moves.filter((m): m is string => typeof m === 'string'),
      clockPresetId: typeof parsed.clockPresetId === 'string' ? parsed.clockPresetId : undefined,
      wMs: typeof parsed.wMs === 'number' ? parsed.wMs : undefined,
      bMs: typeof parsed.bMs === 'number' ? parsed.bMs : undefined,
      wPeriods: typeof parsed.wPeriods === 'number' ? parsed.wPeriods : undefined,
      bPeriods: typeof parsed.bPeriods === 'number' ? parsed.bPeriods : undefined,
      finished: Boolean(parsed.finished),
      result: parsed.result ?? null,
      clockSnapshots: Array.isArray(parsed.clockSnapshots) ? parsed.clockSnapshots : undefined,
    };
  } catch {
    return null;
  }
}

function writeHostSession(code: string, data: PersistedHostState): void {
  if (!code || typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(hostSessionKey(code), JSON.stringify(data));
  } catch {
    /* ignore storage quota or private mode errors */
  }
}

function clearHostSession(code: string): void {
  if (!code || typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(hostSessionKey(code));
  } catch {
    /* ignore storage errors */
  }
}

function captureClockSnapshot(clock: Clock): ClockSnapshot {
  clock.refresh();
  const w = clock.read('w');
  const b = clock.read('b');
  return {
    wMs: Number.isFinite(w.remaining) ? Math.round(w.remaining) : undefined,
    bMs: Number.isFinite(b.remaining) ? Math.round(b.remaining) : undefined,
    wPeriods: clock.cfg.mode === 'byoyomi' ? w.periodsLeft : undefined,
    bPeriods: clock.cfg.mode === 'byoyomi' ? b.periodsLeft : undefined,
  };
}

function restoreClockSnapshot(clock: Clock, snap: ClockSnapshot): void {
  clock.pause();
  const internal = clock as unknown as { state?: Record<'w' | 'b', SideClockState> };
  if (!internal.state) return;
  if (typeof snap.wMs === 'number' && Number.isFinite(snap.wMs)) {
    internal.state.w.remaining = Math.max(0, snap.wMs);
    internal.state.w.flagged = false;
    internal.state.w.canSave = false;
  }
  if (typeof snap.bMs === 'number' && Number.isFinite(snap.bMs)) {
    internal.state.b.remaining = Math.max(0, snap.bMs);
    internal.state.b.flagged = false;
    internal.state.b.canSave = false;
  }
  if (typeof snap.wPeriods === 'number') {
    internal.state.w.periodsLeft = Math.max(0, snap.wPeriods);
  }
  if (typeof snap.bPeriods === 'number') {
    internal.state.b.periodsLeft = Math.max(0, snap.bPeriods);
  }
}

function replayMoves(sans: string[]): { chess: Chess; moves: GradedMove[]; ok: boolean } {
  const chess = new Chess();
  const moves: GradedMove[] = [];
  for (const san of sans) {
    try {
      const mv = chess.move(san);
      if (!mv) return { chess, moves, ok: false };
      moves.push({
        ply: moves.length + 1,
        san: mv.san,
        from: mv.from as Square,
        to: mv.to as Square,
        piece: mv.piece,
        captured: (mv as { captured?: typeof mv.piece }).captured,
        color: mv.color,
        fen: chess.fen(),
        castle: mv.flags.includes('k') || mv.flags.includes('q'),
        enPassant: mv.flags.includes('e'),
      });
    } catch {
      return { chess, moves, ok: false };
    }
  }
  return { chess, moves, ok: true };
}

export function useP2P(opts: UseP2POptions): P2PApi {
  const { code, role, myName } = opts;

  const restoredRef = useRef<PersistedHostState | null | undefined>(undefined);
  if (restoredRef.current === undefined) {
    restoredRef.current = role === 'host' ? readHostSession(code) : null;
  }
  const restored = restoredRef.current;

  const initialReplay = useRef<{ chess: Chess; moves: GradedMove[] } | null>(null);
  if (initialReplay.current === null) {
    if (restored && restored.moves.length > 0) {
      const r = replayMoves(restored.moves);
      initialReplay.current = { chess: r.chess, moves: r.moves };
    } else {
      initialReplay.current = { chess: new Chess(), moves: [] };
    }
  }

  const chessRef = useRef<Chess>(initialReplay.current.chess);
  const clockRef = useRef<Clock | null>(null);
  if (clockRef.current === null) {
    const initialClockCfg =
      restored?.clockPresetId ? clockById(restored.clockPresetId) : opts.clock;
    const clk = new Clock(initialClockCfg);
    if (restored) {
      restoreClockSnapshot(clk, {
        wMs: restored.wMs,
        bMs: restored.bMs,
        wPeriods: restored.wPeriods,
        bPeriods: restored.bPeriods,
      });
    }
    clockRef.current = clk;
  }

  const clockCfgRef = useRef(
    restored?.clockPresetId ? clockById(restored.clockPresetId) : opts.clock,
  );
  if (!restored?.clockPresetId) {
    clockCfgRef.current = opts.clock;
  }
  const clockPresetIdRef = useRef(restored?.clockPresetId ?? opts.clockPresetId);
  if (!restored?.clockPresetId) {
    clockPresetIdRef.current = opts.clockPresetId;
  }
  const onFinishRef = useRef(opts.onFinish);
  onFinishRef.current = opts.onFinish;

  const roomRef = useRef<Room | null>(null);
  const movesRef = useRef<GradedMove[]>(initialReplay.current.moves);
  const clockSnapshotsRef = useRef<ClockSnapshot[]>(restored?.clockSnapshots ?? []);
  const savedRef = useRef(Boolean(restored?.finished));
  const resultRef = useRef<GameResult | null>(restored?.result ?? null);
  const chatIdRef = useRef(0);
  const clockSyncRef = useRef<GuestClockSync | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hadConnectedRef = useRef(Boolean(restored && restored.moves.length > 0));

  const [hostColor, setHostColor] = useState<Color>(() =>
    role === 'host' ? (restored?.hostColor ?? resolveHostSide(opts.hostSide)) : 'w',
  );
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<RoomStatus>('idle');
  const [statusDetail, setStatusDetail] = useState<string | undefined>();
  const [peer, setPeer] = useState<Peer | null>(null);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [spectatorCount, setSpectatorCount] = useState(0);
  const [isSpectator, setIsSpectator] = useState(false);
  const [reconnectSecondsLeft, setReconnectSecondsLeft] = useState<number | null>(null);
  const [fen, setFen] = useState(() => chessRef.current.fen());
  const [moves, setMoves] = useState<GradedMove[]>(() => movesRef.current);
  const [cursor, setCursor] = useState(() => movesRef.current.length);
  const [finished, setFinished] = useState(() => Boolean(restored?.finished));
  const [finishedReason, setFinishedReason] = useState(() => restored?.result?.reason ?? '');
  const [winner, setWinner] = useState<Color | null>(() => restored?.result?.winner ?? null);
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

  const persistHostSession = useCallback(() => {
    if (role !== 'host' || !code) return;
    const snap = captureClockSnapshot(clockRef.current!);
    writeHostSession(code, {
      roomCode: code.toUpperCase(),
      hostColor: hostColorRef.current,
      moves: movesRef.current.map((m) => m.san),
      clockPresetId: clockPresetIdRef.current,
      wMs: snap.wMs,
      bMs: snap.bMs,
      wPeriods: snap.wPeriods,
      bPeriods: snap.bPeriods,
      finished: finishedRef.current,
      result: resultRef.current,
      clockSnapshots: clockSnapshotsRef.current,
    });
  }, [role, code]);

  const pauseGuestClock = useCallback(() => {
    const sync = clockSyncRef.current;
    if (!sync || sync.untimed || !sync.running) return;
    const elapsed = performance.now() - sync.syncedAt;
    let nextW = sync.wMs;
    let nextB = sync.bMs;
    let nextWPeriods = sync.wPeriods;
    let nextBPeriods = sync.bPeriods;
    if (sync.turn === 'w' && Number.isFinite(nextW)) {
      nextW -= elapsed;
      if (sync.mode === 'byoyomi' && sync.periodMs > 0 && nextW <= 0 && nextWPeriods !== undefined) {
        while (nextW <= 0 && nextWPeriods > 0) {
          nextWPeriods -= 1;
          nextW += sync.periodMs;
        }
      }
      nextW = Math.max(0, nextW);
    } else if (sync.turn === 'b' && Number.isFinite(nextB)) {
      nextB -= elapsed;
      if (sync.mode === 'byoyomi' && sync.periodMs > 0 && nextB <= 0 && nextBPeriods !== undefined) {
        while (nextB <= 0 && nextBPeriods > 0) {
          nextBPeriods -= 1;
          nextB += sync.periodMs;
        }
      }
      nextB = Math.max(0, nextB);
    }
    clockSyncRef.current = {
      ...sync,
      wMs: nextW,
      bMs: nextB,
      wPeriods: nextWPeriods,
      bPeriods: nextBPeriods,
      syncedAt: performance.now(),
      running: false,
      clockPaused: true,
    };
  }, []);

  const resumeGuestClock = useCallback(() => {
    const sync = clockSyncRef.current;
    if (!sync || sync.untimed || finishedRef.current) return;
    clockSyncRef.current = {
      ...sync,
      syncedAt: performance.now(),
      running: true,
      clockPaused: false,
    };
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      clearInterval(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    setReconnectSecondsLeft(null);
  }, []);

  const buildAuthState = useCallback((reset?: boolean): AuthState => {
    const clk = clockRef.current!;
    const snap = captureClockSnapshot(clk);
    const last = movesRef.current[movesRef.current.length - 1];
    return {
      fen: chessRef.current.fen(),
      ply: movesRef.current.length,
      lastMove: last ? `${last.from}${last.to}` : null,
      moves: movesRef.current.map((m) => m.san),
      wMs: snap.wMs,
      bMs: snap.bMs,
      wPeriods: snap.wPeriods,
      bPeriods: snap.bPeriods,
      clockPaused: clk.runningSide() === null && !finishedRef.current,
      turn: chessRef.current.turn(),
      hostColor: hostColorRef.current,
      sentAt: Date.now(),
      clockPresetId: clockPresetIdRef.current,
      spectatorCount: roomRef.current?.spectatorCount() ?? 0,
      result: reset ? null : resultRef.current,
      ...(reset ? { reset: true } : {}),
    };
  }, []);

  /** Applies a validated move locally and records it. */
  const commit = useCallback(
    (from: string, to: string, promotion?: string) => {
      const c = chessRef.current;
      const candidates = c.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
      if (candidates.length === 0) return false;
      const legal =
        (promotion ? candidates.find((m) => m.promotion === promotion) : undefined) ?? candidates[0];
      const preMoveSnap = captureClockSnapshot(clockRef.current!);
      const mv = c.move({ from, to, promotion: legal.promotion });
      if (!mv) return false;
      clockSnapshotsRef.current = [...clockSnapshotsRef.current, preMoveSnap];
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
      clockRef.current!.onMovePlayed(mv.color);
      clockRef.current!.turn(c.turn());
      persistHostSession();
      return true;
    },
    [persistHostSession],
  );

  /** Host-only: rewind 1 or 2 plies so the requester gets their turn back, then broadcast. */
  const applyTakeback = useCallback(
    (requesterColor: Color) => {
      if (role !== 'host' || movesRef.current.length === 0) return;
      const curTurn = chessRef.current.turn();
      const wantUndo = curTurn === requesterColor ? 2 : 1;
      const undoCount = Math.min(wantUndo, movesRef.current.length);
      const keepLen = movesRef.current.length - undoCount;
      const keep = movesRef.current.slice(0, keepLen);

      const snapToRestore = clockSnapshotsRef.current[keepLen];
      clockSnapshotsRef.current = clockSnapshotsRef.current.slice(0, keepLen);

      const { chess: replay, moves: rebuilt } = replayMoves(keep.map((item) => item.san));

      chessRef.current = replay;
      movesRef.current = rebuilt;
      setMoves(rebuilt);
      setFen(replay.fen());
      setCursor(rebuilt.length);
      takebackStateRef.current = 'none';
      drawOfferStateRef.current = 'none';
      setTakebackState('none');
      setDrawOfferState('none');
      if (snapToRestore) {
        restoreClockSnapshot(clockRef.current!, snapToRestore);
      }
      clockRef.current!.turn(replay.turn());
      persistHostSession();
      roomRef.current?.sendState(buildAuthState(true));
    },
    [role, buildAuthState, persistHostSession],
  );

  const finishGame = useCallback(
    (winnerArg: Color | 'draw', reason: string) => {
      if (savedRef.current) return;
      savedRef.current = true;
      finishedRef.current = true;
      const winnerColor: Color | null = winnerArg === 'draw' ? null : winnerArg;
      resultRef.current = { winner: winnerColor, reason };
      setWinner(winnerColor);
      clearReconnectTimer();
      setFinished(true);
      setFinishedReason(reason);
      drawOfferStateRef.current = 'none';
      takebackStateRef.current = 'none';
      setDrawOfferState('none');
      setTakebackState('none');
      clockRef.current!.stop();
      if (clockSyncRef.current) {
        clockSyncRef.current = { ...clockSyncRef.current, running: false, clockPaused: false };
      }
      if (role === 'host') {
        persistHostSession();
        roomRef.current?.sendState(buildAuthState(false));
      }
      const result: '1-0' | '0-1' | '1/2-1/2' =
        winnerArg === 'draw' ? '1/2-1/2' : winnerArg === 'w' ? '1-0' : '0-1';
      onFinishRef.current?.(result, movesRef.current, reason);
    },
    [clearReconnectTimer, role, buildAuthState, persistHostSession],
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
      if (role === 'host') {
        clearHostSession(code);
      }
      chessRef.current = new Chess();
      movesRef.current = [];
      clockSnapshotsRef.current = [];
      savedRef.current = false;
      finishedRef.current = false;
      resultRef.current = null;
      clockSyncRef.current = null;
      drawOfferStateRef.current = 'none';
      takebackStateRef.current = 'none';
      rematchStateRef.current = 'none';
      setMoves([]);
      setCursor(0);
      setFen(chessRef.current.fen());
      setFinished(false);
      setFinishedReason('');
      setWinner(null);
      setDrawOfferState('none');
      setTakebackState('none');
      setRematchState('none');
      clockRef.current!.dispose();
      clockRef.current = new Clock(clockCfgRef.current);
      setClockGen((g) => g + 1);
      if (readyRef.current) {
        clockRef.current.start();
      }
      if (role === 'host') {
        roomRef.current?.sendState(buildAuthState(true));
      }
    },
    [role, code, buildAuthState, clearReconnectTimer],
  );

  const restart = useCallback(() => {
    restartWithOption(false);
  }, [restartWithOption]);

  // Persist latest host clock and board state before page reload/unload.
  useEffect(() => {
    if (role !== 'host' || !code) return;
    const onUnload = () => {
      if (movesRef.current.length > 0 || hadConnectedRef.current) {
        persistHostSession();
      }
    };
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [role, code, persistHostSession]);

  // --- room lifecycle ----------------------------------------------------
  useEffect(() => {
    if (!code) return;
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
          if (!finishedRef.current && takebackStateRef.current === 'none') {
            if (wasReconnecting || movesRef.current.length > 0) {
              clockRef.current!.resume(chessRef.current.turn());
            } else if (clockRef.current!.runningSide() === null) {
              clockRef.current!.start();
            }
          }
          persistHostSession();
          room.sendState(buildAuthState(false));
        } else {
          room.requestState();
        }
      },
      onPeerLeave: () => {
        setPeer(null);
        setReady(false);
        drawOfferStateRef.current = 'none';
        takebackStateRef.current = 'none';
        rematchStateRef.current = 'none';
        setDrawOfferState('none');
        setTakebackState('none');
        setRematchState('none');
        if (hadConnectedRef.current && !finishedRef.current) {
          clockRef.current!.pause();
          pauseGuestClock();
          if (role === 'host') {
            persistHostSession();
            room.sendState(buildAuthState(false));
          }
          clearReconnectTimer();
          let left = RECONNECT_GRACE_SECONDS;
          setReconnectSecondsLeft(left);
          reconnectTimerRef.current = setInterval(() => {
            left -= 1;
            if (left <= 0) {
              clearReconnectTimer();
              setStatusDetail('相手の再接続がタイムアウトしました');
              room.clearOpponentGrace();
              if (!isSpectatorRef.current) {
                finishGame(myColorRef.current, '相手の切断により終局');
              } else {
                setStatus('idle');
              }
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
          resultRef.current = null;
          drawOfferStateRef.current = 'none';
          takebackStateRef.current = 'none';
          rematchStateRef.current = 'none';
          setFinished(false);
          setFinishedReason('');
          setWinner(null);
          setDrawOfferState('none');
          setTakebackState('none');
          setRematchState('none');
        }

        const prevLen = movesRef.current.length;
        let synced = false;
        if (Array.isArray(state.moves)) {
          const { chess: replay, moves: rebuilt, ok } = replayMoves(state.moves);
          if (ok && replay.fen() === state.fen) {
            chessRef.current = replay;
            movesRef.current = rebuilt;
            setMoves(rebuilt);
            setFen(replay.fen());
            if (rebuilt.length !== prevLen || state.reset) {
              setCursor(rebuilt.length);
            }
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
          if (state.reset) {
            setCursor(movesRef.current.length);
          }
        }

        const presetCfg =
          state.clockPresetId !== undefined ? clockById(state.clockPresetId) : clockCfgRef.current;
        const untimed =
          presetCfg.mode === 'untimed' ||
          (state.wMs === undefined &&
            state.bMs === undefined &&
            clockCfgRef.current.mode === 'untimed');
        const paused = Boolean(state.clockPaused);
        if (untimed || (typeof state.wMs === 'number' && typeof state.bMs === 'number')) {
          clockSyncRef.current = {
            wMs: typeof state.wMs === 'number' ? state.wMs : Infinity,
            bMs: typeof state.bMs === 'number' ? state.bMs : Infinity,
            wPeriods: state.wPeriods,
            bPeriods: state.bPeriods,
            clockPaused: paused,
            mode: presetCfg.mode,
            periodMs: presetCfg.periodMs,
            turn: state.turn ?? chessRef.current.turn(),
            syncedAt: performance.now(),
            running: !finishedRef.current && !paused && !state.result,
            untimed,
          };
        }

        if (state.result && !finishedRef.current) {
          finishGame(state.result.winner ?? 'draw', state.result.reason);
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
          drawOfferStateRef.current = 'received';
          setDrawOfferState('received');
        } else if (action === 'accept') {
          if (drawOfferStateRef.current !== 'sent') return;
          drawOfferStateRef.current = 'none';
          setDrawOfferState('none');
          finishGame('draw', '合意');
        } else if (action === 'decline') {
          if (drawOfferStateRef.current !== 'sent') return;
          drawOfferStateRef.current = 'none';
          setDrawOfferState('none');
        }
      },
      onTakeback: (action) => {
        if (finishedRef.current || isSpectatorRef.current) return;
        if (action === 'offer') {
          takebackStateRef.current = 'received';
          setTakebackState('received');
          if (role === 'host') {
            clockRef.current!.pause();
            room.sendState(buildAuthState(false));
          } else {
            pauseGuestClock();
          }
        } else if (action === 'accept') {
          if (takebackStateRef.current !== 'sent') return;
          takebackStateRef.current = 'none';
          setTakebackState('none');
          if (role === 'host') {
            applyTakeback(hostColorRef.current);
          }
        } else if (action === 'decline') {
          if (takebackStateRef.current !== 'sent') return;
          takebackStateRef.current = 'none';
          setTakebackState('none');
          if (role === 'host') {
            if (!finishedRef.current && readyRef.current) {
              clockRef.current!.resume(chessRef.current.turn());
              room.sendState(buildAuthState(false));
            }
          } else {
            resumeGuestClock();
          }
        }
      },
      onRematch: (action) => {
        if (!finishedRef.current || isSpectatorRef.current) return;
        if (action === 'offer') {
          rematchStateRef.current = 'received';
          setRematchState('received');
        } else if (action === 'accept') {
          if (rematchStateRef.current !== 'sent') return;
          restartWithOption(true);
        } else if (action === 'decline') {
          if (rematchStateRef.current !== 'sent') return;
          rematchStateRef.current = 'none';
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
      clockRef.current!.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, role, myName]);

  // Clock: start on connect and keep ticking for display.
  useEffect(() => {
    const c = clockRef.current!;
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
    if (
      readyRef.current &&
      !finishedRef.current &&
      takebackStateRef.current === 'none' &&
      c.runningSide() === null
    ) {
      c.resume(chessRef.current.turn());
    }
    return unsub;
  }, [finishGame, role, clockGen]);

  useEffect(() => {
    if (
      ready &&
      !finished &&
      takebackState === 'none' &&
      clockRef.current!.runningSide() === null
    ) {
      clockRef.current!.resume(chessRef.current.turn());
    }
  }, [ready, finished, takebackState]);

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
    if (!readyRef.current || finishedRef.current || isSpectatorRef.current) return;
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
    drawOfferStateRef.current = 'sent';
    setDrawOfferState('sent');
  }, []);

  const acceptDraw = useCallback(() => {
    if (finishedRef.current || isSpectatorRef.current || drawOfferStateRef.current !== 'received') {
      return;
    }
    roomRef.current?.sendDraw('accept');
    drawOfferStateRef.current = 'none';
    setDrawOfferState('none');
    finishGame('draw', '合意');
  }, [finishGame]);

  const declineDraw = useCallback(() => {
    if (drawOfferStateRef.current === 'received') {
      roomRef.current?.sendDraw('decline');
    }
    drawOfferStateRef.current = 'none';
    setDrawOfferState('none');
  }, []);

  const requestTakeback = useCallback(() => {
    if (
      finishedRef.current ||
      !readyRef.current ||
      isSpectatorRef.current ||
      takebackStateRef.current !== 'none' ||
      !movesRef.current.some((m) => m.color === myColorRef.current)
    ) {
      return;
    }
    roomRef.current?.sendTakeback('offer');
    takebackStateRef.current = 'sent';
    setTakebackState('sent');
    if (role === 'host') {
      clockRef.current!.pause();
      roomRef.current?.sendState(buildAuthState(false));
    } else {
      pauseGuestClock();
    }
  }, [role, buildAuthState, pauseGuestClock]);

  const acceptTakeback = useCallback(() => {
    if (finishedRef.current || isSpectatorRef.current || takebackStateRef.current !== 'received') {
      return;
    }
    roomRef.current?.sendTakeback('accept');
    takebackStateRef.current = 'none';
    setTakebackState('none');
    if (role === 'host') {
      const guestColor: Color = hostColorRef.current === 'w' ? 'b' : 'w';
      applyTakeback(guestColor);
    }
  }, [role, applyTakeback]);

  const declineTakeback = useCallback(() => {
    const wasReceived = takebackStateRef.current === 'received';
    if (wasReceived) {
      roomRef.current?.sendTakeback('decline');
    }
    takebackStateRef.current = 'none';
    setTakebackState('none');
    if (wasReceived) {
      if (role === 'host') {
        if (!finishedRef.current && readyRef.current) {
          clockRef.current!.resume(chessRef.current.turn());
          roomRef.current?.sendState(buildAuthState(false));
        }
      } else {
        resumeGuestClock();
      }
    }
  }, [role, buildAuthState, resumeGuestClock]);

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
    rematchStateRef.current = 'sent';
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
    rematchStateRef.current = 'none';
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
        if (sync.running && !sync.clockPaused && !finishedRef.current && sync.turn === side) {
          let rem = base - (performance.now() - sync.syncedAt);
          if (sync.mode === 'byoyomi' && sync.periodMs > 0 && rem <= 0) {
            let periods = (side === 'w' ? sync.wPeriods : sync.bPeriods) ?? 0;
            while (rem <= 0 && periods > 0) {
              periods -= 1;
              rem += sync.periodMs;
            }
          }
          return Math.max(0, rem);
        }
        return Math.max(0, base);
      }
      return clockRef.current!.read(side).remaining;
    },
    [role],
  );

  const close = useCallback(
    (clearSession?: boolean) => {
      if (clearSession && role === 'host') {
        clearHostSession(code);
      }
      clearReconnectTimer();
      roomRef.current?.close();
      clockRef.current!.dispose();
    },
    [clearReconnectTimer, role, code],
  );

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
    winner,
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
