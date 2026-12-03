/**
 * AI match setup: difficulty, personality, side, clock, engine, hints, and starting position.
 * Every control writes straight into the persisted settings store.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Chess } from 'chess.js';
import { useSettings } from '../../store/settings';
import { LEVELS, PERSONALITIES, getLevel, levelName, type LevelId } from '../../ai/profile';
import { CLOCK_PRESETS } from '../../chess/clock';
import { Icon, ICONS, Field, Segmented, Slider, Switch } from '../../components/ui';
import { useToast } from '../../components/Toast';

type StartMode = 'standard' | 'handicap' | 'custom';
type HandicapId = 'pawn' | 'knight' | 'rook' | 'queen';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

interface HandicapPreset {
  id: HandicapId;
  label: string;
  noteWhiteHuman: string;
  noteBlackHuman: string;
  /** FEN when human is White (AI drops a Black piece). */
  blackDroppedFen: string;
  /** FEN when human is Black (AI drops a White piece). */
  whiteDroppedFen: string;
}

const HANDICAP_PRESETS: HandicapPreset[] = [
  {
    id: 'pawn',
    label: 'ポーン落ち',
    noteWhiteHuman: 'AI側（黒）の f7 ポーンを落として開始します。',
    noteBlackHuman: 'AI側（白）の f2 ポーンを落として開始します。',
    blackDroppedFen: 'rnbqkbnr/ppppp1pp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    whiteDroppedFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPP1PP/RNBQKBNR w KQkq - 0 1',
  },
  {
    id: 'knight',
    label: 'ナイト落ち',
    noteWhiteHuman: 'AI側（黒）の b8 ナイトを落として開始します。',
    noteBlackHuman: 'AI側（白）の b1 ナイトを落として開始します。',
    blackDroppedFen: 'r1bqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    whiteDroppedFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/R1BQKBNR w KQkq - 0 1',
  },
  {
    id: 'rook',
    label: 'ルーク落ち',
    noteWhiteHuman: 'AI側（黒）の a8 ルークを落として開始します。',
    noteBlackHuman: 'AI側（白）の a1 ルークを落として開始します。',
    blackDroppedFen: '1nbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQk - 0 1',
    whiteDroppedFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NBQKBNR w Kkq - 0 1',
  },
  {
    id: 'queen',
    label: 'クイーン落ち',
    noteWhiteHuman: 'AI側（黒）の d8 クイーンを落として開始します。',
    noteBlackHuman: 'AI側（白）の d1 クイーンを落として開始します。',
    blackDroppedFen: 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    whiteDroppedFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1',
  },
];

function validateFen(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const c = new Chess(trimmed);
    if (c.isGameOver()) return null;
    return c.fen();
  } catch {
    return null;
  }
}

export function AiSetupPage(): React.JSX.Element {
  const nav = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const ai = useSettings((s) => s.ai);
  const setAi = useSettings((s) => s.setAi);
  const fullEngineReady = useSettings((s) => s.fullEngineReady);
  const clockPresetId = useSettings((s) => s.clockPresetId);
  const setSetting = useSettings((s) => s.set);

  const incomingStartFen = useMemo(() => {
    const raw = (location.state as { startFen?: unknown } | null)?.startFen;
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
  }, [location.state]);

  const [showCustom, setShowCustom] = useState(ai.level === 'custom');
  const [startMode, setStartMode] = useState<StartMode>(() =>
    incomingStartFen ? 'custom' : 'standard',
  );
  const [handicapId, setHandicapId] = useState<HandicapId>('pawn');
  const [customFen, setCustomFen] = useState<string>(() => incomingStartFen ?? START_FEN);

  useEffect(() => {
    if (!incomingStartFen) return;
    setStartMode('custom');
    setCustomFen(incomingStartFen);
  }, [incomingStartFen]);

  const spec = getLevel(ai.level);
  const needsFull = (spec.needsFullEngine || ai.engine === 'full') && !fullEngineReady;

  const selectedHandicap = useMemo(
    () => HANDICAP_PRESETS.find((p) => p.id === handicapId) ?? HANDICAP_PRESETS[0],
    [handicapId],
  );

  const customFenValid = useMemo(() => validateFen(customFen) !== null, [customFen]);

  const start = () => {
    if (needsFull) {
      toast.error('このレベルにはフル版エンジン（99MB）が必要です。設定画面からダウンロードしてください。');
      return;
    }

    if (startMode === 'standard') {
      nav('/play/ai/game');
      return;
    }

    if (startMode === 'handicap') {
      if (ai.side === 'random') {
        setAi({ side: 'white' });
      }
      const startFen =
        ai.side === 'black'
          ? selectedHandicap.whiteDroppedFen
          : selectedHandicap.blackDroppedFen;
      nav('/play/ai/game', { state: { startFen } });
      return;
    }

    const validated = validateFen(customFen);
    if (!validated) {
      toast.error('カスタムFENの形式が不正か、すでに終局した局面です。');
      return;
    }
    nav('/play/ai/game', { state: { startFen: validated } });
  };

  return (
    <div className="page page--narrow">
      <div className="page__head">
        <h1 className="page__title">AI対戦の設定</h1>
        <p className="page__lede">
          強さだけでなく、性格や開始局面、ヒント、エンジンまで細かく指定できます。
        </p>
      </div>

      <section className="card card--pad" style={{ marginBottom: 'var(--sp-4)' }}>
        <h2 className="card__title">
          <Icon path={ICONS.bolt} size={18} />
          難易度
        </h2>
        <div className="level-list">
          {LEVELS.map((l) => (
            <button
              key={l.id}
              className={`level-item${ai.level === l.id ? ' level-item--on' : ''}`}
              onClick={() => setAi({ level: l.id as LevelId })}
            >
              <span className="level-item__name">{l.name}</span>
              <span className="level-item__elo num">{l.elo > 0 ? `約${l.elo}` : '—'}</span>
              <span className="level-item__note">{l.note}</span>
            </button>
          ))}
          <button
            className={`level-item${ai.level === 'custom' ? ' level-item--on' : ''}`}
            onClick={() => {
              setAi({ level: 'custom' });
              setShowCustom(true);
            }}
          >
            <span className="level-item__name">カスタム</span>
            <span className="level-item__elo num">—</span>
            <span className="level-item__note">数値を自分で調整します。</span>
          </button>
        </div>

        {ai.level === 'custom' || showCustom ? (
          <CustomBox />
        ) : null}
      </section>

      <section className="card card--pad" style={{ marginBottom: 'var(--sp-4)' }}>
        <h2 className="card__title">性格</h2>
        <div className="level-list">
          {PERSONALITIES.map((p) => (
            <button
              key={p.id}
              className={`level-item${ai.personality === p.id ? ' level-item--on' : ''}`}
              onClick={() => setAi({ personality: p.id })}
            >
              <span className="level-item__name">{p.name}</span>
              <span className="level-item__note">{p.description}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="card card--pad" style={{ marginBottom: 'var(--sp-4)' }}>
        <h2 className="card__title">開始局面</h2>
        <Field label="開始方法">
          <Segmented
            value={startMode}
            onChange={(v) => setStartMode(v)}
            options={[
              { value: 'standard', label: '通常開始' },
              { value: 'handicap', label: '駒落ち' },
              { value: 'custom', label: 'カスタム FEN' },
            ]}
          />
        </Field>

        {startMode === 'handicap' ? (
          <>
            <Field
              label="落とす駒（ハンディキャップ）"
              hint={
                ai.side === 'black'
                  ? selectedHandicap.noteBlackHuman
                  : ai.side === 'random'
                    ? `${selectedHandicap.noteWhiteHuman}（手番がランダムの場合は先手・白固定で開始します）`
                    : selectedHandicap.noteWhiteHuman
              }
            >
              <Segmented
                value={handicapId}
                onChange={(v) => setHandicapId(v)}
                options={HANDICAP_PRESETS.map((p) => ({
                  value: p.id,
                  label: p.label,
                }))}
              />
            </Field>
          </>
        ) : null}

        {startMode === 'custom' ? (
          <Field
            label="カスタム FEN"
            hint={
              customFenValid
                ? '指定した局面からAI対戦を開始します。'
                : '有効な対局中のFEN文字列を入力してください（終局済み局面は指定できません）。'
            }
          >
            <input
              className="input input--mono"
              value={customFen}
              onChange={(e) => setCustomFen(e.target.value)}
              placeholder={START_FEN}
              aria-label="カスタム FEN"
            />
          </Field>
        ) : null}
      </section>

      <section className="card card--pad" style={{ marginBottom: 'var(--sp-4)' }}>
        <h2 className="card__title">対戦の条件</h2>
        <Field label="手番">
          <Segmented
            value={ai.side}
            onChange={(v) => setAi({ side: v })}
            options={[
              { value: 'white', label: '先手（白）' },
              { value: 'black', label: '後手（黒）' },
              { value: 'random', label: 'ランダム' },
            ]}
          />
        </Field>
        <Field label="持ち時間">
          <select
            className="select"
            value={clockPresetId}
            onChange={(e) => setSetting('clockPresetId', e.target.value)}
          >
            {CLOCK_PRESETS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="エンジン"
          hint="軽量版は1.8MBでオフラインでも動作します。フル版は99MBのダウンロードが必要です。"
        >
          <Segmented
            value={ai.engine}
            onChange={(v) => setAi({ engine: v })}
            options={[
              { value: 'lite', label: '軽量版' },
              { value: 'full', label: 'フル版' },
            ]}
          />
        </Field>
        {ai.engine === 'full' && !fullEngineReady ? (
          <button className="btn btn--block" onClick={() => nav('/settings?engine=full')}>
            <Icon path={ICONS.download} size={15} />
            フル版をダウンロードする
          </button>
        ) : null}
      </section>

      <section className="card card--pad" style={{ marginBottom: 'var(--sp-4)' }}>
        <h2 className="card__title">ヒントと分析</h2>
        <Field label="ヒントの強さ" hint="評価と候補手だけが表示され、答えは出ません。">
          <Segmented
            value={String(ai.hintLevel) as '0' | '1' | '2' | '3'}
            onChange={(v) => setAi({ hintLevel: Number(v) as 0 | 1 | 2 | 3 })}
            options={[
              { value: '0', label: 'なし' },
              { value: '1', label: '評価のみ' },
              { value: '2', label: '候補手' },
              { value: '3', label: '次の一手' },
            ]}
          />
        </Field>
        <Switch
          label="指し手を評価して、悪手や疑問手を指摘する"
          checked={ai.blunderDetection}
          onChange={(v) => setAi({ blunderDetection: v })}
        />
        <Switch
          label="エンジンが考えている間は時計を止める"
          checked={ai.clockStopsOnEngine}
          onChange={(v) => setAi({ clockStopsOnEngine: v })}
        />
      </section>

      <div className="sticky-actions">
        <button className="btn btn--primary btn--lg btn--block" onClick={start}>
          {levelName(ai.level)}と対戦する
        </button>
      </div>
    </div>
  );
}

function CustomBox(): React.JSX.Element {
  const ai = useSettings((s) => s.ai);
  const setAi = useSettings((s) => s.setAi);
  const type = ai.custom.budgetType;
  const boundsFor = (t: 'depth' | 'time' | 'nodes') =>
    t === 'depth'
      ? { min: 1, max: 40, step: 1 }
      : t === 'time'
        ? { min: 100, max: 10_000, step: 100 }
        : { min: 10_000, max: 5_000_000, step: 10_000 };
  const bounds = boundsFor(type);

  return (
    <div className="custom-box">
      <Field label="探索方法">
        <select
          className="select"
          value={type}
          onChange={(e) => {
            const nextType = e.target.value as 'depth' | 'time' | 'nodes';
            const nextBounds = boundsFor(nextType);
            const clampedValue = Math.min(
              nextBounds.max,
              Math.max(nextBounds.min, ai.custom.budgetValue),
            );
            setAi({
              custom: { ...ai.custom, budgetType: nextType, budgetValue: clampedValue },
            });
          }}
        >
          <option value="depth">深さ（手数）</option>
          <option value="time">時間（ミリ秒）</option>
          <option value="nodes">探索ノード数</option>
        </select>
      </Field>
      <Slider
        label="探索量"
        value={ai.custom.budgetValue}
        min={bounds.min}
        max={bounds.max}
        step={bounds.step}
        onChange={(v) => setAi({ custom: { ...ai.custom, budgetValue: v } })}
      />
      <Slider
        label="候補手の幅（MultiPV）"
        value={ai.custom.multiPv}
        min={1}
        max={8}
        onChange={(v) => setAi({ custom: { ...ai.custom, multiPv: v } })}
      />
      <Slider
        label="弱い手を出す確率"
        value={Math.round(ai.custom.blendChance * 100)}
        min={0}
        max={90}
        suffix="％"
        onChange={(v) => setAi({ custom: { ...ai.custom, blendChance: v / 100 } })}
      />
      <Slider
        label="弱い手とみなす幅"
        value={ai.custom.blendWindow}
        min={0}
        max={300}
        suffix="cp"
        onChange={(v) => setAi({ custom: { ...ai.custom, blendWindow: v } })}
      />
      <Slider
        label="指し手の多様性（ランダム度）"
        value={ai.custom.temperature}
        min={0}
        max={200}
        onChange={(v) => setAi({ custom: { ...ai.custom, temperature: v } })}
      />
    </div>
  );
}
