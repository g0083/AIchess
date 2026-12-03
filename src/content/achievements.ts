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
  {
    id: 'multi-puzzle',
    name: '読みの第一歩',
    description: '複数手パズルに初めて正解しました。',
    hint: '2手以上先を読む複数手パズルを1問解いてみましょう。',
    tier: 2,
  },
  {
    id: 'puzzles-50',
    name: '戦術の達人',
    description: '戦術パズルに累計50問正解しました。',
    hint: '戦術パズルを累計50問解いて実戦力を磨きましょう。',
    tier: 3,
  },
  {
    id: 'streak-7',
    name: '7日連続学習',
    description: '7日連続で学習を継続しました。',
    hint: '1週間毎日欠かさずレッスンやパズルに取り組みましょう。',
    tier: 3,
  },
  {
    id: 'beat-advanced',
    name: '強敵撃破',
    description: '上級以上のAIに勝利しました。',
    hint: '上級レベル以上のAIに挑戦して勝利を収めましょう。',
    tier: 3,
  },
  {
    id: 'no-blunder',
    name: '堅実な一局',
    description: '大悪手（ブランダー）ゼロで対局に勝利しました。',
    hint: '大悪手を出さずに丁寧な指し回しで勝利しましょう。',
    tier: 2,
  },
  {
    id: 'all-lessons',
    name: '全課程修了',
    description: '収録されているすべてのレッスンを完了しました。',
    hint: '第0級から第8級までの全レッスンを完了しましょう。',
    tier: 3,
  },
  {
    id: 'opening-3',
    name: '定石レパートリー',
    description: '定石トレーナーで3種類の定石を習得しました。',
    hint: '3種類の定石ドリルをクリアして序盤の幅を広げましょう。',
    tier: 2,
  },
  {
    id: 'p2p-win',
    name: '対人初勝利',
    description: 'オンライン対戦で初めて勝利しました。',
    hint: 'オンライン対戦で1勝を挙げてみましょう。',
    tier: 2,
  },
];