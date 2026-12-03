/**
 * Move list with SAN, navigation, and mistake markers.
 * Pairs are rendered as "1. 白手 黒手" rows, which is how Japanese players read.
 */
import { useEffect, useRef } from 'react';
import type { GradedMove } from '../chess/session';
import { formatSan } from '../chess/notation';
import { useSettings, type NotationLang } from '../store/settings';

export function MoveList({
  moves,
  cursor,
  onSelect,
}: {
  moves: GradedMove[];
  /** 0 = initial position, n = after n moves. */
  cursor: number;
  onSelect: (index: number) => void;
}): React.JSX.Element {
  const listRef = useRef<HTMLDivElement | null>(null);
  const notationLang = useSettings((s) => s.notationLang);

  // Scroll only inside the move list container so the board never scrolls out of view.
  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    if (cursor === moves.length) {
      container.scrollTop = container.scrollHeight;
      return;
    }
    const active = container.querySelector<HTMLElement>('[aria-current="true"]');
    if (!active) return;
    const top = active.offsetTop - container.offsetTop;
    const bottom = top + active.offsetHeight;
    if (top < container.scrollTop) {
      container.scrollTop = top;
    } else if (bottom > container.scrollTop + container.clientHeight) {
      container.scrollTop = bottom - container.clientHeight;
    }
  }, [cursor, moves.length]);

  if (moves.length === 0) {
    return <div className="empty">まだ指していません</div>;
  }

  const rows: React.JSX.Element[] = [];
  let startIndex = 0;
  let moveNo = 1;

  if (moves[0]?.color === 'b') {
    rows.push(
      <div className="movelist__row" key={moveNo}>
        <span className="movelist__num">{moveNo}.</span>
        <span className="movelist__move movelist__move--empty">...</span>
        <MoveButton
          move={moves[0]}
          index={1}
          cursor={cursor}
          notationLang={notationLang}
          onSelect={onSelect}
        />
      </div>,
    );
    startIndex = 1;
    moveNo = 2;
  }

  for (let i = startIndex; i < moves.length; i += 2) {
    const w = moves[i];
    const b = moves[i + 1];
    const currentMoveNo = moveNo;
    moveNo += 1;
    rows.push(
      <div className="movelist__row" key={currentMoveNo}>
        <span className="movelist__num">{currentMoveNo}.</span>
        <MoveButton
          move={w}
          index={i + 1}
          cursor={cursor}
          notationLang={notationLang}
          onSelect={onSelect}
        />
        {b ? (
          <MoveButton
            move={b}
            index={i + 2}
            cursor={cursor}
            notationLang={notationLang}
            onSelect={onSelect}
          />
        ) : (
          <span className="movelist__move movelist__move--empty" />
        )}
      </div>,
    );
  }

  return (
    <div className="movelist" ref={listRef}>
      <button
        type="button"
        className="btn btn--sm btn--ghost"
        onClick={() => onSelect(0)}
        aria-current={cursor === 0}
      >
        初期局面
      </button>
      {rows}
    </div>
  );
}

function MoveButton({
  move,
  index,
  cursor,
  notationLang,
  onSelect,
}: {
  move: GradedMove;
  index: number;
  cursor: number;
  notationLang: NotationLang;
  onSelect: (i: number) => void;
}): React.JSX.Element {
  const isCurrent = cursor === index;
  return (
    <button
      type="button"
      className="movelist__move"
      data-grade={move.grade}
      aria-current={isCurrent}
      onClick={() => onSelect(index)}
    >
      {formatSan(move.san, notationLang)}
    </button>
  );
}

/** A compact move navigator for analysis mode. */
export function PlyNav({
  cursor,
  total,
  onSelect,
}: {
  cursor: number;
  total: number;
  onSelect: (i: number) => void;
}): React.JSX.Element {
  return (
    <div className="board-tools">
      <button type="button" className="btn btn--sm" onClick={() => onSelect(0)} disabled={cursor === 0}>
        最初
      </button>
      <button
        type="button"
        className="btn btn--sm"
        onClick={() => onSelect(cursor - 1)}
        disabled={cursor === 0}
      >
        前
      </button>
      <span className="board-tools__pos num">
        {cursor} / {total}
      </span>
      <button
        type="button"
        className="btn btn--sm"
        onClick={() => onSelect(cursor + 1)}
        disabled={cursor >= total}
      >
        次
      </button>
      <button
        type="button"
        className="btn btn--sm"
        onClick={() => onSelect(total)}
        disabled={cursor >= total}
      >
        最後
      </button>
    </div>
  );
}
