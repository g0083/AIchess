/**
 * Endgame trainer: 6 essential endgame drills played live against Stockfish.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Key as CgKey } from '@lichess-org/chessground/types';
import { Board, type ShapeHint } from '../../components/Board';
import { MoveList } from '../../components/MoveList';
import { Icon, ICONS } from '../../components/ui';
import { useSession, type SessionOptions } from '../../chess/session';
import type { Color, ResultInfo } from '../../chess/rules';
import { formatSan } from '../../chess/notation';
import { DEFAULT_AI, type AiConfig } from '../../ai/profile';
import { useSettings } from '../../store/settings';
import { useProgress } from '../../store/progress';

export interface EndgameDrill {
  id: string;
  title: string;
  difficulty: '初級' | '中級' | '上級';
  side: Color;
  goal: 'win' | 'draw';
  /** Draw drills can also be cleared by holding equal after this many player moves. */
  surviveMoves?: number;
  fen: string;
  objective: string;
  tips: string[];
}

export const ENDGAME_DRILLS: EndgameDrill[] = [
  {
    id: 'kq-vs-k',
    title: 'K+Q vs K 基本メイト',
    difficulty: '初級',
    side: 'w',
    goal: 'win',
    fen: '8/8/8/4k3/8/8/8/4K2Q w - - 0 1',
    objective: '白番で黒キングを盤端へ追い詰め、ステイルメイトに注意してチェックメイトを決めます。',
    tips: [
      'クイーンだけで王手を続けず、まず自分のキングを黒キングへ近づけて協力させましょう。',
      'クイーンを黒キングからナイトの動きの距離に置くと、安全に逃げ場を狭められます。',
      '黒キングを盤端に追い込んだら、逃げ場がゼロになるステイルメイトを避けつつ白キングを寄せて詰ませます。',
    ],
  },
  {
    id: 'kr-vs-k',
    title: 'K+R vs K ルークメイト',
    difficulty: '初級',
    side: 'w',
    goal: 'win',
    fen: '8/8/8/4k3/8/8/8/4K2R w - - 0 1',
    objective: 'ルークで黒キングの行動範囲を遮断し、キングの対向（オポジション）を使って盤端でチェックメイトします。',
    tips: [
      'まずルークで黒キングを中央から遮断（カットオフ）し、動ける領域を小さくします。',
      'キング同士が1マス空けて向かい合った瞬間にルークで王手をかけると、相手を1段後ろへ押し込めます。',
      '手番が合わないときはルークを横に1マスずらす待機手を使いましょう。',
    ],
  },
  {
    id: 'basic-opposition',
    title: '基本オポジション勝ち',
    difficulty: '初級',
    side: 'w',
    goal: 'win',
    fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1',
    objective: 'キングをポーンの前方で働かせ、オポジションを維持してポーンを昇格・勝利します。',
    tips: [
      'すぐにポーンを突くのではなく、まず白キングを d6 または f6 へ動かして相手キングを横にずらしましょう。',
      '相手キングが避けた側と反対の昇格ルートを確保し、ポーンを安全に進めます。',
      'クイーンに昇格させた後は、ステイルメイトに注意して確実にチェックメイトしましょう。',
    ],
  },
  {
    id: 'rule-of-the-square',
    title: 'スクエアの法則',
    difficulty: '中級',
    side: 'w',
    goal: 'win',
    fen: '8/8/8/8/P4k2/8/8/4K3 w - - 0 1',
    objective: '黒キングが正方形（スクエア）の外にいる間にポーンを一直線に前進させ、昇格して勝利します。',
    tips: [
      'キングを動かす猶予はありません。1手目から迷わず a5 とポーンを進めましょう。',
      '黒キングが追いかけてきても、毎手ポーンを押し切れば捕まらずに a8 で昇格できます。',
      '昇格後はキングを近づけて基本のクイーンメイトで決着をつけます。',
    ],
  },
  {
    id: 'lucena',
    title: 'ルセナ局面',
    difficulty: '上級',
    side: 'w',
    goal: 'win',
    fen: '3K4/3P1k2/8/8/8/8/1r6/4R3 w - - 0 1',
    objective: '白キングをポーンの前から安全に脱出させ、4段目にルークの橋（ブリッジ）を架けて昇格・勝利します。',
    tips: [
      'まずルークで黒キングをもう1列遠くへ追い払うか、ルークを4段目（e4 や f4）へ上げて橋の準備をします。',
      '白キングをポーンの横からジグザグに前へ進め、相手の縦の連続王手を4段目のルークで遮断します。',
      '王手を防いだら d8=Q で昇格し、勝ち切ります。',
    ],
  },
  {
    id: 'philidor',
    title: 'フィリドール防御',
    difficulty: '上級',
    side: 'b',
    goal: 'draw',
    surviveMoves: 15,
    fen: 'r3k3/1R6/8/4K3/4P3/8/8/8 b - - 0 1',
    objective: '黒番で6段目防御と背面王手を使い、引き分け（または15手耐えて互角維持）を達成します。',
    tips: [
      'まず 1... Ra6 とルークを6段目（黒から見て3段目）に配置し、白キングの侵入を防ぎます。',
      '白が e5 とポーンを突いてきたら、すかさずルークを1段目（Ra1）へ下げて背面から王手をかける準備をします。',
      '白キングがポーンの陰に隠れられないため、背面からの連続王手で引き分けに持ち込めます。',
    ],
  },
];

const ENDGAME_AI: AiConfig = {
  ...DEFAULT_AI,
  level: 'intermediate',
  personality: 'pragmatic',
  engine: 'lite',
  clockStopsOnEngine: false,
};

type DrillStatus = 'playing' | 'cleared' | 'failed';

export function EndgameTrainerPage(): React.JSX.Element {
  const [drillIndex, setDrillIndex] = useState(0);
  const [clearedIds, setClearedIds] = useState<Record<string, boolean>>({});

  const drill = ENDGAME_DRILLS[drillIndex] ?? ENDGAME_DRILLS[0];
  const clearedCount = Object.values(clearedIds).filter(Boolean).length;

  const markCleared = useCallback((id: string) => {
    setClearedIds((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
    useProgress.getState().touch();
  }, []);

  const handleNext = () => {
    setDrillIndex((i) => (i + 1) % ENDGAME_DRILLS.length);
  };

  return (
    <div className="page page--narrow">
      <div className="page__head">
        <div className="board-tools" style={{ marginBottom: 'var(--sp-2)' }}>
          <Link className="btn btn--sm btn--ghost" to="/learn">
            <Icon path={ICONS.back} size={14} />
            学習モードへ戻る
          </Link>
          <span className="badge num">
            クリア: {clearedCount} / {ENDGAME_DRILLS.length}
          </span>
        </div>
        <h1 className="page__title">終盤トレーニング</h1>
        <p className="page__lede">
          重要な基本終盤をAI相手に実戦練習します。目標を達成して終盤の勝ち方・守り方を身につけましょう。
        </p>
      </div>

      <div className="board-tools board-tools--wrap" style={{ marginBottom: 'var(--sp-3)' }}>
        {ENDGAME_DRILLS.map((d, idx) => (
          <button
            key={d.id}
            type="button"
            className={`btn btn--sm${idx === drillIndex ? ' btn--primary' : ''}`}
            onClick={() => setDrillIndex(idx)}
          >
            {idx + 1}. {d.title}
            {clearedIds[d.id] ? <Icon path={ICONS.check} size={13} /> : null}
          </button>
        ))}
      </div>

      <EndgameDrillSession
        key={drill.id}
        drill={drill}
        hasNext={drillIndex < ENDGAME_DRILLS.length - 1}
        onCleared={() => markCleared(drill.id)}
        onNext={handleNext}
      />
    </div>
  );
}

function EndgameDrillSession({
  drill,
  hasNext,
  onCleared,
  onNext,
}: {
  drill: EndgameDrill;
  hasNext: boolean;
  onCleared: () => void;
  onNext: () => void;
}): React.JSX.Element {
  const notationLang = useSettings((s) => s.notationLang);
  const [orientation, setOrientation] = useState<Color>(drill.side);
  const [status, setStatus] = useState<DrillStatus>('playing');
  const [statusMessage, setStatusMessage] = useState('');
  const [tipIndex, setTipIndex] = useState(-1);
  const [hintMove, setHintMove] = useState<{ from: CgKey; to: CgKey; san: string } | null>(null);
  const [hintLoading, setHintLoading] = useState(false);
  const [survivalChecking, setSurvivalChecking] = useState(false);

  const statusRef = useRef<DrillStatus>('playing');
  statusRef.current = status;
  const lastEvalCpRef = useRef<number | null>(null);

  const handleGameEnd = useCallback(
    (res: ResultInfo) => {
      if (!res.over || statusRef.current !== 'playing') return;
      if (drill.goal === 'win') {
        if (res.winner === drill.side) {
          statusRef.current = 'cleared';
          setStatus('cleared');
          setStatusMessage(`クリアしました（${res.reason ?? '勝利'}）。`);
          onCleared();
        } else {
          statusRef.current = 'failed';
          setStatus('failed');
          setStatusMessage(
            res.winner
              ? `敗北しました（${res.reason ?? '終了'}）。やり直して再挑戦しましょう。`
              : `引き分けになりました（${res.reason ?? '引き分け'}）。勝ち切りを目指して再挑戦しましょう。`,
          );
        }
      } else {
        if (!res.winner || res.winner === drill.side) {
          statusRef.current = 'cleared';
          setStatus('cleared');
          setStatusMessage(`防御に成功しました（${res.reason ?? '引き分け'}）。`);
          onCleared();
        } else {
          statusRef.current = 'failed';
          setStatus('failed');
          setStatusMessage(`崩されてしまいました（${res.reason ?? '敗北'}）。もう一度挑戦しましょう。`);
        }
      }
    },
    [drill.goal, drill.side, onCleared],
  );

  const sessionOptions: SessionOptions & { initialFen?: string } = {
    fen: drill.fen,
    initialFen: drill.fen,
    humanColor: drill.side,
    ai: ENDGAME_AI,
    locked: status !== 'playing' || survivalChecking,
    onGameEnd: handleGameEnd,
  };

  const session = useSession(sessionOptions);
  const fenRef = useRef(session.fen);
  fenRef.current = session.fen;

  useEffect(() => {
    if (session.evalCp !== null) {
      lastEvalCpRef.current = session.evalCp;
    }
  }, [session.evalCp]);

  // Stop the engine and mark the session ended immediately once the drill ends.
  useEffect(() => {
    if (status !== 'playing' && !session.result.over) {
      session.offerDraw();
    }
  }, [status, session.result.over, session.offerDraw]);

  const playerMoves = useMemo(
    () => session.moves.filter((m) => m.color === drill.side).length,
    [session.moves, drill.side],
  );

  // For draw-defense drills (e.g. Philidor), evaluate the position asynchronously
  // after reaching the target move count instead of trusting the cleared evalCp.
  useEffect(() => {
    if (status !== 'playing') return;
    if (drill.goal !== 'draw' || !drill.surviveMoves) return;
    if (playerMoves < drill.surviveMoves) return;
    if (session.result.over) return;

    let cancelled = false;
    setSurvivalChecking(true);
    const targetFen = session.fen;

    const finalize = (evalCp: number | null) => {
      if (cancelled || statusRef.current !== 'playing' || fenRef.current !== targetFen) return;
      setSurvivalChecking(false);
      if (evalCp !== null) {
        const advantageForOpponent = drill.side === 'b' ? evalCp : -evalCp;
        if (advantageForOpponent <= 200) {
          statusRef.current = 'cleared';
          setStatus('cleared');
          setStatusMessage(`${drill.surviveMoves}手を互角に守り切りました。フィリドール防御クリアです。`);
          onCleared();
          return;
        }
      }
      statusRef.current = 'failed';
      setStatus('failed');
      setStatusMessage(
        `${drill.surviveMoves}手に到達しましたが、相手が大きく有利な局面です。やり直して再挑戦しましょう。`,
      );
    };

    void (async () => {
      try {
        const cands = await session.analyse(10);
        const evalCp = cands[0]?.evalCp ?? lastEvalCpRef.current;
        finalize(evalCp);
      } catch {
        finalize(lastEvalCpRef.current);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    drill.goal,
    drill.side,
    drill.surviveMoves,
    onCleared,
    playerMoves,
    session.analyse,
    session.fen,
    session.result.over,
    status,
  ]);

  const shapes = useMemo<ShapeHint[]>(() => {
    if (!hintMove || session.viewing) return [];
    return [{ from: hintMove.from, to: hintMove.to, kind: 'arrow', brush: 'green' }];
  }, [hintMove, session.viewing]);

  const handleMove = (from: CgKey, to: CgKey, promo?: string) => {
    if (status !== 'playing' || survivalChecking || session.viewing || session.turn !== drill.side) return;
    setHintMove(null);
    const played = session.play(from, to, promo);
    if (played && drill.goal === 'draw' && drill.surviveMoves && playerMoves + 1 >= drill.surviveMoves) {
      setSurvivalChecking(true);
    }
  };

  const handleRestart = () => {
    statusRef.current = 'playing';
    lastEvalCpRef.current = null;
    setStatus('playing');
    setStatusMessage('');
    setSurvivalChecking(false);
    setTipIndex(-1);
    setHintMove(null);
    session.reset(drill.fen);
  };

  const handleHint = async () => {
    setTipIndex((prev) => (prev + 1) % drill.tips.length);
    if (
      status !== 'playing' ||
      survivalChecking ||
      session.viewing ||
      session.turn !== drill.side ||
      session.engineThinking
    ) {
      return;
    }
    const startFen = session.fen;
    setHintLoading(true);
    try {
      const cands = await session.analyse(12);
      if (fenRef.current !== startFen || statusRef.current !== 'playing') {
        return;
      }
      const best = cands[0];
      if (best && best.uci.length >= 4) {
        setHintMove({
          from: best.uci.slice(0, 2) as CgKey,
          to: best.uci.slice(2, 4) as CgKey,
          san: best.san,
        });
      }
    } finally {
      setHintLoading(false);
    }
  };

  const turnLabel = session.turn === 'w' ? '白の手番' : '黒の手番';
  const sideLabel = drill.side === 'w' ? '白番' : '黒番';

  return (
    <section className="card card--pad">
      <div className="class-card__head">
        <h2 className="class-card__title">{drill.title}</h2>
        <span className="badge badge--brass">{drill.difficulty}</span>
        <span className="badge">{sideLabel}</span>
        <span className="badge num">手数: {playerMoves}手</span>
      </div>

      <p style={{ margin: 'var(--sp-2) 0 var(--sp-3)' }}>{drill.objective}</p>

      {status === 'cleared' ? (
        <div
          className="coach-card"
          style={{ marginBottom: 'var(--sp-3)', borderColor: 'var(--ok, var(--accent))' }}
        >
          <p className="ok-text" style={{ margin: '0 0 var(--sp-2)' }}>
            <strong>{statusMessage}</strong>
          </p>
          <div className="board-tools board-tools--wrap">
            <button type="button" className="btn btn--sm btn--primary" onClick={onNext}>
              {hasNext ? '次のドリルへ' : '最初のドリルへ'}
              <Icon path={ICONS.chevron} size={14} />
            </button>
            <button type="button" className="btn btn--sm" onClick={handleRestart}>
              <Icon path={ICONS.refresh} size={14} />
              もう一度練習する
            </button>
          </div>
        </div>
      ) : null}

      {status === 'failed' ? (
        <div
          className="coach-card"
          style={{ marginBottom: 'var(--sp-3)', borderColor: 'var(--danger)' }}
        >
          <p style={{ margin: '0 0 var(--sp-2)' }}>
            <strong>{statusMessage}</strong>
          </p>
          <div className="board-tools board-tools--wrap">
            <button type="button" className="btn btn--sm btn--primary" onClick={handleRestart}>
              <Icon path={ICONS.refresh} size={14} />
              やり直す
            </button>
          </div>
        </div>
      ) : null}

      {tipIndex >= 0 || hintMove ? (
        <div className="coach-card" style={{ marginBottom: 'var(--sp-3)' }}>
          {hintMove ? (
            <p style={{ margin: tipIndex >= 0 ? '0 0 var(--sp-1)' : 0 }}>
              <strong>推奨手: {formatSan(hintMove.san, notationLang)}</strong>（{hintMove.from} から{' '}
              {hintMove.to}）
            </p>
          ) : null}
          {tipIndex >= 0 ? (
            <p className="coach-card__text" style={{ margin: 0 }}>
              ヒント ({tipIndex + 1}/{drill.tips.length}): {drill.tips[tipIndex]}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="board-tools board-tools--wrap" style={{ marginBottom: 'var(--sp-2)' }}>
        <span className="dim" style={{ fontSize: '0.85rem' }}>
          {status === 'playing'
            ? survivalChecking
              ? '局面を判定中です...'
              : session.engineThinking
                ? 'AIが思考中です...'
                : `${turnLabel}${session.turn === drill.side ? '（あなたの番）' : '（AIの番）'}`
            : '対局終了'}
        </span>
      </div>

      <div className="board-col" style={{ justifyContent: 'center', marginBottom: 'var(--sp-3)' }}>
        <Board
          fen={session.displayFen}
          turn={
            status !== 'playing' || survivalChecking || session.viewing || session.turn !== drill.side
              ? null
              : session.turn
          }
          orientation={orientation}
          dests={status === 'playing' && !survivalChecking && !session.viewing ? session.dests : {}}
          lastMove={session.lastMove ?? undefined}
          shapes={shapes}
          check={session.viewing ? null : session.inCheck}
          viewOnly={
            status !== 'playing' || survivalChecking || session.viewing || session.turn !== drill.side
          }
          onMove={handleMove}
          ariaLabel={`${drill.title}の盤面`}
        />
      </div>

      <div className="board-tools board-tools--wrap" style={{ marginBottom: 'var(--sp-3)' }}>
        <button
          type="button"
          className="btn btn--sm"
          disabled={hintLoading || survivalChecking}
          onClick={() => void handleHint()}
        >
          <Icon path={ICONS.info} size={15} />
          {hintLoading ? 'ヒント解析中...' : 'ヒント'}
        </button>
        <button
          type="button"
          className="btn btn--sm"
          disabled={session.ply === 0 || session.engineThinking || survivalChecking}
          onClick={() => {
            statusRef.current = 'playing';
            lastEvalCpRef.current = null;
            setHintMove(null);
            setSurvivalChecking(false);
            setStatus('playing');
            setStatusMessage('');
            session.takeback();
          }}
        >
          待った
        </button>
        <button type="button" className="btn btn--sm" onClick={handleRestart}>
          <Icon path={ICONS.refresh} size={15} />
          やり直し
        </button>
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
        >
          <Icon path={ICONS.flip} size={15} />
          盤面反転
        </button>
        <button type="button" className="btn btn--sm btn--primary" onClick={onNext}>
          {hasNext ? '次へ' : '最初へ'}
          <Icon path={ICONS.chevron} size={14} />
        </button>
      </div>

      <MoveList moves={session.moves} cursor={session.cursor} onSelect={session.setCursor} />
    </section>
  );
}
