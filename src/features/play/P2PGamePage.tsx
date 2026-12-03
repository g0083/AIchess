/**
 * The P2P game screen, shared by host and guest.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Board } from '../../components/Board';
import { MoveList } from '../../components/MoveList';
import { Dialog, Icon, ICONS } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { QrInvite } from '../../p2p/QrCode';
import { useP2P, type HostSideChoice } from '../../p2p/useP2P';
import {
  formatRoomCode,
  nameInitial,
  normaliseRoomCode,
  sanitizeDisplayName,
} from '../../p2p/roomCodes';
import { clockById, formatClock } from '../../chess/clock';
import { materialSummary, PIECE_JA, type Color } from '../../chess/rules';
import { useArchive, buildPgn } from '../../store/archive';
import { useProgress } from '../../store/progress';
import { playerName, useSettings } from '../../store/settings';

const QUICK_CHATS = [
  'よろしくお願いします',
  'ありがとうございました',
  'もう一局お願いします',
] as const;

interface NavState {
  room?: string;
  whiteName?: string;
  blackName?: string;
  clockPresetId?: string;
  hostSide?: HostSideChoice;
}

export function P2PGamePage({ role }: { role: 'host' | 'guest' }): React.JSX.Element {
  const nav = useNavigate();
  const loc = useLocation();
  const [params] = useSearchParams();
  const toast = useToast();
  const st = (loc.state ?? {}) as NavState;

  const savedDisplayName = useSettings((s) => s.displayName);
  const savedClockPresetId = useSettings((s) => s.clockPresetId);
  const confirmResign = useSettings((s) => s.confirmResign);

  const code = normaliseRoomCode(st.room ?? params.get('room') ?? '') ?? '';
  const rawSide = st.hostSide ?? params.get('side');
  const hostSide: HostSideChoice =
    rawSide === 'b' || rawSide === 'random' ? rawSide : 'w';
  const fallbackName = playerName(savedDisplayName);
  const myName =
    sanitizeDisplayName(
      role === 'host' ? (st.whiteName ?? fallbackName) : (st.blackName ?? fallbackName),
    ) || (role === 'host' ? 'ホスト' : 'ゲスト');
  const clockPresetId = st.clockPresetId ?? savedClockPresetId ?? 'sudoku-10-5';
  const clockCfg = useMemo(() => clockById(clockPresetId), [clockPresetId]);
  const saveGame = useArchive((s) => s.save);
  const addGame = useProgress((s) => s.addGame);

  const initialOrientation: Color = role === 'host' ? (hostSide === 'b' ? 'b' : 'w') : 'b';
  const [orientation, setOrientation] = useState<Color>(initialOrientation);
  const [draft, setDraft] = useState('');
  const [inviteOpen, setInviteOpen] = useState(true);
  const [resignOpen, setResignOpen] = useState(false);
  const [finishDismissed, setFinishDismissed] = useState(false);
  // Captured so the finish callback can read the latest peer name, side and spectator state.
  const peerRef = useRef('接続中');
  const myColorRef = useRef<Color>(initialOrientation);
  const isSpectatorRef = useRef(false);
  const chatListRef = useRef<HTMLDivElement | null>(null);

  const p2p = useP2P({
    code,
    role,
    myName,
    hostSide: role === 'host' ? hostSide : undefined,
    clock: clockCfg,
    clockPresetId,
    onFinish: (result, moves, reason) => {
      if (!isSpectatorRef.current) {
        addGame();
        const iWon =
          (result === '1-0' && myColorRef.current === 'w') ||
          (result === '0-1' && myColorRef.current === 'b');
        const won = result === '1/2-1/2' ? undefined : iWon;
        if (iWon) {
          (
            useProgress.getState() as { unlockAchievement?: (id: string) => void }
          ).unlockAchievement?.('p2p-win');
        }
        const peer = peerRef.current;
        const white = myColorRef.current === 'w' ? myName : peer;
        const black = myColorRef.current === 'w' ? peer : myName;
        saveGame({
          mode: 'p2p',
          date: new Date().toISOString(),
          white,
          black,
          result,
          won,
          pgn: buildPgn({
            event: 'P2P対戦',
            white,
            black,
            result,
            moves: moves.map((m) => m.san),
          }),
          moves: moves.map((m) => m.san),
        });
      }
      toast.ok(reason);
    },
  });

  useEffect(() => {
    peerRef.current = p2p.peer?.name ?? '接続中';
  }, [p2p.peer]);

  useEffect(() => {
    isSpectatorRef.current = p2p.isSpectator;
  }, [p2p.isSpectator]);

  useEffect(() => {
    myColorRef.current = p2p.myColor;
    setOrientation(p2p.myColor);
  }, [p2p.myColor]);

  useEffect(() => {
    if (!p2p.finished) setFinishDismissed(false);
  }, [p2p.finished]);

  useEffect(() => {
    const el = chatListRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [p2p.chat]);

  const peerName = p2p.peer?.name ?? '接続中';
  const whiteName = p2p.isSpectator
    ? p2p.hostColor === 'w'
      ? peerName
      : 'ゲスト'
    : p2p.myColor === 'w'
      ? myName
      : peerName;
  const blackName = p2p.isSpectator
    ? p2p.hostColor === 'b'
      ? peerName
      : 'ゲスト'
    : p2p.myColor === 'w'
      ? peerName
      : myName;
  const summary = materialSummary(p2p.moves);

  if (!code) {
    return (
      <div className="page page--narrow">
        <p>ルームコードがありません。</p>
        <button className="btn btn--primary" onClick={() => nav('/play/online')}>
          P2P対戦を開く
        </button>
      </div>
    );
  }

  const handleLeave = () => {
    p2p.close(true);
    nav('/play/online');
  };

  const handleResignClick = () => {
    if (confirmResign) setResignOpen(true);
    else p2p.resign();
  };

  const hasPlayedOwnMove = p2p.moves.some((m) => m.color === p2p.myColor);
  const dotVariant = p2p.status === 'reconnecting' ? 'connecting' : p2p.status;

  const blackCard = (
    <PlayerCard
      name={blackName}
      side="b"
      active={p2p.turn === 'b' && !p2p.finished}
      you={!p2p.isSpectator && p2p.myColor === 'b'}
      summary={summary.black}
      time={formatClock(p2p.clockRead('b'))}
    />
  );

  const whiteCard = (
    <PlayerCard
      name={whiteName}
      side="w"
      active={p2p.turn === 'w' && !p2p.finished}
      you={!p2p.isSpectator && p2p.myColor === 'w'}
      summary={summary.white}
      time={formatClock(p2p.clockRead('w'))}
    />
  );

  return (
    <>
      <div className="game-shell">
        <div className="game-shell__players">
          {orientation === 'w' ? (
            <>
              {blackCard}
              {whiteCard}
            </>
          ) : (
            <>
              {whiteCard}
              {blackCard}
            </>
          )}
        </div>

        <div className="game-shell__board">
          <div className="board-col">
            <Board
              fen={p2p.displayFen}
              turn={p2p.turn}
              myColor={p2p.isSpectator ? null : p2p.myColor}
              orientation={orientation}
              dests={p2p.dests}
              lastMove={p2p.lastMove ?? undefined}
              check={p2p.inCheck}
              allowPremove={!p2p.isSpectator && !p2p.finished && p2p.ready}
              viewOnly={p2p.isSpectator || p2p.finished || !p2p.ready}
              onMove={(f, t, promo) => p2p.play(f, t, promo)}
            />
          </div>
        </div>

        <div className="game-shell__side">
          <div className="card card--pad">
            <div className="p2p-status">
              <span className={`p2p-dot p2p-dot--${dotVariant}`} aria-hidden="true" />
              <span>{p2p.statusText}</span>
              {p2p.pingMs !== null ? <span className="dim num">{p2p.pingMs}ms</span> : null}
              <span className="badge badge--brass num">{formatRoomCode(code)}</span>
              {p2p.spectatorCount > 0 ? (
                <span className="badge num" aria-label={`観戦者 ${p2p.spectatorCount} 人`}>
                  観戦 {p2p.spectatorCount}
                </span>
              ) : null}
            </div>
            {p2p.isSpectator ? (
              <div
                role="status"
                aria-live="polite"
                style={{
                  padding: 'var(--sp-2) var(--sp-3)',
                  marginBottom: 'var(--sp-2)',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--paper-sunken)',
                  borderLeft: '3px solid var(--info)',
                  fontSize: 'var(--fs-sm)',
                }}
              >
                <strong>観戦モード（読み取り専用）</strong>
                <div className="dim">
                  この対局は既に2人のプレイヤーが参加しているため、観戦のみ可能です。
                </div>
              </div>
            ) : null}
            {p2p.reconnectSecondsLeft !== null ? (
              <div
                role="status"
                aria-live="polite"
                style={{
                  padding: 'var(--sp-2) var(--sp-3)',
                  marginBottom: 'var(--sp-2)',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--paper-sunken)',
                  borderLeft: '3px solid var(--warn)',
                  fontSize: 'var(--fs-sm)',
                }}
              >
                <strong>相手が切断されました</strong>
                <div className="dim">
                  再接続を待っています（残り{' '}
                  <span className="num">{p2p.reconnectSecondsLeft}</span> 秒・時計一時停止中）
                </div>
              </div>
            ) : null}
            {p2p.statusDetail ? <p className="dim">{p2p.statusDetail}</p> : null}
            <div className="board-tools board-tools--wrap">
              <button
                className="btn btn--sm"
                onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
              >
                <Icon path={ICONS.flip} size={15} />
                反転
              </button>
              {!p2p.isSpectator ? (
                <>
                  <button
                    className="btn btn--sm"
                    onClick={p2p.requestTakeback}
                    disabled={
                      p2p.finished ||
                      !p2p.ready ||
                      !hasPlayedOwnMove ||
                      p2p.takebackState !== 'none'
                    }
                  >
                    {p2p.takebackState === 'sent' ? '待った申請中' : '待った申請'}
                  </button>
                  <button
                    className="btn btn--sm"
                    onClick={handleResignClick}
                    disabled={p2p.finished || !p2p.ready}
                  >
                    投了
                  </button>
                  <button
                    className="btn btn--sm"
                    onClick={p2p.offerDraw}
                    disabled={p2p.finished || !p2p.ready || p2p.drawOfferState !== 'none'}
                  >
                    {p2p.drawOfferState === 'sent' ? '引き分け申請中' : '引き分け'}
                  </button>
                  {p2p.finished ? (
                    <button
                      className="btn btn--sm btn--primary"
                      onClick={p2p.requestRematch}
                      disabled={!p2p.ready || p2p.rematchState !== 'none'}
                    >
                      {p2p.rematchState === 'sent' ? '再戦申請中' : '再戦'}
                    </button>
                  ) : null}
                </>
              ) : null}
              <button className="btn btn--sm" onClick={handleLeave}>
                やめる
              </button>
            </div>
          </div>

          {role === 'host' && !p2p.ready ? (
            <div className="card card--pad">
              <div
                className="row-inline"
                style={{
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: inviteOpen ? 'var(--sp-3)' : 0,
                }}
              >
                <h3 className="card__title" style={{ marginBottom: 0 }}>
                  <Icon path={ICONS.share} size={16} />
                  相手を招待
                </h3>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => setInviteOpen((v) => !v)}
                >
                  {inviteOpen ? '閉じる' : 'QRを表示'}
                </button>
              </div>
              {inviteOpen ? <QrInvite code={code} /> : null}
            </div>
          ) : null}

          <div className="card card--pad">
            <h3 className="card__title">指し手</h3>
            <MoveList moves={p2p.moves} cursor={p2p.cursor} onSelect={p2p.setCursor} />
          </div>

          <div className="card card--pad">
            <div
              className="row-inline"
              style={{
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 'var(--sp-2)',
              }}
            >
              <h3 className="card__title" style={{ marginBottom: 0 }}>
                チャット
                {p2p.unreadChat > 0 ? (
                  <span
                    className="badge badge--danger num"
                    style={{ marginLeft: 8 }}
                    aria-label={`未読メッセージ ${p2p.unreadChat} 件`}
                  >
                    未読 {p2p.unreadChat}
                  </span>
                ) : null}
              </h3>
              {p2p.unreadChat > 0 ? (
                <button type="button" className="btn btn--sm" onClick={p2p.clearUnreadChat}>
                  既読にする
                </button>
              ) : null}
            </div>
            <div
              ref={chatListRef}
              className="chat"
              onClick={() => {
                if (p2p.unreadChat > 0) p2p.clearUnreadChat();
              }}
            >
              {p2p.chat.length === 0 ? (
                <p className="empty">メッセージはまだありません</p>
              ) : (
                p2p.chat.map((c) => (
                  <div key={c.id} className={`chat__line${c.mine ? ' chat__line--mine' : ''}`}>
                    <span className="chat__name">{c.name}</span>
                    <span>{c.text}</span>
                  </div>
                ))
              )}
            </div>
            {!p2p.isSpectator ? (
              <>
                <div className="board-tools board-tools--wrap" style={{ marginBottom: 'var(--sp-2)' }}>
                  {QUICK_CHATS.map((phrase) => (
                    <button
                      key={phrase}
                      type="button"
                      className="btn btn--sm"
                      disabled={!p2p.ready}
                      onClick={() => {
                        p2p.clearUnreadChat();
                        p2p.sendChat(phrase);
                      }}
                    >
                      {phrase}
                    </button>
                  ))}
                </div>
                <div className="row-inline">
                  <input
                    className="input"
                    value={draft}
                    maxLength={500}
                    placeholder="メッセージ"
                    aria-label="メッセージ"
                    disabled={!p2p.ready}
                    onFocus={() => {
                      if (p2p.unreadChat > 0) p2p.clearUnreadChat();
                    }}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && p2p.ready && draft.trim()) {
                        p2p.sendChat(draft);
                        setDraft('');
                      }
                    }}
                  />
                  <button
                    className="btn"
                    disabled={!p2p.ready || !draft.trim()}
                    onClick={() => {
                      p2p.sendChat(draft);
                      setDraft('');
                    }}
                  >
                    送信
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <Dialog
        open={resignOpen}
        title="投了しますか"
        onClose={() => setResignOpen(false)}
        footer={
          <>
            <button className="btn" onClick={() => setResignOpen(false)}>
              キャンセル
            </button>
            <button
              className="btn btn--primary"
              onClick={() => {
                setResignOpen(false);
                p2p.resign();
              }}
            >
              投了する
            </button>
          </>
        }
      >
        <p>この対局を投了します。よろしいですか？</p>
      </Dialog>

      <Dialog
        open={p2p.takebackState === 'received'}
        title="待ったの申し出"
        onClose={p2p.declineTakeback}
        footer={
          <>
            <button className="btn" onClick={p2p.declineTakeback}>
              辞退する
            </button>
            <button className="btn btn--primary" onClick={p2p.acceptTakeback}>
              承認する
            </button>
          </>
        }
      >
        <p>相手が待った（直前の手を取り消す）を申し出ています。</p>
      </Dialog>

      <Dialog
        open={p2p.drawOfferState === 'received'}
        title="引き分けの申し出"
        onClose={p2p.declineDraw}
        footer={
          <>
            <button className="btn" onClick={p2p.declineDraw}>
              辞退する
            </button>
            <button className="btn btn--primary" onClick={p2p.acceptDraw}>
              受け入れる
            </button>
          </>
        }
      >
        <p>相手が引き分けを申し出ています。</p>
      </Dialog>

      <Dialog
        open={p2p.rematchState === 'received'}
        title="再戦の申し出"
        onClose={p2p.declineRematch}
        footer={
          <>
            <button className="btn" onClick={p2p.declineRematch}>
              やめる
            </button>
            <button className="btn btn--primary" onClick={p2p.acceptRematch}>
              再戦する
            </button>
          </>
        }
      >
        <p>相手が再戦を求めています。</p>
      </Dialog>

      <Dialog
        open={p2p.finished && !finishDismissed && p2p.rematchState !== 'received'}
        title="対局終了"
        onClose={() => setFinishDismissed(true)}
        footer={
          <>
            <button className="btn" onClick={() => setFinishDismissed(true)}>
              盤面を見る
            </button>
            <button className="btn" onClick={handleLeave}>
              やめる
            </button>
            {!p2p.isSpectator ? (
              <button
                className="btn btn--primary"
                onClick={p2p.requestRematch}
                disabled={!p2p.ready || p2p.rematchState !== 'none'}
              >
                {p2p.rematchState === 'sent' ? '再戦申請中' : '再戦'}
              </button>
            ) : null}
          </>
        }
      >
        <p className="result-title">{p2p.finishedReason}</p>
      </Dialog>
    </>
  );
}

function PlayerCard({
  name,
  side,
  active,
  you,
  summary,
  time,
}: {
  name: string;
  side: Color;
  active: boolean;
  you: boolean;
  summary: { role: 'p' | 'n' | 'b' | 'r' | 'q' | 'k'; count: number }[];
  time: string;
}): React.JSX.Element {
  return (
    <div className={`player-card${active ? ' player-card--active' : ''}`}>
      <span className={`avatar avatar--${side}`} aria-hidden="true">
        {nameInitial(name)}
      </span>
      <span className="player-card__body">
        <span className="player-card__name">
          {name}
          {you ? (
            <span className="badge badge--brass" style={{ marginLeft: 6 }}>
              あなた
            </span>
          ) : null}
        </span>
        {summary.length > 0 ? (
          <span className="player-card__sub">
            {summary.map((s) => `${PIECE_JA[s.role].slice(0, 3)}×${s.count}`).join(' ')}
          </span>
        ) : null}
      </span>
      <span className="clock">
        <span className="clock__time">{time}</span>
      </span>
    </div>
  );
}
