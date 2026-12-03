/**
 * The AI game screen: board, clock, move list, opening badge, and a post-game review.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { GameView } from '../../components/GameView';
import { MoveList } from '../../components/MoveList';
import { Dialog } from '../../components/ui';
import { useSession, type MoveGrade } from '../../chess/session';
import { clockById } from '../../chess/clock';
import { useSettings, playerName } from '../../store/settings';
import { getLevel, levelName, type LevelId } from '../../ai/profile';
import { gradeGame, summariseReview, type ReviewResult } from '../../chess/review';
import { useProgress } from '../../store/progress';
import { useArchive, buildPgn } from '../../store/archive';
import * as OpeningsModule from '../../content/openings';
import type { Color } from '../../chess/rules';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const HIGH_LEVELS: ReadonlySet<LevelId> = new Set(['advanced', 'master', 'maximum']);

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

function triggerAchievement(id: string): void {
  const state = useProgress.getState() as {
    unlockAchievement?: (achievementId: string) => void;
    grantAchievement?: (achievementId: string) => boolean;
  };
  if (typeof state.unlockAchievement === 'function') {
    state.unlockAchievement(id);
  } else {
    state.grantAchievement?.(id);
  }
}

export function AiGamePage(): React.JSX.Element {
  const nav = useNavigate();
  const location = useLocation();
  const ai = useSettings((s) => s.ai);
  const clockPresetId = useSettings((s) => s.clockPresetId);
  const confirmResign = useSettings((s) => s.confirmResign);
  const name = useSettings((s) => s.displayName);
  const addGame = useProgress((s) => s.addGame);
  const saveGame = useArchive((s) => s.save);

  const startFen = useMemo(() => {
    const raw = (location.state as { startFen?: unknown } | null)?.startFen;
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
  }, [location.state]);

  const isCustomStart = Boolean(startFen && startFen !== START_FEN);

  // Resolve the side once: the engine must not flip sides mid-game.
  const mySide: Color = useMemo<Color>(() => {
    if (ai.side === 'random') return Math.random() < 0.5 ? 'w' : 'b';
    return ai.side === 'white' ? 'w' : 'b';
  }, [ai.side]);

  const clockCfg = useMemo(() => clockById(clockPresetId), [clockPresetId]);
  const [resultDialogOpen, setResultDialogOpen] = useState(false);
  const [confirmResignOpen, setConfirmResignOpen] = useState(false);
  const [review, setReview] = useState<ReviewResult | null>(null);
  const [orientation, setOrientation] = useState<Color>(mySide);

  const spec = getLevel(ai.level);
  const levelLabel = levelName(ai.level);

  const session = useSession({
    initialFen: startFen,
    clock: clockCfg,
    humanColor: mySide,
    ai,
    onGameEnd: () => {
      setResultDialogOpen(true);
    },
  });

  const opening = useMemo(() => {
    if (isCustomStart) return null;
    return detectOpeningSafe(session.moves.map((m) => m.san));
  }, [isCustomStart, session.moves]);

  // Start the clock for the active side as soon as the board exists.
  useEffect(() => {
    if (!session.result.over) {
      session.clock?.start(session.turn);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.clock]);

  // Run the review and archive the game once the game ends; closing the dialog does not abort review.
  useEffect(() => {
    if (!session.result.over) return;
    setResultDialogOpen(true);
    const winner: Color | 'draw' = session.result.winner ?? 'draw';
    addGame();
    const won = winner === mySide;
    if (won) {
      useProgress.getState().grantAchievement('first-win');
      if (!isCustomStart && HIGH_LEVELS.has(ai.level)) {
        triggerAchievement('beat-advanced');
      }
    }
    if (!isCustomStart) {
      useProgress.setState((s) => ({
        aiRating: Math.max(
          600,
          Math.round(s.aiRating + (won ? 12 : winner === 'draw' ? 2 : -10)),
        ),
      }));
    }
    const result = winner === 'draw' ? '1/2-1/2' : winner === 'w' ? '1-0' : '0-1';
    saveGame({
      mode: 'ai',
      date: new Date().toISOString(),
      white: mySide === 'w' ? playerName(name) : `AI ${levelLabel}`,
      black: mySide === 'b' ? playerName(name) : `AI ${levelLabel}`,
      result,
      won,
      pgn: buildPgn({
        event: 'AI対戦',
        white: mySide === 'w' ? playerName(name) : `AI ${levelLabel}`,
        black: mySide === 'b' ? playerName(name) : `AI ${levelLabel}`,
        result,
        moves: session.moves.map((m) => m.san),
        timeControl: clockPresetId,
        fen: isCustomStart ? startFen : undefined,
      }),
      moves: session.moves.map((m) => m.san),
    });
    const controller = new AbortController();
    if (ai.blunderDetection && !isCustomStart) {
      setReview({ moves: [], pending: true });
      void gradeGame(session.moves, ai, mySide, controller.signal, startFen).then((r) => {
        if (controller.signal.aborted) return;
        setReview(r);
        if (r.failed) return;
        const humanMoves = r.moves.filter((m) => m.color === mySide);
        const allGraded = humanMoves.every((m) => m.grade !== undefined);
        const humanBlunders = humanMoves.filter((m) => m.grade === 'blunder');
        if (won && !isCustomStart && humanMoves.length > 0 && allGraded && humanBlunders.length === 0) {
          triggerAchievement('no-blunder');
        }
      });
    } else {
      setReview({ moves: session.moves, pending: false });
    }
    return () => controller.abort();
    // Only once per finished game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.result.over]);

  const bad = useMemo(
    () => (review?.moves ?? []).filter((m) => m.grade === 'blunder' || m.grade === 'mistake'),
    [review],
  );

  const handleResignClick = () => {
    if (confirmResign) {
      setConfirmResignOpen(true);
    } else {
      session.resign(mySide);
    }
  };

  const bannerNode =
    opening || isCustomStart ? (
      <div className="board-tools board-tools--wrap">
        {opening ? (
          <span className="badge badge--brass">
            定石: {opening.eco ? `${opening.eco} ` : ''}
            {opening.name}
            {opening.lineName ? `（${opening.lineName}）` : ''}
          </span>
        ) : null}
        {isCustomStart ? <span className="badge badge--ink">カスタム開始局面</span> : null}
      </div>
    ) : undefined;

  return (
    <>
      <GameView
        session={session}
        orientation={orientation}
        onFlip={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
        youAre={mySide}
        showEval={ai.hintLevel > 0}
        banner={bannerNode}
        white={{
          name: mySide === 'w' ? playerName(name) : `AI ${levelLabel}`,
          sub: mySide === 'w' ? 'あなた' : `約${spec.elo}`,
          tint: mySide === 'w' ? 'you' : 'b',
        }}
        black={{
          name: mySide === 'b' ? playerName(name) : `AI ${levelLabel}`,
          sub: mySide === 'b' ? 'あなた' : `約${spec.elo}`,
          tint: mySide === 'b' ? 'you' : 'b',
        }}
        panel={
          <div className="card card--pad">
            <h3 className="card__title">指し手</h3>
            <MoveList moves={session.moves} cursor={session.cursor} onSelect={session.setCursor} />
          </div>
        }
        actions={
          <div className="board-tools board-tools--wrap">
            <button
              className="btn btn--sm"
              onClick={() => session.takeback()}
              disabled={session.ply === 0 || session.result.over}
            >
              1手戻す
            </button>
            <button
              className="btn btn--sm"
              onClick={() => session.offerDraw()}
              disabled={session.result.over}
            >
              引き分け
            </button>
            <button
              className="btn btn--sm"
              onClick={handleResignClick}
              disabled={session.result.over}
            >
              投了
            </button>
          </div>
        }
        onExit={() => nav('/play/ai')}
        exitLabel="設定に戻る"
      />

      <Dialog
        open={confirmResignOpen}
        title="投了の確認"
        onClose={() => setConfirmResignOpen(false)}
        footer={
          <>
            <button className="btn" onClick={() => setConfirmResignOpen(false)}>
              キャンセル
            </button>
            <button
              className="btn btn--primary"
              onClick={() => {
                setConfirmResignOpen(false);
                session.resign(mySide);
              }}
            >
              投了する
            </button>
          </>
        }
      >
        <p>この対局を投了しますか？</p>
      </Dialog>

      <Dialog
        open={resultDialogOpen && session.result.over}
        title="対局終了"
        onClose={() => setResultDialogOpen(false)}
        footer={
          <>
            <button className="btn" onClick={() => nav('/play/ai')}>
              設定に戻る
            </button>
            <button className="btn" onClick={() => nav('/meta', { state: { tab: 'archive' } })}>
              棋譜を見る
            </button>
            <button
              className="btn btn--primary"
              onClick={() => {
                session.reset();
                setResultDialogOpen(false);
                setReview(null);
              }}
            >
              もう一度
            </button>
          </>
        }
      >
        <div className="result-body">
          <p className="result-title">
            {session.result.winner === mySide
              ? 'あなたの勝ちです'
              : !session.result.winner
                ? '引き分け'
                : '敗北しました'}
          </p>
          <p className="dim">{session.result.reason}</p>
          {review?.pending ? (
            <p className="dim">指手を評価しています…</p>
          ) : review?.failed ? (
            <p className="dim">指手の評価を完了できませんでした。</p>
          ) : review ? (
            bad.length > 0 ? (
              <div className="review-box">
                <h4 className="card__title">見つかった悪手・疑問手</h4>
                <ul className="list">
                  {bad.map((m) => (
                    <li key={m.ply} className="review-item">
                      <span className="num">{Math.ceil(m.ply / 2)}.</span>
                      <span className="num">{m.san}</span>
                      <span
                        className={`badge ${m.grade === 'blunder' ? 'badge--danger' : 'badge--brass'}`}
                      >
                        {GRADE_LABEL[m.grade!]}
                      </span>
                      {m.bestSan ? <span className="dim num">最善手は {m.bestSan}</span> : null}
                    </li>
                  ))}
                </ul>
                <p className="dim" style={{ marginTop: 'var(--sp-2)' }}>
                  {summariseReview(review.moves)}
                </p>
              </div>
            ) : (
              <p className="ok-text">大きなミスはありませんでした。</p>
            )
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
