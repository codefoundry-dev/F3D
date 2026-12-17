import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';

const RELOADED_AT_KEY = 'lazy-reloaded-at';
const RELOAD_GUARD_MS = 30_000;

/**
 * Reloads the tab to pick up the current build. Returns false, without
 * reloading, when that cannot help: the browser is offline (a reload would lose
 * the app altogether), or we reloaded moments ago and the module still fails.
 */
function reloadForCurrentBuild(): boolean {
  if (!navigator.onLine) return false;
  const last = Number(sessionStorage.getItem(RELOADED_AT_KEY) ?? 0);
  if (Date.now() - last < RELOAD_GUARD_MS) return false;
  sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
  window.location.reload();
  return true;
}

/** Loads a module, recovering from a stale build by reloading the tab. */
async function loadOrReload<M>(load: () => Promise<M>): Promise<M> {
  try {
    return await load();
  } catch (error) {
    if (!reloadForCurrentBuild()) throw error;
    // reload() returns before the tab navigates. Stay pending so Suspense keeps
    // the loader up; rejecting here would show the error screen meanwhile.
    return new Promise<never>(() => {});
  }
}

/**
 * `React.lazy` that survives a deploy. Use this instead of `lazy`.
 *
 * Each deploy replaces the previous build's content-hashed chunks, so a tab left
 * open across a deploy gets a 404 for the next page or modal it opens.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- same constraint as React.lazy
export function lazyWithReload<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(() => loadOrReload(load));
}
