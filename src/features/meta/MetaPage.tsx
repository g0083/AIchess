/**
 * Meta page: statistics, achievements and the game archive.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Dialog, Icon, ICONS, Segmented } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { useProgress, solvedToday } from '../../store/progress';
import { useArchive, type ArchivedGame, type GameMode } from '../../store/archive';
import { ACHIEVEMENTS } from '../../content/achievements';
import { useSettings, playerName } from '../../store/settings';

type Tab = 'stats' | 'awards' | 'archive';

const MODE_LABELS: Record<GameMode, string> = {
  ai: 'AI対戦',
  p2p: 'P2P対戦',
  local: 'オフライン',
  analysis: '検討',
};

function downloadPgn(g: ArchivedGame): void {
  const safeDate = (g.date || '').slice(0, 10).replace(/[^0-9-]/g, '') || 'game';
  const safeId = g.id.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 8) || 'export';
  const filename = `chess-${safeDate}-${safeId}.pgn`;
  const blob = new Blob([g.pgn], { type: 'application/x-chess-pgn;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function MetaPage(): React.JSX.Element {
  const loc = useLocation();
  const initialTab = (loc.state as { tab?: Tab } | null)?.tab ?? 'stats';
  const [tab, setTab] = useState<Tab>(initialTab);
  const name = useSettings((s) => s.displayName);
  const me = playerName(name);
  const progress = useProgress();
  const games = useArchive((a) => a.games);
  const hydrateProgress = useProgress((p) => p.hydrate);
  const hydrateArchive = useArchive((a) => a.hydrate);

  useEffect(() => {
    const next = (loc.state as { tab?: Tab } | null)?.tab;
    if (next) setTab(next);
  }, [loc.state]);

  useEffect(() => {
    void hydrateProgress();
    void hydrateArchive();
  }, [hydrateProgress, hydrateArchive]);

  const stats = useMemo(() => {
    let aiWins = 0;
    let aiDraws = 0;
    let aiLosses = 0;
    let p2pWins = 0;
    let p2pDraws = 0;
    let p2pLosses = 0;
    let localGames = 0;

    for (const g of games) {
      if (g.mode === 'ai') {
        if (g.result === '1/2-1/2') {
          aiDraws++;
        } else if (g.won === true) {
          aiWins++;
        } else if (g.won === false) {
          aiLosses++;
        }
      } else if (g.mode === 'p2p') {
        const isWhite = g.white === me;
        const isBlack = g.black === me;
        if (g.won !== undefined || isWhite || isBlack) {
          if (g.result === '1/2-1/2') {
            p2pDraws++;
          } else if (g.won !== undefined) {
            if (g.won) p2pWins++;
            else p2pLosses++;
          } else if (isWhite) {
            if (g.result === '1-0') p2pWins++;
            else if (g.result === '0-1') p2pLosses++;
          } else if (isBlack) {
            if (g.result === '0-1') p2pWins++;
            else if (g.result === '1-0') p2pLosses++;
          }
        }
      } else if (g.mode === 'local') {
        localGames++;
      }
    }

    const wins = aiWins + p2pWins;
    const draws = aiDraws + p2pDraws;
    const losses = aiLosses + p2pLosses;
    const totalRated = wins + draws + losses;
    const winRate = totalRated > 0 ? Math.round((wins / totalRated) * 100) : null;

    return {
      aiWins,
      aiDraws,
      aiLosses,
      p2pWins,
      p2pDraws,
      p2pLosses,
      localGames,
      wins,
      draws,
      losses,
      winRate,
    };
  }, [games, me]);

  return (
    <div className="page page--narrow">
      <div className="page__head">
        <h1 className="page__title">実績</h1>
        <p className="page__lede">記録、称号、そして保存された棋譜です。</p>
      </div>

      <div style={{ marginBottom: 'var(--sp-4)' }}>
        <Segmented
          value={tab}
          onChange={setTab}
          label="表示切り替え"
          options={[
            { value: 'stats', label: '記録' },
            { value: 'awards', label: '称号' },
            { value: 'archive', label: '棋譜' },
          ]}
        />
      </div>

      {tab === 'stats' ? (
        <section className="card card--pad">
          <h2 className="card__title">記録</h2>
          <div className="kv">
            <span className="kv__k">AIラダー評価</span>
            <span className="num">{progress.aiRating}</span>
          </div>
          <div className="kv">
            <span className="kv__k">パズル評価</span>
            <span className="num">{progress.puzzleRating}</span>
          </div>
          <div className="kv">
            <span className="kv__k">連続学習日数</span>
            <span className="num">{progress.streak}</span>
          </div>
          <div className="kv">
            <span className="kv__k">今日の解答数</span>
            <span className="num">{solvedToday(progress)}</span>
          </div>
          <div className="kv">
            <span className="kv__k">勝 / 分 / 敗（AI・P2P対戦）</span>
            <span className="num">
              {stats.wins} / {stats.draws} / {stats.losses}
              {stats.winRate !== null ? `（勝率 ${stats.winRate}%）` : ''}
            </span>
          </div>
          <div className="kv">
            <span className="kv__k">AI対戦</span>
            <span className="num">
              {stats.aiWins}勝 {stats.aiDraws}分 {stats.aiLosses}敗
            </span>
          </div>
          <div className="kv">
            <span className="kv__k">P2P対戦</span>
            <span className="num">
              {stats.p2pWins}勝 {stats.p2pDraws}分 {stats.p2pLosses}敗
            </span>
          </div>
          <div className="kv">
            <span className="kv__k">オフライン2人対戦</span>
            <span className="num">{stats.localGames}局（勝敗集計外）</span>
          </div>
          <div className="kv">
            <span className="kv__k">保存棋譜</span>
            <span className="num">{games.length}</span>
          </div>
        </section>
      ) : null}

      {tab === 'awards' ? (
        <ul className="list">
          {ACHIEVEMENTS.map((a) => {
            const got = progress.achievements.includes(a.id);
            return (
              <li key={a.id} className={`card card--pad${got ? '' : ' class-card--locked'}`}>
                <div className="class-card__head">
                  <span className="class-card__title">
                    <Icon path={got ? ICONS.trophy : ICONS.info} size={15} /> {a.name}
                  </span>
                  <span className={`badge ${got ? 'badge--brass' : ''}`}>
                    {got ? '獲得' : '未獲得'}
                  </span>
                </div>
                <p className="class-card__goal">{a.description}</p>
                {!got ? <p className="dim">{a.hint}</p> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {tab === 'archive' ? <ArchiveList /> : null}
    </div>
  );
}

function ArchiveList(): React.JSX.Element {
  const toast = useToast();
  const navigate = useNavigate();
  const games = useArchive((a) => a.games);
  const toggleFavourite = useArchive((a) => a.toggleFavourite);
  const remove = useArchive((a) => a.remove);
  const [q, setQ] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const list = useMemo(
    () =>
      games.filter(
        (g) => !q || g.white.includes(q) || g.black.includes(q) || g.moves.some((m) => m.includes(q)),
      ),
    [games, q],
  );

  if (games.length === 0) {
    return (
      <div className="card card--pad">
        <p>まだ棋譜がありません。対戦をはじめましょう。</p>
        <Link className="btn btn--primary" to="/play">
          対戦をはじめる
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="row-inline" style={{ marginBottom: 'var(--sp-3)' }}>
        <input
          className="input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="棋譜を検索（相手の名前や指し手）"
          aria-label="棋譜を検索"
        />
      </div>
      <ul className="list">
        {list.map((g) => (
          <li key={g.id} className="card card--pad">
            <div className="class-card__head">
              <span className="class-card__title">
                {g.white} — {g.black}
              </span>
              <span className="badge">{MODE_LABELS[g.mode] ?? g.mode}</span>
              <span className="badge badge--brass num">{g.result}</span>
            </div>
            <p className="dim mono" style={{ fontSize: '0.8rem' }}>
              {g.moves.slice(0, 18).join(' ')}
              {g.moves.length > 18 ? ' …' : ''}
            </p>
            <div className="board-tools board-tools--wrap">
              <button
                className="btn btn--sm btn--primary"
                onClick={() => navigate('/play/analysis', { state: { pgn: g.pgn } })}
              >
                <Icon path={ICONS.play} size={15} />
                検討で開く
              </button>
              <button
                className="btn btn--sm"
                onClick={() => {
                  try {
                    downloadPgn(g);
                    toast.ok('PGNファイルを保存しました');
                  } catch {
                    toast.error('保存に失敗しました');
                  }
                }}
              >
                <Icon path={ICONS.download} size={15} />
                .pgn保存
              </button>
              <button
                className="btn btn--sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(g.pgn);
                    toast.ok('PGNをコピーしました');
                  } catch {
                    toast.error('コピーに失敗しました');
                  }
                }}
              >
                <Icon path={ICONS.copy} size={15} />
                PGNをコピー
              </button>
              <button
                className={`btn btn--sm${g.favourite ? ' btn--primary' : ''}`}
                onClick={() => toggleFavourite(g.id)}
                aria-pressed={!!g.favourite}
              >
                {g.favourite ? 'お気に入り済み' : 'お気に入り'}
              </button>
              <button className="btn btn--sm btn--danger" onClick={() => setConfirmDeleteId(g.id)}>
                <Icon path={ICONS.trash} size={15} />
                削除
              </button>
            </div>
          </li>
        ))}
        {list.length === 0 ? <li className="empty">該当なし</li> : null}
      </ul>

      <Dialog
        open={confirmDeleteId !== null}
        title="棋譜を削除しますか？"
        onClose={() => setConfirmDeleteId(null)}
        footer={
          <>
            <button className="btn" onClick={() => setConfirmDeleteId(null)}>
              やめる
            </button>
            <button
              className="btn btn--danger"
              onClick={() => {
                if (confirmDeleteId !== null) {
                  remove(confirmDeleteId);
                  toast.ok('棋譜を削除しました');
                }
                setConfirmDeleteId(null);
              }}
            >
              削除する
            </button>
          </>
        }
      >
        <p>この棋譜を削除します。この操作は取り消せません。</p>
      </Dialog>
    </div>
  );
}