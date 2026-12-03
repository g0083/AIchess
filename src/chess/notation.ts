/**
 * Algebraic notation (SAN) formatting for Japanese and English display.
 */
import type { NotationLang } from '../store/settings';

const PIECE_JA: Record<string, string> = {
  K: 'キング',
  Q: 'クイーン',
  R: 'ルーク',
  B: 'ビショップ',
  N: 'ナイト',
};

/**
 * Formats a Standard Algebraic Notation (SAN) string according to the selected language.
 * - 'en': returned unchanged (e.g. "Nf3", "O-O", "e8=Q+").
 * - 'ja': leading piece letters K/Q/R/B/N, castling O-O / O-O-O, and promotions =Q/=R/=B/=N
 *   are converted into Japanese piece/move names.
 */
export function formatSan(san: string, lang: NotationLang): string {
  if (!san || lang === 'en') return san;

  if (san.startsWith('O-O-O')) {
    return `長キャスリング${san.slice(5)}`;
  }
  if (san.startsWith('O-O')) {
    return `短キャスリング${san.slice(3)}`;
  }

  let out = san;
  const first = out[0];
  if (first && PIECE_JA[first]) {
    out = `${PIECE_JA[first]}${out.slice(1)}`;
  }

  out = out.replace(/=([QRBN])/g, (_, piece: string) => `=${PIECE_JA[piece] ?? piece}`);

  return out;
}
