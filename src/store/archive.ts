/**
 * Game archive: every finished game is kept as PGN plus a little metadata so
 * the archive page can list, search and filter without parsing anything.
 */
import { create } from 'zustand';
import { idbGet, idbSet } from './persist';

export type GameMode = 'ai' | 'local' | 'p2p' | 'analysis';

export interface ArchivedGame {
  id: string;
  mode: GameMode;
  date: string;
  white: string;
  black: string;
  /** PGN result token: "1-0", "0-1", "1/2-1/2" or "*". */
  result: string;
  pgn: string;
  moves: string[];
  /** Set when the game was won by the local player in AI mode. */
  won?: boolean;
  favourite?: boolean;
  tags?: string[];
}

interface ArchiveState {
  games: ArchivedGame[];
  loaded: boolean;
  hydrate: () => Promise<void>;
  save: (g: Omit<ArchivedGame, 'id'>) => void;
  importGames: (games: ArchivedGame[]) => Promise<void>;
  toggleFavourite: (id: string) => void;
  remove: (id: string) => void;
  setTags: (id: string, tags: string[]) => void;
  clear: () => Promise<void>;
}

const KEY = 'archive';
const MAX_GAMES = 500;
let hydratePromise: Promise<void> | null = null;

function persistNow(games: ArchivedGame[]) {
  void idbSet(KEY, { games: games.slice(0, MAX_GAMES) });
}

function isValidMode(mode: unknown): mode is GameMode {
  return mode === 'ai' || mode === 'local' || mode === 'p2p' || mode === 'analysis';
}

function sanitizeArchivedGame(raw: unknown): ArchivedGame | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const g = raw as Record<string, unknown>;
  if (
    typeof g.id !== 'string' ||
    !g.id.trim() ||
    !isValidMode(g.mode) ||
    typeof g.date !== 'string' ||
    typeof g.white !== 'string' ||
    typeof g.black !== 'string' ||
    typeof g.result !== 'string' ||
    typeof g.pgn !== 'string' ||
    !Array.isArray(g.moves)
  ) {
    return null;
  }
  const moves = g.moves.filter((m): m is string => typeof m === 'string');
  const entry: ArchivedGame = {
    id: g.id,
    mode: g.mode,
    date: g.date,
    white: g.white,
    black: g.black,
    result: g.result,
    pgn: g.pgn,
    moves,
  };
  if (typeof g.won === 'boolean') entry.won = g.won;
  if (typeof g.favourite === 'boolean') entry.favourite = g.favourite;
  if (Array.isArray(g.tags)) {
    entry.tags = g.tags.filter((t): t is string => typeof t === 'string');
  }
  return entry;
}

function compareDateDesc(a: ArchivedGame, b: ArchivedGame): number {
  const ta = Date.parse(a.date);
  const tb = Date.parse(b.date);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
    return tb - ta;
  }
  return b.date.localeCompare(a.date);
}

function escapePgnTagValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ');
}

export const useArchive = create<ArchiveState>()((set, get) => ({
  games: [],
  loaded: false,

  hydrate: async () => {
    if (get().loaded) return;
    if (hydratePromise) return hydratePromise;
    hydratePromise = (async () => {
      const saved = await idbGet<{ games: ArchivedGame[] }>(KEY, { games: [] });
      const stored = saved.games ?? [];
      const local = get().games;
      if (local.length === 0) {
        set({ games: stored.slice(0, MAX_GAMES), loaded: true });
      } else {
        const seen = new Set(local.map((g) => g.id));
        const merged = [...local, ...stored.filter((g) => !seen.has(g.id))].slice(0, MAX_GAMES);
        set({ games: merged, loaded: true });
        persistNow(merged);
      }
    })().finally(() => {
      hydratePromise = null;
    });
    return hydratePromise;
  },

  save: (g) => {
    const entry: ArchivedGame = { ...g, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` };
    const games = [entry, ...get().games].slice(0, MAX_GAMES);
    set({ games });
    if (get().loaded) {
      persistNow(games);
    } else {
      void get().hydrate();
    }
  },

  importGames: async (incoming) => {
    if (!Array.isArray(incoming)) return;
    if (!get().loaded) {
      await get().hydrate();
    }
    const byId = new Map<string, ArchivedGame>();
    for (const existing of get().games) {
      byId.set(existing.id, existing);
    }
    for (const raw of incoming) {
      const valid = sanitizeArchivedGame(raw);
      if (valid && !byId.has(valid.id)) {
        byId.set(valid.id, valid);
      }
    }
    const merged = Array.from(byId.values()).sort(compareDateDesc).slice(0, MAX_GAMES);
    set({ games: merged, loaded: true });
    await idbSet(KEY, { games: merged });
  },

  toggleFavourite: (id) => {
    const games = get().games.map((g) => (g.id === id ? { ...g, favourite: !g.favourite } : g));
    set({ games });
    persistNow(games);
  },

  remove: (id) => {
    const games = get().games.filter((g) => g.id !== id);
    set({ games });
    persistNow(games);
  },

  setTags: (id, tags) => {
    const games = get().games.map((g) => (g.id === id ? { ...g, tags } : g));
    set({ games });
    persistNow(games);
  },

  clear: async () => {
    set({ games: [], loaded: true });
    await idbSet(KEY, { games: [] });
  },
}));

/** Builds a standards-compliant PGN from a move list. */
export function buildPgn(opts: {
  event: string;
  site?: string;
  date?: string;
  white: string;
  black: string;
  result: string;
  moves: string[];
  fen?: string;
  timeControl?: string;
}): string {
  const d = opts.date ? new Date(opts.date) : new Date();
  const date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(
    d.getDate(),
  ).padStart(2, '0')}`;
  const head = [
    `[Event "${escapePgnTagValue(opts.event)}"]`,
    `[Site "${escapePgnTagValue(opts.site ?? '将棋盤チェス')}"]`,
    `[Date "${escapePgnTagValue(date)}"]`,
    opts.timeControl ? `[TimeControl "${escapePgnTagValue(opts.timeControl)}"]` : '',
    ...(opts.fen ? ['[SetUp "1"]', `[FEN "${escapePgnTagValue(opts.fen)}"]`] : []),
    `[White "${escapePgnTagValue(opts.white)}"]`,
    `[Black "${escapePgnTagValue(opts.black)}"]`,
    `[Result "${escapePgnTagValue(opts.result)}"]`,
  ].filter(Boolean);

  const fenParts = opts.fen ? opts.fen.trim().split(/\s+/) : [];
  const startsWithBlack = fenParts[1] === 'b';
  const parsedMoveNum = Number.parseInt(fenParts[5] ?? '1', 10);
  const startMoveNum = Number.isInteger(parsedMoveNum) && parsedMoveNum > 0 ? parsedMoveNum : 1;

  const tokens: string[] = [];
  opts.moves.forEach((san, i) => {
    if (startsWithBlack) {
      if (i === 0) {
        tokens.push(`${startMoveNum}...`);
      } else if (i % 2 === 1) {
        tokens.push(`${startMoveNum + (i + 1) / 2}.`);
      }
    } else if (i % 2 === 0) {
      tokens.push(`${startMoveNum + i / 2}.`);
    }
    tokens.push(san);
  });
  tokens.push(opts.result);
  return `${head.join('\n')}\n\n${tokens.join(' ')}\n`;
}
