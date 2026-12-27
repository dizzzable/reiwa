import { useMemo, useSyncExternalStore } from 'react';

// The preference can change in a running PWA or Mini App. Listen while the
// view is mounted, including WebKit versions with only addListener.
export function useMotionPreference() {
  const source = useMemo(() => {
    const query =
      typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined;
    return {
      read: () => query?.matches ?? false,
      listen(listener: () => void) {
        if (query?.addEventListener) {
          query.addEventListener('change', listener);
          return () => query.removeEventListener('change', listener);
        }
        query?.addListener?.(listener);
        return () => query?.removeListener?.(listener);
      },
    };
  }, []);
  return useSyncExternalStore(source.listen, source.read, () => false);
}
