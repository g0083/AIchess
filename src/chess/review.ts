/**
 * Post-game review.
 *
 * Re-runs the engine on every position that was played and compares the move
 * that was actually chosen against the best move available at that time.
 * The loss in centipawns becomes a grade the player can act on.
 */
import { Chess } from 'chess.js';
import { Engine, latestByPv } from '../ai/stockfish';
import { buildCandidates } from '../ai/opponent';
import type { GradedMove, MoveGrade } from './session';
import type { AiConfig } from '../ai/profile';

/** Loss thresholds in centipawns, from the mover's point of view. */
const THRESHOLDS: { max: number; grade: MoveGrade }[] = [
  { max: 10, grade: 'best' },
  { max: 40, grade: 'good' },
  { max: 90, grade: 'inaccuracy' },
  { max: 250, grade: 'mistake' },
  { max: Infinity, grade: 'blunder' },
];

export function gradeFor(lossCp: number): MoveGrade {
  for (const t of THRESHOLDS) if (lossCp <= t.max) return t.grade;
  return 'blunder';
}

export interface ReviewResult {
  moves: GradedMove[];
  /** True while the engine is still working. */
  pending: boolean;
}

/**
 * Grades every move of a finished game.
 * Only the human's moves are graded; the engine is not judged against itself.
 */
export async function gradeGame(
  moves: GradedMove[],
  ai: AiConfig,
  humanColor?: 'w' | 'b',
  signal?: AbortSignal,
): Promise<ReviewResult> {
  if (moves.length === 0 || signal?.aborted) return { moves, pending: false };

  const engine = new Engine();
  const onAbort = () => engine.quit();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    try {
      await engine.init(ai.engine);
    } catch {
      // Review is a nicety: if the engine will not start, skip it silently.
      return { moves, pending: false };
    }
    if (signal?.aborted) return { moves, pending: false };

    const out: GradedMove[] = [];
    const chess = new Chess();

    for (const m of moves) {
      if (signal?.aborted) return { moves, pending: false };

      const isHuman = humanColor ? m.color === humanColor : true;
      if (!isHuman) {
        chess.move(m.san);
        out.push({ ...m });
        continue;
      }

      const beforeFen = chess.fen();
      const legal = chess
        .moves({ verbose: true })
        .map((x) => x.from + x.to + (x.promotion ?? ''));

      let bestUci = '';
      let bestSan = '';
      let bestEvalCp: number | undefined;
      let lossCp = 0;
      let evalAfterCp: number | undefined;
      let graded = false;

      try {
        const { infos } = await engine.go({
          fen: beforeFen,
          multiPv: 1,
          budgetType: 'depth',
          budgetValue: 10,
          sideToMove: m.color,
        });
        if (signal?.aborted) return { moves, pending: false };
        const cands = buildCandidates(infos, beforeFen, m.color, new Set(legal));
        if (cands.length > 0) {
          bestUci = cands[0].uci;
          bestSan = cands[0].san;
          bestEvalCp = cands[0].evalCp;
        }
      } catch {
        /* engine hiccup: leave the move ungraded */
      }

      chess.move(m.san);

      if (bestEvalCp !== undefined && !signal?.aborted) {
        const playedUci = m.from + m.to + (m.promotion ?? '');
        const sign = m.color === 'w' ? 1 : -1;
        if (playedUci === bestUci) {
          lossCp = 0;
          evalAfterCp = bestEvalCp;
          graded = true;
        } else if (chess.isCheckmate()) {
          lossCp = 0;
          evalAfterCp = m.color === 'w' ? 100_000 : -100_000;
          graded = true;
        } else if (chess.isDraw()) {
          evalAfterCp = 0;
          lossCp = Math.max(0, (bestEvalCp - evalAfterCp) * sign);
          graded = true;
        } else {
          try {
            const { infos: afterInfos } = await engine.go({
              fen: chess.fen(),
              multiPv: 1,
              budgetType: 'depth',
              budgetValue: 10,
              sideToMove: chess.turn(),
            });
            if (signal?.aborted) return { moves, pending: false };
            const afterBest = latestByPv(afterInfos)[0];
            if (afterBest) {
              evalAfterCp = afterBest.evalCp;
              lossCp = Math.max(0, (bestEvalCp - evalAfterCp) * sign);
              graded = true;
            }
          } catch {
            /* engine hiccup */
          }
        }
      }

      out.push(
        graded
          ? {
              ...m,
              grade: gradeFor(lossCp),
              lossCp,
              bestUci,
              bestSan,
              evalAfterCp,
            }
          : { ...m },
      );
    }

    return { moves: out, pending: false };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    engine.quit();
  }
}

/** A one-line Japanese summary of the weakest moments. */
export function summariseReview(moves: GradedMove[]): string {
  const blunders = moves.filter((m) => m.grade === 'blunder');
  const mistakes = moves.filter((m) => m.grade === 'mistake');
  if (blunders.length === 0 && mistakes.length === 0) {
    return '大きなミスはありませんでした。';
  }
  const parts: string[] = [];
  if (blunders.length > 0) parts.push(`大悪手（ブランダー）${blunders.length}回`);
  if (mistakes.length > 0) parts.push(`悪手（ミス）${mistakes.length}回`);
  return `${parts.join('、')}がありました。`;
}
