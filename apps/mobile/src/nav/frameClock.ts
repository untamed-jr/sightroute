/**
 * Calls `tick` once per frame until the returned function is called. The phone's map runs on the
 * display's own frames; CarPlay's map has a clock of its own (`carplay/carFrameClock.ts`).
 */
export type FrameClock = (tick: () => void) => () => void;

export const displayFrameClock: FrameClock = (tick) => {
  let stopped = false;
  let id = 0;
  const frame = () => {
    if (stopped) return;
    id = requestAnimationFrame(frame);
    tick();
  };
  id = requestAnimationFrame(frame);
  return () => {
    stopped = true;
    cancelAnimationFrame(id);
  };
};
