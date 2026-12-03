/**
 * Learn mode home: the nine classes, the puzzle trainer and the glossary.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { Icon, ICONS, Segmented } from '../../components/ui';
import { Board, type ShapeHint } from '../../components/Board';
import { CLASSES, LESSONS } from '../../content/lessons';
import { GLOSSARY, GLOSSARY_CATEGORIES, type GlossCategory } from '../../content/glossary';
import { PUZZLES } from '../../content/puzzles';
import {
  OPENINGS,
  FAMILY_LABELS,
  type Opening,
  type OpeningFamily,
  type OpeningLine,
} from '../../content/openings';
import { Chess } from 'chess.js';
import type { Color } from '../../chess/rules';
import { useProgress, dueCards, todayKey } from '../../store/progress';
import { PuzzBoard } from './PuzzBoard';
import { LessonPlayer } from './LessonPlayer';
import { EndgameTrainerPage } from './EndgameTrainerPage';

const DIFFICULTY_LABELS: Record<1 | 2 | 3, string> = {
  1: '初級',
  2: '中級',
  3: '上級',
};

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function defaultSideForOpening(opening: Opening): Color {
  return /defen[cs]e/i.test(opening.en) ? 'b' : 'w';
}

function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  let s = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function LearnHomePage(): React.JSX.Element {
  return (
    <Routes>
      <Route index element={<LearnIndex />} />
      <Route path="lesson/:id" element={<LessonRoute />} />
      <Route path="puzzles" element={<PuzzlesRoute />} />
      <Route path="daily" element={<PuzzlesRoute daily />} />
      <Route path="glossary" element={<GlossaryPage />} />
      <Route path="openings" element={<OpeningsPage />} />
      <Route path="endgame" element={<EndgameTrainerPage />} />
    </Routes>
  );
}

function LearnIndex(): React.JSX.Element {
  const progress = useProgress();
  const [tab, setTab] = useState<'classes' | 'train'>('classes');
  const done = Object.values(progress.lessons).filter(Boolean).length;

  return (
    <div className="page page--narrow">
      <div className="page__head">
        <h1 className="page__title">学習モード</h1>
        <p className="page__lede">初心者から上級者まで9段階で、順に学べます。</p>
      </div>

      <div style={{ marginBottom: 'var(--sp-4)' }}>
        <Segmented
          value={tab}
          onChange={setTab}
          label="表示切り替え"
          options={[
            { value: 'classes', label: 'クラス' },
            { value: 'train', label: '練習' },
          ]}
        />
      </div>

      {tab === 'classes' ? (
        <>
          <p className="dim" style={{ marginBottom: 'var(--sp-3)' }}>
            完了したレッスン: {done} / {LESSONS.length}
          </p>
          <ul className="list">
            {CLASSES.map((c) => {
              const locked = c.level > progress.unlockedClass;
              const lessons = LESSONS.filter((l) => l.classLevel === c.level);
              return (
                <li key={c.level} className={`class-card${locked ? ' class-card--locked' : ''}`}>
                  <div className="class-card__head">
                    <span className="class-card__title">{c.title}</span>
                    <span className="class-card__sub">{c.subtitle}</span>
                    {locked ? <span className="badge">未解放</span> : null}
                  </div>
                  <p className="class-card__goal">{c.goal}</p>
                  {locked ? null : (
                    <div className="board-tools board-tools--wrap">
                      {lessons.map((l) => (
                        <Link key={l.id} className="btn btn--sm" to={`/learn/lesson/${l.id}`}>
                          {l.title}
                          {progress.lessons[l.id] ? <Icon path={ICONS.check} size={13} /> : null}
                        </Link>
                      ))}
                      {lessons.length === 0 ? (
                        <span className="dim">このクラスのレッスンは準備中です。</span>
                      ) : null}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <ul className="list">
          <TrainCard
            to="/learn/puzzles"
            icon={ICONS.puzzle}
            title="戦術パズル"
            desc={`${PUZZLES.length}問。間隔反復で定着させます。`}
          />
          <TrainCard
            to="/learn/daily"
            icon={ICONS.cloud}
            title="今日の課題"
            desc="日付で決まる問題セットです。"
          />
          <TrainCard
            to="/learn/openings"
            icon={ICONS.info}
            title="定石トレーナー"
            desc="盤面で指しながら手順と狙いを覚えます。"
          />
          <TrainCard
            to="/learn/endgame"
            icon={ICONS.trophy}
            title="終盤トレーニング"
            desc="基本メイトや重要終盤をAI相手に実戦練習します。"
          />
          <TrainCard
            to="/learn/glossary"
            icon={ICONS.info}
            title="用語集"
            desc="戦術用語をゼロから。レッスンと同じ言葉を使います。"
          />
        </ul>
      )}
    </div>
  );
}

function TrainCard({
  to,
  icon,
  title,
  desc,
}: {
  to: string;
  icon: string;
  title: string;
  desc: string;
}): React.JSX.Element {
  return (
    <li>
      <Link className="quick-card" to={to}>
        <span className="quick-card__icon">
          <Icon path={icon} size={22} />
        </span>
        <span className="quick-card__body">
          <span className="quick-card__title">{title}</span>
          <span className="quick-card__desc">{desc}</span>
        </span>
      </Link>
    </li>
  );
}

function LessonRoute(): React.JSX.Element {
  const { id } = useParams();
  const lesson = LESSONS.find((l) => l.id === id);
  if (!lesson) return <NotFound />;
  return <LessonPlayer key={lesson.id} lesson={lesson} />;
}

function NotFound(): React.JSX.Element {
  return (
    <div className="page page--narrow">
      <p>レッスンが見つかりません。</p>
      <Link className="btn" to="/learn">
        学習モードへ戻る
      </Link>
    </div>
  );
}

function PuzzlesRoute({ daily = false }: { daily?: boolean }): React.JSX.Element {
  const cards = useProgress((s) => s.cards);
  const loaded = useProgress((s) => s.loaded);
  const rating = useProgress((s) => s.puzzleRating);
  const due = useMemo(() => dueCards(cards).length, [cards]);

  // Daily set: deterministic shuffle by local date (10 puzzles).
  // Regular set: overdue SRS cards first, then unseen, then future cards.
  const list = useMemo(() => {
    if (PUZZLES.length === 0) return [];
    if (daily) {
      const seed = Number(todayKey().replace(/-/g, ''));
      return seededShuffle(PUZZLES, seed).slice(0, 10);
    }
    const now = Date.now();
    return [...PUZZLES].sort((a, b) => {
      const ca = cards[a.id];
      const cb = cards[b.id];
      const aDue = ca ? ca.due <= now : false;
      const bDue = cb ? cb.due <= now : false;
      if (aDue && bDue) return ca.due - cb.due;
      if (aDue) return -1;
      if (bDue) return 1;
      if (!ca && cb) return -1;
      if (ca && !cb) return 1;
      if (!ca && !cb) return a.rating - b.rating;
      return ca.due - cb.due;
    });
  }, [daily, cards, loaded]);

  return (
    <div className="page page--narrow">
      <div className="page__head">
        <h1 className="page__title">{daily ? '今日の課題' : '戦術パズル'}</h1>
        <p className="page__lede">
          評価 {rating}　/　復習対象 {due} 問
        </p>
      </div>
      {list.length === 0 ? (
        <div className="card card--pad">
          <p>この種の問題は準備中です。他の練習をお試しください。</p>
          <Link className="btn btn--primary" to="/learn">
            クラスへ戻る
          </Link>
        </div>
      ) : (
        <PuzzBoard key={`${daily ? 'daily' : 'all'}-${loaded ? 'ready' : 'init'}`} puzzles={list} daily={daily} />
      )}
    </div>
  );
}

function GlossaryPage(): React.JSX.Element {
  const [cat, setCat] = useState<GlossCategory | 'all'>('all');
  const [q, setQ] = useState('');
  const nav = useNavigate();

  const list = useMemo(
    () =>
      GLOSSARY.filter(
        (g) =>
          (cat === 'all' || g.category === cat) &&
          (!q ||
            g.term.includes(q) ||
            g.short.includes(q) ||
            g.en.toLowerCase().includes(q.toLowerCase())),
      ),
    [cat, q],
  );

  return (
    <div className="page page--narrow">
      <div className="page__head">
        <h1 className="page__title">用語集</h1>
        <p className="page__lede">レッスンとパズルの説明で使う言葉を、1か所にまとめています。</p>
      </div>

      <div className="row-inline" style={{ marginBottom: 'var(--sp-3)' }}>
        <input
          className="input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="検索"
          aria-label="用語を検索"
        />
      </div>

      <div style={{ marginBottom: 'var(--sp-3)' }}>
        <Segmented
          value={cat}
          onChange={setCat}
          label="分類"
          options={[
            { value: 'all' as const, label: 'すべて' },
            ...GLOSSARY_CATEGORIES.map((c) => ({ value: c, label: c })),
          ]}
        />
      </div>

      <ul className="list">
        {list.map((g) => (
          <li key={g.term} className="card card--pad">
            <div className="class-card__head">
              <span className="class-card__title">{g.term}</span>
              <span className="badge">{g.category}</span>
            </div>
            <p className="dim mono" style={{ fontSize: '0.75rem', margin: '2px 0 6px' }}>
              {g.en}
            </p>
            <p style={{ marginBottom: 'var(--sp-2)' }}>{g.short}</p>
            <ul className="prose" style={{ paddingLeft: '1.2em', margin: 0 }}>
              {g.points.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
            {g.example ? (
              <div style={{ marginTop: 'var(--sp-3)' }}>
                <div style={{ maxWidth: 260, margin: '0 auto var(--sp-2)' }}>
                  <Board
                    fen={g.example.fen}
                    turn={null}
                    orientation="w"
                    viewOnly
                    ariaLabel={`${g.term}の局面例`}
                  />
                </div>
                {g.example.note ? (
                  <p className="dim" style={{ marginBottom: 'var(--sp-2)' }}>
                    {g.example.note}
                  </p>
                ) : null}
                <div className="board-tools">
                  <button
                    className="btn btn--sm"
                    onClick={() => nav(`/play/analysis?fen=${encodeURIComponent(g.example!.fen)}`)}
                  >
                    この局面を検討する
                  </button>
                  <span className="badge badge--brass">{g.example.solution}</span>
                </div>
              </div>
            ) : null}
          </li>
        ))}
        {list.length === 0 ? <li className="empty">該当なし</li> : null}
      </ul>
    </div>
  );
}

function OpeningDrill({
  opening,
  line,
  onBackToView,
}: {
  opening: Opening;
  line: OpeningLine;
  onBackToView: () => void;
}): React.JSX.Element {
  const [playerSide, setPlayerSide] = useState<Color>(() => defaultSideForOpening(opening));
  const [orientation, setOrientation] = useState<Color>(() => defaultSideForOpening(opening));
  const [ply, setPly] = useState(0);
  const [fen, setFen] = useState(START_FEN);
  const [lastMove, setLastMove] = useState<[string, string] | undefined>(undefined);
  const [status, setStatus] = useState<'playing' | 'wrong' | 'done'>('playing');
  const [hintText, setHintText] = useState('');
  const [showArrow, setShowArrow] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);
  const [finalAccuracy, setFinalAccuracy] = useState<number | null>(null);

  const correctRef = useRef(0);
  const wrongRef = useRef(0);
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSnapTimer = () => {
    if (snapTimerRef.current !== null) {
      clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
  };

  useEffect(() => () => clearSnapTimer(), []);

  const currentTurn: Color = ply % 2 === 0 ? 'w' : 'b';
  const isOpponentTurn = status !== 'done' && ply < line.moves.length && currentTurn !== playerSide;

  const finishDrill = (correct: number, wrong: number) => {
    const total = correct + wrong;
    const pct = total > 0 ? Math.round((correct / total) * 100) / 100 : 1;
    setStatus('done');
    setHintText('');
    setShowArrow(false);
    setFinalAccuracy(pct);
    useProgress.getState().setOpeningMastery(opening.id, pct);
  };

  // Auto-play opponent's moves after 350ms, cleaning up the timer on unmount or state change.
  useEffect(() => {
    if (status === 'done' || status === 'wrong') return;
    if (ply >= line.moves.length) return;
    const turnColor: Color = ply % 2 === 0 ? 'w' : 'b';
    if (turnColor === playerSide) return;

    const timer = setTimeout(() => {
      const c = new Chess(fen);
      const mv = c.move(line.moves[ply]);
      if (!mv) return;
      const nextPly = ply + 1;
      setFen(c.fen());
      setLastMove([mv.from, mv.to]);
      setPly(nextPly);
      setHintText('');
      setShowArrow(false);
      if (nextPly >= line.moves.length) {
        finishDrill(correctRef.current, wrongRef.current);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [ply, fen, playerSide, status, line, opening.id]);

  const restart = (nextSide: Color = playerSide) => {
    clearSnapTimer();
    setPlayerSide(nextSide);
    setOrientation(nextSide);
    setPly(0);
    setFen(START_FEN);
    setLastMove(undefined);
    setStatus('playing');
    setHintText('');
    setShowArrow(false);
    setCorrectCount(0);
    setWrongCount(0);
    setFinalAccuracy(null);
    correctRef.current = 0;
    wrongRef.current = 0;
  };

  const expectedMove = useMemo(() => {
    if (status === 'done' || ply >= line.moves.length) return null;
    try {
      const c = new Chess(fen);
      return c.move(line.moves[ply]);
    } catch {
      return null;
    }
  }, [fen, ply, line.moves, status]);

  const dests = useMemo(() => {
    if (status === 'done' || isOpponentTurn) return {};
    try {
      const c = new Chess(fen);
      const out: Record<string, string[]> = {};
      for (const m of c.moves({ verbose: true })) {
        (out[m.from] ??= []).push(m.to);
      }
      return out;
    } catch {
      return {};
    }
  }, [fen, status, isOpponentTurn]);

  const shapes = useMemo<ShapeHint[]>(() => {
    if (!showArrow || !expectedMove) return [];
    return [{ from: expectedMove.from, to: expectedMove.to, kind: 'arrow', brush: 'green' }];
  }, [showArrow, expectedMove]);

  const handleMove = (from: string, to: string, promo?: string) => {
    if (status === 'done' || isOpponentTurn || ply >= line.moves.length) return;
    clearSnapTimer();
    const c = new Chess(fen);
    const candidates = c.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
    if (candidates.length === 0) return;
    const legal = (promo ? candidates.find((m) => m.promotion === promo) : undefined) ?? candidates[0];
    const mv = c.move({ from, to, promotion: legal.promotion });
    if (!mv) return;

    const expectedSan = line.moves[ply];
    if (mv.san === expectedSan) {
      const nextCorrect = correctRef.current + 1;
      correctRef.current = nextCorrect;
      setCorrectCount(nextCorrect);
      setFen(c.fen());
      setLastMove([from, to]);
      setStatus('playing');
      setHintText('');
      setShowArrow(false);
      const nextPly = ply + 1;
      setPly(nextPly);
      if (nextPly >= line.moves.length) {
        finishDrill(nextCorrect, wrongRef.current);
      }
    } else {
      const snapFen = fen;
      const snapLast = lastMove;
      const nextWrong = wrongRef.current + 1;
      wrongRef.current = nextWrong;
      setWrongCount(nextWrong);
      setFen(c.fen());
      setLastMove([from, to]);
      setStatus('wrong');
      setShowArrow(true);
      setHintText(
        expectedMove
          ? `不正解です。ヒント: ${expectedSan}（${expectedMove.from} から ${expectedMove.to}）を試してみましょう。`
          : `不正解です。ヒント: 推奨手は ${expectedSan} です。`,
      );
      snapTimerRef.current = setTimeout(() => {
        snapTimerRef.current = null;
        setFen(snapFen);
        setLastMove(snapLast);
        setStatus('playing');
      }, 600);
    }
  };

  return (
    <div>
      <div className="board-tools board-tools--wrap" style={{ marginBottom: 'var(--sp-3)' }}>
        <Segmented
          value={playerSide}
          onChange={(side) => restart(side)}
          label="担当手番"
          options={[
            { value: 'w' as const, label: '白番で練習' },
            { value: 'b' as const, label: '黒番で練習' },
          ]}
        />
        <span className="badge num">
          手数: {ply} / {line.moves.length}
        </span>
      </div>

      {status === 'done' && finalAccuracy !== null ? (
        <div className="card card--pad" style={{ marginBottom: 'var(--sp-3)' }}>
          <p className="ok-text" style={{ margin: '0 0 var(--sp-2)' }}>
            <strong>ドリル完走（正答率 {Math.round(finalAccuracy * 100)}%）</strong>
          </p>
          <p className="dim" style={{ margin: '0 0 var(--sp-3)' }}>
            正解 {correctCount} 手 / ミス {wrongCount} 回 — 習得度を保存しました。
          </p>
          <div className="board-tools board-tools--wrap">
            <button className="btn btn--sm btn--primary" onClick={() => restart(playerSide)}>
              <Icon path={ICONS.refresh} size={15} />
              もう一度挑戦
            </button>
            <button className="btn btn--sm" onClick={onBackToView}>
              手順解説を見る
            </button>
          </div>
        </div>
      ) : null}

      {hintText ? (
        <div
          className="coach-card"
          style={{
            marginBottom: 'var(--sp-3)',
            borderColor: status === 'wrong' ? 'var(--danger)' : undefined,
          }}
        >
          <p className="coach-card__text" style={{ margin: 0 }}>
            {hintText}
          </p>
        </div>
      ) : null}

      <div className="board-col" style={{ justifyContent: 'center', marginBottom: 'var(--sp-3)' }}>
        <Board
          fen={fen}
          turn={status === 'done' || isOpponentTurn ? null : currentTurn}
          orientation={orientation}
          dests={dests}
          lastMove={lastMove}
          shapes={shapes}
          viewOnly={status === 'done' || isOpponentTurn}
          onMove={handleMove}
          ariaLabel={`${opening.name}の実践ドリル盤面`}
        />
      </div>

      <div className="board-tools board-tools--wrap" style={{ marginBottom: 'var(--sp-3)' }}>
        <button className="btn btn--sm" onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}>
          <Icon path={ICONS.flip} size={15} />
          盤面反転
        </button>
        {status !== 'done' && !isOpponentTurn && expectedMove ? (
          <button
            className="btn btn--sm"
            onClick={() => {
              setShowArrow(true);
              setHintText(
                `ヒント: ${line.moves[ply]}（${expectedMove.from} から ${expectedMove.to}）`,
              );
            }}
          >
            <Icon path={ICONS.info} size={15} />
            ヒントを見る
          </button>
        ) : null}
        <button className="btn btn--sm" onClick={() => restart(playerSide)}>
          <Icon path={ICONS.refresh} size={15} />
          最初からやり直す
        </button>
      </div>

      {ply > 0 ? (
        <div className="board-tools board-tools--wrap">
          {line.moves.slice(0, ply).map((m, i) => (
            <span key={i} className="badge">
              <span className="num" style={{ opacity: 0.7, marginRight: 4 }}>
                {i % 2 === 0 ? `${Math.floor(i / 2) + 1}.` : '..'}
              </span>
              {m}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function OpeningsPage(): React.JSX.Element {
  const [family, setFamily] = useState<OpeningFamily | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string>(OPENINGS[0]?.id ?? '');
  const [lineIndex, setLineIndex] = useState(0);
  const [mode, setMode] = useState<'view' | 'drill'>('view');
  const openingsMastery = useProgress((s) => s.openings);
  const nav = useNavigate();

  const filtered = useMemo(
    () => (family === 'all' ? OPENINGS : OPENINGS.filter((o) => o.family === family)),
    [family],
  );

  const selected = useMemo(
    () => filtered.find((o) => o.id === selectedId) ?? filtered[0],
    [filtered, selectedId],
  );

  const safeLineIndex = selected ? Math.min(lineIndex, selected.lines.length - 1) : 0;
  const line = selected?.lines[safeLineIndex];
  const mastery = selected ? (openingsMastery[selected.id] ?? 0) : 0;

  const fen = useMemo(() => {
    if (!line) return '';
    try {
      const c = new Chess();
      for (const m of line.moves) c.move(m);
      return c.fen();
    } catch {
      return '';
    }
  }, [line]);

  return (
    <div className="page page--narrow">
      <div className="page__head">
        <h1 className="page__title">定石トレーナー</h1>
        <p className="page__lede">代表的な定石の基本手順、狙い、初心者が陥りやすいミスを学びます。</p>
      </div>

      <div style={{ marginBottom: 'var(--sp-4)' }}>
        <Segmented
          value={family}
          onChange={(v) => {
            setFamily(v);
            setLineIndex(0);
            const first = v === 'all' ? OPENINGS[0] : OPENINGS.find((o) => o.family === v);
            if (first) setSelectedId(first.id);
          }}
          label="定石系統"
          options={[
            { value: 'all' as const, label: 'すべて' },
            { value: 'e4' as const, label: '1.e4 系' },
            { value: 'd4' as const, label: '1.d4 系' },
            { value: 'c4' as const, label: '1.c4 系' },
            { value: 'indian' as const, label: 'インド系' },
          ]}
        />
      </div>

      <div className="board-tools board-tools--wrap" style={{ marginBottom: 'var(--sp-3)' }}>
        {filtered.map((o) => {
          const m = openingsMastery[o.id] ?? 0;
          return (
            <button
              key={o.id}
              className={`btn btn--sm${selected?.id === o.id ? ' btn--primary' : ''}`}
              onClick={() => {
                setSelectedId(o.id);
                setLineIndex(0);
              }}
            >
              {o.name}
              {m >= 0.8 ? <Icon path={ICONS.check} size={13} /> : null}
            </button>
          );
        })}
      </div>

      {selected && line ? (
        <section className="card card--pad">
          <div className="class-card__head">
            <h2 className="class-card__title">{selected.name}</h2>
            <span className="badge badge--brass">難易度: {DIFFICULTY_LABELS[selected.difficulty]}</span>
            {mastery > 0 ? (
              <span className="badge num">習得度: {Math.round(mastery * 100)}%</span>
            ) : null}
          </div>
          <p className="dim mono" style={{ fontSize: '0.8rem', margin: '2px 0 8px' }}>
            {selected.en} ({FAMILY_LABELS[selected.family]})
          </p>
          <p style={{ marginBottom: 'var(--sp-3)' }}>{selected.summary}</p>

          <div className="board-tools board-tools--wrap" style={{ marginBottom: 'var(--sp-3)' }}>
            <Segmented
              value={mode}
              onChange={setMode}
              label="学習モード"
              options={[
                { value: 'view' as const, label: '閲覧' },
                { value: 'drill' as const, label: '実践ドリル' },
              ]}
            />
          </div>

          {selected.lines.length > 1 ? (
            <div
              className="board-tools board-tools--wrap"
              role="tablist"
              aria-label="変化ライン選択"
              style={{ marginBottom: 'var(--sp-3)' }}
            >
              {selected.lines.map((_, idx) => (
                <button
                  key={idx}
                  role="tab"
                  type="button"
                  aria-selected={safeLineIndex === idx}
                  className={`btn btn--sm${safeLineIndex === idx ? ' btn--primary' : ''}`}
                  onClick={() => setLineIndex(idx)}
                >
                  ライン {idx + 1}
                </button>
              ))}
            </div>
          ) : null}

          {mode === 'drill' ? (
            <OpeningDrill
              key={`${selected.id}-${safeLineIndex}`}
              opening={selected}
              line={line}
              onBackToView={() => setMode('view')}
            />
          ) : (
            <>
              <h3 className="card__title" style={{ marginTop: 'var(--sp-3)' }}>
                推奨手順
              </h3>
              <div className="board-tools board-tools--wrap" style={{ marginBottom: 'var(--sp-3)' }}>
                {line.moves.map((m, i) => (
                  <span key={i} className="badge">
                    <span className="num" style={{ opacity: 0.7, marginRight: 4 }}>
                      {i % 2 === 0 ? `${Math.floor(i / 2) + 1}.` : '..'}
                    </span>
                    {m}
                  </span>
                ))}
              </div>

              <h3 className="card__title" style={{ marginTop: 'var(--sp-3)' }}>
                手順の狙い
              </h3>
              <ul className="prose" style={{ paddingLeft: '1.2em', marginBottom: 'var(--sp-3)' }}>
                {line.ideas.map((idea, i) => (
                  <li key={i}>{idea}</li>
                ))}
              </ul>

              <h3 className="card__title">よくある失敗</h3>
              <ul className="prose" style={{ paddingLeft: '1.2em', marginBottom: 'var(--sp-3)' }}>
                {line.mistakes.map((mis, i) => (
                  <li key={i}>{mis}</li>
                ))}
              </ul>

              {line.transposes?.length ? (
                <>
                  <h3 className="card__title">変化・合流先</h3>
                  <div className="board-tools board-tools--wrap" style={{ marginBottom: 'var(--sp-3)' }}>
                    {line.transposes.map((t, i) => (
                      <span key={i} className="badge">
                        {t}
                      </span>
                    ))}
                  </div>
                </>
              ) : null}

              {line.counters?.length ? (
                <>
                  <h3 className="card__title">相手の有力な対抗策</h3>
                  <ul className="prose" style={{ paddingLeft: '1.2em', marginBottom: 'var(--sp-3)' }}>
                    {line.counters.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </>
              ) : null}

              <div className="board-tools board-tools--wrap" style={{ marginTop: 'var(--sp-4)' }}>
                <button className="btn btn--primary" onClick={() => setMode('drill')}>
                  <Icon path={ICONS.play} size={15} />
                  実践ドリルを始める
                </button>
                {fen ? (
                  <button
                    className="btn"
                    onClick={() => nav(`/play/analysis?fen=${encodeURIComponent(fen)}`)}
                  >
                    この定石局面を検討する
                  </button>
                ) : null}
                <Link className="btn" to="/learn">
                  学習ホームへ戻る
                </Link>
              </div>
            </>
          )}
        </section>
      ) : (
        <div className="empty">該当する定石がありません。</div>
      )}
    </div>
  );
}
