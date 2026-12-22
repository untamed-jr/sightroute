/**
 * How a spoken line ended:
 * - `spoken`: said to the end;
 * - `stopped`: cut off (mute, end of trip, Siri or another app);
 * - `blocked`: not said, or cut off, because a call is active or iOS asked for no prompts;
 * - `failed`: the audio session could not be started.
 */
export type SpeechOutcome = 'spoken' | 'stopped' | 'blocked' | 'failed';

/** The kind of output a line played on. Only the kind: never a device or car name. */
export type SpeechOutput = 'carplay' | 'bluetooth' | 'phone' | 'other';

export interface SpeechEnd {
  id: string;
  outcome: SpeechOutcome;
  output?: SpeechOutput;
}

export type TripAudioEvents = {
  /** A call started (ringing or dialling counts) or the last one ended. Nothing about the call. */
  onCallChange(event: { active: boolean }): void;
  /** iOS only. Sent once for every `speak`. */
  onSpeechEnd(event: SpeechEnd): void;
};
