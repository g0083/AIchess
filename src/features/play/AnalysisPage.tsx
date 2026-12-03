/**
 * Analysis board: load a FEN or a PGN, then study the position.
 * Supports live evaluation, full-game review, variation branching,
 * opening detection, AI coach explanations, and launching an AI game
 * from the current board position.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Chess } from 'chess.js';
import { Board } from '../../components/Board';
import { MoveList, PlyNav } from '../../components/MoveList';
import { Field, Icon, ICONS } from '../../components/ui';
import { useSettings } from '../../store/settings';
import { buildPgn } from '../../store/archive';
import { Engine, evalLabelJa, evalToRatio, latestByPv } from '../../ai/stockfish';
import { gradeGame } from '../../chess/review';
import { explainMove } from '../../chess/coach';
import * as OpeningsModule from '../../content/openings';
import { useToast } from '../../components/Toast';
import type { GradedMove, MoveGrade } from '../../chess/session';
import type { Color } from '../../chess/rules';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const GRADE_LABEL: Record<MoveGrade, string> = {
  best: '最善手',
  good: '好手',
  inaccuracy: '疑問手',
  mistake: '悪手',
  blunder: '大悪手',
};

interface OpeningMatch {
  id: string;
  name: string;
  lineName?: string;
  eco?: string;
}

function detectOpeningSafe(movesSans: string[]): OpeningMatch | null {
  const fn = (
    OpeningsModule as { detectOpening?: (sans: string[]) => OpeningMatch | null }
  ).detectOpening;
  if (typeof fn === 'function') {
    return fn(movesSans);
  }
  if (movesSans.length === 0) return null;
  let best: { match: OpeningMatch; len: number } | null = null;
  for (const op of OpeningsModule.OPENINGS) {
    for (const line of op.lines) {
      if (line.moves.length === 0 || movesSans.length < line.moves.length) continue;
      let ok = true;
      for (let i = 0; i < line.moves.length; i++) {
        if (movesSans[i] !== line.moves[i]) {
          ok = false;
          break;
        }
      }
      if (ok && (!best || line.moves.length > best.len)) {
        best = { match: { id: op.id, name: op.name }, len: line.moves.length };
      }
    }
  }
  return best ? best.match : null;
}

function moveAccuracy(lossCp: number): number {
  return Math.max(0, Math.min(100, 100 * Math.exp(-0.004 * Math.max(0, lossCp))));
}

interface SideReviewStats {
  accuracy: number | null;
  good: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
}

function computeSideStats(moves: GradedMove[], color: Color): SideReviewStats {
  let accSum = 0;
  let accCount = 0;
  let good = 0;
  let inaccuracy = 0;
  let mistake = 0;
  let blunder = 0;

  for (const m of moves) {
    if (m.color !== color) continue;
    if (typeof m.lossCp === 'number') {
      accSum += moveAccuracy(m.lossCp);
      accCount += 1;
    }
    if (m.grade === 'best' || m.grade === 'good') good += 1;
    else if (m.grade === 'inaccuracy') inaccuracy += 1;
    else if (m.grade === 'mistake') mistake += 1;
    else if (m.grade === 'blunder') blunder += 1;
  }

  return {
    accuracy: accCount > 0 ? Math.round((accSum / accCount) * 10) / 10 : null,
    good,
    inaccuracy,
    mistake,
    blunder,
  };
}

interface SavedMainline {
  moves: GradedMove[];
  evalHistory: Record<number, number>;
  branchPly: number;
}

interface ParsedPgn {
  startFen: string;
  moves: GradedMove[];
}

function parsePgn(raw: string): ParsedPgn | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const c = new Chess();
  try {
    c.loadPgn(trimmed);
  } catch {
    return null;
  }
  const hist = c.history({ verbose: true });
  const pgnFen = c.getHeaders()['FEN'];
  const baseFen = pgnFen || START;
  if (hist.length === 0 && !pgnFen) return null;

  let replay: Chess;
  try {
    replay = new Chess(baseFen);
  } catch {
    return null;
  }

  const loadedMoves: GradedMove[] = [];
  for (let i = 0; i < hist.length; i++) {
    const m = hist[i];
    replay.move({ from: m.from, to: m.to, promotion: m.promotion });
    loadedMoves.push({
      ply: i + 1,
      san: m.san,
      from: m.from as never,
      to: m.to as never,
      piece: m.piece,
      captured: m.captured,
      color: m.color,
      promotion: m.promotion,
      fen: replay.fen(),
      castle: m.flags.includes('k') || m.flags.includes('q'),
      enPassant: m.flags.includes('e'),
    });
  }
  return { startFen: baseFen, moves: loadedMoves };
}

function EvalGraph({
  totalPlies,
  cursor,
  evalHistory,
  onSelect,
}: {
  totalPlies: number;
  cursor: number;
  evalHistory: Record<number, number>;
  onSelect: (ply: number) => void;
}): React.JSX.Element {
  const width = 280;
  const height = 72;
  const padX = 8;
  const padY = 8;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const midY = padY + innerH / 2;

  const xOf = (ply: number) =>
    totalPlies <= 0 ? padX : padX + (ply / totalPlies) * innerW;
  const yOf = (cp: number) => padY + (1 - evalToRatio(cp)) * innerH;

  const points: { ply: number; cp: number; x: number; y: number }[] = [];
  for (let ply = 0; ply <= totalPlies; ply++) {
    const cp = evalHistory[ply];
    if (typeof cp === 'number') {
      points.push({ ply, cp, x: xOf(ply), y: yOf(cp) });
    }
  }

  const polylinePoints = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const cursorX = xOf(Math.min(cursor, totalPlies));
  const stepW = totalPlies > 0 ? innerW / totalPlies : innerW;

  return (
    <div style={{ marginTop: 10 }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        role="img"
        aria-label="評価値推移グラフ"
        style={{
          display: 'block',
          background: 'var(--paper-sunken)',
          borderRadius: 6,
          border: '1px solid var(--rule)',
        }}
      >
        <line
          x1={padX}
          y1={midY}
          x2={width - padX}
          y2={midY}
          stroke="var(--rule-strong)"
          strokeWidth={1}
          strokeDasharray="3 3"
        />
        <line
          x1={cursorX}
          y1={padY}
          x2={cursorX}
          y2={height - padY}
          stroke="var(--brass)"
          strokeWidth={1.5}
          opacity={0.7}
        />
        {points.length >= 2 ? (
          <polyline
            fill="none"
            stroke="var(--brass-deep)"
            strokeWidth={1.8}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylinePoints}
          />
        ) : null}
        {points.map((p) => (
          <circle
            key={p.ply}
            cx={p.x}
            cy={p.y}
            r={p.ply === cursor ? 3.8 : 2.2}
            fill={p.ply === cursor ? 'var(--ink)' : 'var(--brass-deep)'}
          />
        ))}
        {Array.from({ length: totalPlies + 1 }, (_, ply) => {
          const cx = xOf(ply);
          const x = Math.max(0, cx - stepW / 2);
          const w = Math.min(width - x, stepW);
          const cp = evalHistory[ply];
          const label = ply === 0 ? '開始局面' : `${ply}手目`;
          const scoreText =
            typeof cp === 'number'
              ? ` (${cp >= 0 ? '+' : ''}${(cp / 100).toFixed(1)})`
              : '';
          return (
            <rect
              key={ply}
              x={x}
              y={0}
              width={Math.max(w, 4)}
              height={height}
              fill="transparent"
              style={{ cursor: 'pointer' }}
              onClick={() => onSelect(ply)}
            >
              <title>{`${label}${scoreText}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="dim" style={{ fontSize: '0.72rem', marginTop: 4 }}>
        評価値推移（クリックで該当手へ移動）
      </div>
    </div>
  );
}

export function AnalysisPage(): React.JSX.Element {
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const statePgn = useMemo(() => {
    const raw = (location.state as { pgn?: unknown } | null)?.pgn;
    return typeof raw === 'string' && raw.trim().length > 0 ? raw : undefined;
  }, [location.state]);

  const initialParsedPgn = useMemo(
    () => (statePgn ? parsePgn(statePgn) : null),
    [statePgn],
  );

  const initialFenParam = searchParams.get('fen')?.trim();
  const initialFen = useMemo(() => {
    if (initialParsedPgn) return initialParsedPgn.startFen;
    if (!initialFenParam) return START;
    try {
      const c = new Chess(initialFenParam);
      return c.fen();
    } catch {
      return START;
    }
  }, [initialFenParam, initialParsedPgn]);

  const aiSettings = useSettings((s) => s.ai);
  const fullEngineReady = useSettings((s) => s.fullEngineReady);
  const variant = aiSettings.engine === 'full' && fullEngineReady ? 'full' : 'lite';

  const [orientation, setOrientation] = useState<Color>('w');
  const [fenInput, setFenInput] = useState(initialFen);
  const [pgnInput, setPgnInput] = useState(initialParsedPgn && statePgn ? statePgn : '');
  const [startFen, setStartFen] = useState(initialFen);
  const [moves, setMoves] = useState<GradedMove[]>(initialParsedPgn?.moves ?? []);
  const [cursor, setCursor] = useState(initialParsedPgn?.moves.length ?? 0);
  const [evalCp, setEvalCp] = useState<number | null>(null);
  const [evalHistory, setEvalHistory] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);

  // Variation branching: stores the original mainline when exploring an alternative move.
  const [savedMainline, setSavedMainline] = useState<SavedMainline | null>(null);

  // Full-game review state.
  const [reviewProgress, setReviewProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const reviewAbortRef = useRef<AbortController | null>(null);

  const engineRef = useRef<Engine | null>(null);
  const engineInitRef = useRef<{ variant: 'lite' | 'full'; promise: Promise<Engine> } | null>(null);
  const variantRef = useRef(variant);
  variantRef.current = variant;
  const unmountedRef = useRef(false);
  const seqRef = useRef(0);
  const appliedStatePgnRef = useRef<string | undefined>(initialParsedPgn ? statePgn : undefined);

  const abortReview = useCallback(() => {
    if (reviewAbortRef.current) {
      reviewAbortRef.current.abort();
      reviewAbortRef.current = null;
    }
    setReviewProgress(null);
  }, []);

  // Auto-load PGN passed via navigation state (e.g., from archive "検討で開く").
  useEffect(() => {
    if (!statePgn || statePgn === appliedStatePgnRef.current) return;
    const parsed = parsePgn(statePgn);
    if (!parsed) {
      toast.error('PGNを読み込めませんでした。');
      return;
    }
    abortReview();
    appliedStatePgnRef.current = statePgn;
    setPgnInput(statePgn);
    setStartFen(parsed.startFen);
    setFenInput(parsed.startFen);
    setMoves(parsed.moves);
    setCursor(parsed.moves.length);
    setEvalHistory({});
    setEvalCp(null);
    setSavedMainline(null);
  }, [statePgn, toast, abortReview]);

  // Track unmount state for in-flight engine initialization.
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      engineInitRef.current = null;
      engineRef.current?.quit();
      engineRef.current = null;
    };
  }, []);

  // Quit and release the worker when switching engine variants.
  useEffect(() => {
    return () => {
      engineInitRef.current = null;
      engineRef.current?.quit();
      engineRef.current = null;
    };
  }, [variant]);

  const ensureEngine = useCallback(async (): Promise<Engine> => {
    const desired = variant;
    if (
      engineRef.current &&
      !engineRef.current.isDisposed &&
      engineRef.current.status.ready &&
      engineRef.current.variantName === desired
    ) {
      return engineRef.current;
    }
    if (engineInitRef.current && engineInitRef.current.variant === desired) {
      return engineInitRef.current.promise;
    }
    if (engineRef.current && engineRef.current.variantName !== desired) {
      engineRef.current.quit();
      engineRef.current = null;
    }
    const e = new Engine();
    const promise = e
      .init(desired)
      .then(() => {
        if (unmountedRef.current || variantRef.current !== desired) {
          e.quit();
          throw new Error('エンジンが終了しました');
        }
        engineRef.current = e;
        return e;
      })
      .finally(() => {
        if (engineInitRef.current?.promise === promise) {
          engineInitRef.current = null;
        }
      });
    engineInitRef.current = { variant: desired, promise };
    return promise;
  }, [variant]);

  // Abort any in-flight review when unmounting.
  useEffect(() => {
    return () => {
      abortReview();
    };
  }, [abortReview]);

  // Keyboard shortcuts for ply navigation and board flip.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCursor((n) => Math.max(0, n - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCursor((n) => Math.min(moves.length, n + 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setCursor(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setCursor(moves.length);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setOrientation((o) => (o === 'w' ? 'b' : 'w'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moves.length]);

  /** Every position from the start up to each move, so the board can scrub. */
  const positions = useMemo(() => {
    const c = new Chess();
    try {
      c.load(startFen);
    } catch {
      return [startFen];
    }
    const out = [c.fen()];
    for (const m of moves) {
      try {
        c.move(m.san);
        out.push(c.fen());
      } catch {
        break;
      }
    }
    return out;
  }, [startFen, moves]);

  const clampedCursor = Math.min(cursor, positions.length - 1);
  const fen = positions[clampedCursor] ?? START;
  const turn = useMemo(() => new Chess(fen).turn(), [fen]);

  const dests = useMemo(() => {
    const out: Record<string, string[]> = {};
    const c = new Chess(fen);
    for (const m of c.moves({ verbose: true })) (out[m.from] ??= []).push(m.to);
    return out;
  }, [fen]);

  const lastMove = useMemo(() => {
    const m = moves[Math.min(cursor, moves.length) - 1];
    return m ? ([m.from, m.to] as [string, string]) : undefined;
  }, [moves, cursor]);

  const opening = useMemo(() => {
    if (startFen !== START) return null;
    const sans = moves.slice(0, clampedCursor).map((m) => m.san);
    return detectOpeningSafe(sans);
  }, [startFen, moves, clampedCursor]);

  const selectedMove = clampedCursor > 0 ? moves[clampedCursor - 1] : null;
  const prevPositionFen = clampedCursor > 0 ? positions[clampedCursor - 1] : null;

  const selectedAdvice = useMemo(() => {
    if (!selectedMove || !prevPositionFen) return null;
    return explainMove(prevPositionFen, selectedMove.san);
  }, [selectedMove, prevPositionFen]);

  const bestMoveAdvice = useMemo(() => {
    if (!selectedMove || !prevPositionFen || !selectedMove.bestSan) return null;
    if (selectedMove.bestSan === selectedMove.san) return null;
    return explainMove(prevPositionFen, selectedMove.bestSan);
  }, [selectedMove, prevPositionFen]);

  const hasReview = useMemo(() => moves.some((m) => m.grade !== undefined), [moves]);

  const reviewStats = useMemo(() => {
    if (!hasReview) return null;
    return {
      white: computeSideStats(moves, 'w'),
      black: computeSideStats(moves, 'b'),
      badMoves: moves.filter((m) => m.grade === 'mistake' || m.grade === 'blunder'),
    };
  }, [hasReview, moves]);

  const isReviewing = reviewProgress !== null;

  useEffect(() => {
    if (isReviewing) {
      engineRef.current?.stop();
      setBusy(false);
      return;
    }
    let cancelled = false;
    const targetPly = clampedCursor;
    (async () => {
      setBusy(true);
      try {
        const e = await ensureEngine();
        if (cancelled || e.isDisposed) return;
        const seq = ++seqRef.current;
        const { infos } = await e.go({
          fen,
          multiPv: 3,
          budgetType: 'depth',
          budgetValue: 16,
          sideToMove: turn,
          onInfo: (i) => {
            // Discard results from a search that has already been superseded.
            if (!cancelled && seq === seqRef.current && i.multipv === 1) {
              setEvalCp(i.evalCp);
              setEvalHistory((prev) =>
                prev[targetPly] === i.evalCp ? prev : { ...prev, [targetPly]: i.evalCp },
              );
            }
          },
        });
        if (!cancelled && seq === seqRef.current) {
          const best = latestByPv(infos)[0];
          if (best) {
            setEvalCp(best.evalCp);
            setEvalHistory((prev) =>
              prev[targetPly] === best.evalCp ? prev : { ...prev, [targetPly]: best.evalCp },
            );
          }
        }
      } catch (err) {
        if (!cancelled) toast.error(`エンジンエラー: ${(err as Error).message}`);
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
      engineRef.current?.stop();
    };
  }, [fen, turn, ensureEngine, toast, clampedCursor, isReviewing]);

  const runFullReview = async () => {
    if (moves.length === 0) {
      toast.error('解析する指し手がありません。');
      return;
    }
    abortReview();
    engineRef.current?.stop();

    const controller = new AbortController();
    reviewAbortRef.current = controller;
    const total = moves.length;
    setReviewProgress({ done: 0, total });

    try {
      const reviewAiCfg = { ...aiSettings, engine: (variant === 'full' ? 'full' : 'lite') as 'lite' | 'full' };
      const result = await gradeGame(
        moves,
        reviewAiCfg,
        (done, totalCount) => {
          if (!controller.signal.aborted) {
            setReviewProgress({ done, total: totalCount });
          }
        },
        controller.signal,
        startFen,
      );
      if (controller.signal.aborted) return;
      if (result.failed) {
        toast.error('エンジンの初期化に失敗したため、一括解析を実行できませんでした。');
        return;
      }

      setReviewProgress({ done: total, total });
      setMoves(result.moves);
      setEvalHistory((prev) => {
        const next = { ...prev };
        for (const m of result.moves) {
          if (typeof m.evalAfterCp === 'number') {
            next[m.ply] = m.evalAfterCp;
          }
        }
        return next;
      });
      toast.ok('全手一括解析が完了しました');
    } catch (err) {
      if (!controller.signal.aborted) {
        toast.error(`一括解析エラー: ${(err as Error).message}`);
      }
    } finally {
      if (reviewAbortRef.current === controller) {
        reviewAbortRef.current = null;
        setReviewProgress(null);
      }
    }
  };

  const cancelReview = () => {
    abortReview();
    toast.show('全手一括解析を中止しました');
  };

  /** Plays a move on the board, preserving the original mainline when branching from a past ply. */
  const onMove = (from: string, to: string, promotion?: string) => {
    const c = new Chess(fen);
    const moveCandidates = c.moves({ verbose: true }).filter((x) => x.from === from && x.to === to);
    if (moveCandidates.length === 0) return;
    const m =
      (promotion ? moveCandidates.find((x) => x.promotion === promotion) : undefined) ??
      moveCandidates[0];
    const mv = c.move({ from, to, promotion: m.promotion });
    if (!mv) return;

    // If replaying the exact next move already in the list, just step forward.
    if (cursor < moves.length) {
      const existing = moves[cursor];
      if (
        existing &&
        existing.from === mv.from &&
        existing.to === mv.to &&
        (existing.promotion ?? undefined) === (mv.promotion ?? undefined)
      ) {
        setCursor(cursor + 1);
        return;
      }
      // Save the original mainline the first time we branch off.
      if (!savedMainline) {
        setSavedMainline({
          moves,
          evalHistory,
          branchPly: cursor,
        });
      }
    }

    abortReview();
    setMoves((prev) => [
      ...prev.slice(0, cursor),
      {
        ply: cursor + 1,
        san: mv.san,
        from: mv.from as never,
        to: mv.to as never,
        piece: mv.piece,
        captured: mv.captured,
        color: mv.color,
        promotion: mv.promotion,
        fen: c.fen(),
        castle: mv.flags.includes('k') || mv.flags.includes('q'),
        enPassant: mv.flags.includes('e'),
      },
    ]);
    setEvalHistory((prev) => {
      const next: Record<number, number> = {};
      for (const [k, v] of Object.entries(prev)) {
        const ply = Number(k);
        if (ply <= cursor) next[ply] = v;
      }
      return next;
    });
    setCursor((n) => n + 1);
  };

  const returnToMainline = () => {
    if (!savedMainline) return;
    abortReview();
    const targetCursor = savedMainline.branchPly;
    setMoves(savedMainline.moves);
    setEvalHistory(savedMainline.evalHistory);
    setEvalCp(savedMainline.evalHistory[targetCursor] ?? null);
    setCursor(targetCursor);
    setSavedMainline(null);
    toast.ok('本譜に戻りました');
  };

  const playAiFromHere = () => {
    navigate('/play/ai', { state: { startFen: fen } });
  };

  const loadFen = () => {
    const c = new Chess();
    let ok = true;
    try {
      c.load(fenInput.trim());
    } catch {
      ok = false;
    }
    if (!ok) {
      toast.error('FENを読み込めませんでした。');
      return;
    }
    abortReview();
    setStartFen(c.fen());
    setMoves([]);
    setCursor(0);
    setEvalHistory({});
    setEvalCp(null);
    setSavedMainline(null);
  };

  const loadPgn = () => {
    const parsed = parsePgn(pgnInput);
    if (!parsed) {
      toast.error('PGNを読み込めませんでした。');
      return;
    }
    abortReview();
    setStartFen(parsed.startFen);
    setFenInput(parsed.startFen);
    setMoves(parsed.moves);
    setCursor(parsed.moves.length);
    setEvalHistory({});
    setEvalCp(null);
    setSavedMainline(null);
  };

  const buildCurrentPgn = useCallback(() => {
    return buildPgn({
      event: '検討',
      white: 'White',
      black: 'Black',
      result: '*',
      moves: moves.map((m) => m.san),
      fen: startFen !== START ? startFen : undefined,
    });
  }, [moves, startFen]);

  const copyPgn = async () => {
    try {
      await navigator.clipboard.writeText(buildCurrentPgn());
      toast.ok('PGNをコピーしました');
    } catch {
      toast.error('コピーに失敗しました');
    }
  };

  const savePgnFile = () => {
    const pgn = buildCurrentPgn();
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
      now.getDate(),
    ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(
      now.getMinutes(),
    ).padStart(2, '0')}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `analysis-${stamp}.pgn`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.ok('PGNを保存しました');
  };

  const reset = () => {
    abortReview();
    setMoves([]);
    setCursor(0);
    setStartFen(START);
    setFenInput(START);
    setPgnInput('');
    setEvalHistory({});
    setEvalCp(null);
    setSavedMainline(null);
  };

  return (
    <div className="game-shell game-shell--analysis">
      <div className="game-shell__board">
        <div className="board-col">
          <div className="evalbar" role="img" aria-label="評価">
            <div
              className="evalbar__white"
              style={{ height: `${(evalCp === null ? 0.5 : evalToRatio(evalCp)) * 100}%` }}
            />
            <div className="evalbar__mid" />
          </div>
          <Board
            fen={fen}
            turn={turn}
            orientation={orientation}
            dests={dests}
            lastMove={lastMove}
            onMove={onMove}
          />
        </div>
      </div>

      <div className="game-shell__side">
        <div className="card card--pad">
          <h3 className="card__title">評価</h3>
          {opening ? (
            <div style={{ marginBottom: 8 }}>
              <span className="badge badge--brass">
                定石: {opening.eco ? `${opening.eco} ` : ''}
                {opening.name}
                {opening.lineName ? `（${opening.lineName}）` : ''}
              </span>
            </div>
          ) : null}
          <div className="eval-line">
            <span className="num">{evalCp === null ? '—' : (evalCp / 100).toFixed(1)}</span>
            {evalCp === null ? '計算中' : evalLabelJa(evalCp)}
            {busy ? <span className="dim">（計算中）</span> : null}
          </div>
          <PlyNav cursor={cursor} total={moves.length} onSelect={setCursor} />
          {moves.length >= 2 ? (
            <EvalGraph
              totalPlies={moves.length}
              cursor={clampedCursor}
              evalHistory={evalHistory}
              onSelect={setCursor}
            />
          ) : null}
          <div className="board-tools board-tools--wrap" style={{ marginTop: 10 }}>
            {isReviewing ? (
              <>
                <span className="badge badge--brass num">
                  解析中 {reviewProgress.done} / {reviewProgress.total}
                </span>
                <button className="btn btn--sm" onClick={cancelReview}>
                  <Icon path={ICONS.close} size={15} />
                  中止
                </button>
              </>
            ) : (
              <button
                className="btn btn--sm btn--primary"
                onClick={() => void runFullReview()}
                disabled={moves.length === 0}
              >
                <Icon path={ICONS.bolt} size={15} />
                全手一括解析
              </button>
            )}
            <button className="btn btn--sm" onClick={playAiFromHere}>
              <Icon path={ICONS.play} size={15} />
              この局面からAI対戦
            </button>
          </div>
        </div>

        {reviewStats ? (
          <div className="card card--pad">
            <h3 className="card__title">棋譜レビュー集計</h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 8,
                marginBottom: 10,
              }}
            >
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 6,
                  background: 'var(--paper-sunken)',
                  border: '1px solid var(--rule)',
                }}
              >
                <div className="dim" style={{ fontSize: '0.78rem' }}>
                  白の平均精度
                </div>
                <div className="num" style={{ fontSize: '1.15rem', fontWeight: 700 }}>
                  {reviewStats.white.accuracy === null ? '—' : `${reviewStats.white.accuracy}%`}
                </div>
                <div style={{ fontSize: '0.76rem', marginTop: 4 }}>
                  好手 {reviewStats.white.good} / 疑問手 {reviewStats.white.inaccuracy} / 悪手{' '}
                  {reviewStats.white.mistake} / 大悪手 {reviewStats.white.blunder}
                </div>
              </div>
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 6,
                  background: 'var(--paper-sunken)',
                  border: '1px solid var(--rule)',
                }}
              >
                <div className="dim" style={{ fontSize: '0.78rem' }}>
                  黒の平均精度
                </div>
                <div className="num" style={{ fontSize: '1.15rem', fontWeight: 700 }}>
                  {reviewStats.black.accuracy === null ? '—' : `${reviewStats.black.accuracy}%`}
                </div>
                <div style={{ fontSize: '0.76rem', marginTop: 4 }}>
                  好手 {reviewStats.black.good} / 疑問手 {reviewStats.black.inaccuracy} / 悪手{' '}
                  {reviewStats.black.mistake} / 大悪手 {reviewStats.black.blunder}
                </div>
              </div>
            </div>

            {reviewStats.badMoves.length > 0 ? (
              <div>
                <div className="dim" style={{ fontSize: '0.78rem', marginBottom: 6 }}>
                  悪手・大悪手へジャンプ
                </div>
                <div className="board-tools board-tools--wrap">
                  {reviewStats.badMoves.map((m) => (
                    <button
                      key={m.ply}
                      type="button"
                      className="btn btn--sm"
                      onClick={() => setCursor(m.ply)}
                    >
                      <span className="num">
                        {Math.ceil(m.ply / 2)}
                        {m.color === 'w' ? '.' : '...'} {m.san}
                      </span>
                      <span
                        className={`badge ${
                          m.grade === 'blunder' ? 'badge--danger' : 'badge--brass'
                        }`}
                      >
                        {GRADE_LABEL[m.grade!]}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="ok-text" style={{ margin: 0, fontSize: '0.85rem' }}>
                悪手・大悪手は見つかりませんでした。
              </p>
            )}
          </div>
        ) : null}

        {selectedMove && selectedAdvice ? (
          <div className="card card--pad coach-card">
            <div className="coach-card__head">
              <span className="badge badge--brass">AIコーチ解説</span>
              <span className="coach-card__san num">
                {Math.ceil(selectedMove.ply / 2)}
                {selectedMove.color === 'w' ? '.' : '...'} {selectedMove.san}
              </span>
              {selectedMove.grade ? (
                <span
                  className={`badge ${
                    selectedMove.grade === 'blunder'
                      ? 'badge--danger'
                      : selectedMove.grade === 'mistake' || selectedMove.grade === 'inaccuracy'
                        ? 'badge--brass'
                        : 'badge--moss'
                  }`}
                >
                  {GRADE_LABEL[selectedMove.grade]}
                </span>
              ) : null}
            </div>
            <h4 style={{ margin: '6px 0 2px', fontSize: '0.95rem' }}>{selectedAdvice.title}</h4>
            <p style={{ margin: 0, fontSize: '0.85rem' }}>{selectedAdvice.reason}</p>
            {selectedMove.bestSan && selectedMove.bestSan !== selectedMove.san ? (
              <div
                style={{
                  marginTop: 8,
                  paddingTop: 8,
                  borderTop: '1px solid var(--rule)',
                  fontSize: '0.82rem',
                }}
              >
                <div>
                  <strong>推奨手: </strong>
                  <span className="num">{selectedMove.bestSan}</span>
                  {typeof selectedMove.lossCp === 'number' && selectedMove.lossCp > 0 ? (
                    <span className="dim num">（評価損失 -{(selectedMove.lossCp / 100).toFixed(1)}）</span>
                  ) : null}
                </div>
                {bestMoveAdvice ? (
                  <p className="dim" style={{ margin: '4px 0 0' }}>
                    {bestMoveAdvice.title}: {bestMoveAdvice.reason}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="card card--pad">
          <h3 className="card__title">指し手</h3>
          {savedMainline ? (
            <div className="board-tools board-tools--wrap" style={{ marginBottom: 8 }}>
              <span className="badge badge--brass">変化手順を表示中</span>
              <button className="btn btn--sm btn--primary" onClick={returnToMainline}>
                <Icon path={ICONS.back} size={15} />
                本譜に戻る
              </button>
            </div>
          ) : null}
          <MoveList moves={moves} cursor={cursor} onSelect={setCursor} />
          <div className="board-tools board-tools--wrap" style={{ marginTop: 10 }}>
            <button className="btn btn--sm" onClick={() => void copyPgn()}>
              <Icon path={ICONS.copy} size={15} />
              PGNコピー
            </button>
            <button className="btn btn--sm" onClick={savePgnFile}>
              <Icon path={ICONS.download} size={15} />
              .pgn保存
            </button>
          </div>
        </div>

        <div className="card card--pad">
          <h3 className="card__title">
            <Icon path={ICONS.download} size={16} />
            読み込み
          </h3>
          <Field label="FEN">
            <div className="row-inline">
              <input
                className="input input--mono"
                value={fenInput}
                onChange={(e) => setFenInput(e.target.value)}
                aria-label="FEN"
              />
              <button className="btn" onClick={loadFen}>
                読込
              </button>
            </div>
          </Field>
          <Field label="PGN">
            <textarea
              className="textarea"
              value={pgnInput}
              onChange={(e) => setPgnInput(e.target.value)}
              placeholder="1. e4 e5 2. Nf3 …"
              aria-label="PGN"
            />
            <button className="btn btn--block" onClick={loadPgn} style={{ marginTop: 8 }}>
              PGNを読み込む
            </button>
          </Field>
          <div className="board-tools">
            <button
              className="btn btn--sm"
              onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
            >
              <Icon path={ICONS.flip} size={15} />
              反転
            </button>
            <button className="btn btn--sm" onClick={reset}>
              <Icon path={ICONS.refresh} size={15} />
              初期化
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
