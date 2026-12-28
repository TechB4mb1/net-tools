import { useCallback, useSyncExternalStore } from 'react';

/** Everything this site keeps in the browser starts with this prefix. There are no cookies. */
export const STORAGE_PREFIX = 'net-tools:';

export function storageGet(key: string, area: 'local' | 'session' = 'local'): string | null {
  try {
    return (area === 'local' ? window.localStorage : window.sessionStorage).getItem(STORAGE_PREFIX + key);
  } catch {
    return null;
  }
}

export function storageSet(key: string, value: string, area: 'local' | 'session' = 'local'): void {
  try {
    const s = area === 'local' ? window.localStorage : window.sessionStorage;
    if (value) s.setItem(STORAGE_PREFIX + key, value);
    else s.removeItem(STORAGE_PREFIX + key);
  } catch {
    /* storage unavailable */
  }
}

/** Remove favorites, remembered inputs and drafts. */
export function clearStorage(): void {
  try {
    for (const s of [window.localStorage, window.sessionStorage]) {
      Object.keys(s)
        .filter((k) => k.startsWith(STORAGE_PREFIX))
        .forEach((k) => s.removeItem(k));
    }
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(CHANGED));
}

const FAVORITES = 'favorites';
const CHANGED = 'net-tools:changed';

function subscribe(onChange: () => void): () => void {
  // "storage" fires in other tabs, CHANGED in this one.
  window.addEventListener('storage', onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

/** Paths of the starred tools, in the order they were starred. */
export function useFavorites(): [favorites: string[], toggle: (path: string) => void] {
  const raw = useSyncExternalStore(subscribe, () => storageGet(FAVORITES) ?? '');
  const toggle = useCallback((path: string) => {
    const list = (storageGet(FAVORITES) ?? '').split(' ').filter(Boolean);
    storageSet(FAVORITES, (list.includes(path) ? list.filter((p) => p !== path) : [...list, path]).join(' '));
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return [raw.split(' ').filter(Boolean), toggle];
}
