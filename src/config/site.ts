/**
 * Runtime configuration, in particular the PUBLIC link used to build P2P
 * join URLs and QR codes.
 *
 * Resolution order (first non-empty wins):
 *   1. localStorage override set by the user in Settings
 *   2. window.__APP_CONFIG__.publicOrigin  (public/app-config.json on the server)
 *   3. import.meta.env.VITE_PUBLIC_ORIGIN  (build-time .env)
 *   4. window.location.origin + BASE_URL   (always correct as a last resort)
 *
 * This is what lets the deployment URL be decided *after* the app is built:
 * edit app-config.json on the server, and the QR codes start using it.
 */
import { normaliseRoomCode } from '../p2p/roomCodes';

const LS_KEY = 'chess.publicOrigin';

export interface RelayConfig {
  relays?: string[];
  iceServers?: RTCIceServer[];
}

interface AppConfig {
  publicOrigin?: string;
  relays?: string[];
  iceServers?: RTCIceServer[];
}

declare global {
  interface Window {
    __APP_CONFIG__?: AppConfig;
  }
}

/**
 * Loads app-config.json into window.__APP_CONFIG__.
 *
 * This is what makes the public link editable on the server without a rebuild.
 * It must be awaited before the lobby renders, otherwise the QR would fall
 * back to location.origin - which on a sub-path host such as GitHub Pages is
 * the domain root, not the app.
 *
 * The URL is resolved against BASE_URL so it works from any sub-path.
 */
let loadPromise: Promise<void> | null = null;

export function loadSiteConfig(): Promise<void> {
  if (loadPromise) return loadPromise;
  const base = import.meta.env.BASE_URL || './';
  const url = `${base}app-config.json`.replace(/([^:]\/)\/+/g, '$1');
  loadPromise = fetch(url, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((json: AppConfig | null) => {
      if (json && typeof json === 'object') {
        window.__APP_CONFIG__ = { ...json };
      }
    })
    .catch(() => {
      /* Offline or missing file: location.origin remains the fallback. */
    });
  return loadPromise;
}

/** Returns optional P2P relay and ICE server overrides from app-config.json. */
export function getRelayConfig(): RelayConfig {
  const cfg = globalThis.window?.__APP_CONFIG__;
  if (!cfg) return {};

  const relays = Array.isArray(cfg.relays)
    ? cfg.relays
        .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        .map((u) => u.trim())
    : undefined;

  const iceServers = Array.isArray(cfg.iceServers)
    ? cfg.iceServers.filter(
        (s): s is RTCIceServer =>
          Boolean(s) &&
          typeof s === 'object' &&
          (typeof s.urls === 'string' || Array.isArray(s.urls)),
      )
    : undefined;

  return {
    ...(relays && relays.length > 0 ? { relays } : {}),
    ...(iceServers && iceServers.length > 0 ? { iceServers } : {}),
  };
}

/** Trailing slashes would produce a double slash in every join URL. */
function normalizeOrigin(v: string): string {
  const s = v.trim();
  if (!s) return '';
  return s.replace(/\/+$/, '');
}

export function getPublicOrigin(): string {
  try {
    const stored = localStorage.getItem(LS_KEY);
    if (stored) return normalizeOrigin(stored);
  } catch {
    /* private mode or no DOM (tests): fall through */
  }
  const fromFile = normalizeOrigin(globalThis.window?.__APP_CONFIG__?.publicOrigin ?? '');
  if (fromFile) return fromFile;
  const fromEnv = normalizeOrigin(import.meta.env.VITE_PUBLIC_ORIGIN ?? '');
  if (fromEnv) return fromEnv;
  const origin = normalizeOrigin(globalThis.location?.origin ?? '');
  if (!origin) return '';
  const base = import.meta.env.BASE_URL ?? '/';
  const sub = base.startsWith('/') ? base.replace(/\/+$/, '') : '';
  return normalizeOrigin(`${origin}${sub}`);
}

export function setPublicOriginOverride(v: string | null): void {
  try {
    if (v === null) localStorage.removeItem(LS_KEY);
    else localStorage.setItem(LS_KEY, normalizeOrigin(v));
  } catch {
    /* ignore */
  }
}

export function getPublicOriginOverride(): string {
  try {
    return normalizeOrigin(localStorage.getItem(LS_KEY) ?? '');
  } catch {
    return '';
  }
}

/** Where the deployed app is expected to live; used to warn on mismatch. */
export function isConfiguredOrigin(): boolean {
  const o = getPublicOrigin();
  return o !== '' && o !== normalizeOrigin(window.location.origin);
}

/**
 * The shareable join URL for a room, formatted for HashRouter.
 */
export function joinUrl(roomCode: string): string {
  return `${getPublicOrigin()}/#/play/online?room=${encodeURIComponent(roomCode)}`;
}

/** Pull a room code out of a URL, a pasted code, or arbitrary scanned text. */
export function parseRoomInput(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // A URL: prefer the explicit query parameter, then the hash.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) || s.startsWith('/') || s.startsWith('#')) {
    try {
      const base = typeof window === 'undefined' ? 'https://localhost/' : window.location.href;
      const u = new URL(s, base);
      const fromQuery = u.searchParams.get('room');
      if (fromQuery) return normaliseRoomCode(fromQuery);
      const hashQueryIndex = u.hash.indexOf('?');
      if (hashQueryIndex >= 0) {
        const hashParams = new URLSearchParams(u.hash.slice(hashQueryIndex + 1));
        const fromHashParam = hashParams.get('room');
        if (fromHashParam) return normaliseRoomCode(fromHashParam);
      }
      const fromHash = u.hash.match(/room=([A-Za-z0-9-]+)/i);
      if (fromHash?.[1]) return normaliseRoomCode(fromHash[1]);
    } catch {
      /* not a parsable URL */
    }
    return null;
  }

  // A bare code. Deliberately strict so a URL that slipped through above
  // cannot match its own scheme ("HTTPS" is not a room code).
  if (/^ROOM-[2-9A-HJ-NP-Z-]{4,20}$/i.test(s) || /^[2-9A-HJ-NP-Z]{8}$/i.test(s)) {
    return normaliseRoomCode(s);
  }
  return null;
}
