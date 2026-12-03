/**
 * Puzzle trainer: one position at a time, three-tier hints, and an SRS review
 * schedule so solved puzzles come back before they are forgotten.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Board } from '../../components/Board';
import { Icon, ICONS } from '../../components/ui';
import { THEME_LABELS, type Puzzle } from '../../content/puzzles';
import { useProgress } from '../../store/progress';
import type { Color } from '../../chess/rules';
import { explainPuzzleBlunder } from '../../chess/coach';

type Verdict = 'idle' | 'correct' | 'wrong';

function sideToMove(fen?: string): Color {
  if (!fen) return 'w';
  try {
    return new Chess(fen).turn();
  } catch {
    return 'w';
  }
}

export function PuzzBoard({
  puzzles,
  daily = false,
}: {
  puzzles: Puzzle[];
  daily?: boolean;
}): React.JSX.Element {
  const [index, setIndex] = useState(0);
  const [verdict, setVerdict] = useState<Verdict>('idle');
  const [wrongReason, setWrongReason] = useState<string>('');
  const [hintLevel, setHintLevel] = useState(0);
  const [orientation, setOrientation] = useState<Color>(() => sideToMove(puzzles[0]?.fen));
  const [solved, setSolved] = useState<Record<string, boolean>>({});
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [plyIndex, setPlyIndex] = useState(0);
  const [replaying, setReplaying] = useState(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  const recordPuzzle = useProgress((s) => s.recordPuzzle);
  const rateCard = useProgress((s) => s.rateCard);

  const puzzle = puzzles[Math.min(index, puzzles.length - 1)];

  const baseFen = useMemo(() => {
    if (!puzzle) return '';
    let c = new Chess();
    try {
      c = new Chess(puzzle.fen);
    } catch {
      return puzzle.fen;
    }
    return c.fen();
  }, [puzzle]);

  const [currentFen, setCurrentFen] = useState(baseFen);
  const [lastMove, setLastMove] = useState<[string, string] | undefined>();

  const turn = useMemo(() => {
    try {
      return new Chess(currentFen).turn();
    } catch {
      return 'w';
    }
  }, [currentFen]);

  const boardLocked = verdict === 'correct' || verdict === 'wrong' || replaying;

  const dests = useMemo(() => {
    if (boardLocked) return {};
    try {
      const c = new Chess(currentFen);
      const out: Record<string, string[]> = {};
      for (const m of c.moves({ verbose: true })) (out[m.from] ??= []).push(m.to);
      return out;
    } catch {
      return {};
    }
  }, [currentFen, boardLocked]);

  if (!puzzle) {
    return <div className="empty">問題がありません。</div>;
  }

  const next = () => {
    clearTimer();
    const nextIdx = (index + 1) % puzzles.length;
    const nextPuzzle = puzzles[nextIdx];
    setIndex(nextIdx);
    setVerdict('idle');
    setWrongReason('');
    setHintLevel(0);
    setPlyIndex(0);
    setReplaying(false);
    setStartedAt(Date.now());
    setLastMove(undefined);
    setOrientation(sideToMove(nextPuzzle.fen));
    try {
      setCurrentFen(new Chess(nextPuzzle.fen).fen());
    } catch {
      setCurrentFen(nextPuzzle.fen);
    }
  };

  const again = () => {
    clearTimer();
    setCurrentFen(baseFen);
    setVerdict('idle');
    setWrongReason('');
    setHintLevel(0);
    setPlyIndex(0);
    setReplaying(false);
    setStartedAt(Date.now());
    setLastMove(undefined);
    setOrientation(sideToMove(puzzle.fen));
  };

  const markSolved = (elapsed: number) => {
    setVerdict('correct');
    setWrongReason('');
    setReplaying(false);
    setSolved((s) => ({ ...s, [puzzle.id]: true }));
    recordPuzzle(puzzle.id, true, elapsed, puzzle.rating, puzzle.solution.length > 1);
    rateCard(puzzle.id, elapsed < 10_000 ? 'easy' : 'good');
  };

  return (
    <div>
      <div className="card card--pad" style={{ marginBottom: 'var(--sp-3)' }}>
        <div className="class-card__head">
          <span className="class-card__title">
            {puzzle.title || '問題'}
          </span>
          <span className="badge badge--brass num">{puzzle.rating}</span>
        </div>
        <div className="board-tools" style={{ marginTop: 'var(--sp-2)' }}>
          {puzzle.themes.map((t) => (
            <span key={t} className="badge">
              {THEME_LABELS[t] ?? t}
            </span>
          ))}
          <span className="dim num">
            {index + 1} / {puzzles.length}
          </span>
        </div>
        {verdict !== 'correct' && (verdict === 'wrong' || Boolean(wrongReason)) ? (
          <div className="coach-card" style={{ marginTop: 'var(--sp-2)', borderColor: 'var(--danger)' }}>
            <div className="coach-card__title" style={{ color: 'var(--danger)' }}>
              不正解です
            </div>
            <p className="coach-card__text" style={{ margin: 0 }}>
              {wrongReason || '別の手を考えてみましょう。'}
            </p>
          </div>
        ) : null}
        {verdict === 'correct' ? (
          <div className="ok-text" style={{ marginTop: 'var(--sp-2)' }}>
            <p><strong>正解です！</strong></p>
            <p>{puzzle.explain}</p>
          </div>
        ) : null}
      </div>

      <div className="board-col" style={{ justifyContent: 'center' }}>
        <Board
          fen={currentFen}
          turn={boardLocked ? null : turn}
          orientation={orientation}
          dests={dests}
          lastMove={lastMove}
          viewOnly={boardLocked}
          onMove={(from, to, promo) => {
            if (boardLocked) return;
            const c = new Chess(currentFen);
            const moveCandidates = c.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
            if (moveCandidates.length === 0) return;
            const legal = (promo ? moveCandidates.find((m) => m.promotion === promo) : undefined) ?? moveCandidates[0];
            const mv = c.move({ from, to, promotion: legal.promotion });
            if (!mv) return;

            const expected = puzzle.solution[plyIndex];
            const isAlt = plyIndex === 0 && (puzzle.altSolutions?.includes(mv.san) ?? false);
            const correct = expected === mv.san || isAlt;
            const elapsed = Date.now() - startedAt;
            setLastMove([from, to]);

            if (correct) {
              clearTimer();
              setCurrentFen(c.fen());
              if (isAlt || plyIndex + 1 >= puzzle.solution.length) {
                markSolved(elapsed);
              } else {
                const replySan = puzzle.solution[plyIndex + 1];
                setVerdict('idle');
                setWrongReason('');
                setReplaying(true);
                timerRef.current = setTimeout(() => {
                  timerRef.current = null;
                  const reply = c.move(replySan);
                  if (reply) {
                    setCurrentFen(c.fen());
                    setLastMove([reply.from, reply.to]);
                  }
                  const nextPly = plyIndex + 2;
                  if (nextPly >= puzzle.solution.length) {
                    markSolved(Date.now() - startedAt);
                  } else {
                    setPlyIndex(nextPly);
                    setReplaying(false);
                  }
                }, 350);
              }
            } else {
              const snapFen = currentFen;
              const reason = explainPuzzleBlunder(currentFen, mv.san, expected);
              setWrongReason(reason || '別の手を考えてみましょう。');
              setCurrentFen(c.fen());
              setVerdict('wrong');
              recordPuzzle(puzzle.id, false, elapsed, puzzle.rating);
              rateCard(puzzle.id, 'again');
              clearTimer();
              timerRef.current = setTimeout(() => {
                timerRef.current = null;
                setCurrentFen(snapFen);
                setLastMove(undefined);
                setVerdict('idle');
              }, 700);
            }
          }}
        />
      </div>

      <div className="board-tools board-tools--wrap">
        <button className="btn btn--sm" onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}>
          <Icon path={ICONS.flip} size={15} />
          反転
        </button>
        {verdict !== 'correct' ? (
          <button
            className="btn btn--sm"
            onClick={() => setHintLevel((h) => Math.min(2, h + 1))}
            disabled={hintLevel >= 2}
          >
            <Icon path={ICONS.info} size={15} />
            ヒント（{hintLevel}/2）
          </button>
        ) : null}
        <button className="btn btn--sm" onClick={again}>
          <Icon path={ICONS.refresh} size={15} />
          もう一度
        </button>
        <button className="btn btn--sm btn--primary" onClick={next}>
          次の問題
        </button>
      </div>

      {hintLevel >= 1 ? (
        <div className="card card--pad" style={{ marginTop: 'var(--sp-3)' }}>
          <p>{puzzle.hint}</p>
          {hintLevel >= 2 ? <p className="dim">{puzzle.detail}</p> : null}
        </div>
      ) : null}

      <div className="dim" style={{ marginTop: 'var(--sp-3)', fontSize: '0.8rem' }}>
        解答した問題 {Object.keys(solved).length} / {puzzles.length}
        {daily ? '　/　今日の課題' : ''}
      </div>
    </div>
  );
}