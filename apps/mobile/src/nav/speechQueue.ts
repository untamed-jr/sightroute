export type SpeechPriority = 'navigation' | 'camera';

export interface SpeechLine {
  /** Navigation instructions are spoken before waiting camera lines. */
  priority: SpeechPriority;
  /**
   * The words, or a function that builds them at the moment they are spoken (so a distance is
   * current). Returning null drops the line.
   */
  text: string | (() => string | null);
  /** A waiting line with the same key is replaced instead of queued twice. */
  key?: string;
  /** Drop the line if it has not started by this time (ms, same clock as `now`). */
  expiresAt?: number;
  /** Don't start before this time, e.g. to let a chime finish. */
  notBefore?: number;
  /** Checked just before speaking; true drops the line (camera passed, turn already made). */
  isStale?: () => boolean;
}

export interface SpeechDriver {
  /** Speak `text` and call `onEnd` exactly once when it finishes, is stopped or fails. */
  speak(text: string, onEnd: () => void): void;
  stop(): void;
}

export interface SpeechQueueOptions {
  now?: () => number;
  /** Upper bound for one line when the engine never reports the end. Default: by text length. */
  watchdogMs?: (text: string) => number;
  /**
   * True while nothing may be spoken (a phone call). Lines that come up then are dropped, not kept
   * for later, and a line being spoken is stopped.
   */
  isBlocked?: () => boolean;
}

export interface SpeechQueue {
  enqueue(line: SpeechLine): void;
  /** Stops the current line and forgets everything waiting. */
  clear(): void;
  /** Lines waiting, not counting the one being spoken. */
  readonly pending: number;
  readonly speaking: boolean;
}

/** Generous: about 2.5 words a second is normal, so allow 150 ms a character plus 4 s. */
function defaultWatchdogMs(text: string): number {
  return 4000 + text.length * 150;
}

/** How often `isBlocked` is asked while a line is spoken, in case nobody calls `clear`. */
const BLOCKED_POLL_MS = 500;

/**
 * Serialises speech so two lines never talk over each other.
 *
 * - One line at a time; a line that has started is never cut off by a later one.
 * - Waiting navigation lines go before waiting camera lines; otherwise first in, first out.
 * - Expired or stale lines are dropped when their turn comes, and text is built at that moment.
 * - If the speech engine never reports the end of a line, a watchdog moves on, so a lost callback
 *   can't silence every later alert. It stops the engine first: one left paused by an interruption
 *   would otherwise keep every later line waiting behind the lost one.
 * - While blocked (a phone call) lines are dropped, so nothing is spoken in a burst afterwards.
 */
export function createSpeechQueue(
  driver: SpeechDriver,
  options: SpeechQueueOptions = {},
): SpeechQueue {
  const now = options.now ?? Date.now;
  const watchdogMs = options.watchdogMs ?? defaultWatchdogMs;
  let waiting: SpeechLine[] = [];
  let speaking = false;
  /** Bumped whenever the current line ends or is cleared, so late callbacks are ignored. */
  let generation = 0;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let wake: ReturnType<typeof setTimeout> | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;

  const isBlocked = options.isBlocked ?? (() => false);
  const stopDriver = (): void => {
    try {
      driver.stop();
    } catch {
      // Nothing to stop.
    }
  };
  const stopPolling = (): void => {
    if (poll !== undefined) clearInterval(poll);
    poll = undefined;
  };

  const clearTimers = (): void => {
    stopPolling();
    if (watchdog !== undefined) clearTimeout(watchdog);
    if (wake !== undefined) clearTimeout(wake);
    watchdog = undefined;
    wake = undefined;
  };

  const takeNext = (): { line?: SpeechLine; waitMs?: number } => {
    const t = now();
    waiting = waiting.filter((l) => l.expiresAt === undefined || l.expiresAt > t);
    const ordered = [
      ...waiting.filter((l) => l.priority === 'navigation'),
      ...waiting.filter((l) => l.priority === 'camera'),
    ];
    const ready = ordered.find((l) => l.notBefore === undefined || l.notBefore <= t);
    if (ready) {
      waiting = waiting.filter((l) => l !== ready);
      return { line: ready };
    }
    if (ordered.length === 0) return {};
    const soonest = Math.min(...ordered.map((l) => l.notBefore ?? t));
    return { waitMs: Math.max(1, soonest - t) };
  };

  const clear = (): void => {
    waiting = [];
    clearTimers();
    const wasSpeaking = speaking;
    generation++;
    speaking = false;
    if (wasSpeaking) stopDriver();
  };

  const pump = (): void => {
    if (speaking) return;
    if (wake !== undefined) {
      clearTimeout(wake);
      wake = undefined;
    }
    if (waiting.length > 0 && isBlocked()) {
      waiting = [];
      return;
    }
    for (;;) {
      const { line, waitMs } = takeNext();
      if (!line) {
        if (waitMs !== undefined) wake = setTimeout(pump, waitMs);
        return;
      }
      if (line.isStale?.()) continue;
      const text = typeof line.text === 'function' ? line.text() : line.text;
      if (!text) continue;

      speaking = true;
      const mine = ++generation;
      const finish = (): void => {
        if (mine !== generation) return;
        generation++;
        speaking = false;
        if (watchdog !== undefined) clearTimeout(watchdog);
        watchdog = undefined;
        stopPolling();
        pump();
      };
      watchdog = setTimeout(() => {
        stopDriver();
        finish();
      }, watchdogMs(text));
      if (options.isBlocked) {
        poll = setInterval(() => {
          if (isBlocked()) clear();
        }, BLOCKED_POLL_MS);
      }
      try {
        driver.speak(text, finish);
      } catch {
        finish();
      }
      return;
    }
  };

  return {
    enqueue(line) {
      if (line.key !== undefined) waiting = waiting.filter((l) => l.key !== line.key);
      waiting.push(line);
      pump();
    },
    clear,
    get pending() {
      return waiting.length;
    },
    get speaking() {
      return speaking;
    },
  };
}
