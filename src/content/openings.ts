/**
 * Opening repertoire.
 *
 * Each opening records a recommended move order, the ideas behind it, the
 * usual beginner mistakes, and counter-openings. The move order drives the
 * opening trainer, which hides a random move and asks the player to recall it.
 *
 * Identifiers are ASCII on purpose: only display text is Japanese.
 */

export type OpeningFamily = 'e4' | 'd4' | 'c4' | 'indian';

export interface OpeningLine {
  /** Line name shown in opening detection and study lists. */
  name?: string;
  /** ECO classification code for this line. */
  eco?: string;
  /** The recommended order, in SAN, starting from move 1. */
  moves: string[];
  /** One short idea per phase. */
  ideas: string[];
  /** The usual mistakes beginners make in this line. */
  mistakes: string[];
  /** Openings that transpose into this one. */
  transposes?: string[];
  /** Suggested replies for the opponent, for counter-tests. */
  counters?: string[];
}

export interface Opening {
  id: string;
  name: string;
  /** English name, for reference only. */
  en: string;
  /** Base ECO classification code. */
  eco?: string;
  family: OpeningFamily;
  /** 1 = easy, 3 = demanding. */
  difficulty: 1 | 2 | 3;
  summary: string;
  lines: OpeningLine[];
}

export interface DetectedOpening {
  id: string;
  name: string;
  lineName?: string;
  eco?: string;
}

export const FAMILY_LABELS: Record<OpeningFamily, string> = {
  e4: '1.e4 系（王道のオープンゲーム）',
  d4: '1.d4 系（重厚なクローズドゲーム）',
  c4: '1.c4 系（柔軟なフランク戦法）',
  indian: 'インド系（近代的ハイパーモダン）',
};

export const OPENINGS: Opening[] = [
  {
    id: 'italian',
    name: 'イタリアン・ゲーム',
    en: 'Italian Game',
    eco: 'C50',
    family: 'e4',
    difficulty: 1,
    summary: 'もっとも古典的で初心者から上級者まで愛される王道のオープニングです。',
    lines: [
      {
        name: '基本形（ジオッコ・ピアノ）',
        eco: 'C50',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'],
        ideas: [
          '中央の e4 にポーンを進めて空間を確保します。',
          '黒も e5 と受けて中央で対抗します。',
          'ナイトを展開して e5 のポーンを攻撃し、黒は Nc6 で守ります。',
          'ビショップを c4 へ出し、黒陣最大の弱点である f7 を直接狙います。',
        ],
        mistakes: [
          '早い段階で h3 などの不要な端歩を突いて手番を浪費すること。',
          'f7 を無理に狙いすぎて駒の連携を失うこと。',
        ],
        transposes: ['ビショップス・オープニング'],
        counters: ['ツー・ナイツ・ディフェンス (3... Nf6)', 'ハンガリアン・ディフェンス (3... Be7)'],
      },
      {
        name: 'ツー・ナイツ・ディフェンス',
        eco: 'C55',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3', 'Bc5'],
        ideas: [
          '黒が 3...Nf6 で e4 に反撃してきた場合、d3 と手堅く支えて駒展開を優先します。',
          '互いにキャスリングを済ませてから c3 と d4 で中央の主導権を争います。',
        ],
        mistakes: [
          '4.Ng5 の仕掛けを準備不足で指し、黒の反撃を受けてしまうこと。',
        ],
        transposes: ['ジオッコ・ピアニッシモ', 'ビショップス・オープニング'],
        counters: ['ナイト・アタック (4. Ng5)', 'マックス・ランゲ・アタック'],
      },
    ],
  },
  {
    id: 'ruy-lopez',
    name: 'ルイ・ロペス（スペイン戦法）',
    en: 'Ruy Lopez',
    eco: 'C60',
    family: 'e4',
    difficulty: 2,
    summary: '500年以上の歴史を持つ、チェス界で最も深く研究された最高峰の定石です。',
    lines: [
      {
        name: 'モーフィー・ディフェンス',
        eco: 'C78',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O'],
        ideas: [
          'Bb5 と進めて e5 を守る c6 のナイトを間接的に牽制します。',
          'a6 で追われても Ba4 と斜線を維持し、素早くキャスリングして中央戦に備えます。',
        ],
        mistakes: [
          'Bxc6 ですぐにナイトを取り、白の強力なビショップを手放してしまうこと。',
        ],
        transposes: ['フォー・ナイツ・スペイン変化'],
        counters: ['クローズド・ルイ・ロペス (5... Be7)', 'オープン・ルイ・ロペス (5... Nxe4)'],
      },
      {
        name: 'ベルリン・ディフェンス',
        eco: 'C65',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O', 'Nxe4'],
        ideas: [
          '黒が 3...Nf6 で即座に e4 を狙う、現代トッププロでも愛用される堅牢な変化です。',
          '白はキャスリングから d4 と中央を開き、e 列のルークで反撃します。',
        ],
        mistakes: [
          'e4 ポーンを守ろうと消極的に d3 と指し、主導権を譲りすぎること。',
        ],
        transposes: ['フォー・ナイツ・ゲーム'],
        counters: ['ベルリン・エンドゲーム (5. d4 Nd6 6. Bxc6)', 'アンチ・ベルリン (4. d3)'],
      },
    ],
  },
  {
    id: 'sicilian',
    name: 'シシリアン・ディフェンス',
    en: 'Sicilian Defence',
    eco: 'B20',
    family: 'e4',
    difficulty: 3,
    summary: '白の 1.e4 に対して最も勝率が高く、激しい攻防が繰り広げられる黒の最強戦法です。',
    lines: [
      {
        name: 'オープン・シシリアン（ナイドルフ導入）',
        eco: 'B90',
        moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'],
        ideas: [
          '白の e4 に対して、非対称な c5 で中央の不均衡を作ります。',
          'd4 と中央をこじ開けに来る白に対して cxd4 で交換し、セミオープンの c 列を確保します。',
          'a6 で b5 を封じ、e5 や b5 の反撃を準備します。',
        ],
        mistakes: [
          '序盤のキングサイドの安全を軽視し、白の急襲を許してしまうこと。',
        ],
        transposes: ['シェベニンゲン変化', 'ドラゴン変化'],
        counters: ['イングリッシュ・アタック (6. Be3)', 'クラシカル変化 (6. Be2)'],
      },
      {
        name: 'アラピン・バリエーション',
        eco: 'B22',
        moves: ['e4', 'c5', 'c3', 'Nf6', 'e5', 'Nd5', 'd4', 'cxd4'],
        ideas: [
          '白が 2.c3 で理想的な d4 の中央ポーン構築を狙う実用的なアンチ・シシリアンです。',
          '黒は Nf6 から d5 へナイトを運び、白の中央ポーンへ圧力をかけます。',
        ],
        mistakes: [
          '黒が受け身になって白に e4 と d4 の完全な中央支配を許してしまうこと。',
        ],
        transposes: ['フレンチ・アドバンス変化'],
        counters: ['2... d5 による即座の中央反撃'],
      },
    ],
  },
  {
    id: 'french',
    name: 'フレンチ・ディフェンス',
    en: 'French Defence',
    eco: 'C00',
    family: 'e4',
    difficulty: 2,
    summary: '頑丈なポーンチェーンを築き、白の中央を反撃する堅固な防御戦法です。',
    lines: [
      {
        name: 'アドバンス・バリエーション',
        eco: 'C02',
        moves: ['e4', 'e6', 'd4', 'd5', 'e5', 'c5', 'c3', 'Nc6'],
        ideas: [
          '白は e5 で空間を広げ、黒は直ちに c5 から白の中央拠点 d4 を攻撃します。',
          'd4 を巡る激しい攻防が中盤の焦点となります。',
        ],
        mistakes: [
          'c8 の白マスビショップが自軍のポーンに閉じ込められて働かなくなること。',
        ],
        transposes: ['シシリアン・アラピン変化', 'カロ・カン・アドバンス変化'],
        counters: ['クイーン展開 (5... Qb6)', 'f6 によるポーンチェーンの先端攻撃'],
      },
      {
        name: 'エクスチェンジ・バリエーション',
        eco: 'C01',
        moves: ['e4', 'e6', 'd4', 'd5', 'exd5', 'exd5', 'Nf3', 'Nf6'],
        ideas: [
          '中央のポーンを早期に交換し、対称的で明快な局面へ導きます。',
          '黒は課題だった c8 のビショップを自由に展開できるため、互角以上の展開が期待できます。',
        ],
        mistakes: [
          '対称形だからと機械的に相手の手を真似し続け、戦術的な罠にかかること。',
        ],
        transposes: ['ペトロフ・ディフェンス'],
        counters: ['c4 による孤立ポーン戦術', 'Bd3 と O-O からの自然な展開'],
      },
    ],
  },
  {
    id: 'queens-gambit',
    name: 'クイーンズ・ギャンビット',
    en: "Queen's Gambit",
    eco: 'D06',
    family: 'd4',
    difficulty: 2,
    summary: '中央の完全制覇を目指して c4 ポーンを差し出す、1.d4 の代表的定石です。',
    lines: [
      {
        name: 'ディクラインド（拒絶変化）',
        eco: 'D30',
        moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7'],
        ideas: [
          'd4 と c4 で黒の d5 ポーンへ圧力をかけ、黒は e6 で堅固に支えます。',
          '白は Bg5 で f6 のナイトをピンし、中央とクイーンサイドで主導権を握ります。',
        ],
        mistakes: [
          '黒が c5 や e5 の解放手を忘れ、受動的な陣形に押し込められること。',
        ],
        transposes: ['イングリッシュ・オープニング', 'カタラン・オープニング'],
        counters: ['エクスチェンジ変化 (5. cxd5 exd5)', 'タラッシュ・ディフェンス (3... c5)'],
      },
      {
        name: 'アクセプテッド（受諾変化）',
        eco: 'D20',
        moves: ['d4', 'd5', 'c4', 'dxc4', 'Nf3', 'Nf6', 'e3', 'e6', 'Bxc4'],
        ideas: [
          '黒が一時的に c4 ポーンを受け取り、白は素早い駒展開と中央支配で奪還します。',
          '白は Bxc4 と自然にビショップを展開しながらポーンを取り戻します。',
        ],
        mistakes: [
          '黒が取った c4 ポーンを b5 などで無理に守ろうとして陣形を崩してしまうこと。',
        ],
        transposes: ['スラブ・ディフェンス'],
        counters: ['3. e4 による積極的な中央制圧', 'c5 による黒の中央反撃'],
      },
    ],
  },
  {
    id: 'kings-indian',
    name: 'キングズ・インディアン・ディフェンス',
    en: "King's Indian Defence",
    eco: 'E60',
    family: 'indian',
    difficulty: 3,
    summary: 'あえて白に中央を持たせ、後から激しいキングサイド攻撃で逆転を狙う近代戦法です。',
    lines: [
      {
        name: 'クラシカル・バリエーション',
        eco: 'E90',
        moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2', 'e5'],
        ideas: [
          'フィアンケット（g7 へのビショップ配置）で長斜線を支配します。',
          '白が中央を固めた後、e5 と突いて中央に楔を打ち込み、f5 からの総攻撃を狙います。',
        ],
        mistakes: [
          '白のクイーンサイドでの突破速度を見誤り、攻撃が届く前に押し切られること。',
        ],
        transposes: ['ピルツ・ディフェンス', 'ベノニ・ディフェンス'],
        counters: ['ペトロシアン変化 (7. d5)', 'エクスチェンジ変化 (7. dxe5)'],
      },
      {
        name: 'ゼーミッシュ・バリエーション',
        eco: 'E80',
        moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'f3', 'O-O'],
        ideas: [
          '白が f3 で e4 を鉄壁に固め、Be3・Qd2・O-O-O からキングサイドへ攻め込む鋭い変化です。',
          '黒は c5 や e5 で中央をこじ開け、白のクイーンサイドキャスリングを狙います。',
        ],
        mistakes: [
          '白が展開を急がずポーンばかり突いてしまい、中央の反撃を浴びること。',
        ],
        transposes: ['ピルツ・ディフェンス', 'モダン・ディフェンス'],
        counters: ['c5 によるベノニ型反撃', 'Nc6 と a6 からの b5 反撃'],
      },
    ],
  },
  {
    id: 'english',
    name: 'イングリッシュ・オープニング',
    en: 'English Opening',
    eco: 'A10',
    family: 'c4',
    difficulty: 2,
    summary: '側面から中央 d5 を間接的に支配する、柔軟で奥深い大人の戦法です。',
    lines: [
      {
        name: 'リバース・シシリアン',
        eco: 'A20',
        moves: ['c4', 'e5', 'Nc3', 'Nf6', 'g3', 'd5', 'cxd5', 'Nxd5', 'Bg2'],
        ideas: [
          'c4 から d5 マスを制圧し、g2 のフィアンケットビショップで長斜線を支配します。',
          'シシリアン・ディフェンスを白番で1手得して指す感覚で戦います。',
        ],
        mistakes: [
          '方針が定まらないまま手待ちをして、相手に中央の自由を与えてしまうこと。',
        ],
        transposes: ['レティ・オープニング', 'フォー・ナイツ・イングリッシュ'],
        counters: ['クローズド・イングリッシュ (2... Nc6)', '3... Bb4 によるピン戦術'],
      },
      {
        name: '対称バリエーション',
        eco: 'A30',
        moves: ['c4', 'c5', 'Nc3', 'Nc6', 'g3', 'g6', 'Bg2', 'Bg7'],
        ideas: [
          '双方が c 列のポーンと g 列のフィアンケットで均整の取れた布陣を敷きます。',
          'd4 または b4 のポーンブレイクのタイミングを見極める高度な戦略戦になります。',
        ],
        mistakes: [
          '中央の d5 や d4 の支配を怠り、相手のナイトにアウトポストを許すこと。',
        ],
        transposes: ['クイーンズ・ギャンビット', 'レティ・オープニング'],
        counters: ['ハリネズミ陣形（ヘッジホッグ）', '早期の d4 ブレイク'],
      },
    ],
  },
  {
    id: 'caro-kann',
    name: 'カロ・カン・ディフェンス',
    en: 'Caro-Kann Defence',
    eco: 'B10',
    family: 'e4',
    difficulty: 2,
    summary: '1...c6 から d5 を支え、白マスビショップを閉じ込めずに堅実に戦う鉄壁の防御戦法です。',
    lines: [
      {
        name: 'クラシカル・バリエーション',
        eco: 'B18',
        moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5'],
        ideas: [
          'c6 で準備してから d5 を突き、フレンチと違って c8 のビショップを外へ展開します。',
          '盤石なポーン構造を活かし、終盤戦でのわずかな優位を狙います。',
        ],
        mistakes: [
          'Bf5 の後に e6 を急ぎすぎて、白の h4 からのビショップ捕獲を見落とすこと。',
        ],
        transposes: ['スラブ・ディフェンス'],
        counters: ['タラッシュ変化 (3. Nd2)', 'スミスロフ変化 (4... Nd7)'],
      },
      {
        name: 'アドバンス・バリエーション',
        eco: 'B12',
        moves: ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3', 'e6'],
        ideas: [
          '白が e5 で空間を確保する間に、黒は Bf5 と白マスビショップを外へ出して e6 で閉じます。',
          '黒は後から c5 と突いて白の d4 ポーンへ反撃します。',
        ],
        mistakes: [
          '白が空間優位を過信してキングのキャスリングを遅らせること。',
        ],
        transposes: ['フレンチ・アドバンス変化'],
        counters: ['ショート変化 (4. Nf3 e6 5. Be2)', 'タル変化 (4. h4)'],
      },
    ],
  },
  {
    id: 'scandinavian',
    name: 'スカンジナビアン・ディフェンス',
    en: 'Scandinavian Defence',
    eco: 'B01',
    family: 'e4',
    difficulty: 1,
    summary: '初手から 1...d5 で白の e4 ポーンへ直接挑み、明快な局面へ導く実戦的な戦法です。',
    lines: [
      {
        name: 'メインライン（Qa5 変化）',
        eco: 'B01',
        moves: ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qa5', 'd4', 'Nf6'],
        ideas: [
          '2...Qxd5 で直ちにポーンを回収し、3.Nc3 に対して Qa5 と安全地帯へ引きます。',
          '黒は c6・Bf5・e6 と堅固な陣形を組み、白の攻撃を受け流します。',
        ],
        mistakes: [
          '黒クイーンが中央に居座り続け、白の小駒に何度も追われて展開で大きく遅れること。',
        ],
        transposes: ['カロ・カン・ディフェンス'],
        counters: ['Qd6 変化 (3... Qd6)', 'Qd8 変化 (3... Qd8)'],
      },
      {
        name: 'モダン変化（2...Nf6）',
        eco: 'B01',
        moves: ['e4', 'd5', 'exd5', 'Nf6', 'd4', 'Nxd5', 'Nf3', 'Bg4'],
        ideas: [
          'クイーンを早く出すリスクを避け、ナイトで d5 のポーンを取り返す現代的な手順です。',
          '黒は Bg4 や g6 で活発な駒展開を目指します。',
        ],
        mistakes: [
          '白が 3.c4 で d5 ポーンを無理に守ろうとして中央の展開を疎かにすること。',
        ],
        transposes: ['アレヒン・ディフェンス', 'カロ・カン・ディフェンス'],
        counters: ['ポルトガル・ギャンビット (3. d4 Bg4)', 'アイスランド・ギャンビット (3. c4 e6)'],
      },
    ],
  },
  {
    id: 'london-system',
    name: 'ロンドン・システム',
    en: 'London System',
    eco: 'D02',
    family: 'd4',
    difficulty: 1,
    summary: '相手の応手によらず Bf4・e3・c3 の堅固な三角形を組める、実戦で極めて扱いやすい定石です。',
    lines: [
      {
        name: 'クラシカル・ロンドン（対 1...d5）',
        eco: 'D02',
        moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'e6', 'Nf3', 'Bd6', 'Bg3'],
        ideas: [
          'e3 と閉じる前に Bf4 と黒マスビショップを外へ出すのがロンドン最大のポイントです。',
          '黒が Bd6 で交換を迫ったら Bg3 と引き、h 列を開ける含みを残します。',
        ],
        mistakes: [
          'e3 を先に指してしまい、c1 のビショップを自軍ポーンの内側に閉じ込めること。',
        ],
        transposes: ['コレ・システム', 'スラブ・ディフェンス'],
        counters: ['c5 と Qb6 による b2 ポーンへの急襲', 'Bf5 による対称形'],
      },
      {
        name: '対インド系ロンドン（対 1...Nf6）',
        eco: 'A45',
        moves: ['d4', 'Nf6', 'Bf4', 'd5', 'e3', 'c5', 'c3', 'Nc6', 'Nd2'],
        ideas: [
          '黒が c5 で中央に圧力をかけてきても、c3 と三角形を作って d4 を鉄壁に支えます。',
          'Nd2・Ngf3・Bd3 と自然に展開し、e5 アウトポストの制圧を狙います。',
        ],
        mistakes: [
          '黒の Qb6 による b2 と d4 への同時攻撃を見落とすこと。',
        ],
        transposes: ['トロンポウスキー・アタック', 'スラブ・ディフェンス'],
        counters: ['キングズ・インディアン型 (2... g6)', '早期の c5 突破'],
      },
    ],
  },
  {
    id: 'scotch',
    name: 'スコッチ・ゲーム',
    en: 'Scotch Game',
    eco: 'C45',
    family: 'e4',
    difficulty: 1,
    summary: '3手目に d4 と中央を即座にこじ開け、開放的で戦術的な中盤戦へ導く積極戦法です。',
    lines: [
      {
        name: 'クラシカル変化（4...Bc5）',
        eco: 'C45',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4', 'Bc5', 'Be3', 'Qf6'],
        ideas: [
          '早期に d4 で中央の緊張を解き、白は自由な駒展開と空間優位を手に入れます。',
          '黒の Bc5 に対して Be3 と d4 ナイトをしっかり支えて応戦します。',
        ],
        mistakes: [
          'd4 のナイトが襲われたときに焦って不利な交換をしてしまうこと。',
        ],
        transposes: ['イタリアン・ゲーム', 'ポンツィアーニ・オープニング'],
        counters: ['ミース変化 (4... Nf6 5. Nxc6 bxc6)', 'シュミット変化 (4... Nf6)'],
      },
      {
        name: 'シュミット変化（4...Nf6）',
        eco: 'C45',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4', 'Nf6', 'Nxc6', 'bxc6', 'e5'],
        ideas: [
          '黒が e4 に反撃してきたら、Nxc6 から e5 と突き、黒のポーン形を乱しながら主導権を握ります。',
          '黒はダブルポーンを抱える代わりに、素早い展開と b 列の活用で対抗します。',
        ],
        mistakes: [
          '白が e5 ポーンを守りきれず、中央の支えを失ってしまうこと。',
        ],
        transposes: ['フォー・ナイツ・スコッチ変化'],
        counters: ['4... Nf6 5. Nc3 Bb4（スコッチ・フォー・ナイツ）'],
      },
    ],
  },
  {
    id: 'four-knights',
    name: 'フォー・ナイツ・ゲーム',
    en: 'Four Knights Game',
    eco: 'C47',
    family: 'e4',
    difficulty: 1,
    summary: '双方が両方のナイトを自然に中央へ展開する、基本原則に忠実でバランスの良い定石です。',
    lines: [
      {
        name: 'スパニッシュ・フォー・ナイツ',
        eco: 'C48',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Bb5', 'Bb4', 'O-O', 'O-O'],
        ideas: [
          '両軍4枚のナイトをすべて展開した後、Bb5 と Bb4 で対称的な圧力をかけます。',
          '序盤の3大原則を無理なく実践でき、手堅く中盤戦へ移行できます。',
        ],
        mistakes: [
          '対称形の中で不用意に Nxe4 などの戦術を見落として駒損すること。',
        ],
        transposes: ['ルイ・ロペス', 'ペトロフ・ディフェンス'],
        counters: ['ルビンシュタイン・カウンターギャンビット (4... Nd4)'],
      },
      {
        name: 'スコッチ・フォー・ナイツ',
        eco: 'C47',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'd4', 'exd4', 'Nxd4', 'Bb4'],
        ideas: [
          '4手目に d4 と中央を開き、静かな対称形を避けて活発な戦いへ持ち込みます。',
          '黒は Bb4 で c3 のナイトをピンして e4 へ反撃します。',
        ],
        mistakes: [
          '白が e4 ポーンの守りを忘れて黒に中央を奪われること。',
        ],
        transposes: ['スコッチ・ゲーム'],
        counters: ['5... Bc5 による古典的応手', 'イタリアン・フォー・ナイツ (4. Bc4)'],
      },
    ],
  },
  {
    id: 'slav',
    name: 'スラブ・ディフェンス',
    en: 'Slav Defence',
    eco: 'D10',
    family: 'd4',
    difficulty: 2,
    summary: 'クイーンズ・ギャンビットに対し 2...c6 で d5 を支え、白マスビショップの道を残す鉄壁の定石です。',
    lines: [
      {
        name: 'メインライン（2...c6）',
        eco: 'D15',
        moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'dxc4', 'a4', 'Bf5'],
        ideas: [
          'e6 と閉じる前に c6 で d5 を支え、Bf5 と白マスビショップを活発に外へ出します。',
          '白の a4 は b5 で c4 ポーンを守られるのを防ぐ定石の予防手です。',
        ],
        mistakes: [
          '黒が Bf5 のタイミングを逃して e6 と閉じ、ビショップを閉じ込めてしまうこと。',
        ],
        transposes: ['カロ・カン・ディフェンス', 'セミ・スラブ・ディフェンス'],
        counters: ['セミ・スラブ (4... e6)', 'エクスチェンジ・スラブ (3. cxd5 cxd5)'],
      },
      {
        name: 'エクスチェンジ・スラブ',
        eco: 'D13',
        moves: ['d4', 'd5', 'c4', 'c6', 'cxd5', 'cxd5', 'Nc3', 'Nf6', 'Bf4', 'Nc6'],
        ideas: [
          '白が早期に cxd5 と交換し、オープンな c 列を巡る落ち着いた位置戦へ導きます。',
          '双方のビショップが自由に展開できるため、細かな配置の正確さが問われます。',
        ],
        mistakes: [
          'オープンとなった c 列の主導権争いを軽視してルークの侵入を許すこと。',
        ],
        transposes: ['ロンドン・システム', 'カロ・カン・エクスチェンジ変化'],
        counters: ['6... Bf5 による対称展開', '5. Nf3 Nc6 6. Bf4'],
      },
    ],
  },
  {
    id: 'nimzo-indian',
    name: 'ニムゾ・インディアン・ディフェンス',
    en: 'Nimzo-Indian Defence',
    eco: 'E20',
    family: 'indian',
    difficulty: 3,
    summary: '3...Bb4 で c3 ナイトをピンし、中央 e4 の支配と白のポーン形破壊を狙う超一流の戦略定石です。',
    lines: [
      {
        name: 'ルビンシュタイン変化（4.e3）',
        eco: 'E46',
        moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3', 'O-O', 'Bd3', 'd5'],
        ideas: [
          '黒は Bb4 で白の e4 進出を間接的に阻止し、必要に応じて Bxc3 でダブルポーンを強います。',
          '白は e3・Bd3 と手堅く組み、ビショップペアの優位で中盤戦へ挑みます。',
        ],
        mistakes: [
          '白が不用意に c4 ポーンを孤立させ、黒にブロックされて動けなくなること。',
        ],
        transposes: ['クイーンズ・ギャンビット・ディクラインド', 'ボゴ・インディアン・ディフェンス'],
        counters: ['4... c5 による中央圧力', '4... b6 によるフィアンケット'],
      },
      {
        name: 'クラシカル変化（4.Qc2）',
        eco: 'E32',
        moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'Qc2', 'O-O', 'a3', 'Bxc3+', 'Qxc3'],
        ideas: [
          '白は 4.Qc2 で c3 を守り、Bxc3+ に対して Qxc3 と取り返してポーン形の崩れを防ぎます。',
          '白はビショップペアと無傷のポーン形を得て、黒は展開の速さで対抗します。',
        ],
        mistakes: [
          '黒が展開の優位を活かさず、白にゆっくりと中央を制圧されてしまうこと。',
        ],
        transposes: ['クイーンズ・インディアン・ディフェンス'],
        counters: ['4... d5 による即座の中央対決', '4... c5 による積極反撃'],
      },
    ],
  },
  {
    id: 'grunfeld',
    name: 'グリュンフェルド・ディフェンス',
    en: 'Grunfeld Defence',
    eco: 'D80',
    family: 'indian',
    difficulty: 3,
    summary: '白に広大な中央ポーンを築かせた上で、フィアンケットビショップと駒の連携で中央を粉砕する攻撃定石です。',
    lines: [
      {
        name: 'エクスチェンジ・バリエーション',
        eco: 'D85',
        moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5', 'cxd5', 'Nxd5', 'e4', 'Nxc3', 'bxc3', 'Bg7'],
        ideas: [
          '3...d5 で白の中央へ切り込み、白に d4・e4 の厚いセンターを築かせます。',
          '黒は g7 のビショップと c5 のポーン突きで白の d4 センターを集中砲火に晒します。',
        ],
        mistakes: [
          '黒が白の巨大な中央ポーンへの圧力を緩め、そのまま押し潰されること。',
        ],
        transposes: ['キングズ・インディアン・ディフェンス'],
        counters: ['7. Nf3 c5 8. Be3', '7. Bc4 c5 8. Ne2'],
      },
      {
        name: 'ロシアン・システム（4.Nf3 & 5.Qb3）',
        eco: 'D97',
        moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5', 'Nf3', 'Bg7', 'Qb3', 'dxc4', 'Qxc4'],
        ideas: [
          '白が早期の中央交換を避け、Qb3 で d5 と b7 に同時に圧力をかける実戦的な変化です。',
          '黒は dxc4 から O-O・a6・b5 などと動的なカウンターを展開します。',
        ],
        mistakes: [
          '白がクイーンを敵陣近くに留めすぎて、黒の小駒にテンポを取られること。',
        ],
        transposes: ['キングズ・インディアン・ディフェンス', 'スラブ・ディフェンス'],
        counters: ['プリンツ変化 (6... O-O 7. e4 Na6)', 'ハンガリアン変化 (6... O-O 7. e4 a6)'],
      },
    ],
  },
  {
    id: 'pirc',
    name: 'ピルツ・ディフェンス',
    en: 'Pirc Defence',
    eco: 'B07',
    family: 'e4',
    difficulty: 2,
    summary: '1.e4 に対して d6・Nf6・g6・Bg7 と柔軟に構え、後から中央へ鋭く反撃する近代防御です。',
    lines: [
      {
        name: 'クラシカル・システム',
        eco: 'B08',
        moves: ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6', 'Nf3', 'Bg7', 'Be2', 'O-O'],
        ideas: [
          'キングズ・インディアンと同じフィアンケット布陣を 1.e4 に対して構築します。',
          '安全なキャスリングの後、c5 や e5 で白の中央へ反撃の機会をうかがいます。',
        ],
        mistakes: [
          '中央への反撃タイミングを逃し、白の空間優位に圧倒されてしまうこと。',
        ],
        transposes: ['キングズ・インディアン・ディフェンス', 'モダン・ディフェンス'],
        counters: ['150アタック (4. Be3)', 'オーストリアン・アタック (4. f4)'],
      },
      {
        name: 'オーストリアン・アタック',
        eco: 'B09',
        moves: ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6', 'f4', 'Bg7', 'Nf3', 'O-O'],
        ideas: [
          '白が f4 と3つのポーンで中央を制圧し、e5 の突破を狙う最も攻撃的な対策です。',
          '黒は c5 で中央を揺さぶり、白の王城の薄さを突く激しい攻防戦になります。',
        ],
        mistakes: [
          '白が展開を完了する前に無理に e5 を突き、反撃で中央を崩されること。',
        ],
        transposes: ['キングズ・インディアン・フォーポーンアタック', 'モダン・ディフェンス'],
        counters: ['5... c5 による即座の反撃', '6. Bd3 Nc6'],
      },
    ],
  },
];

function normalizeSan(san: string): string {
  return san.trim().replace(/[+#?!]+$/g, '');
}

/**
 * Detects the opening whose line shares the longest exact prefix with `movesSans`.
 */
export function detectOpening(movesSans: string[]): DetectedOpening | null {
  if (!Array.isArray(movesSans) || movesSans.length === 0) return null;
  const input = movesSans.map(normalizeSan);
  let best: DetectedOpening | null = null;
  let bestLen = 0;

  for (const opening of OPENINGS) {
    for (const line of opening.lines) {
      const len = line.moves.length;
      if (len === 0 || len > input.length || len <= bestLen) continue;
      let matched = true;
      for (let i = 0; i < len; i++) {
        if (normalizeSan(line.moves[i]) !== input[i]) {
          matched = false;
          break;
        }
      }
      if (matched) {
        bestLen = len;
        best = {
          id: opening.id,
          name: opening.name,
          lineName: line.name,
          eco: line.eco ?? opening.eco,
        };
      }
    }
  }

  return best;
}