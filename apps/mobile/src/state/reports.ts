import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { recentSends } from '../report/rateLimit';

export const REPORTS_STORAGE_KEY = 'sightroute.reports.v1';

/**
 * What the phone remembers about reporting: whether the one-time explainer was shown, and when
 * the last few reports were sent (only for the hourly limit). Never the note, its text, its
 * location or its id.
 */
export interface ReportsData {
  explainerSeen: boolean;
  sentAt: number[];
}

export interface ReportsState extends ReportsData {
  markExplainerSeen: () => void;
  recordSend: (now: number) => void;
  clearAll: () => void;
}

export function sanitizeReports(stored: unknown, now: number = Date.now()): Partial<ReportsData> {
  if (typeof stored !== 'object' || stored === null) return {};
  const s = stored as Record<string, unknown>;
  const out: Partial<ReportsData> = {};
  if (typeof s.explainerSeen === 'boolean') out.explainerSeen = s.explainerSeen;
  if (Array.isArray(s.sentAt)) {
    out.sentAt = recentSends(
      s.sentAt.filter((t): t is number => typeof t === 'number' && Number.isFinite(t)),
      now,
    );
  }
  return out;
}

export const useReports = create<ReportsState>()(
  persist(
    (setState) => ({
      explainerSeen: false,
      sentAt: [],
      markExplainerSeen: () => setState({ explainerSeen: true }),
      recordSend: (now) => setState((s) => ({ sentAt: [...recentSends(s.sentAt, now), now] })),
      clearAll: () => setState({ explainerSeen: false, sentAt: [] }),
    }),
    {
      name: REPORTS_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ explainerSeen, sentAt }): ReportsData => ({ explainerSeen, sentAt }),
      merge: (persisted, current) => ({ ...current, ...sanitizeReports(persisted) }),
    },
  ),
);
