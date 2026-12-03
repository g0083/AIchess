/**
 * Achievements.
 *
 * Ids are stable and ASCII; display text is Japanese. Checked against the
 * progress store by src/store/progress.ts.
 */

export interface Achievement {
  id: string;
  name: string;
  description: string;
  /** What the player should do next. */
  hint: string;
  tier: 1 | 2 | 3;
}

export const ACHIEVEMENTS: Achievement[] = [
  {
    id: 'first-win',
    name: '初勝利',
    description: 'AI対戦に初めて勝ちました。',
    hint: 'まず1局、勝ってみましょう。',
    tier: 1,
  },
  {
    id: 'ten-games',
    name: '10局',
    description: '合計で10局対戦しました。',
    hint: '対局を積んでみましょう。',
    tier: 1,
  },
  {
    id: 'first-puzzle',
    name: '最初の一問',
    description: '初めて戦術パズルを解きました。',
    hint: '学習モードのパズルを解いてみましょう。',
    tier: 1,
  },
  {
    id: 'first-lesson',
    name: '初レッスン',
    description: '初めて学習モードのレッスンを完了しました。',
    hint: '学習モードで最初のレッスンを完了しましょう。',
    tier: 1,
  },
  {
    id: 'class-clear',
    name: '級位昇格',
    description: 'クラスの全レッスンを完了し、次の級位へ昇格しました。',
    hint: 'いずれかのクラスのレッスンをすべて完了しましょう。',
    tier: 2,
  },
  {
    id: 'streak-3',
    name: '3日連続学習',
    description: '3日連続で学習を継続しました。',
    hint: '3日連続でレッスンやパズルに取り組みましょう。',
    tier: 2,
  },
  {
    id: 'puzzles-20',
    name: 'パズル20問達成',
    description: '戦術パズルに累計20問正解しました。',
    hint: '戦術パズルを累計20問解いてみましょう。',
    tier: 2,
  },
  {
    id: 'opening-master',
    name: '定石マスター',
    description: '定石トレーナーの実践ドリルを正答率80%以上で完走しました。',
    hint: '定石トレーナーの実践ドリルで正答率80%以上を目指しましょう。',
    tier: 3,
  },
];