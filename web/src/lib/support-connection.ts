import { useSyncExternalStore } from 'react';

// Only the active account's stream may slow down polling. An old server,
// a transport error or closing the stream immediately restores compatibility.
let owner: object | null = null;
const listeners = new Set<() => void>();
export function setSupportStream(source: object, available: boolean) {
  if (!available && source !== owner) return;
  owner = available ? source : null;
  listeners.forEach(notify => notify());
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}
export function useSupportStream() {
  return useSyncExternalStore(subscribe, () => owner !== null, () => false);
}
