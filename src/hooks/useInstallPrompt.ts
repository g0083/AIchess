/**
 * PWA install prompt.
 *
 * Chrome fires `beforeinstallprompt` only when the app is genuinely
 * installable (manifest + service worker + icons), so the event's existence is
 * itself the signal. We must call preventDefault() and re-fire it ourselves:
 * without that the browser's mini-infobar appears and we never get to show
 * our own button.
 *
 * iOS Safari never fires the event; there we show the Share -> Add to Home
 * Screen instructions instead.
 */
import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState = 'unavailable' | 'installed' | 'installable';

function detectInitialState(): InstallState {
  if (typeof window === 'undefined') return 'unavailable';
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true;
  return standalone ? 'installed' : 'unavailable';
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let currentState: InstallState = detectInitialState();
const subscribers = new Set<() => void>();

function emit(): void {
  for (const fn of subscribers) fn();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    // Keep it at module level so screens mounted later still receive it.
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    currentState = 'installable';
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    currentState = 'installed';
    emit();
  });
}

export function useInstallPrompt() {
  const [state, setState] = useState<InstallState>(() => currentState);

  useEffect(() => {
    const sync = () => setState(currentState);
    subscribers.add(sync);
    sync();
    return () => {
      subscribers.delete(sync);
    };
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const e = deferredPrompt;
    if (!e) return 'unavailable';
    await e.prompt();
    const choice = await e.userChoice;
    deferredPrompt = null;
    currentState = choice.outcome === 'accepted' ? 'installed' : 'unavailable';
    emit();
    return choice.outcome;
  }, []);

  return { state, install };
}

/**
 * True when the browser will not fire beforeinstallprompt, so instructions
 * for manual installation are more useful than a dead button.
 */
export function needsManualInstallSteps(): boolean {
  const ua = navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return iOS;
}