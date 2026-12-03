/**
 * Original Staunton-style chess piece artwork.
 *
 * Every glyph is hand-authored SVG in a 45x45 viewBox. There is deliberately
 * no Unicode chess character and no emoji anywhere in this file - the whole
 * set is drawn so it renders identically on every device, offline, at any size.
 *
 * The shared pedestal and collar are reused by every piece, which is what makes
 * the set read as one family rather than six unrelated drawings.
 */
import type { PieceSetId } from '../store/settings';

export type PieceRole = 'king' | 'queen' | 'rook' | 'bishop' | 'knight' | 'pawn';

/** Pedestal: present on every piece, anchors the whole set visually. */
const BASE = `M12.6 33.9h19.8c.95 0 1.66.5 1.95 1.33l1.24 3.1c.3.92-.32 1.87-1.36 1.87H10.78c-1.04 0-1.66-.95-1.36-1.87l1.24-3.1c.29-.83 1-1.33 1.95-1.33z`;
/** Collar ring that sits on the pedestal. */
const COLLAR = `M15.6 29.2h13.8c.86 0 1.55.6 1.55 1.4v.85c0 .8-.69 1.45-1.55 1.45H15.6c-.86 0-1.55-.65-1.55-1.45v-.85c0-.8.69-1.4 1.55-1.4z`;

const BODIES: Record<PieceRole, string> = {
  // --- pawn: a sphere, a collar, a tapered stem.
  pawn: `
    ${COLLAR}
    <path d="M18.5 20.3h8c.5 0 .93.36.99.86.6 4.86 1.75 7.4 2.83 8.14.5.34.3 1.02-.3 1.02H15.98c-.6 0-.8-.68-.3-1.02 1.08-.74 2.23-3.28 2.83-8.14.06-.5.49-.86.99-.86z"/>
    <circle cx="22.5" cy="14.1" r="5.05"/>`,

  // --- rook: a castellated tower. Four merlons over a banded shaft.
  rook: `
    ${BASE}${COLLAR}
    <path d="M12.95 12.55h19.1l-.86 15.9c-.05.95-.83 1.68-1.79 1.68H15.6c-.96 0-1.74-.73-1.79-1.68z"/>
    <path d="M10.7 9.62h23.6c.63 0 1.12.52 1.09 1.15l-.22 4.1c-.03.63-.55 1.1-1.18 1.1H10.81c-.63 0-1.15-.47-1.18-1.1l-.22-4.1c-.03-.63.46-1.15 1.09-1.15z"/>
    <g><path d="M11.05 4.35h5.05v5.2h-5.05zM19.98 4.35h5.05v5.2h-5.05zM28.9 4.35h5.05v5.2h-5.05z"/></g>`,

  // --- bishop: a mitre with the traditional diagonal cut and a finial ball.
  bishop: `
    ${BASE}${COLLAR}
    <path d="M22.5 5.2c3.72 0 6.74 4.06 6.74 9.05 0 3.2-1.15 5.9-2.9 7.9l2.5 5.05c.28.57-.12 1.25-.75 1.25H16.41c-.63 0-1.03-.68-.75-1.25l2.5-5.05c-1.75-2-2.9-4.7-2.9-7.9 0-4.99 3.02-9.05 6.74-9.05z"/>
    <circle cx="22.5" cy="4.4" r="2.15"/>`,

  // --- knight: the classic Staunton horse, facing left.
  // Drawn as head+neck silhouette plus two ear spikes, which keeps the ear
  // angles crisp instead of letting a single path round them off.
  knight: `
    ${BASE}${COLLAR}
    <path d="M11 20.2c-.7-1.6-.4-3.5.9-4.9 1.4-1.5 3.1-2.6 4.9-3.4 1.6-.7 2.8-1.9 3.4-3.5.5-1.3 1.8-1.9 3-1.3 2.8 1.5 4.8 4 5.7 6.9 1.3 3.9 1.1 8.1-.2 11.8-.5 1.6-.8 3-.9 4.3z"/>
    <path d="M16.6 9.4 15.6 3.7 19.5 7.1zM20.2 7.3 21.5 2.8 23.5 6.9z"/>
    <circle cx="14.1" cy="17.3" r="1.4"/>
    <circle cx="12.2" cy="19.5" r="0.75"/>
    <path d="M25.2 12.6c1.6 2.6 2 5.9 1.1 8.8" fill="none" stroke-width="1.5" stroke-linecap="round"/>`,

  // --- queen: a crown of seven points with a pearl on each tip.
  queen: `
    ${BASE}${COLLAR}
    <path d="M10.9 27.6 9.6 12.3l5.55 6.05 3.6-9.15 3.75 9.15 3.75-9.15 3.6 9.15L35.4 12.3l-1.3 15.3z"/>
    <circle cx="9.6" cy="10.5" r="1.75"/>
    <circle cx="15.15" cy="7.4" r="1.75"/>
    <circle cx="18.75" cy="9.4" r="1.9"/>
    <circle cx="22.5" cy="6.2" r="2.1"/>
    <circle cx="26.25" cy="9.4" r="1.9"/>
    <circle cx="29.85" cy="7.4" r="1.75"/>
    <circle cx="35.4" cy="10.5" r="1.75"/>`,

  // --- king: a tall cross above a bell-shaped crown.
  king: `
    ${BASE}${COLLAR}
    <path d="M12.4 28.2c0-7.9 2.4-13.1 6.6-15.7h7c4.2 2.6 6.6 7.8 6.6 15.7z"/>
    <path d="M22.5 1.2c.72 0 1.3.58 1.3 1.3v2.7h2.7c.72 0 1.3.58 1.3 1.3s-.58 1.3-1.3 1.3h-2.7v2.7c0 .72-.58 1.3-1.3 1.3s-1.3-.58-1.3-1.3V7.8h-2.7c-.72 0-1.3-.58-1.3-1.3s.58-1.3 1.3-1.3h2.7V2.5c0-.72.58-1.3 1.3-1.3z"/>
    <path d="M17.3 13.9c3.2-1.5 7.2-1.5 10.4 0" fill="none" stroke-width="1.3" stroke-linecap="round"/>`,
};

/** Extra engraved lines that read as detail at 40px+ and never muddy smaller sizes. */
const DETAIL: Partial<Record<PieceRole, string>> = {
  rook: `<g><path d="M12.95 19.6h19.1M12.9 24.4h19.2" fill="none" stroke="var(--piece-detail)" stroke-width="1.1" stroke-linecap="round" opacity=".75"/></g>`,
  bishop: `<g><path d="M16.35 20.4 28.65 9.1" fill="none" stroke="var(--piece-detail)" stroke-width="1.5" stroke-linecap="round" opacity=".8"/></g>`,
  knight: `<g><path d="M20.6 22.2 27.9 20.4M21.9 25.1 28.9 23.2" fill="none" stroke="var(--piece-detail)" stroke-width="1.1" stroke-linecap="round" opacity=".7"/></g>`,
  queen: `<g><path d="M11.6 22.2h21.8" fill="none" stroke="var(--piece-detail)" stroke-width="1.1" stroke-linecap="round" opacity=".7"/></g>`,
  king: `<g><path d="M12.3 22.4h20.4" fill="none" stroke="var(--piece-detail)" stroke-width="1.1" stroke-linecap="round" opacity=".7"/></g>`,
};

/**
 * Vertical highlight that gives the pieces their "turned wood" look.
 * @param c stroke colour
 */
const sheen = (c: string): string =>
  `<path d="M17.4 12.5c-1.1 3.2-1.3 6.6-.6 9.6" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" opacity=".45"/>`;

function markup(
  role: PieceRole,
  color: 'white' | 'black',
  p: PiecePalette = PALETTES.washi,
): string {
  // Literal colours only: see the note on PiecePalette.
  const fill = color === 'white' ? p.whiteFill : p.blackFill;
  const edge = color === 'white' ? p.whiteEdge : p.blackEdge;
  const detail = color === 'white' ? p.whiteDetail : p.blackDetail;
  const hi = color === 'white' ? p.whiteSheen : p.blackSheen;
  const strokeWidth = p.strokeWidth ?? 1.45;
  const detailLines = (DETAIL[role] ?? '').replaceAll('var(--piece-detail)', detail);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45" width="45" height="45">` +
    `<g fill="${fill}" stroke="${edge}" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round">` +
    BODIES[role] +
    `</g>` +
    detailLines +
    (role === 'knight' ? '' : sheen(hi)) +
    `</svg>`
  );
}

const CACHE = new Map<string, string>();

export interface PiecePalette {
  /** Body fill for the light men. */
  whiteFill: string;
  /** Outline for the light men. */
  whiteEdge: string;
  /** Engraved detail lines on the light men. */
  whiteDetail: string;
  /** Vertical highlight on the light men. */
  whiteSheen: string;
  blackFill: string;
  blackEdge: string;
  blackDetail: string;
  blackSheen: string;
  /** Optional outline stroke width for stylized piece sets. */
  strokeWidth?: number;
}

/**
 * Palettes per app theme (classic Staunton set).
 *
 * The colours MUST be literal. An SVG used as a CSS background-image is
 * rendered in an isolated document and cannot see the page's CSS custom
 * properties, so `fill="var(--piece-white)"` resolves to nothing and the men
 * come out unpainted.
 */
export const PALETTES: Record<string, PiecePalette> = {
  washi: {
    whiteFill: '#f6f1e6',
    whiteEdge: '#2b2620',
    whiteDetail: '#8b8071',
    whiteSheen: '#ffffff',
    blackFill: '#241f19',
    blackEdge: '#050403',
    blackDetail: '#6a5f52',
    blackSheen: '#9c8f7c',
  },
  sepia: {
    whiteFill: '#efe2c8',
    whiteEdge: '#33291c',
    whiteDetail: '#93805f',
    whiteSheen: '#fffdf6',
    blackFill: '#2b2116',
    blackEdge: '#0d0906',
    blackDetail: '#6e5c42',
    blackSheen: '#a8916f',
  },
  ink: {
    // On a dark ground the light men need a brighter body to stay readable.
    whiteFill: '#f2ece0',
    whiteEdge: '#0b0a08',
    whiteDetail: '#a89c88',
    whiteSheen: '#ffffff',
    blackFill: '#3b342b',
    blackEdge: '#0a0806',
    blackDetail: '#6f6558',
    blackSheen: '#c2b6a2',
  },
};

/** High-contrast sumi-ink monochrome palettes for pieceSet === 'ink'. */
export const INK_PALETTES: Record<string, PiecePalette> = {
  washi: {
    whiteFill: '#faf6ee',
    whiteEdge: '#0c0b09',
    whiteDetail: '#4d463c',
    whiteSheen: '#ffffff',
    blackFill: '#141210',
    blackEdge: '#050403',
    blackDetail: '#c8b48a',
    blackSheen: '#e4dfd4',
    strokeWidth: 1.95,
  },
  sepia: {
    whiteFill: '#f5ecd9',
    whiteEdge: '#17120c',
    whiteDetail: '#594c3a',
    whiteSheen: '#fffdf7',
    blackFill: '#1c1610',
    blackEdge: '#080604',
    blackDetail: '#d4ba84',
    blackSheen: '#ebe2cf',
    strokeWidth: 1.95,
  },
  ink: {
    whiteFill: '#fbf8f1',
    whiteEdge: '#070605',
    whiteDetail: '#6b6255',
    whiteSheen: '#ffffff',
    blackFill: '#1a1816',
    blackEdge: '#030302',
    blackDetail: '#d6c396',
    blackSheen: '#ede8dc',
    strokeWidth: 1.95,
  },
};

export function paletteFor(theme: string, pieceSet: PieceSetId = 'classic'): PiecePalette {
  const table = pieceSet === 'ink' ? INK_PALETTES : PALETTES;
  return table[theme] ?? table.washi;
}

/** Base64-encodes the SVG for a data URI. */
function toBase64(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/**
 * A CSS `url("data:image/svg+xml;base64,...")` value for a piece.
 *
 * Chessground paints pieces with background-image, so this has to be a data
 * URI rather than inline markup. Base64 is used rather than percent-encoding:
 * it leaves no quotes, parentheses or angle brackets inside the CSS url()
 * token, which is what makes the rule safe to inline in a <style> element.
 */
export function pieceImage(
  role: PieceRole,
  color: 'white' | 'black',
  palette: PiecePalette = PALETTES.washi,
): string {
  const key = `${role}-${color}-${palette.whiteFill}-${palette.whiteEdge}-${palette.blackFill}-${palette.blackDetail}-${palette.strokeWidth ?? 1.45}`;
  let v = CACHE.get(key);
  if (!v) {
    v = `url("data:image/svg+xml;base64,${toBase64(markup(role, color, palette))}")`;
    CACHE.set(key, v);
  }
  return v;
}

/** Extracts the raw SVG data URI (`data:image/svg+xml;base64,...`) for an <img> src. */
export function pieceDataUrl(
  color: 'white' | 'black',
  role: PieceRole,
  theme = 'washi',
  pieceSet: PieceSetId = 'classic',
): string {
  const raw = pieceImage(role, color, paletteFor(theme, pieceSet));
  const match = raw.match(/^url\("(.+)"\)$/);
  return match ? match[1] : raw;
}

/** Emits the CSS rules chessground needs to paint the set. */
export function pieceCss(palette: PiecePalette = PALETTES.washi): string {
  const roles: PieceRole[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
  const colors = ['white', 'black'] as const;
  return roles
    .flatMap((role) =>
      colors.map(
        (color) =>
          `.cg-wrap piece.${role}.${color} { background-image: ${pieceImage(role, color, palette)}; }`,
      ),
    )
    .join('\n');
}

/**
 * Injects the generated piece artwork into `#cg-piece-set`. Re-runs when the
 * theme or pieceSet changes, because colours are baked into the SVG data URIs.
 */
export function injectPieceCss(theme: string, pieceSet: PieceSetId = 'classic'): void {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('cg-piece-set') as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = 'cg-piece-set';
    document.head.appendChild(el);
  }
  el.textContent = pieceCss(paletteFor(theme, pieceSet));
}
