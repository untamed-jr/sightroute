export interface TripTimes {
  /** The arrival, in ms. Shown in hours and minutes, with the seconds dropped. */
  arrivalMs: number;
  /**
   * Time left in whole minutes, as seconds: the minutes from the clock's current minute to the
   * arrival's, so the clock, the arrival and the time left always add up on screen.
   */
  secondsLeft: number;
}

const MINUTE_MS = 60_000;

/**
 * The arrival and time left that the phone and CarPlay both show. CarPlay takes only a time left
 * and adds it to the clock itself; sent `secondsLeft`, it comes to the same arrival minute.
 */
export function tripTimes(nowMs: number, remainingSeconds: number): TripTimes {
  const seconds = Number.isFinite(remainingSeconds) && remainingSeconds > 0 ? remainingSeconds : 0;
  const arrivalMs = nowMs + seconds * 1000;
  const minutes = Math.floor(arrivalMs / MINUTE_MS) - Math.floor(nowMs / MINUTE_MS);
  return { arrivalMs, secondsLeft: minutes * 60 };
}
