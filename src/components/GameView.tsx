/**
 * The shared game screen: board, players, clock, move list, actions.
 *
 * AI, pass-and-play and analysis all render this with different props, which
 * is what keeps the responsive layout identical across all three.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Board, pieceDataUri, toKey, type ShapeHint } from './Board';
import { Icon, ICONS } from './ui';
import { formatClock } from '../chess/clock';
import { formatSan } from '../chess/notation';
import type { PieceRole } from '../chess/pieces';
import { materialSummary, PIECE_JA, type Color, type PieceSymbol } from '../chess/rules';
import type { SessionApi } from '../chess/session';
import { playSound } from '../chess/sound';
import { evalLabelJa, evalToRatio } from '../ai/stockfish';
import { useSettings, type PieceSetId } from '../store/settings';
import {
  explainMove,
  explainOpponentThreat,
  detectHangingPieces,
  type MoveAdvice,
  type OpponentThreat,
} from '../chess/coach';

const SYMBOL_TO_ROLE: Record<PieceSymbol, PieceRole> = {
  k: 'king',
  q: 'queen',
  r: 'rook',
  b: 'bishop',
  n: 'knight',
  p: 'pawn',
};

const BOARD_PIECE_VALUES: Record<string, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
};

function fenMaterialBalance(fen: string): number {
  const placement = fen.split(' ')[0] ?? '';
  let balance = 0;
  for (const ch of placement) {
    const lower = ch.toLowerCase();
    const val = BOARD_PIECE_VALUES[lower];
    if (!val) continue;
    balance += ch === lower ? -val : val;
  }
  return balance;
}

export interface PlayerInfo {
  name: string;
  sub?: string;
  /** Avatar tint: the piece colour, or 'you' for the local player. */
  tint?: 'w' | 'b' | 'you';
}

export interface GameViewProps {
  session: SessionApi;
  orientation: Color;
  onFlip: () => void;
  white: PlayerInfo;
  black: PlayerInfo;
  /** The side the local player controls, or null for a shared board. */
  youAre: Color | null;
  panel: ReactNode;
  actions?: ReactNode;
  showEval?: boolean;
  showClocks?: boolean;
  allowHint?: boolean;
  hintArrow?: ShapeHint | null;
  banner?: ReactNode;
  onExit?: () => void;
  exitLabel?: string;
  /** Blocks board input and byoyomi save actions while paused or flipping. */
  locked?: boolean;
}

type ExtendedSession = SessionApi & {
  displayFen?: string;
  displayInCheck?: Color | boolean | null;
  live?: boolean;
};

export function GameView(props: GameViewProps): React.JSX.Element {
  const { session, orientation, onFlip, white, black, youAre, panel, actions } = props;
  const { fen, turn, dests, lastMove, inCheck, result, play, evalCp, candidates } = session;
  const extSession = session as ExtendedSession;
  const displayFen = extSession.displayFen ?? fen;
  const isLive = extSession.live ?? !session.viewing;
  const rawDisplayInCheck = extSession.displayInCheck;
  const displayInCheck: Color | null =
    rawDisplayInCheck === undefined
      ? inCheck
      : typeof rawDisplayInCheck === 'boolean'
        ? rawDisplayInCheck
          ? ((displayFen.split(' ')[1] as Color | undefined) ?? turn)
          : null
        : rawDisplayInCheck;

  const showEval = props.showEval ?? false;
  const showClocks = props.showClocks ?? true;
  const allowHint = props.allowHint ?? true;
  const locked = props.locked ?? false;
  const theme = useSettings((s) => s.theme);
  const pieceSet = useSettings((s) => s.pieceSet);
  const notationLang = useSettings((s) => s.notationLang);
  const hintLevel = useSettings((s) => s.ai.hintLevel);
  const highlightLastMove = useSettings((s) => s.highlightLastMove);
  const coachExplanation = useSettings((s) => s.coachExplanation);
  const showThreats = useSettings((s) => s.showThreats);
  const highlightHanging = useSettings((s) => s.highlightHanging);

  const [manualHintOpen, setManualHintOpen] = useState(false);
  const [hintLoading, setHintLoading] = useState(false);
  const analysedFenRef = useRef<string | null>(null);

  const interactive = !result.over && isLive && !locked && (youAre === null || turn === youAre);
  const visibleMoves = useMemo(
    () => session.moves.slice(0, session.cursor),
    [session.moves, session.cursor],
  );
  const summary = useMemo(() => materialSummary(visibleMoves), [visibleMoves]);
  const boardBalance = useMemo(() => fenMaterialBalance(displayFen), [displayFen]);
  const whiteAdv = boardBalance > 0 ? boardBalance : 0;
  const blackAdv = boardBalance < 0 ? -boardBalance : 0;

  // Keyboard shortcuts for move navigation and board flip
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('[role="dialog"], .promo-overlay')) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        const ce = target.getAttribute?.('contenteditable');
        if (target.isContentEditable || ce === '' || ce === 'true') return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        session.setCursor(Math.max(0, session.cursor - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        session.setCursor(Math.min(session.moves.length, session.cursor + 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        session.setCursor(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        session.setCursor(session.moves.length);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        onFlip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session.cursor, session.moves.length, session.setCursor, onFlip]);

  // Sound effects on move count increase or game end
  const prevMoveCountRef = useRef(session.moves.length);
  const prevOverRef = useRef(result.over);
  useEffect(() => {
    const prevCount = prevMoveCountRef.current;
    const prevOver = prevOverRef.current;
    const currCount = session.moves.length;
    prevMoveCountRef.current = currCount;
    prevOverRef.current = result.over;

    if (result.over && !prevOver) {
      playSound('end');
      return;
    }
    if (currCount > prevCount) {
      const last = session.moves[currCount - 1];
      if (!last) return;
      if (last.san.includes('+') || last.san.includes('#')) {
        playSound('check');
      } else if (last.castle) {
        playSound('castle');
      } else if (last.captured) {
        playSound('capture');
      } else {
        playSound('move');
      }
    }
  }, [session.moves, result.over]);

  const requestHint = useCallback(() => {
    if (!allowHint || result.over || !isLive || session.engineThinking) return;
    if (candidates.length > 0 || analysedFenRef.current === fen) return;
    analysedFenRef.current = fen;
    setHintLoading(true);
    void session
      .analyse()
      .catch(() => {
        if (analysedFenRef.current === fen) analysedFenRef.current = null;
      })
      .finally(() => setHintLoading(false));
  }, [allowHint, result.over, isLive, session, candidates.length, fen]);

  useEffect(() => {
    analysedFenRef.current = null;
  }, [fen]);

  useEffect(() => {
    if (!allowHint || result.over || !isLive) return;
    if (hintLevel >= 2 && candidates.length === 0 && !session.engineThinking && interactive) {
      requestHint();
    }
  }, [
    allowHint,
    hintLevel,
    candidates.length,
    result.over,
    isLive,
    session.engineThinking,
    interactive,
    requestHint,
  ]);

  // AI coach advice for the best move
  const coachAdvice: MoveAdvice | null = useMemo(() => {
    if (!allowHint || !candidates || candidates.length === 0) return null;
    return explainMove(fen, candidates[0].uci);
  }, [allowHint, fen, candidates]);

  // Opponent threat detection
  const threat: OpponentThreat | null = useMemo(() => {
    if (!showThreats || result.over || !isLive) return null;
    return explainOpponentThreat(
      fen,
      lastMove ? { from: lastMove[0], to: lastMove[1] } : undefined,
    );
  }, [fen, lastMove, showThreats, result.over, isLive]);

  // Hanging friendly pieces
  const hangingSquares = useMemo(() => {
    if (!highlightHanging || result.over || !isLive) return [];
    const mySide = youAre ?? turn ?? 'w';
    return detectHangingPieces(fen, mySide);
  }, [fen, highlightHanging, youAre, turn, result.over, isLive]);

  const shouldShowHint = allowHint && isLive && (hintLevel >= 2 || manualHintOpen);

  const hintArrow: ShapeHint | null = useMemo(() => {
    if (props.hintArrow) return props.hintArrow;
    if (!shouldShowHint || candidates.length === 0) return null;
    const c = candidates[0];
    return c
      ? { from: toKey(c.uci.slice(0, 2)), to: toKey(c.uci.slice(2, 4)), kind: 'arrow' }
      : null;
  }, [props.hintArrow, shouldShowHint, candidates]);

  // Merge board shapes: arrows, threat highlights, and hanging pieces
  const boardShapes: ShapeHint[] = useMemo(() => {
    const list: ShapeHint[] = [];
    if (hintArrow) list.push(hintArrow);
    for (const sq of hangingSquares) {
      list.push({ from: toKey(sq), kind: 'square', brush: 'red' });
    }
    if (threat?.threatSquare) {
      list.push({ from: toKey(threat.threatSquare), kind: 'square', brush: 'yellow' });
    }
    return list;
  }, [hintArrow, hangingSquares, threat]);

  return (
    <div className="game-shell">
      <div className="game-shell__players">
        {orientation === 'w' ? (
          <>
            <PlayerCard
              info={black}
              side="b"
              active={turn === 'b' && !result.over}
              you={youAre === 'b'}
              clock={showClocks ? session.readClock('b') : null}
              summary={summary.black}
              advantage={blackAdv}
              theme={theme}
              pieceSet={pieceSet}
              locked={locked}
              onSave={session.saveByoyomi}
            />
            <PlayerCard
              info={white}
              side="w"
              active={turn === 'w' && !result.over}
              you={youAre === 'w'}
              clock={showClocks ? session.readClock('w') : null}
              summary={summary.white}
              advantage={whiteAdv}
              theme={theme}
              pieceSet={pieceSet}
              locked={locked}
              onSave={session.saveByoyomi}
            />
          </>
        ) : (
          <>
            <PlayerCard
              info={white}
              side="w"
              active={turn === 'w' && !result.over}
              you={youAre === 'w'}
              clock={showClocks ? session.readClock('w') : null}
              summary={summary.white}
              advantage={whiteAdv}
              theme={theme}
              pieceSet={pieceSet}
              locked={locked}
              onSave={session.saveByoyomi}
            />
            <PlayerCard
              info={black}
              side="b"
              active={turn === 'b' && !result.over}
              you={youAre === 'b'}
              clock={showClocks ? session.readClock('b') : null}
              summary={summary.black}
              advantage={blackAdv}
              theme={theme}
              pieceSet={pieceSet}
              locked={locked}
              onSave={session.saveByoyomi}
            />
          </>
        )}
      </div>

      <div className="game-shell__board">
        <div className="board-col">
          {showEval ? <EvalBar evalCp={evalCp} /> : null}
          <Board
            fen={displayFen}
            turn={interactive ? turn : null}
            orientation={orientation}
            dests={dests}
            lastMove={highlightLastMove && lastMove ? lastMove : undefined}
            check={displayInCheck}
            shapes={boardShapes}
            viewOnly={!interactive}
            onMove={(from, to, promo) => play(from, to, promo)}
          />
        </div>
      </div>

      <div className="game-shell__side">
        {props.banner}

        {!isLive ? (
          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={() => session.setCursor(session.moves.length)}
          >
            最新局面に戻る
          </button>
        ) : null}

        {threat ? (
          <div className={`card card--pad threat-card threat-card--${threat.type}`}>
            <div className="threat-card__head">
              <Icon path={ICONS.bolt} size={16} />
              <strong>{threat.title}</strong>
            </div>
            <p style={{ margin: '4px 0 0', fontSize: '0.85rem' }}>{threat.message}</p>
          </div>
        ) : null}

        {coachExplanation && shouldShowHint && coachAdvice ? (
          <div className="card card--pad coach-card">
            <div className="coach-card__head">
              <span className="badge badge--brass">AIコーチのアドバイス</span>
              <span className="coach-card__san num">{formatSan(coachAdvice.san, notationLang)}</span>
            </div>
            <h4 style={{ margin: '6px 0 2px', fontSize: '0.95rem' }}>{coachAdvice.title}</h4>
            <p style={{ margin: 0, fontSize: '0.85rem' }}>{coachAdvice.reason}</p>
          </div>
        ) : null}

        {panel}
        {evalCp !== null ? (
          <div className="eval-line">
            <span className="num">{signed(evalCp)}</span>　{evalLabelJa(evalCp)}
          </div>
        ) : null}
        {actions}
        <div className="board-tools board-tools--sub">
          {allowHint ? (
            <button
              type="button"
              className={`btn btn--sm${manualHintOpen ? ' btn--primary' : ' btn--ghost'}`}
              onClick={() => {
                const next = !manualHintOpen;
                setManualHintOpen(next);
                if (next && candidates.length === 0) {
                  requestHint();
                }
              }}
              disabled={hintLoading || !isLive || result.over}
              title="次の一手と狙いの解説を表示します"
            >
              <Icon path={ICONS.info} size={15} />
              {hintLoading ? '解析中...' : manualHintOpen ? 'ヒントを閉じる' : 'AIヒント'}
            </button>
          ) : null}
          <button type="button" className="btn btn--sm btn--ghost" onClick={onFlip}>
            <Icon path={ICONS.flip} size={15} />
            反転
          </button>
          <CopyFenButton fen={displayFen} />
          {props.onExit ? (
            <button type="button" className="btn btn--sm btn--ghost" onClick={props.onExit}>
              {props.exitLabel ?? 'やめる'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function signed(cp: number): string {
  const pawns = cp / 100;
  return `${pawns > 0 ? '+' : pawns < 0 ? '−' : ''}${Math.abs(pawns).toFixed(1)}`;
}

function PlayerCard({
  info,
  side,
  active,
  you,
  clock,
  summary,
  advantage,
  theme,
  pieceSet,
  locked,
  onSave,
}: {
  info: PlayerInfo;
  side: Color;
  active: boolean;
  you: boolean;
  clock: { remaining: number; periodsLeft: number; canSave: boolean; flagged: boolean } | null;
  summary: { role: PieceSymbol; count: number }[];
  advantage: number;
  theme: string;
  pieceSet: PieceSetId;
  locked: boolean;
  onSave: () => void;
}): React.JSX.Element {
  const low = clock !== null && Number.isFinite(clock.remaining) && clock.remaining < 30_000;
  const initial = [...info.name][0] ?? '?';
  const capturedColor = side === 'w' ? 'black' : 'white';

  return (
    <div className={`player-card${active ? ' player-card--active' : ''}`}>
      <span className={`avatar avatar--${info.tint ?? side}`} aria-hidden="true">
        {initial}
      </span>
      <span className="player-card__body">
        <span className="player-card__name">
          {info.name}
          {you ? (
            <span className="badge badge--brass" style={{ marginLeft: 6 }}>
              あなた
            </span>
          ) : null}
        </span>
        {info.sub ? <span className="player-card__sub">{info.sub}</span> : null}
        {summary.length > 0 || advantage > 0 ? (
          <span className="player-card__captured" aria-label="獲得駒">
            {summary.map((s) => (
              <span
                key={s.role}
                className="captured-piece"
                title={`${PIECE_JA[s.role]} ${s.count}`}
              >
                <img
                  className="captured-piece__icon"
                  src={pieceDataUri(SYMBOL_TO_ROLE[s.role], capturedColor, theme, pieceSet)}
                  alt={PIECE_JA[s.role]}
                  width={17}
                  height={17}
                />
                <span className="captured-piece__count">×{s.count}</span>
              </span>
            ))}
            {advantage > 0 ? <span className="captured-adv num">+{advantage}</span> : null}
          </span>
        ) : null}
      </span>
      {clock ? (
        <span className={`clock${active ? ' clock--active' : ''}${low ? ' clock--low' : ''}`}>
          <span className="clock__time">{formatClock(clock.remaining)}</span>
          {clock.canSave ? (
            <button type="button" className="clock__save" onClick={onSave} disabled={locked}>
              残す
            </button>
          ) : clock.periodsLeft > 0 ? (
            <span className="clock__meta">残り{clock.periodsLeft}期</span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

function EvalBar({ evalCp }: { evalCp: number | null }): React.JSX.Element {
  const ratio = evalCp === null ? 0.5 : evalToRatio(evalCp);
  return (
    <div
      className="evalbar"
      role="img"
      aria-label={evalCp === null ? '評価' : evalLabelJa(evalCp)}
    >
      <div className="evalbar__white" style={{ height: `${ratio * 100}%` }} />
      <div className="evalbar__mid" />
    </div>
  );
}

function CopyFenButton({ fen }: { fen: string }): React.JSX.Element {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn--sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(fen);
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        } catch {
          /* clipboard blocked by the browser */
        }
      }}
    >
      <Icon path={done ? ICONS.check : ICONS.copy} size={15} />
      {done ? 'コピーしました' : 'FENをコピー'}
    </button>
  );
}
