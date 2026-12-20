import { useState } from 'react';

import { createZoomFollower, type FollowZoomInput } from './followCamera';

/**
 * The follow zoom for this render: heads for `followZoom(input)` at a limited rate from the zoom
 * of the previous render, so a speed change or a passed turn eases the map in or out. The trip
 * maps render once per fix, about once a second.
 */
export function useFollowZoom(input: FollowZoomInput, now: () => number = Date.now): number {
  const [follower] = useState(createZoomFollower);
  return follower.next(input, now());
}
