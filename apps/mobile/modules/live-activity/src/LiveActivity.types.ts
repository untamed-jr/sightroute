/** Text that stays the same for the whole trip. */
export interface LiveActivityText {
  /** Caption over the arrival time ("Arrival"). */
  arrivalLabel: string;
  /** Shown when the app has stopped updating the activity. */
  staleText: string;
}

/**
 * What the Live Activity shows right now. Every string is ready to draw: units and language are
 * applied in JavaScript, so the Swift views hold no wording.
 */
export interface LiveActivityState {
  /** SF Symbol for the next maneuver, or for the trip's state when there is none. */
  symbol: string;
  /** The next maneuver ("Turn right onto Main Street"), or the state ("Rerouting…"). */
  instruction: string;
  /** Distance to the next maneuver ("0.3 mi"). */
  distance?: string;
  /** Arrival time, in seconds since 1970, on a whole minute. */
  arrivalEpochSeconds?: number;
  /** Driving time left ("12 min"). */
  remaining?: string;
  /** SF Symbol for the camera being warned about. Absent when there is no warning. */
  cameraSymbol?: string;
  /** The warning ("Plate reader in 0.3 mi"). */
  cameraText?: string;
  /** The warning's distance alone ("0.3 mi"), for the Dynamic Island's compact view. */
  cameraDistance?: string;
}

export interface LiveActivityCommands {
  /** True when the build has the widget extension (made with `SIGHTROUTE_LIVE_ACTIVITY=1`). */
  isSupported(): boolean;
  /** `isSupported()` and the driver allows Live Activities for Sightroute in the Settings app. */
  isEnabled(): boolean;
  /**
   * Starts the activity, replacing any still showing. The system marks it out of date
   * `staleAfterSeconds` from now unless an update arrives first. Resolves false when the system
   * refuses, which it does while the app is not in the foreground.
   */
  start(
    text: LiveActivityText,
    state: LiveActivityState,
    staleAfterSeconds: number,
  ): Promise<boolean>;
  update(state: LiveActivityState, staleAfterSeconds: number): Promise<void>;
  /**
   * Ends the activity. With `dismissAfterSeconds` of 0 it disappears at once; otherwise `state`
   * stays on the Lock Screen for that long.
   */
  end(state: LiveActivityState | null, dismissAfterSeconds: number): Promise<void>;
}
