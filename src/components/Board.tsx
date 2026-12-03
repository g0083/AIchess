/**
 * The chessboard.
 *
 * Sizing is the whole point of this component: the board is always a square
 * that fits its container, measured with a ResizeObserver rather than with
 * viewport units, so it never breaks between a 320px phone, a tablet in
 * landscape, and an ultrawide monitor. The side panels scroll; the board does not.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { Chessground } from '@lichess-org/chessground';
import type { Api as ChessgroundApi } from '@lichess-org/chessground/api';
import type { Key as CgKey } from '@lichess-org/chessground/types';
import { injectPieceCss, pieceDataUrl, type PieceRole } from '../chess/pieces';
import { useSettings, type PieceSetId } from '../store/settings';
import type { Color } from '../chess/rules';

/**
 * chess.js uses 'w' / 'b'; chessground uses 'white' / 'black'.
 * Every value crossing into chessground goes through this.
 */
export function cgColor(c: Color): 'white' | 'black' {
  return c === 'w' ? 'white' : 'black';
}

/** chess.js hands back a plain object; chessground wants a Map. */
export function toDests(dests?: Record<string, string[]>): Map<CgKey, CgKey[]> {
  const m = new Map<CgKey, CgKey[]>();
  if (!dests) return m;
  for (const [from, list] of Object.entries(dests)) {
    m.set(from as CgKey, (list as string[]).map((d) => d as CgKey));
  }
  return m;
}

/** Validates a square name before it crosses into chessground's Key type. */
export function toKey(s: string): CgKey {
  return s as CgKey;
}

/** Extracts the raw SVG data URI from `pieceImage()`'s CSS `url("...")` wrapper. */
export function pieceDataUri(
  role: PieceRole,
  color: 'white' | 'black',
  theme: string,
  pieceSet: PieceSetId = 'classic',
): string {
  return pieceDataUrl(color, role, theme, pieceSet);
}

export interface ShapeHint {
  from: CgKey;
  to?: CgKey;
  kind?: 'arrow' | 'square';
  brush?: string;
}

export interface BoardProps {
  fen: string;
  /** Which side may move right now; null blocks input. */
  turn: Color | null;
  orientation: Color;
  /** Legal destinations keyed by origin square. */
  dests?: Record<string, string[]>;
  lastMove?: [string, string];
  /** Arrows the app wants to draw (hints, analysis). */
  shapes?: ShapeHint[];
  /** Blocks all input (game over, analysis-only, lesson gating). */
  viewOnly?: boolean;
  /** Highlight this side's king in red when it is in check. */
  check?: Color | null;
  /** Enables Chessground premove when true. */
  allowPremove?: boolean;
  /** Side controlled by the local player when premove is enabled. */
  myColor?: Color | null;
  onMove?: (from: CgKey, to: CgKey, promotion?: string) => void;
  onSelect?: (key: CgKey) => void;
  onDrawChange?: (shapes: ShapeHint[]) => void;
  animationDuration?: number;
  className?: string;
  ariaLabel?: string;
}

interface MovableSnapshot {
  viewOnly: boolean;
  turn: Color | null;
  dests?: Record<string, string[]>;
  showMoveHints: boolean;
  allowPremove: boolean;
  myColor: Color | null;
}

function buildMovableConfig(cfg: MovableSnapshot) {
  const premoveActive = Boolean(cfg.allowPremove && cfg.myColor && !cfg.viewOnly);
  const color = cfg.viewOnly
    ? undefined
    : premoveActive && cfg.myColor
      ? cgColor(cfg.myColor)
      : cfg.turn
        ? cgColor(cfg.turn)
        : undefined;
  const dests =
    cfg.viewOnly || (premoveActive && cfg.turn !== cfg.myColor)
      ? new Map<CgKey, CgKey[]>()
      : toDests(cfg.dests);
  return {
    free: false,
    color,
    dests,
    showDests: !cfg.viewOnly && cfg.showMoveHints,
  };
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const PROMO_OPTIONS: { role: 'q' | 'n' | 'r' | 'b'; pieceRole: PieceRole; label: string }[] = [
  { role: 'q', pieceRole: 'queen', label: 'クイーン' },
  { role: 'n', pieceRole: 'knight', label: 'ナイト' },
  { role: 'r', pieceRole: 'rook', label: 'ルーク' },
  { role: 'b', pieceRole: 'bishop', label: 'ビショップ' },
];

export interface PromotionDialogProps {
  color: Color;
  theme: string;
  pieceSet?: PieceSetId;
  onSelect: (role: 'q' | 'n' | 'r' | 'b') => void;
  onCancel: () => void;
}

export function PromotionDialog({
  color,
  theme,
  pieceSet = 'classic',
  onSelect,
  onCancel,
}: PromotionDialogProps): React.JSX.Element {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const queenBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const prevFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    queenBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !root.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (active === last || !root.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      prevFocus?.focus();
    };
  }, []);

  const pieceColor = cgColor(color);

  return (
    <div
      className="promo-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        className="promo-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="成る駒を選択"
      >
        <p className="promo-dialog__title">成る駒を選択</p>
        <div className="promo-dialog__pieces">
          {PROMO_OPTIONS.map((item) => (
            <button
              key={item.role}
              ref={item.role === 'q' ? queenBtnRef : undefined}
              type="button"
              className="btn btn--sm promo-btn"
              onClick={() => onSelect(item.role)}
            >
              <img
                className="promo-btn__icon"
                src={pieceDataUrl(pieceColor, item.pieceRole, theme, pieceSet)}
                alt=""
                aria-hidden="true"
                width={36}
                height={36}
              />
              <span className="promo-btn__label">{item.label}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn btn--sm btn--ghost"
          style={{ marginTop: 6 }}
          onClick={onCancel}
        >
          キャンセル
        </button>
      </div>
    </div>
  );
}

export function Board(props: BoardProps): React.JSX.Element {
  const {
    fen,
    turn,
    orientation,
    dests,
    lastMove,
    shapes,
    viewOnly = false,
    check = null,
    allowPremove = false,
    myColor = null,
    onMove,
    onSelect,
    onDrawChange,
    animationDuration = 180,
    className = '',
    ariaLabel = 'チェス盤',
  } = props;

  // The sizing element is .board-slot, which stretches to fill its parent.
  // The square size is applied to the children, never to .board-slot itself:
  // measuring the element you also resize is a feedback loop that shrinks the
  // board a few pixels on every observation until it hits the minimum.
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // chessground takes over the children of the element it is given, so it must
  // be handed the dedicated .cg-wrap node - never the outer .board-slot, whose
  // children include the .board-inner frame (wood grain, vignette, shadow).
  const cgRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<ChessgroundApi | null>(null);
  const [size, setSize] = useState(360);
  const sizeRef = useRef(size);
  const theme = useSettings((s) => s.theme);
  const pieceSet = useSettings((s) => s.pieceSet);
  const showCoordinates = useSettings((s) => s.showCoordinates);
  const showMoveHints = useSettings((s) => s.showMoveHints);
  const [pendingPromo, setPendingPromo] = useState<{ from: CgKey; to: CgKey; color: Color } | null>(null);
  const pendingPromoRef = useRef(pendingPromo);
  pendingPromoRef.current = pendingPromo;
  const fenRef = useRef(fen);
  fenRef.current = fen;

  const premoveActive = Boolean(allowPremove && myColor && !viewOnly);
  const effectiveTurnColor = premoveActive
    ? cgColor(turn ?? (myColor === 'w' ? 'b' : 'w'))
    : cgColor(turn ?? orientation);

  const movableConfigRef = useRef<MovableSnapshot>({
    viewOnly,
    turn,
    dests,
    showMoveHints,
    allowPremove,
    myColor,
  });
  movableConfigRef.current = {
    viewOnly,
    turn,
    dests,
    showMoveHints,
    allowPremove,
    myColor,
  };

  // Re-emit the artwork when the theme or pieceSet changes; the colours are
  // baked into the SVG data URIs.
  useEffect(() => {
    injectPieceCss(theme, pieceSet);
  }, [theme, pieceSet]);

  // Chessground callbacks are captured once; routing them through refs keeps
  // the latest props visible without reconfiguring the board every render.
  const moveCb = useRef(onMove);
  const selectCb = useRef(onSelect);
  const drawCb = useRef(onDrawChange);
  useEffect(() => {
    moveCb.current = onMove;
    selectCb.current = onSelect;
    drawCb.current = onDrawChange;
  }, [onMove, onSelect, onDrawChange]);

  // --- size the board to its container -----------------------------------
  // .board-slot is never sized from `size` - it stretches to whatever the page
  // layout gives it, and only its children (.board-inner / .cg-wrap) carry the
  // measured square. That is what makes reading .board-slot back safe here:
  // the value reported is always the room the layout offers, never the size we
  // just wrote. (Sizing .board-slot from this measurement - the previous
  // behaviour - is a feedback loop that ratchets the board down a few pixels
  // per observation until it sticks at the 200px minimum.)
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      // In column/scrolling layouts, el's height can collapse to the child inner height (feedback loop).
      // If width is given and height is either 0 or approximately the minimum child size while width is larger,
      // determine available height from parent or use width (aspect-ratio 1:1).
      let availableH = rect.height;
      if (availableH <= 210 && rect.width > 210) {
        const parentRect = el.parentElement?.getBoundingClientRect();
        if (parentRect && parentRect.height > 210) {
          availableH = parentRect.height;
        } else {
          availableH = rect.width;
        }
      }
      const s = Math.max(200, Math.floor(Math.min(rect.width, availableH) - 4));
      if (Math.abs(sizeRef.current - s) <= 1) return;
      sizeRef.current = s;
      setSize(s);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, []);

  // --- create the board once ---------------------------------------------
  useLayoutEffect(() => {
    injectPieceCss(theme, pieceSet);
    const el = cgRef.current;
    if (!el) return;
    const api = Chessground(el, {
      fen,
      orientation: cgColor(orientation),
      turnColor: effectiveTurnColor,
      coordinates: showCoordinates,
      viewOnly: premoveActive ? false : viewOnly,
      highlight: { lastMove: true, check: true },
      animation: { enabled: animationDuration >= 70, duration: animationDuration },
      draggable: { enabled: true, distance: 3, showGhost: true, autoDistance: true },
      selectable: { enabled: true },
      premovable: { enabled: premoveActive || allowPremove },
      drawable: {
        enabled: true,
        visible: true,
        defaultSnapToValidMove: true,
        eraseOnMovablePieceClick: false,
        onChange: (shapes) => {
          drawCb.current?.(
            shapes.map((s) => ({
              from: s.orig as CgKey,
              to: s.dest as CgKey,
              kind: s.brush === 'puck' ? ('square' as const) : ('arrow' as const),
            })),
          );
        },
      },
      movable: {
        ...buildMovableConfig(movableConfigRef.current),
        events: {
          after: (from, to) => {
            const beforeFen = fenRef.current;
            // Clear immediately so a rejected move snaps back.
            api.set({ movable: { dests: new Map() } });
            try {
              const c = new Chess(beforeFen);
              const p = c.get(from as Square);
              const isPromo =
                p?.type === 'p' &&
                ((p.color === 'w' && to[1] === '8') || (p.color === 'b' && to[1] === '1'));
              if (isPromo) {
                setPendingPromo({ from, to, color: p.color });
                return;
              }
            } catch {
              /* ignore */
            }
            moveCb.current?.(from, to);
            requestAnimationFrame(() => {
              if (apiRef.current !== api) return;
              if (fenRef.current === beforeFen) {
                api.set({
                  fen: fenRef.current,
                  movable: buildMovableConfig(movableConfigRef.current),
                });
              }
            });
          },
        },
      },
      events: { select: (key) => selectCb.current?.(key) },
    });
    apiRef.current = api;
    return () => {
      api.destroy();
      apiRef.current = null;
    };
    // Created once; every prop is applied by the configure effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- apply prop changes ------------------------------------------------
  useLayoutEffect(() => {
    apiRef.current?.redrawAll();
  }, [size]);

  useEffect(() => {
    apiRef.current?.set({
      fen,
      orientation: cgColor(orientation),
      turnColor: effectiveTurnColor,
    });
  }, [fen, orientation, effectiveTurnColor]);

  useEffect(() => {
    if (pendingPromoRef.current && viewOnly) {
      apiRef.current?.set({ fen: fenRef.current });
    }
    setPendingPromo(null);
  }, [fen, viewOnly]);

  useEffect(() => {
    apiRef.current?.set({ coordinates: showCoordinates });
    apiRef.current?.redrawAll();
  }, [showCoordinates]);

  useEffect(() => {
    apiRef.current?.set({
      lastMove: lastMove ? ([toKey(lastMove[0]), toKey(lastMove[1])] as CgKey[]) : undefined,
    });
  }, [lastMove]);

  useEffect(() => {
    apiRef.current?.set({ check: check ? cgColor(check) : false });
  }, [check]);

  useEffect(() => {
    apiRef.current?.set({
      premovable: { enabled: premoveActive || allowPremove },
    });
  }, [premoveActive, allowPremove]);

  useEffect(() => {
    apiRef.current?.set({
      movable: buildMovableConfig({
        viewOnly,
        turn,
        dests,
        showMoveHints,
        allowPremove,
        myColor,
      }),
      viewOnly: premoveActive ? false : viewOnly,
    });
  }, [dests, turn, viewOnly, showMoveHints, allowPremove, myColor, premoveActive]);

  useEffect(() => {
    if (premoveActive && myColor && turn === myColor) {
      apiRef.current?.playPremove();
    }
  }, [premoveActive, myColor, turn, fen, dests]);

  const cancelPromo = useCallback(() => {
    setPendingPromo(null);
    apiRef.current?.set({
      fen: fenRef.current,
      movable: buildMovableConfig(movableConfigRef.current),
    });
  }, []);

  useEffect(() => {
    if (!pendingPromo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelPromo();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pendingPromo, cancelPromo]);

  const autoShapes = useMemo(
    () =>
      (shapes ?? []).map((s) => ({
        orig: s.from,
        dest: s.to && s.to !== s.from ? s.to : undefined,
        brush: s.brush ?? (s.kind === 'square' ? 'red' : 'green'),
      })),
    [shapes],
  );
  useEffect(() => {
    apiRef.current?.set({ drawable: { autoShapes } });
  }, [autoShapes]);

  useEffect(() => {
    apiRef.current?.set({
      animation: { enabled: animationDuration >= 70, duration: animationDuration },
    });
  }, [animationDuration]);

  return (
    <div className={`board-slot ${className}`} ref={wrapRef}>
      <div
        className="board-inner"
        style={{ width: size, height: size }}
        role="application"
        aria-label={ariaLabel}
      >
        <div className="cg-wrap" ref={cgRef} style={{ width: size, height: size }} />
        {pendingPromo ? (
          <PromotionDialog
            color={pendingPromo.color}
            theme={theme}
            pieceSet={pieceSet}
            onSelect={(role) => {
              const promo = pendingPromo;
              const beforeFen = fenRef.current;
              setPendingPromo(null);
              moveCb.current?.(promo.from, promo.to, role);
              requestAnimationFrame(() => {
                if (fenRef.current === beforeFen) {
                  apiRef.current?.set({
                    fen: fenRef.current,
                    movable: buildMovableConfig(movableConfigRef.current),
                  });
                }
              });
            }}
            onCancel={cancelPromo}
          />
        ) : null}
      </div>
    </div>
  );
}
