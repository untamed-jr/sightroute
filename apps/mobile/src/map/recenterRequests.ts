import { create } from 'zustand';

/**
 * Requests to bring the map home back to the driver, made from outside the map screen (the
 * "Show cameras near me" shortcut). In memory only. The map screen acts on each new request,
 * including one made before it has a position.
 */
export const useRecenterRequests = create<{ count: number }>(() => ({ count: 0 }));

export function requestRecenter(): void {
  useRecenterRequests.setState((s) => ({ count: s.count + 1 }));
}
