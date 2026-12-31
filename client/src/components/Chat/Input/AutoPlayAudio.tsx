import { memo } from 'react';
import { useRecoilValue } from 'recoil';
import { useDiyaActive } from '~/components/Voice/events';
import BrowserAudio from './BrowserAudio';
import ServerAudio from './ServerAudio';
import StreamAudio from './StreamAudio';
import { TTSEndpoints } from '~/common';
import store from '~/store';

/**
 * Mount point for "Autoplay Latest Message". Playback has to honor the selected TTS engine
 * the same way the message speaker button does, otherwise the Browser engine silently falls
 * through to the external endpoint and never reaches the Web Speech API.
 */
function AutoPlayAudio({ index = 0 }) {
  const engineTTS = useRecoilValue<string>(store.engineTTS);
  const speechSettingsInitialized = useRecoilValue(store.speechSettingsInitialized);
  // Diya owns the speaker during a voice session; chat autoplay must not
  // talk over her or steal playback from the orb.
  const diyaActive = useDiyaActive();

  if (!speechSettingsInitialized || diyaActive) {
    return null;
  }

  const AutoPlayComponents = {
    [TTSEndpoints.server]: ServerAudio,
    [TTSEndpoints.browser]: BrowserAudio,
    [TTSEndpoints.external]: StreamAudio,
  };

  const SelectedAutoPlay = AutoPlayComponents[engineTTS];
  if (!SelectedAutoPlay) {
    return null;
  }

  return <SelectedAutoPlay index={index} />;
}

export default memo(AutoPlayAudio);
