import { ApiRequestError } from '@forethread/api-client';
import { useEffect, useState } from 'react';

/**
 * Installable delivery page (FOR-425).
 *
 * The delivery pages (`/delivery/` and `/delivery/:token`) can be added to a
 * phone's home screen and open full screen like an app. Only these pages carry
 * the web manifest and register the service worker, so the main app is never
 * installable and never controlled by a service worker.
 */

export const DELIVERY_MANIFEST_URL = '/delivery.webmanifest';
export const DELIVERY_SW_URL = '/delivery-sw.js';
export const DELIVERY_SCOPE = '/delivery/';

/** Head tags that make the page installable (Android) and full screen from the home screen (iOS). */
const HEAD_TAGS: { tag: 'link' | 'meta'; attrs: Record<string, string> }[] = [
  { tag: 'link', attrs: { rel: 'manifest', href: DELIVERY_MANIFEST_URL } },
  { tag: 'meta', attrs: { name: 'theme-color', content: '#ffffff' } },
  { tag: 'meta', attrs: { name: 'mobile-web-app-capable', content: 'yes' } },
  { tag: 'meta', attrs: { name: 'apple-mobile-web-app-capable', content: 'yes' } },
  { tag: 'meta', attrs: { name: 'apple-mobile-web-app-title', content: 'Deliveries' } },
  { tag: 'meta', attrs: { name: 'apple-mobile-web-app-status-bar-style', content: 'default' } },
];

/**
 * Adds the manifest + home-screen meta tags while a delivery page is mounted and
 * registers the delivery service worker (which shows a "needs a connection" page
 * when a delivery page is opened offline). Tags are removed again on unmount.
 */
export function useDeliveryAppShell(): void {
  useEffect(() => {
    const added = HEAD_TAGS.map(({ tag, attrs }) => {
      const el = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      el.setAttribute('data-delivery-app', '');
      document.head.appendChild(el);
      return el;
    });

    if ('serviceWorker' in navigator) {
      // Best effort: without the worker the page still works online.
      navigator.serviceWorker.register(DELIVERY_SW_URL, { scope: DELIVERY_SCOPE }).catch(() => {});
    }

    return () => added.forEach((el) => el.remove());
  }, []);
}

/** `navigator.onLine`, kept current by the browser's online/offline events. */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/**
 * True when a request failed because it never got an answer (no connection,
 * DNS, timeout), as opposed to the server refusing it. The API client turns
 * those into an ApiRequestError with status 0.
 */
export function isConnectionError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  return (
    err instanceof ApiRequestError && err.statusCode === 0 && err.message !== 'Request cancelled'
  );
}

/* ─── POs opened on this phone ─────────────────────────────────────────────── */

const RECENT_KEY = 'forethread.delivery.recent';
const RECENT_MAX = 5;
/** Delivery links are issued for 30 days; older entries are dropped. */
const RECENT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface RecentDeliveryPo {
  token: string;
  poNumber: string | null;
  openedAt: number;
}

/** The POs this phone opened lately, newest first, so the home-screen app can reopen them. */
export function readRecentDeliveryPos(now = Date.now()): RecentDeliveryPo[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is RecentDeliveryPo =>
          !!e &&
          typeof e === 'object' &&
          typeof (e as RecentDeliveryPo).token === 'string' &&
          typeof (e as RecentDeliveryPo).openedAt === 'number',
      )
      .filter((e) => now - e.openedAt < RECENT_TTL_MS)
      .slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

export function rememberDeliveryPo(token: string, poNumber: string | null, now = Date.now()): void {
  try {
    const next = [
      { token, poNumber, openedAt: now },
      ...readRecentDeliveryPos(now).filter((e) => e.token !== token),
    ].slice(0, RECENT_MAX);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked (private mode): the list is a convenience only.
  }
}

/** Drop a link the server says is expired or invalid. */
export function forgetDeliveryPo(token: string): void {
  try {
    const next = readRecentDeliveryPos().filter((e) => e.token !== token);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}
