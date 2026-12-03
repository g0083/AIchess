/**
 * The game session: rules + clock + move history + engine, in one hook.
 *
 * Every mode (AI, pass-and-play, P2P, analysis, lessons, puzzles) drives this
 * hook, which is why the rules live in exactly one place.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Color, type Square } from 'chess.js';
import { Clock, type ClockConfig, type SideClockState } from './clock';
import {
  positionResult,
  toMoveRecord,
  type MoveRecord,
  type ResultInfo,
} from './rules';
import { Engine, type SearchInfo } from '../ai/stockfish';
import { buildCandidates, chooseMove, minimumThinkMs, type Candidate } from '../ai/opponent';
import { effectiveSpec, type AiConfig, type EngineVariant } from '../ai/profile';

export type MoveGrade = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export interface GradedMove extends MoveRecord {
  grade?: MoveGrade;
  /** Centipawns this move gave away, from the mover's point of view. */
  lossCp?: number;
  bestUci?: string;
  bestSan?: string;
  /** Evaluation after the move, White's point of view. */
  evalAfterCp?: number;
}

export interface SessionOptions {
  fen?: string;
  /** Optional starting FEN for custom or handicap games; preserved across reset(). */
  initialFen?: string;
  clock?: ClockConfig;
  /** Which side the human controls. */
  humanColor?: Color;
  /** Non-null turns on the AI opponent. */
  ai?: AiConfig | null;
  /** Replaying a fixed line (puzzles, lessons). */
  locked?: boolean;
  onGameEnd?: (result: ResultInfo, moves: GradedMove[]) => void;
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const IDLE_CLOCK: SideClockState = {
  remaining: 0,
  periodsLeft: 0,
  canSave: false,
  flagged: false,
};

function resolveInitialFen(initialFen?: string, fen?: string): string {
  const raw = initialFen?.trim() || fen?.trim();
  if (!raw) return START;
  try {
    return new Chess(raw).fen();
  } catch {
    return START;
  }
}

export function useSession(opts: SessionOptions) {
  const resolvedStartFen = resolveInitialFen(opts.initialFen, opts.fen);
  const initialFenRef = useRef(resolvedStartFen);
  initialFenRef.current = resolvedStartFen;
  const chessRef = useRef(new Chess(resolvedStartFen));
  const startFenRef = useRef(chessRef.current.fen());
  const [clockInstance, setClockInstance] = useState<Clock | null>(() =>
    opts.clock ? new Clock(opts.clock) : null,
  );
  const clockRef = useRef<Clock | null>(clockInstance);
  clockRef.current = clockInstance;
  const engineRef = useRef<Engine | null>(null);
  const engineInitRef = useRef<{ variant: EngineVariant; promise: Promise<Engine> } | null>(null);
  const engineInitGenRef = useRef(0);
  const unmountedRef = useRef(false);
  const agreedRef = useRef<{ draw?: boolean; resignedBy?: Color; timeoutBy?: Color }>({});
  const busyRef = useRef(false);
  const generationRef = useRef(0);
  const waitCancelRef = useRef<(() => void) | null>(null);
  const pausedForEngineRef = useRef(false);

  const [fen, setFen] = useState(chessRef.current.fen());
  const [moves, setMoves] = useState<GradedMove[]>([]);
  const [cursor, setCursor] = useState(0);
  const [result, setResult] = useState<ResultInfo>(() => positionResult(chessRef.current));
  const [evalCp, setEvalCp] = useState<number | null>(null);
  const [engineThinking, setEngineThinking] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [clockTick, setClockTick] = useState(0);

  const ai = opts.ai ?? null;
  const humanColor = opts.humanColor ?? 'w';
  const locked = opts.locked ?? false;
  const onGameEndRef = useRef(opts.onGameEnd);
  onGameEndRef.current = opts.onGameEnd;
  const engineVariantRef = useRef<EngineVariant>(ai?.engine ?? 'lite');
  engineVariantRef.current = ai?.engine ?? 'lite';

  const bumpGeneration = useCallback(() => {
    generationRef.current += 1;
    const cancel = waitCancelRef.current;
    waitCancelRef.current = null;
    cancel?.();
  }, []);

  useEffect(() => {
    const c = clockInstance;
    if (!c) return;
    return c.subscribe(
      () => {
        if (pausedForEngineRef.current && c.runningSide() !== null) {
          c.pause();
        }
        setClockTick((n) => n + 1);
      },
      (side) => {
        agreedRef.current = { timeoutBy: side };
        const r = positionResult(chessRef.current, agreedRef.current);
        setResult(r);
        onGameEndRef.current?.(r, movesRef.current);
      },
    );
  }, [clockInstance]);

  // Ensure clock stays paused during AI turn even if clock.start() ran after playEngineMove began.
  useEffect(() => {
    if (
      ai?.clockStopsOnEngine &&
      engineThinking &&
      !result.over &&
      clockInstance &&
      clockInstance.runningSide() !== null
    ) {
      clockInstance.pause();
      pausedForEngineRef.current = true;
    }
  }, [ai?.clockStopsOnEngine, clockInstance, engineThinking, result.over]);

  const movesRef = useRef<GradedMove[]>([]);
  movesRef.current = moves;

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      engineInitGenRef.current += 1;
      bumpGeneration();
      engineInitRef.current = null;
      engineRef.current?.quit();
      engineRef.current = null;
      clockRef.current?.dispose();
    };
  }, [bumpGeneration]);

  const turn = chessRef.current.turn();
  const live = cursor === moves.length;
  const inCheck: Color | null = chessRef.current.inCheck() ? turn : null;

  const displayFen = cursor === 0 ? startFenRef.current : (moves[cursor - 1]?.fen ?? fen);
  const displayInCheck = useMemo(() => {
    try {
      return new Chess(displayFen).inCheck();
    } catch {
      return false;
    }
  }, [displayFen]);

  /** Legal destinations for the side to move, keyed by origin square. */
  const dests = useMemo(() => {
    if (!live || locked) return {} as Record<string, string[]>;
    const out: Record<string, string[]> = {};
    for (const m of chessRef.current.moves({ verbose: true })) {
      (out[m.from] ??= []).push(m.to);
    }
    return out;
  }, [fen, live, locked]);

  /** Every legal move in UCI form, used to validate engine output. */
  const legalUci = useMemo(
    () =>
      chessRef.current
        .moves({ verbose: true })
        .map((m) => m.from + m.to + (m.promotion ?? '')),
    [fen],
  );

  const applyMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      if (locked) return false;
      if (agreedRef.current.draw || agreedRef.current.resignedBy || agreedRef.current.timeoutBy) return false;
      const c = chessRef.current;
      const moveCandidates = c.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
      if (moveCandidates.length === 0) return false;
      const legal =
        (promotion ? moveCandidates.find((m) => m.promotion === promotion) : undefined) ??
        moveCandidates[0];
      const mv = c.move({ from, to, promotion: legal.promotion });
      if (!mv) return false;

      bumpGeneration();

      const rec = toMoveRecord(mv, movesRef.current.length + 1, c.fen());
      movesRef.current = [...movesRef.current, rec];
      setMoves(movesRef.current);
      setFen(c.fen());
      setCursor(movesRef.current.length);
      setCandidates([]);
      setEvalCp(null);

      clockRef.current?.onMovePlayed(rec.color);
      clockRef.current?.turn(c.turn());

      const r = positionResult(c, agreedRef.current);
      setResult(r);
      if (r.over) {
        clockRef.current?.stop();
        onGameEndRef.current?.(r, movesRef.current);
      }
      return true;
    },
    [bumpGeneration, locked],
  );

  const play = useCallback(
    (from: string, to: string, promotion?: string) => applyMove(from, to, promotion),
    [applyMove],
  );

  const playSan = useCallback(
    (san: string) => {
      const m = chessRef.current.moves({ verbose: true }).find((x) => x.san === san);
      return m ? applyMove(m.from, m.to, m.promotion) : false;
    },
    [applyMove],
  );

  const undo = useCallback(() => {
    if (movesRef.current.length === 0) return;
    bumpGeneration();
    engineRef.current?.stop();
    chessRef.current.undo();
    movesRef.current = movesRef.current.slice(0, -1);
    setMoves(movesRef.current);
    setFen(chessRef.current.fen());
    setCursor(movesRef.current.length);
    agreedRef.current = {};
    setResult({ over: false });
    setEvalCp(null);
    setCandidates([]);
    const clock = clockRef.current;
    if (clock) {
      if (clock.runningSide() !== null) {
        clock.turn(chessRef.current.turn());
      } else if (pausedForEngineRef.current) {
        pausedForEngineRef.current = false;
        clock.resume(chessRef.current.turn());
      }
      setClockTick((n) => n + 1);
    }
  }, [bumpGeneration]);

  /** AI-aware takeback: undo 2 plies on the human's turn, or stop and undo 1 ply on the AI's turn. */
  const takeback = useCallback(() => {
    if (movesRef.current.length === 0) return;
    bumpGeneration();
    engineRef.current?.stop();
    const isHumanTurn = chessRef.current.turn() === humanColor;
    const plies = ai ? (isHumanTurn ? Math.min(2, movesRef.current.length) : 1) : 1;
    for (let i = 0; i < plies; i++) {
      chessRef.current.undo();
    }
    movesRef.current = movesRef.current.slice(0, -plies);
    setMoves(movesRef.current);
    setFen(chessRef.current.fen());
    setCursor(movesRef.current.length);
    agreedRef.current = {};
    setResult({ over: false });
    setEvalCp(null);
    setCandidates([]);
    const clock = clockRef.current;
    if (clock) {
      if (clock.runningSide() !== null) {
        clock.turn(chessRef.current.turn());
      } else if (pausedForEngineRef.current) {
        pausedForEngineRef.current = false;
        clock.resume(chessRef.current.turn());
      }
      setClockTick((n) => n + 1);
    }
  }, [ai, bumpGeneration, humanColor]);

  const reset = useCallback(
    (newFen?: string) => {
      bumpGeneration();
      engineRef.current?.stop();
      pausedForEngineRef.current = false;
      const targetFen = newFen?.trim() ? resolveInitialFen(newFen) : initialFenRef.current;
      chessRef.current = new Chess(targetFen);
      startFenRef.current = chessRef.current.fen();
      agreedRef.current = {};
      movesRef.current = [];
      setMoves([]);
      setCursor(0);
      setFen(chessRef.current.fen());
      setResult(positionResult(chessRef.current));
      setEvalCp(null);
      setCandidates([]);
      if (opts.clock) {
        clockRef.current?.dispose();
        const newClock = new Clock(opts.clock);
        clockRef.current = newClock;
        setClockInstance(newClock);
      }
    },
    [bumpGeneration, opts.clock],
  );

  const endByAgreement = useCallback(
    (patch: { draw?: boolean; resignedBy?: Color; timeoutBy?: Color }) => {
      bumpGeneration();
      engineRef.current?.stop();
      pausedForEngineRef.current = false;
      agreedRef.current = patch;
      const r = positionResult(chessRef.current, patch);
      setResult(r);
      clockRef.current?.stop();
      onGameEndRef.current?.(r, movesRef.current);
    },
    [bumpGeneration],
  );

  const resign = useCallback(
    (by?: Color) => endByAgreement({ resignedBy: by ?? chessRef.current.turn() }),
    [endByAgreement],
  );
  const offerDraw = useCallback(() => endByAgreement({ draw: true }), [endByAgreement]);

  const saveByoyomi = useCallback(() => {
    const c = clockRef.current;
    if (!c) return;
    c.save(chessRef.current.turn());
    setClockTick((n) => n + 1);
  }, []);

  // --- engine -------------------------------------------------------------
  const ensureEngine = useCallback(async () => {
    const desiredVariant: EngineVariant = ai?.engine ?? 'lite';
    if (
      engineRef.current &&
      !engineRef.current.isDisposed &&
      engineRef.current.status.ready &&
      engineRef.current.variantName === desiredVariant
    ) {
      return engineRef.current;
    }
    if (engineInitRef.current && engineInitRef.current.variant === desiredVariant) {
      return engineInitRef.current.promise;
    }
    if (engineRef.current && engineRef.current.variantName !== desiredVariant) {
      engineRef.current.quit();
      engineRef.current = null;
    }
    const initGen = ++engineInitGenRef.current;
    const e = new Engine();
    const promise = e
      .init(desiredVariant)
      .then(() => {
        if (
          unmountedRef.current ||
          initGen !== engineInitGenRef.current ||
          engineVariantRef.current !== desiredVariant
        ) {
          e.quit();
          throw new Error('エンジンが終了しました');
        }
        e.setOption('UCI_ShowWDL', 'false');
        engineRef.current = e;
        return e;
      })
      .finally(() => {
        if (engineInitRef.current?.promise === promise) {
          engineInitRef.current = null;
        }
      });
    engineInitRef.current = { variant: desiredVariant, promise };
    return promise;
  }, [ai?.engine]);

  /** Asks the engine for the position's best lines. Drives hints and review. */
  const analyse = useCallback(
    async (depth = 12) => {
      const gen = generationRef.current;
      try {
        const e = await ensureEngine();
        if (gen !== generationRef.current || unmountedRef.current) return [];
        const c = chessRef.current;
        const { infos } = await e.go({
          fen: c.fen(),
          multiPv: Math.max(1, Math.min(3, legalUci.length)),
          budgetType: 'depth',
          budgetValue: depth,
          sideToMove: c.turn(),
        });
        if (gen !== generationRef.current || unmountedRef.current) return [];
        const cands = buildCandidates(infos, c.fen(), c.turn(), new Set(legalUci));
        if (cands.length > 0) {
          setEvalCp(cands[0].evalCp);
          setCandidates(cands);
        }
        return cands;
      } catch {
        return [];
      }
    },
    [ensureEngine, legalUci],
  );

  /** The AI's turn: search, then choose a move using the difficulty model. */
  const playEngineMove = useCallback(async () => {
    if (!ai || busyRef.current) return;
    const c = chessRef.current;
    if (c.turn() === humanColor) return;
    const gen = generationRef.current;
    busyRef.current = true;
    setEngineThinking(true);
    let pausedClock = false;
    if (ai.clockStopsOnEngine && clockRef.current) {
      if (clockRef.current.runningSide() !== null) {
        clockRef.current.pause();
      }
      pausedClock = true;
      pausedForEngineRef.current = true;
    }
    try {
      const spec = effectiveSpec(ai);
      const e = await ensureEngine();
      if (gen !== generationRef.current || unmountedRef.current) return;
      const t0 = performance.now();
      const { bestmove, infos } = await e.go({
        fen: c.fen(),
        multiPv: Math.max(1, Math.min(spec.multiPv, legalUci.length)),
        budgetType: spec.budgetType,
        budgetValue: spec.budgetValue,
        maxTimeMs: spec.maxTimeMs,
        sideToMove: c.turn(),
        onInfo: (i: SearchInfo) => {
          if (gen === generationRef.current) setEvalCp(i.evalCp);
        },
      });
      if (gen !== generationRef.current || unmountedRef.current) return;

      const cands = buildCandidates(infos, c.fen(), c.turn(), new Set(legalUci));
      let uci = bestmove;
      if (cands.length > 0) {
        const choice = chooseMove(cands, ai);
        if (choice) {
          uci = choice.uci;
          setCandidates(choice.candidates);
        }
        setEvalCp(cands[0].evalCp);
      }
      if (!uci || uci === '(none)') return;

      // Keep the opponent feeling human rather than instantaneous, while remaining interruptible.
      const wait = Math.max(0, minimumThinkMs(ai) - (performance.now() - t0));
      if (wait > 0 && gen === generationRef.current) {
        await new Promise<void>((resolve) => {
          if (gen !== generationRef.current) {
            resolve();
            return;
          }
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            if (waitCancelRef.current === finish) waitCancelRef.current = null;
            resolve();
          };
          const timer = setTimeout(finish, wait);
          waitCancelRef.current = finish;
        });
      }
      if (gen !== generationRef.current || unmountedRef.current) return;
      if (agreedRef.current.draw || agreedRef.current.resignedBy || agreedRef.current.timeoutBy) return;

      const wasPausedForEngine = pausedForEngineRef.current;
      pausedClock = false;
      pausedForEngineRef.current = false;
      const moved = applyMove(
        uci.slice(0, 2),
        uci.slice(2, 4),
        uci.length > 4 ? uci.slice(4, 5) : undefined,
      );
      if (
        moved &&
        wasPausedForEngine &&
        !chessRef.current.isGameOver() &&
        !agreedRef.current.draw &&
        !agreedRef.current.resignedBy &&
        !agreedRef.current.timeoutBy
      ) {
        clockRef.current?.resume(chessRef.current.turn());
        setClockTick((n) => n + 1);
      }
    } catch {
      /* engine init/search cancelled or failed */
    } finally {
      if (pausedClock && pausedForEngineRef.current) {
        pausedForEngineRef.current = false;
        if (
          !agreedRef.current.draw &&
          !agreedRef.current.resignedBy &&
          !agreedRef.current.timeoutBy &&
          !chessRef.current.isGameOver()
        ) {
          clockRef.current?.resume(chessRef.current.turn());
          setClockTick((n) => n + 1);
        }
      }
      busyRef.current = false;
      setEngineThinking(false);
    }
  }, [ai, applyMove, ensureEngine, humanColor, legalUci]);

  // Drive the AI whenever it is its turn.
  useEffect(() => {
    if (!ai || locked || result.over || engineThinking) return;
    if (chessRef.current.turn() === humanColor) return;
    void playEngineMove();
  }, [ai, engineThinking, fen, humanColor, locked, playEngineMove, result.over]);

  const readClock = useCallback(
    (c: Color): SideClockState => {
      void clockTick;
      return clockRef.current ? clockRef.current.read(c) : IDLE_CLOCK;
    },
    [clockTick],
  );

  const refreshClock = useCallback(() => {
    clockRef.current?.refresh();
    setClockTick((n) => n + 1);
  }, []);

  const lastMove = useMemo(() => {
    const m = moves[Math.min(cursor, moves.length) - 1];
    return m ? ([m.from, m.to] as [Square, Square]) : null;
  }, [moves, cursor]);

  return {
    fen,
    startFen: startFenRef.current,
    displayFen,
    displayInCheck,
    turn,
    dests,
    lastMove,
    moves,
    ply: moves.length,
    cursor,
    viewing: !live,
    result,
    inCheck,
    legalUci,
    evalCp,
    engineThinking,
    candidates,
    play,
    playSan,
    undo,
    takeback,
    reset,
    setCursor,
    resign,
    offerDraw,
    acceptDraw: offerDraw,
    saveByoyomi,
    analyse,
    clock: clockRef.current,
    readClock,
    refreshClock,
    dispose: () => {
      engineInitGenRef.current += 1;
      bumpGeneration();
      engineInitRef.current = null;
      engineRef.current?.quit();
      engineRef.current = null;
      clockRef.current?.dispose();
    },
  };
}

export type SessionApi = ReturnType<typeof useSession>;
