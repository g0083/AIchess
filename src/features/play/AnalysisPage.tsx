/**
 * Analysis board: load a FEN or a PGN, then study the position.
 * The engine runs continuously and the evaluation updates live.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Chess } from 'chess.js';
import { Board } from '../../components/Board';
import { MoveList, PlyNav } from '../../components/MoveList';
import { Field, Icon, ICONS } from '../../components/ui';
import { useSettings } from '../../store/settings';
import { buildPgn } from '../../store/archive';
import { Engine, evalLabelJa, evalToRatio, latestByPv } from '../../ai/stockfish';
import { useToast } from '../../components/Toast';
import type { GradedMove } from '../../chess/session';
import type { Color } from '../../chess/rules';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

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
          const label =
            ply === 0
              ? '開始局面'
              : `${ply}手目`;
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
      new Chess(initialFenParam);
      return initialFenParam;
    } catch {
      return START;
    }
  }, [initialFenParam, initialParsedPgn]);

  const engineVariant = useSettings((s) => s.ai.engine);
  const fullEngineReady = useSettings((s) => s.fullEngineReady);
  const variant = engineVariant === 'full' && fullEngineReady ? 'full' : 'lite';

  const [orientation, setOrientation] = useState<Color>('w');
  const [fenInput, setFenInput] = useState(initialFen);
  const [pgnInput, setPgnInput] = useState(initialParsedPgn && statePgn ? statePgn : '');
  const [startFen, setStartFen] = useState(initialFen);
  const [moves, setMoves] = useState<GradedMove[]>(initialParsedPgn?.moves ?? []);
  const [cursor, setCursor] = useState(initialParsedPgn?.moves.length ?? 0);
  const [evalCp, setEvalCp] = useState<number | null>(null);
  const [evalHistory, setEvalHistory] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);

  const engineRef = useRef<Engine | null>(null);
  const seqRef = useRef(0);
  const appliedStatePgnRef = useRef<string | undefined>(initialParsedPgn ? statePgn : undefined);

  // Auto-load PGN passed via navigation state (e.g., from archive "検討で開く").
  useEffect(() => {
    if (!statePgn || statePgn === appliedStatePgnRef.current) return;
    const parsed = parsePgn(statePgn);
    if (!parsed) {
      toast.error('PGNを読み込めませんでした。');
      return;
    }
    appliedStatePgnRef.current = statePgn;
    setPgnInput(statePgn);
    setStartFen(parsed.startFen);
    setFenInput(parsed.startFen);
    setMoves(parsed.moves);
    setCursor(parsed.moves.length);
    setEvalHistory({});
    setEvalCp(null);
  }, [statePgn, toast]);

  // Quit and release the worker when unmounting or switching engine variants.
  useEffect(() => {
    return () => {
      engineRef.current?.quit();
      engineRef.current = null;
    };
  }, [variant]);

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

  useEffect(() => {
    let cancelled = false;
    const targetPly = clampedCursor;
    (async () => {
      setBusy(true);
      try {
        if (!engineRef.current || engineRef.current.isDisposed || engineRef.current.variantName !== variant) {
          engineRef.current?.quit();
          const e = new Engine();
          engineRef.current = e;
          await e.init(variant);
          if (cancelled) {
            e.quit();
            if (engineRef.current === e) engineRef.current = null;
            return;
          }
        }
        const e = engineRef.current;
        if (!e || cancelled) return;
        const seq = ++seqRef.current;
        const { infos } = await e.go({
          fen,
          multiPv: 3,
          budgetType: 'depth',
          budgetValue: 16,
          sideToMove: turn,
          onInfo: (i) => {
            // Discard results from a search that has already been superseded.
            if (seq === seqRef.current && i.multipv === 1) {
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
  }, [fen, turn, variant, toast, clampedCursor]);

  /** Plays a move on the board, truncating any later moves. */
  const onMove = (from: string, to: string, promotion?: string) => {
    const c = new Chess(fen);
    const moveCandidates = c.moves({ verbose: true }).filter((x) => x.from === from && x.to === to);
    if (moveCandidates.length === 0) return;
    const m = (promotion ? moveCandidates.find((x) => x.promotion === promotion) : undefined) ?? moveCandidates[0];
    const mv = c.move({ from, to, promotion: m.promotion });
    if (!mv) return;
    setMoves((prev) => [
      ...prev.slice(0, cursor),
      {
        ply: cursor + 1,
        san: mv.san,
        from: mv.from as never,
        to: mv.to as never,
        piece: mv.piece,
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
    setStartFen(c.fen());
    setMoves([]);
    setCursor(0);
    setEvalHistory({});
    setEvalCp(null);
  };

  const loadPgn = () => {
    const parsed = parsePgn(pgnInput);
    if (!parsed) {
      toast.error('PGNを読み込めませんでした。');
      return;
    }
    setStartFen(parsed.startFen);
    setFenInput(parsed.startFen);
    setMoves(parsed.moves);
    setCursor(parsed.moves.length);
    setEvalHistory({});
    setEvalCp(null);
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
    setMoves([]);
    setCursor(0);
    setStartFen(START);
    setFenInput(START);
    setPgnInput('');
    setEvalHistory({});
    setEvalCp(null);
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
        </div>

        <div className="card card--pad">
          <h3 className="card__title">指し手</h3>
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
