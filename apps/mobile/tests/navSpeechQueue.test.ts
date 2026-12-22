import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { createSpeechQueue, type SpeechDriver } from '../src/nav/speechQueue';

function fakeDriver() {
  const spoken: string[] = [];
  let end: (() => void) | undefined;
  const driver: SpeechDriver = {
    speak(text, onEnd) {
      spoken.push(text);
      end = onEnd;
    },
    stop: jest.fn(),
  };
  return {
    driver,
    spoken,
    /** The engine reports the current line finished. */
    finish: () => end?.(),
  };
}

describe('speech queue', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(0);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('speaks one line at a time, never overlapping', () => {
    const d = fakeDriver();
    const q = createSpeechQueue(d.driver);
    q.enqueue({ priority: 'camera', text: 'one' });
    q.enqueue({ priority: 'camera', text: 'two' });
    expect(d.spoken).toEqual(['one']);
    expect(q.pending).toBe(1);
    d.finish();
    expect(d.spoken).toEqual(['one', 'two']);
    d.finish();
    expect(q.speaking).toBe(false);
  });

  it('puts waiting navigation lines before waiting camera lines, and the camera line follows', () => {
    const d = fakeDriver();
    const q = createSpeechQueue(d.driver);
    q.enqueue({ priority: 'camera', text: 'first camera' });
    q.enqueue({ priority: 'camera', text: 'second camera' });
    q.enqueue({ priority: 'navigation', text: 'turn right' });
    // The line already being spoken is not cut off.
    expect(d.spoken).toEqual(['first camera']);
    d.finish();
    d.finish();
    expect(d.spoken).toEqual(['first camera', 'turn right', 'second camera']);
  });

  it('drops lines that expired while waiting', () => {
    const d = fakeDriver();
    const q = createSpeechQueue(d.driver);
    q.enqueue({ priority: 'navigation', text: 'long instruction' });
    q.enqueue({ priority: 'camera', text: 'stale camera', expiresAt: 5000 });
    q.enqueue({ priority: 'camera', text: 'fresh camera', expiresAt: 60_000 });
    jest.setSystemTime(6000);
    d.finish();
    expect(d.spoken).toEqual(['long instruction', 'fresh camera']);
  });

  it('drops lines whose subject is gone, and builds text when spoken', () => {
    const d = fakeDriver();
    const q = createSpeechQueue(d.driver);
    let passed = false;
    let distance = 500;
    q.enqueue({ priority: 'navigation', text: 'busy' });
    q.enqueue({ priority: 'camera', text: 'passed camera', isStale: () => passed });
    q.enqueue({ priority: 'camera', text: () => `camera in ${distance}` });
    q.enqueue({ priority: 'camera', text: () => null });
    passed = true;
    distance = 300;
    d.finish();
    expect(d.spoken).toEqual(['busy', 'camera in 300']);
    d.finish();
    expect(d.spoken).toHaveLength(2);
    expect(q.speaking).toBe(false);
  });

  it('replaces a waiting line with the same key', () => {
    const d = fakeDriver();
    const q = createSpeechQueue(d.driver);
    q.enqueue({ priority: 'navigation', text: 'busy' });
    q.enqueue({ priority: 'navigation', key: 'guidance', text: 'old turn' });
    q.enqueue({ priority: 'navigation', key: 'guidance', text: 'new turn' });
    d.finish();
    d.finish();
    expect(d.spoken).toEqual(['busy', 'new turn']);
  });

  it('waits for notBefore (so the voice follows the chime)', () => {
    const d = fakeDriver();
    const q = createSpeechQueue(d.driver);
    q.enqueue({ priority: 'camera', text: 'after chime', notBefore: 850 });
    expect(d.spoken).toEqual([]);
    jest.advanceTimersByTime(849);
    expect(d.spoken).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(d.spoken).toEqual(['after chime']);
  });

  it('lets a ready navigation line go while a camera line waits for its chime', () => {
    const d = fakeDriver();
    const q = createSpeechQueue(d.driver);
    q.enqueue({ priority: 'camera', text: 'camera', notBefore: 850 });
    q.enqueue({ priority: 'navigation', text: 'turn left' });
    expect(d.spoken).toEqual(['turn left']);
    jest.advanceTimersByTime(900);
    // Still speaking the instruction: the camera line waits its turn.
    expect(d.spoken).toEqual(['turn left']);
    d.finish();
    expect(d.spoken).toEqual(['turn left', 'camera']);
  });

  it('moves on if the engine never reports the end of a line', () => {
    const d = fakeDriver();
    const q = createSpeechQueue(d.driver, { watchdogMs: () => 3000 });
    q.enqueue({ priority: 'camera', text: 'lost callback' });
    q.enqueue({ priority: 'camera', text: 'next' });
    jest.advanceTimersByTime(3000);
    expect(d.spoken).toEqual(['lost callback', 'next']);
    // The late callback of the first line must not end the second.
    expect(q.speaking).toBe(true);
  });

  it('survives a driver that throws', () => {
    const spoken: string[] = [];
    let fail = true;
    const q = createSpeechQueue({
      speak(text, onEnd) {
        if (fail) {
          fail = false;
          throw new Error('no speech engine');
        }
        spoken.push(text);
        onEnd();
      },
      stop: jest.fn(),
    });
    q.enqueue({ priority: 'camera', text: 'fails' });
    q.enqueue({ priority: 'camera', text: 'works' });
    expect(spoken).toEqual(['works']);
  });

  it('clear stops the current line and forgets the rest', () => {
    const d = fakeDriver();
    const q = createSpeechQueue(d.driver);
    q.enqueue({ priority: 'navigation', text: 'speaking' });
    q.enqueue({ priority: 'camera', text: 'waiting' });
    q.clear();
    expect(d.driver.stop).toHaveBeenCalledTimes(1);
    expect(q.pending).toBe(0);
    expect(q.speaking).toBe(false);
    // The stopped line's end callback arrives late and must not start anything.
    d.finish();
    q.enqueue({ priority: 'camera', text: 'after mute' });
    expect(d.spoken).toEqual(['speaking', 'after mute']);
  });

  it('stops the engine before moving on from a lost line, so a paused engine starts again', () => {
    const d = fakeDriver();
    const q = createSpeechQueue(d.driver, { watchdogMs: () => 3000 });
    q.enqueue({ priority: 'navigation', text: 'interrupted by Siri' });
    jest.advanceTimersByTime(3000);
    expect(d.driver.stop).toHaveBeenCalledTimes(1);
    q.enqueue({ priority: 'navigation', text: 'next turn' });
    expect(d.spoken).toEqual(['interrupted by Siri', 'next turn']);
  });

  describe('during a phone call', () => {
    function withCall() {
      const d = fakeDriver();
      const call = { active: false };
      return { ...d, call, q: createSpeechQueue(d.driver, { isBlocked: () => call.active }) };
    }

    it('drops what comes up, and speaks only the next line after the call', () => {
      const h = withCall();
      h.call.active = true;
      h.q.enqueue({ priority: 'navigation', key: 'guidance', text: 'in half a mile' });
      h.q.enqueue({ priority: 'camera', text: 'camera ahead' });
      expect(h.q.pending).toBe(0);
      h.call.active = false;
      jest.advanceTimersByTime(60_000);
      expect(h.spoken).toEqual([]);
      h.q.enqueue({ priority: 'navigation', key: 'guidance', text: 'turn right' });
      expect(h.spoken).toEqual(['turn right']);
    });

    it('drops a line that was waiting for its chime when the call started', () => {
      const h = withCall();
      h.q.enqueue({ priority: 'camera', text: 'camera ahead', notBefore: 850 });
      h.call.active = true;
      jest.advanceTimersByTime(850);
      h.call.active = false;
      jest.advanceTimersByTime(60_000);
      expect(h.spoken).toEqual([]);
      expect(h.q.pending).toBe(0);
    });

    it('stops a line being spoken even if no event announced the call', () => {
      const h = withCall();
      h.q.enqueue({ priority: 'navigation', text: 'turn right' });
      h.q.enqueue({ priority: 'camera', text: 'waiting' });
      h.call.active = true;
      jest.advanceTimersByTime(500);
      expect(h.driver.stop).toHaveBeenCalledTimes(1);
      expect(h.q.speaking).toBe(false);
      expect(h.q.pending).toBe(0);
      expect(h.spoken).toEqual(['turn right']);
    });
  });
});
