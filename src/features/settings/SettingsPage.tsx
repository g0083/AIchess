/**
 * Settings: appearance, play, engine, public link and data.
 * Also hosts the opt-in download for the 99 MB engine.
 */
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Dialog, Field, Icon, ICONS, Segmented, Switch } from '../../components/ui';
import { InstallCard } from '../../components/InstallCard';
import {
  useSettings,
  sanitizeName,
  type ThemeId,
  type PieceSetId,
  type NotationLang,
  type Settings,
} from '../../store/settings';
import {
  LEVELS,
  PERSONALITIES,
  type AiConfig,
  type EngineVariant,
  type HintLevel,
  type LevelId,
  type PersonalityId,
  type SideChoice,
} from '../../ai/profile';
import { useProgress } from '../../store/progress';
import { useArchive, type ArchivedGame } from '../../store/archive';
import { getPublicOrigin, setPublicOriginOverride, getPublicOriginOverride } from '../../config/site';
import { useToast } from '../../components/Toast';
import { engineUrl } from '../../ai/stockfish';

interface BackupPayload {
  version: 1;
  exportedAt: string;
  settings?: Partial<Settings>;
  progress?: Record<string, unknown>;
  games?: ArchivedGame[];
}

const VALID_LEVELS = new Set<LevelId>([...LEVELS.map((l) => l.id), 'custom']);
const VALID_PERSONALITIES = new Set<PersonalityId>(PERSONALITIES.map((p) => p.id));
const VALID_SIDES = new Set<SideChoice>(['white', 'black', 'random']);
const VALID_ENGINES = new Set<EngineVariant>(['lite', 'full']);
const VALID_HINT_LEVELS = new Set<HintLevel>([0, 1, 2, 3]);
const VALID_BUDGET_TYPES = new Set<AiConfig['custom']['budgetType']>(['depth', 'time', 'nodes']);

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finiteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function extractSettingsSnapshot(state: Settings): Omit<Settings, 'fullEngineReady'> {
  return {
    theme: state.theme,
    pieceSet: state.pieceSet,
    notationLang: state.notationLang,
    showCoordinates: state.showCoordinates,
    highlightLastMove: state.highlightLastMove,
    showMoveHints: state.showMoveHints,
    sound: state.sound,
    autoFlip: state.autoFlip,
    confirmResign: state.confirmResign,
    coachExplanation: state.coachExplanation,
    showThreats: state.showThreats,
    highlightHanging: state.highlightHanging,
    displayName: state.displayName,
    clockPresetId: state.clockPresetId,
    ai: state.ai,
  };
}

function sanitizeAiConfig(rawAi: Record<string, unknown>, base: AiConfig): AiConfig {
  const next: AiConfig = {
    level: base.level,
    custom: { ...base.custom },
    personality: base.personality,
    side: base.side,
    engine: base.engine,
    hintLevel: base.hintLevel,
    blunderDetection: base.blunderDetection,
    clockStopsOnEngine: base.clockStopsOnEngine,
  };

  if (typeof rawAi.level === 'string' && VALID_LEVELS.has(rawAi.level as LevelId)) {
    next.level = rawAi.level as LevelId;
  }
  if (
    typeof rawAi.personality === 'string' &&
    VALID_PERSONALITIES.has(rawAi.personality as PersonalityId)
  ) {
    next.personality = rawAi.personality as PersonalityId;
  }
  if (typeof rawAi.side === 'string' && VALID_SIDES.has(rawAi.side as SideChoice)) {
    next.side = rawAi.side as SideChoice;
  }
  if (typeof rawAi.engine === 'string' && VALID_ENGINES.has(rawAi.engine as EngineVariant)) {
    next.engine = rawAi.engine as EngineVariant;
  }
  if (typeof rawAi.hintLevel === 'number' && VALID_HINT_LEVELS.has(rawAi.hintLevel as HintLevel)) {
    next.hintLevel = rawAi.hintLevel as HintLevel;
  }
  if (typeof rawAi.blunderDetection === 'boolean') {
    next.blunderDetection = rawAi.blunderDetection;
  }
  if (typeof rawAi.clockStopsOnEngine === 'boolean') {
    next.clockStopsOnEngine = rawAi.clockStopsOnEngine;
  }

  if (isPlainRecord(rawAi.custom)) {
    const rawCustom = rawAi.custom;
    if (
      typeof rawCustom.budgetType === 'string' &&
      VALID_BUDGET_TYPES.has(rawCustom.budgetType as AiConfig['custom']['budgetType'])
    ) {
      next.custom.budgetType = rawCustom.budgetType as AiConfig['custom']['budgetType'];
    }
    const budgetValue = finiteNumber(rawCustom.budgetValue);
    if (budgetValue !== null) {
      next.custom.budgetValue = Math.max(1, Math.min(1_000_000, Math.round(budgetValue)));
    }
    const multiPv = finiteNumber(rawCustom.multiPv);
    if (multiPv !== null) {
      next.custom.multiPv = Math.max(1, Math.min(10, Math.round(multiPv)));
    }
    const blendChance = finiteNumber(rawCustom.blendChance);
    if (blendChance !== null) {
      next.custom.blendChance = Math.max(0, Math.min(1, blendChance));
    }
    const blendWindow = finiteNumber(rawCustom.blendWindow);
    if (blendWindow !== null) {
      next.custom.blendWindow = Math.max(0, Math.min(500, Math.round(blendWindow)));
    }
    const temperature = finiteNumber(rawCustom.temperature);
    if (temperature !== null) {
      next.custom.temperature = Math.max(0, Math.min(500, Math.round(temperature)));
    }
  }

  return next;
}

function sanitizeSettingsPatch(raw: Record<string, unknown>): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (raw.theme === 'washi' || raw.theme === 'sepia' || raw.theme === 'ink') {
    out.theme = raw.theme;
  }
  if (raw.pieceSet === 'classic' || raw.pieceSet === 'ink') {
    out.pieceSet = raw.pieceSet;
  }
  if (raw.notationLang === 'ja' || raw.notationLang === 'en') {
    out.notationLang = raw.notationLang;
  }
  if (typeof raw.showCoordinates === 'boolean') out.showCoordinates = raw.showCoordinates;
  if (typeof raw.highlightLastMove === 'boolean') out.highlightLastMove = raw.highlightLastMove;
  if (typeof raw.showMoveHints === 'boolean') out.showMoveHints = raw.showMoveHints;
  if (typeof raw.sound === 'boolean') out.sound = raw.sound;
  if (typeof raw.autoFlip === 'boolean') out.autoFlip = raw.autoFlip;
  if (typeof raw.confirmResign === 'boolean') out.confirmResign = raw.confirmResign;
  if (typeof raw.coachExplanation === 'boolean') out.coachExplanation = raw.coachExplanation;
  if (typeof raw.showThreats === 'boolean') out.showThreats = raw.showThreats;
  if (typeof raw.highlightHanging === 'boolean') out.highlightHanging = raw.highlightHanging;
  if (typeof raw.displayName === 'string') out.displayName = sanitizeName(raw.displayName);
  if (typeof raw.clockPresetId === 'string' && raw.clockPresetId.trim()) {
    out.clockPresetId = raw.clockPresetId;
  }
  if (isPlainRecord(raw.ai)) {
    out.ai = sanitizeAiConfig(raw.ai, useSettings.getState().ai);
  }
  return out;
}

function parseBackupJson(text: string): BackupPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainRecord(parsed)) return null;
  if (parsed.version !== 1) return null;

  const hasSettings = parsed.settings !== undefined;
  const hasProgress = parsed.progress !== undefined;
  const hasGames = parsed.games !== undefined;
  if (!hasSettings && !hasProgress && !hasGames) return null;

  if (hasSettings && !isPlainRecord(parsed.settings)) return null;
  if (hasProgress && !isPlainRecord(parsed.progress)) return null;
  if (hasGames && !Array.isArray(parsed.games)) return null;

  return {
    version: 1,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : '',
    settings: hasSettings ? sanitizeSettingsPatch(parsed.settings as Record<string, unknown>) : undefined,
    progress: hasProgress ? (parsed.progress as Record<string, unknown>) : undefined,
    games: hasGames ? (parsed.games as ArchivedGame[]) : undefined,
  };
}

export function SettingsPage(): React.JSX.Element {
  const [params] = useSearchParams();
  const toast = useToast();
  const s = useSettings();
  const hydrateProgress = useProgress((p) => p.hydrate);
  const resetProgress = useProgress((p) => p.reset);
  const importProgressSnapshot = useProgress((p) => p.importSnapshot);
  const hydrateArchive = useArchive((a) => a.hydrate);
  const importArchiveGames = useArchive((a) => a.importGames);
  const clearArchive = useArchive((a) => a.clear);
  const games = useArchive((a) => a.games);

  const [nameInput, setNameInput] = useState(s.displayName);
  const [origin, setOrigin] = useState(getPublicOriginOverride());
  const [confirmReset, setConfirmReset] = useState(false);
  const [fullOpen, setFullOpen] = useState(params.get('engine') === 'full');
  const [pendingBackup, setPendingBackup] = useState<BackupPayload | null>(null);
  const [restoring, setRestoring] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void hydrateProgress();
    void hydrateArchive();
  }, [hydrateProgress, hydrateArchive]);

  useEffect(() => {
    setNameInput(s.displayName);
  }, [s.displayName]);

  const commitName = () => {
    const cleaned = sanitizeName(nameInput);
    setNameInput(cleaned);
    s.set('displayName', cleaned);
  };

  const handleExportBackup = async () => {
    await Promise.all([hydrateProgress(), hydrateArchive()]);
    const st = useSettings.getState();
    const pr = useProgress.getState();
    const ar = useArchive.getState();

    const payload = {
      version: 1 as const,
      exportedAt: new Date().toISOString(),
      settings: extractSettingsSnapshot(st),
      progress: {
        streak: pr.streak,
        lastActiveDay: pr.lastActiveDay,
        puzzleRating: pr.puzzleRating,
        puzzleDeviation: pr.puzzleDeviation,
        aiRating: pr.aiRating,
        lessons: pr.lessons,
        unlockedClass: pr.unlockedClass,
        classTests: pr.classTests,
        openings: pr.openings,
        cards: pr.cards,
        achievements: pr.achievements,
        daily: pr.daily,
        gamesToday: pr.gamesToday,
        gamesDay: pr.gamesDay,
        totalGames: pr.totalGames,
      },
      games: ar.games,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `shogiya-chess-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.ok('バックアップを書き出しました');
  };

  const handleBackupFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      if (!parsed) {
        toast.error('バックアップファイルの形式が正しくありません');
        return;
      }
      setPendingBackup(parsed);
    } catch {
      toast.error('ファイルの読み込みに失敗しました');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingBackup || restoring) return;
    setRestoring(true);
    try {
      if (pendingBackup.settings && Object.keys(pendingBackup.settings).length > 0) {
        s.patch(pendingBackup.settings);
      }
      if (pendingBackup.progress) {
        await importProgressSnapshot(pendingBackup.progress);
      }
      if (pendingBackup.games) {
        await importArchiveGames(pendingBackup.games);
      }
      setPendingBackup(null);
      toast.ok('バックアップから復元しました');
    } catch {
      toast.error('バックアップの復元に失敗しました');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="page page--narrow">
      <div className="page__head">
        <h1 className="page__title">設定</h1>
        <p className="page__lede">見た目、対戦、エンジン、公開リンクを設定します。</p>
      </div>

      <section className="card card--pad" style={{ marginBottom: 'var(--sp-4)' }}>
        <h2 className="card__title">
          <Icon path={ICONS.people} size={18} />
          表示名
        </h2>
        <Field label="あなたの名前" hint="P2P対戦の相手の画面に表示されます。24文字まで。">
          <input
            className="input"
            value={nameInput}
            placeholder="ゲスト"
            maxLength={24}
            onChange={(e) => setNameInput(e.target.value.slice(0, 24))}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitName();
                e.currentTarget.blur();
              }
            }}
          />
        </Field>
      </section>

      <section className="card card--pad" style={{ marginBottom: 'var(--sp-4)' }}>
        <h2 className="card__title">見た目</h2>
        <Field label="テーマ">
          <Segmented
            value={s.theme}
            onChange={(v) => s.set('theme', v as ThemeId)}
            options={[
              { value: 'washi', label: '和紙' },
              { value: 'sepia', label: 'セピア' },
              { value: 'ink', label: '墨' },
            ]}
          />
        </Field>
        <Field label="駒デザイン">
          <Segmented
            value={s.pieceSet}
            onChange={(v) => s.set('pieceSet', v as PieceSetId)}
            options={[
              { value: 'classic', label: 'クラシック' },
              { value: 'ink', label: '墨風' },
            ]}
          />
        </Field>
        <Field label="棋譜表記" hint="棋譜の駒表記を日本語または英語SANから選べます。">
          <Segmented
            value={s.notationLang}
            onChange={(v) => s.set('notationLang', v as NotationLang)}
            options={[
              { value: 'ja', label: '日本語' },
              { value: 'en', label: '英語SAN' },
            ]}
          />
        </Field>
        <Switch
          label="座標を表示する"
          checked={s.showCoordinates}
          onChange={(v) => s.set('showCoordinates', v)}
        />
        <Switch
          label="直前の手をハイライトする"
          checked={s.highlightLastMove}
          onChange={(v) => s.set('highlightLastMove', v)}
        />
        <Switch
          label="指せるマスを点滅表示する"
          checked={s.showMoveHints}
          onChange={(v) => s.set('showMoveHints', v)}
        />
        <Switch label="演出音を使う" checked={s.sound} onChange={(v) => s.set('sound', v)} />
        <Switch
          label="小さい画面では盤面を自動反転する"
          checked={s.autoFlip}
          onChange={(v) => s.set('autoFlip', v)}
        />
        <Switch
          label="投了の確認を出す"
          checked={s.confirmResign}
          onChange={(v) => s.set('confirmResign', v)}
        />
      </section>

      <section className="card card--pad" style={{ marginBottom: 'var(--sp-4)' }}>
        <h2 className="card__title">
          <Icon path={ICONS.learn} size={18} />
          初心者サポート
        </h2>
        <Switch
          label="ヒント時にAIコーチの詳しい理由・狙いを表示する"
          checked={s.coachExplanation}
          onChange={(v) => s.set('coachExplanation', v)}
        />
        <Switch
          label="相手の危険な狙いや王手の脅威を警告する"
          checked={s.showThreats}
          onChange={(v) => s.set('showThreats', v)}
        />
        <Switch
          label="味方の無防備な駒（守られていない駒）を盤上で注意表示する"
          checked={s.highlightHanging}
          onChange={(v) => s.set('highlightHanging', v)}
        />
      </section>

      <section className="card card--pad" style={{ marginBottom: 'var(--sp-4)' }}>
        <h2 className="card__title">
          <Icon path={ICONS.cloud} size={18} />
          公開リンク
        </h2>
        <p className="dim" style={{ fontSize: '0.8rem' }}>
          現在の共有先: <span className="mono">{getPublicOrigin()}</span>
        </p>
        <Field
          label="公開リンクの指定"
          hint="空欄のときは、このブラウザの現在地のアドレスを使います。QRの参加リンクに反映されます。"
        >
          <div className="row-inline">
            <input
              className="input input--mono"
              value={origin}
              placeholder="https://example.com"
              onChange={(e) => setOrigin(e.target.value)}
            />
            <button
              className="btn"
              onClick={() => {
                setPublicOriginOverride(origin);
                toast.ok('公開リンクを保存しました');
              }}
            >
              保存
            </button>
          </div>
        </Field>
        <p className="field__hint">
          サーバに置く public/app-config.json でも同じ指定ができます。ビルドし直す必要はありません。
        </p>
      </section>

      <section className="card card--pad" style={{ marginBottom: 'var(--sp-4)' }}>
        <h2 className="card__title">
          <Icon path={ICONS.bolt} size={18} />
          エンジン
        </h2>
        <p className="dim" style={{ fontSize: '0.85rem', marginBottom: 'var(--sp-2)' }}>
          軽量版（約1.8MB）はオフラインで動作します。フル版（約99MB）は任意でダウンロードでき、
          最上級と最強の段、および詳細な検討が使えるようになります。
        </p>
        <div className="board-tools">
          <button className="btn" onClick={() => setFullOpen(true)}>
            <Icon path={ICONS.download} size={15} />
            フル版の管理
          </button>
          <span className="badge">{s.fullEngineReady ? '追加済み' : '未ダウンロード'}</span>
        </div>
      </section>

      <div style={{ marginBottom: 'var(--sp-4)' }}>
        <InstallCard />
      </div>

      <section className="card card--pad" style={{ marginBottom: 'var(--sp-4)' }}>
        <h2 className="card__title">
          <Icon path={ICONS.download} size={18} />
          データのバックアップ・復元
        </h2>
        <p className="dim" style={{ fontSize: '0.85rem', marginBottom: 'var(--sp-3)' }}>
          現在の設定、学習進捗・実績・レーティング、保存された棋譜一覧を JSON ファイルに保存したり、
          別の端末やブラウザへ復元したりできます。
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={(e) => void handleBackupFileChange(e)}
        />
        <div className="board-tools board-tools--wrap">
          <button className="btn" onClick={() => void handleExportBackup()}>
            <Icon path={ICONS.download} size={15} />
            バックアップを書き出す（JSON）
          </button>
          <button className="btn" onClick={() => fileInputRef.current?.click()}>
            <Icon path={ICONS.share} size={15} />
            バックアップから復元（JSON）
          </button>
        </div>
      </section>

      <section className="card card--pad">
        <h2 className="card__title">データ</h2>
        <div className="kv">
          <span className="kv__k">保存されている棋譜</span>
          <span className="num">{games.length}</span>
        </div>
        <div className="board-tools board-tools--wrap">
          <button className="btn btn--danger" onClick={() => setConfirmReset(true)}>
            <Icon path={ICONS.trash} size={15} />
            すべてのデータを初期化
          </button>
        </div>
      </section>

      <FullEngineDialog
        open={fullOpen}
        onClose={() => setFullOpen(false)}
        ready={s.fullEngineReady}
        onReady={() => s.set('fullEngineReady', true)}
      />

      <Dialog
        open={pendingBackup !== null}
        title="バックアップから復元しますか？"
        onClose={() => {
          if (!restoring) setPendingBackup(null);
        }}
        footer={
          <>
            <button className="btn" disabled={restoring} onClick={() => setPendingBackup(null)}>
              やめる
            </button>
            <button
              className="btn btn--primary"
              disabled={restoring}
              onClick={() => void handleConfirmRestore()}
            >
              {restoring ? '復元中...' : '復元する'}
            </button>
          </>
        }
      >
        <p style={{ marginBottom: 'var(--sp-2)' }}>
          選択したバックアップファイルの内容（設定・学習進捗・棋譜）をこの端末へ取り込みます。
        </p>
        {pendingBackup ? (
          <div className="dim" style={{ fontSize: '0.85rem' }}>
            {pendingBackup.exportedAt ? (
              <div>書き出し日時: {pendingBackup.exportedAt}</div>
            ) : null}
            <div>
              含まれるデータ:
              {[
                pendingBackup.settings ? '設定' : '',
                pendingBackup.progress ? '学習進捗・実績' : '',
                pendingBackup.games ? `棋譜 ${pendingBackup.games.length} 件` : '',
              ]
                .filter(Boolean)
                .join(' / ')}
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={confirmReset}
        title="初期化しますか？"
        onClose={() => setConfirmReset(false)}
        footer={
          <>
            <button className="btn" onClick={() => setConfirmReset(false)}>
              やめる
            </button>
            <button
              className="btn btn--danger"
              onClick={async () => {
                s.reset();
                await clearArchive();
                await resetProgress();
                setPublicOriginOverride('');
                setOrigin('');
                setConfirmReset(false);
                toast.ok('初期化しました');
              }}
            >
              初期化する
            </button>
          </>
        }
      >
        <p>設定、棋譜、学習の進捗がすべて消えます。この操作は取り消せません。</p>
      </Dialog>
    </div>
  );
}

function FullEngineDialog({
  open,
  onClose,
  ready,
  onReady,
}: {
  open: boolean;
  onClose: () => void;
  ready: boolean;
  onReady: () => void;
}): React.JSX.Element {
  const toast = useToast();
  const [pct, setPct] = useState(0);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      abort.current?.abort();
    }
  }, [open]);

  useEffect(() => () => abort.current?.abort(), []);

  const handleClose = () => {
    abort.current?.abort();
    onClose();
  };

  const download = async () => {
    setBusy(true);
    setPct(0);
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const jsUrl = engineUrl('full', 'js');
      const wasmUrl = engineUrl('full', 'wasm');

      const jsRes = await fetch(jsUrl, { signal: ctrl.signal });
      if (!jsRes.ok) throw new Error(`HTTP ${jsRes.status}`);
      const jsBuf = await jsRes.arrayBuffer();

      const res = await fetch(wasmUrl, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const total = Number(res.headers.get('content-length') ?? 0);
      const reader = res.body?.getReader();
      if (!reader) throw new Error('ダウンロードできません');
      const chunks: Uint8Array[] = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.length;
          setPct(total ? Math.round((received / total) * 100) : -1);
        }
      }

      if (typeof caches !== 'undefined') {
        const wasmBytes = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
          wasmBytes.set(chunk, offset);
          offset += chunk.length;
        }
        const cache = await caches.open('chess-engines');
        await cache.put(
          jsUrl,
          new Response(jsBuf, {
            headers: {
              'Content-Type': jsRes.headers.get('content-type') || 'application/javascript',
            },
          }),
        );
        await cache.put(
          wasmUrl,
          new Response(wasmBytes, {
            headers: {
              'Content-Type': res.headers.get('content-type') || 'application/wasm',
            },
          }),
        );
      }

      onReady();
      toast.ok('フル版を追加しました');
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      toast.error(`ダウンロードに失敗しました: ${(e as Error).message}`);
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  return (
    <Dialog open={open} title="フル版エンジン" onClose={handleClose}>
      <p>
        フル版は約99MBあります。ダウンロードには時間がかかり、携帯のデータ量を消費します。
        軽量版だけでもすべての学習モードとAI対戦が利用できます。
      </p>
      {ready ? <p className="ok-text">フル版はすでに追加されています。</p> : null}
      {busy ? (
        <div className="progress" style={{ marginTop: 'var(--sp-3)' }}>
          <div
            className="progress__bar progress__bar--brass"
            style={{ width: `${pct < 0 ? 100 : Math.max(3, pct)}%` }}
          />
        </div>
      ) : null}
      <div className="board-tools">
        <button className="btn btn--primary" onClick={() => void download()} disabled={busy}>
          <Icon path={ICONS.download} size={15} />
          {busy ? (pct < 0 ? 'ダウンロード中' : `ダウンロード中 (${pct}%)`) : 'ダウンロードする'}
        </button>
        {busy ? (
          <button className="btn" onClick={() => abort.current?.abort()}>
            中止
          </button>
        ) : null}
      </div>
    </Dialog>
  );
}