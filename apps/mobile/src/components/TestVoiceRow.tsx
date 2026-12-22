import { useEffect, useRef, useState } from 'react';

import { strings } from '../i18n';
import { testVoice, type VoiceTestResult } from '../nav/voice';
import { ListRow } from './ListRow';

function resultText(result: VoiceTestResult): string {
  const s = strings.settings;
  if (result.outcome === 'call') return s.testVoiceCall;
  if (result.outcome === 'spoken') return s.testVoiceDone[result.output ?? 'other'];
  // Cut off by a call, mute or another app, or the phone refused to play it.
  return s.testVoiceFailed;
}

/** Settings → Test voice: one line, spoken as directions are, and where it played. */
export function TestVoiceRow() {
  const s = strings.settings;
  const [state, setState] = useState<VoiceTestResult | 'idle' | 'playing'>('idle');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const subtitle =
    state === 'idle'
      ? s.testVoiceHint
      : state === 'playing'
        ? s.testVoicePlaying
        : resultText(state);
  return (
    <ListRow
      title={s.testVoice}
      subtitle={subtitle}
      kind="action"
      onPress={() => {
        setState('playing');
        testVoice((result) => {
          if (mounted.current) setState(result);
        });
      }}
      divider
      testID="settings-test-voice"
    />
  );
}
