/**
 * Pass-and-play game screen.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { GameView } from '../../components/GameView';
import { MoveList } from '../../components/MoveList';
import { Dialog } from '../../components/ui';
import { useSession } from '../../chess/session';
import { clockById } from '../../chess/clock';
import { useSettings } from '../../store/settings';
import { useArchive, buildPgn } from '../../store/archive';
import { useProgress } from '../../store/progress';
import type { Color } from '../../chess/rules';

interface State {
  whiteName: string;
  blackName: string;
  dualClock: boolean;
  tabletop: boolean;
}

type ConfirmAction = 'resign' | 'draw' | 'exit' | null;

export function LocalGamePage(): React.JSX.Element {
  const nav = useNavigate();
  const loc = useLocation();
  const state = (loc.state ?? {}) as Partial<State>;
  const whiteName = state.whiteName ?? '白';
  const blackName = state.blackName ?? '黒';
  const dualClock = state.dualClock ?? true;
  const tabletop = state.tabletop ?? false;

  const clockPresetId = useSettings((s) => s.clockPresetId);
  const confirmResign = useSettings((s) => s.confirmResign);
  const autoFlip = useSettings((s) => s.autoFlip);
  const clockCfg = useMemo(() => clockById(clockPresetId), [clockPresetId]);
  const saveGame = useArchive((s) => s.save);
  const addGame = useProgress((s) => s.addGame);

  const [orientation, setOrientation] = useState<Color>('w');
  const orientationRef = useRef(orientation);
  orientationRef.current = orientation;
  const [finished, setFinished] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [clockPaused, setClockPaused] = useState(false);
  const [flipping, setFlipping] = useState(false);

  const session = useSession({
    clock: dualClock ? clockCfg : undefined,
    humanColor: undefined,
    ai: null,
    onGameEnd: () => setFinished(true),
  });

  useEffect(() => {
    session.clock?.start();
  }, [session.clock]);

  useEffect(() => {
    if (session.result.over) {
      setClockPaused(false);
    }
  }, [session.result.over]);

  useEffect(() => {
    if (clockPaused && session.clock?.runningSide() !== null) {
      setClockPaused(false);
    }
  }, [session.ply, clockPaused, session.clock]);

  useEffect(() => {
    if (!autoFlip || tabletop || session.result.over) {
      setFlipping(false);
      return;
    }
    if (orientationRef.current === session.turn) {
      setFlipping(false);
      return;
    }
    setFlipping(true);
    const timer = window.setTimeout(() => {
      setOrientation(session.turn);
      setFlipping(false);
    }, 350);
    return () => {
      window.clearTimeout(timer);
      setFlipping(false);
    };
  }, [autoFlip, tabletop, session.turn, session.result.over]);

  useEffect(() => {
    if (!finished || saved) return;
    setSaved(true);
    addGame();
    const w = session.result.winner;
    const result = session.result.agreed && !w ? '1/2-1/2' : w === 'w' ? '1-0' : w === 'b' ? '0-1' : '*';
    saveGame({
      mode: 'local',
      date: new Date().toISOString(),
      white: whiteName,
      black: blackName,
      result,
      pgn: buildPgn({
        event: 'オフライン2人対戦',
        white: whiteName,
        black: blackName,
        result,
        moves: session.moves.map((m) => m.san),
        timeControl: clockPresetId,
      }),
      moves: session.moves.map((m) => m.san),
    });
  }, [finished, saved]);

  const currentPlayerName = session.turn === 'w' ? whiteName : blackName;

  const handleConfirm = () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (action === 'resign') {
      session.resign();
    } else if (action === 'draw') {
      session.offerDraw();
    } else if (action === 'exit') {
      nav('/play/local');
    }
  };

  const gameView = (
    <GameView
      session={session}
      orientation={orientation}
      onFlip={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
      youAre={null}
      showClocks={dualClock}
      allowHint={false}
      locked={clockPaused || flipping}
      white={{ name: whiteName, sub: '先手', tint: 'w' }}
      black={{ name: blackName, sub: '後手', tint: 'b' }}
      panel={
        <div className="card card--pad">
          <h3 className="card__title">指し手</h3>
          <MoveList moves={session.moves} cursor={session.cursor} onSelect={session.setCursor} />
        </div>
      }
      actions={
        <div className="board-tools board-tools--wrap">
          {dualClock ? (
            <button
              type="button"
              className={`btn btn--sm${clockPaused ? ' btn--primary' : ''}`}
              disabled={session.result.over}
              onClick={() => {
                if (clockPaused) {
                  session.clock?.resume(session.turn);
                  session.refreshClock();
                  setClockPaused(false);
                } else {
                  session.clock?.pause();
                  session.refreshClock();
                  setClockPaused(true);
                }
              }}
            >
              {clockPaused ? '再開' : '一時停止'}
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn--sm"
            disabled={session.result.over}
            onClick={() => {
              if (confirmResign) {
                setConfirmAction('resign');
              } else {
                session.resign();
              }
            }}
          >
            投了
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setConfirmAction('draw')}
            disabled={session.result.over}
          >
            引き分け
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => session.undo()}
            disabled={session.ply === 0 || session.result.over}
          >
            1手戻す
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => {
              if (!session.result.over && session.ply > 0) {
                setConfirmAction('exit');
              } else {
                nav('/play/local');
              }
            }}
          >
            やめる
          </button>
        </div>
      }
    />
  );

  return (
    <>
      {tabletop ? <div className="game-shell--tabletop">{gameView}</div> : gameView}

      <Dialog
        open={confirmAction !== null}
        title={
          confirmAction === 'resign'
            ? '投了の確認'
            : confirmAction === 'draw'
              ? '引き分けの確認'
              : '対局を終了しますか？'
        }
        onClose={() => setConfirmAction(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setConfirmAction(null)}>
              キャンセル
            </button>
            <button type="button" className="btn btn--primary" onClick={handleConfirm}>
              {confirmAction === 'resign'
                ? '投了する'
                : confirmAction === 'draw'
                  ? '引き分けにする'
                  : 'やめる'}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          {confirmAction === 'resign'
            ? `${currentPlayerName}が投了します。よろしいですか？`
            : confirmAction === 'draw'
              ? '両者の合意で引き分けとして対局を終了しますか？'
              : '現在の対局は保存されません。設定画面に戻りますか？'}
        </p>
      </Dialog>

      <Dialog
        open={finished}
        title="対局終了"
        onClose={() => setFinished(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => nav('/play/local')}>
              設定に戻る
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setFinished(false);
                setSaved(false);
                setClockPaused(false);
                setFlipping(false);
                setOrientation('w');
                session.reset();
              }}
            >
              もう一度
            </button>
          </>
        }
      >
        <p className="result-title">
          {session.result.winner === 'w'
            ? `${whiteName}の勝ち`
            : session.result.winner === 'b'
              ? `${blackName}の勝ち`
              : '引き分け'}
        </p>
        <p className="dim">{session.result.reason}</p>
      </Dialog>
    </>
  );
}
