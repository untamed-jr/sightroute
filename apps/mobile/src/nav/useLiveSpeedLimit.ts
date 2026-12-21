import type { Fix } from '@sightroute/core';
import { useEffect, useReducer, useState } from 'react';

import { getRelayClient } from '../api/relay';
import { createLiveSpeedLimit, type LiveLimit, type LiveSpeedLimitDeps } from './liveSpeedLimit';

const defaultRequest: LiveSpeedLimitDeps['request'] = (trace, signal) =>
  getRelayClient().speedLimit(trace, signal);

/**
 * The live speed limit for a trip (see `liveSpeedLimit.ts`): fed every new fix while `wanted`,
 * cleared and cancelled when not, and stopped when the trip ends.
 */
export function useLiveSpeedLimit(
  fix: Fix | undefined,
  wanted: boolean,
  request: LiveSpeedLimitDeps['request'] = defaultRequest,
): LiveLimit | null {
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const [live] = useState(() =>
    createLiveSpeedLimit({ request: (t, s) => request(t, s), now: Date.now, onChange: changed }),
  );
  useEffect(() => {
    if (fix) live.update(fix, wanted);
    else if (!wanted) live.stop();
  }, [live, fix, wanted]);
  useEffect(() => () => live.stop(), [live]);
  return live.limit();
}
