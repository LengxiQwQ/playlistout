import { useSyncExternalStore } from 'react';
import { hasKugouAuth, subscribeKugouAuth } from '../utils/kugouAuth';

/**
 * Reactively subscribes to whether KuGou credentials are currently stored in localStorage.
 */
export function useKugouLoggedIn(): boolean {
  return useSyncExternalStore(subscribeKugouAuth, hasKugouAuth, () => false);
}
