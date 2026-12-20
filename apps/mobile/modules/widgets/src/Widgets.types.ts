/**
 * Everything the Home Screen and Lock Screen widgets know. The app writes it to the App Group's
 * shared `UserDefaults`; the widget extension reads it. It holds a count, a time, a yes/no and
 * ready-made wording: **no coordinates, no place names, no addresses**. `src/widgets/snapshot.ts`
 * builds it and refuses to hand over anything else.
 */
export interface WidgetSnapshot {
  /** Cameras within about a mile of where the map last had the phone. Null when not known. */
  cameraCount: number | null;
  /** When the count was taken, in whole seconds since 1970. */
  updatedAtEpochSeconds: number;
  /** Whether a Home is saved. Not the place itself. */
  homeSet: boolean;
  /** Under the count: "cameras within 1 mile". */
  countCaption: string;
  /** In place of the count when there is none. */
  noCountText: string;
  /** The link that plans a Privacy route home. */
  routeHomeLabel: string;
  /** The link that starts Drive. */
  driveLabel: string;
}

export interface WidgetsCommands {
  /** True when the build has the App Group (made with `SIGHTROUTE_WIDGETS=1`). */
  isSupported(): boolean;
  /** Stores the snapshot and asks iOS to redraw the widgets. False when there is no App Group. */
  writeSnapshot(snapshot: WidgetSnapshot): boolean;
}
