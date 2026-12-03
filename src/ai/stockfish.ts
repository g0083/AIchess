/**
 * Stockfish WASM wrapper.
 *
 * Two builds are supported:
 *   - lite : stockfish-19-lite-single.{js,wasm}, ~1.8 MB, single threaded.
 *            Needs no COOP/COEP headers and is precached, so AI play works
 *            completely offline. This is the default.
 *   - full : stockfish-19-single.{js,wasm}, ~99 MB. Only available after the
 *            user explicitly downloads it from Settings; never precached.
 *
 * The engine runs inside a Web Worker and speaks plain UCI over postMessage.
 */
import type { EngineVariant } from './profile';

export interface SearchInfo {
  depth: number;
  seldepth: number;
  multipv: number;
  /** Raw score in centipawns, from the side-to-move's point of view. */
  scoreCp: number;
  /** Forced-mate distance in plies, when the engine reports a mate score. */
  scoreMate: number | null;
  /** Normalised centipawns, always from White's point of view. */
  evalCp: number;
  nodes: number;
  timeMs: number;
  pv: string[];
  /** Present when the engine reported a fail-high/fail-low bound rather than an exact score. */
  bound?: 'lower' | 'upper';
}

export interface EngineStatus {
  ready: boolean;
  loading: boolean;
  variant: EngineVariant;
  error?: string;
}

const BASE = import.meta.env.BASE_URL || '/';
const INIT_TIMEOUT_MS = 15_000;

export function engineUrl(variant: EngineVariant, ext: 'js' | 'wasm'): string {
  const file = variant === 'full' ? 'stockfish-19-single' : 'stockfish-19-lite-single';
  return `${BASE}engine/${file}.${ext}`;
}

type LineHandler = (line: string) => void;

/** A single engine instance. Owns its Worker and its pending-search state. */
export class Engine {
  private worker: Worker | null = null;
  private lineHandler: LineHandler | null = null;
  private resolveSearch: ((line: string) => void) | null = null;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((err: Error) => void) | null = null;
  private initPromise: Promise<void> | null = null;
  private searchQueue: Promise<unknown> = Promise.resolve();
  private searchGen = 0;
  private disposed = false;

  readonly status: EngineStatus = { ready: false, loading: false, variant: 'lite' };

  /** Spawns the worker and completes the UCI handshake. */
  async init(variant: EngineVariant): Promise<void> {
    if (this.status.ready && this.worker) return;
    if (this.initPromise) return this.initPromise;

    this.disposed = false;
    this.status.variant = variant;
    this.status.loading = true;
    this.status.error = undefined;

    const promise = new Promise<void>((resolve, reject) => {
      const url = engineUrl(variant, 'js');
      let w: Worker;
      try {
        w = spawnWorker(url);
      } catch (e) {
        const err = e instanceof Error ? e : new Error(String(e));
        this.status.loading = false;
        this.status.error = err.message;
        reject(err);
        return;
      }
      this.worker = w;

      let settled = false;
      const disposeWorker = () => {
        try {
          w.terminate();
        } catch {
          /* already gone */
        }
        if (this.worker === w) this.worker = null;
      };

      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.readyResolve = null;
        this.readyReject = null;
        this.status.ready = false;
        this.status.loading = false;
        this.status.error = err.message;
        disposeWorker();
        reject(err);
      };

      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.readyResolve = null;
        this.readyReject = null;
        this.status.ready = true;
        this.status.loading = false;
        resolve();
      };

      const timer = setTimeout(() => {
        fail(new Error('エンジンの起動がタイムアウトしました'));
      }, INIT_TIMEOUT_MS);

      this.readyResolve = finish;
      this.readyReject = fail;

      const handleRuntimeFailure = (err: Error) => {
        if (!settled) {
          fail(err);
          return;
        }
        this.status.error = err.message;
        this.status.ready = false;
        this.status.loading = false;
        if (this.resolveSearch) {
          const r = this.resolveSearch;
          this.resolveSearch = null;
          this.lineHandler = null;
          r('');
        }
        disposeWorker();
      };

      w.onmessage = (ev: MessageEvent) => this.handleLine(String(ev.data));
      w.onerror = (ev: ErrorEvent) => {
        handleRuntimeFailure(new Error(ev.message || 'エンジンの起動に失敗しました'));
      };
      w.onmessageerror = () => {
        handleRuntimeFailure(new Error('エンジンからのメッセージ受信に失敗しました'));
      };

      this.raw('uci');
    }).finally(() => {
      if (this.initPromise === promise) {
        this.initPromise = null;
      }
    });

    this.initPromise = promise;
    return promise;
  }

  private handleLine(rawLine: string): void {
    const line = rawLine.trim();
    if (!line) return;
    this.lineHandler?.(line);

    if (line === 'uciok') {
      this.raw('isready');
      return;
    }
    if (line === 'readyok') {
      this.readyResolve?.();
      return;
    }
    if (line.startsWith('bestmove')) {
      const r = this.resolveSearch;
      this.resolveSearch = null;
      r?.(line);
    }
  }

  /** Sends a command without waiting for output. */
  raw(cmd: string): void {
    this.worker?.postMessage(cmd);
  }

  setOption(name: string, value: string): void {
    this.raw(`setoption name ${name} value ${value}`);
  }

  /**
   * Runs a search and resolves with the bestmove. Info lines are streamed to
   * `onInfo` as they arrive, which is what drives the live evaluation bar.
   * Concurrent calls are serialised: an in-flight search is stopped and its
   * old `bestmove` is drained before the next search begins.
   */
  async go(opts: {
    fen: string;
    multiPv: number;
    budgetType: 'depth' | 'time' | 'nodes';
    budgetValue: number;
    /** Optional wall-clock cap (ms) applied alongside depth/nodes budgets. */
    maxTimeMs?: number;
    /** 'w' or 'b': used to normalise the score to White's point of view. */
    sideToMove: 'w' | 'b';
    onInfo?: (info: SearchInfo) => void;
  }): Promise<{ bestmove: string; infos: SearchInfo[] }> {
    if (!this.worker) throw new Error('エンジンが起動していません');

    const myGen = ++this.searchGen;

    // Ask any currently running search to wind down so the queue advances quickly.
    if (this.resolveSearch) {
      this.raw('stop');
    }

    const run = async (): Promise<{ bestmove: string; infos: SearchInfo[] }> => {
      if (this.disposed || !this.worker || myGen !== this.searchGen) {
        return { bestmove: '', infos: [] };
      }

      this.setOption('MultiPV', String(Math.max(1, Math.floor(opts.multiPv))));
      this.raw('position fen ' + opts.fen);

      const v = Math.max(1, Math.floor(opts.budgetValue));
      let goCmd =
        opts.budgetType === 'depth'
          ? `go depth ${v}`
          : opts.budgetType === 'nodes'
            ? `go nodes ${v}`
            : `go movetime ${v}`;
      if (opts.budgetType !== 'time' && opts.maxTimeMs && opts.maxTimeMs > 0) {
        goCmd += ` movetime ${Math.max(1, Math.floor(opts.maxTimeMs))}`;
      }

      const infos: SearchInfo[] = [];
      this.lineHandler = (line) => {
        if (!line.startsWith('info ')) return;
        const info = parseInfo(line, opts.sideToMove);
        if (info) {
          infos.push(info);
          opts.onInfo?.(info);
        }
      };

      const line = await new Promise<string>((resolve) => {
        this.resolveSearch = resolve;
        this.raw(goCmd);
      });
      this.lineHandler = null;
      this.resolveSearch = null;

      const bestmove = line.split(/\s+/)[1] ?? '';
      return { bestmove, infos };
    };

    const next = this.searchQueue.then(run, run);
    this.searchQueue = next.catch(() => undefined);
    return next;
  }

  /** Stops the current search; the pending go() promise resolves. */
  stop(): void {
    this.raw('stop');
  }

  quit(): void {
    this.disposed = true;
    this.searchGen += 1;
    if (this.readyReject) {
      const rej = this.readyReject;
      this.readyResolve = null;
      this.readyReject = null;
      rej(new Error('エンジンが終了しました'));
    }
    if (this.resolveSearch) {
      const res = this.resolveSearch;
      this.resolveSearch = null;
      this.lineHandler = null;
      res('');
    }
    try {
      this.worker?.terminate();
    } catch {
      /* already gone */
    }
    this.worker = null;
    this.initPromise = null;
    this.status.ready = false;
    this.status.loading = false;
  }

  get variantName(): EngineVariant {
    return this.status.variant;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }
}

/**
 * Tries a module worker first (what the Vite dev server serves), then a
 * classic worker. The emscripten output boots in either.
 */
function spawnWorker(url: string): Worker {
  try {
    return new Worker(url, { type: 'module' });
  } catch {
    return new Worker(url);
  }
}

/** Parses one `info ...` line into a SearchInfo, or null if it carries no score. */
export function parseInfo(line: string, sideToMove: 'w' | 'b'): SearchInfo | null {
  if (line.startsWith('info string')) return null;
  const parts = line.split(/\s+/);
  const get = (k: string): string | undefined => {
    const i = parts.indexOf(k);
    return i >= 0 ? parts[i + 1] : undefined;
  };
  const depthStr = get('depth');
  const depth = depthStr !== undefined ? Number(depthStr) : 0;
  if (!Number.isFinite(depth) || depth < 0) return null;

  const cpStr = get('cp');
  const mateStr = get('mate');
  if (cpStr === undefined && mateStr === undefined) return null;

  const scoreCp = cpStr !== undefined ? Number(cpStr) : 0;
  const scoreMate = mateStr !== undefined ? Number(mateStr) : null;
  if (scoreMate !== null && !Number.isFinite(scoreMate)) return null;
  if (scoreMate === null && !Number.isFinite(scoreCp)) return null;

  const pv: string[] = [];
  const pvIdx = parts.indexOf('pv');
  if (pvIdx >= 0) pv.push(...parts.slice(pvIdx + 1));

  const bound: 'lower' | 'upper' | undefined = parts.includes('lowerbound')
    ? 'lower'
    : parts.includes('upperbound')
      ? 'upper'
      : undefined;

  // A mate score is worth far more than any pawn count; decay by ply distance
  // so shorter mates strictly outrank longer mates.
  const raw =
    scoreMate !== null
      ? scoreMate > 0
        ? 100_000 - scoreMate * 100
        : -100_000 - scoreMate * 100
      : scoreCp;

  // UCI reports scores from the side to move. Flip to White for display.
  const evalCp = sideToMove === 'b' ? -raw : raw;

  return {
    depth,
    seldepth: Number(get('seldepth') ?? depth),
    multipv: Number(get('multipv') ?? 1),
    scoreCp: raw,
    scoreMate,
    evalCp,
    nodes: Number(get('nodes') ?? 0),
    timeMs: Number(get('time') ?? 0),
    pv,
    bound,
  };
}

/** Collapses a stream of info lines into one deepest exact candidate per MultiPV slot. */
export function latestByPv(infos: SearchInfo[]): SearchInfo[] {
  const map = new Map<number, SearchInfo>();
  for (const i of infos) {
    const prev = map.get(i.multipv);
    if (!prev) {
      map.set(i.multipv, i);
      continue;
    }
    const prevExact = !prev.bound;
    const currExact = !i.bound;
    const prevHasPv = prev.pv.length > 0;
    const currHasPv = i.pv.length > 0;

    if (prevExact && !currExact) {
      if (!prevHasPv && currHasPv) map.set(i.multipv, i);
      continue;
    }
    if (!prevExact && currExact) {
      if (currHasPv || !prevHasPv) map.set(i.multipv, i);
      continue;
    }
    if (prevHasPv && !currHasPv) continue;
    if ((!prevHasPv && currHasPv) || i.depth >= prev.depth) {
      map.set(i.multipv, i);
    }
  }
  return [...map.values()].sort((a, b) => a.multipv - b.multipv);
}

/** Human-readable Japanese label for a centipawn score, from White's view. */
export function evalLabelJa(evalCp: number): string {
  const pawns = evalCp / 100;
  const a = Math.abs(pawns);
  if (a < 0.25) return '均衡';
  if (a < 0.75) return pawns > 0 ? '白やや優勢' : '黒やや優勢';
  if (a < 2) return pawns > 0 ? '白が優勢' : '黒が優勢';
  if (a < 5) return pawns > 0 ? '白が明確に優勢' : '黒が明確に優勢';
  return pawns > 0 ? '白の必勝' : '黒の必勝';
}

/** Maps a centipawn score onto 0..1 for the evaluation bar (White at the top). */
export function evalToRatio(evalCp: number): number {
  return 1 / (1 + Math.exp(-evalCp / 350));
}
