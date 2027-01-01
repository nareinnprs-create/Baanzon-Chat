import React from 'react';
import { render } from '@testing-library/react';
import { Provider as JotaiProvider, createStore } from 'jotai';
import type { VoiceTurnAttachment } from '../types';
import { requestVisualTurnDetailed } from '~/components/Voice/live/api';
import { ChatContext } from '~/Providers/ChatContext';
import useDiyaVoice from '~/hooks/useDiyaVoice';
import { requestDiyaTurn } from '../api';
import VoicePanel from '../VoicePanel';

jest.mock('~/hooks/AuthContext', () => ({
  useAuthToken: () => 'tok-123',
}));
jest.mock('~/components/Chat/Menus/OpenSidebar', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('~/components/Voice/authFetch', () => ({
  voiceFetch: jest.fn(() => new Promise(() => undefined)),
}));
jest.mock('~/hooks/useWakeLock', () => ({
  __esModule: true,
  default: () => undefined,
}));
jest.mock('~/components/Voice/live/useLiveVisual', () => ({
  __esModule: true,
  default: () => ({
    camera: { status: 'off', error: null, frame: null },
    screen: { status: 'off', error: null, frame: null },
    getAttachment: () => null,
    stopAll: jest.fn(),
    startCamera: jest.fn(),
    stopCamera: jest.fn(),
    startScreen: jest.fn(),
    stopScreen: jest.fn(),
    captureNow: jest.fn(),
    dismissError: jest.fn(),
    paused: false,
    blurred: false,
    togglePause: jest.fn(),
    toggleBlur: jest.fn(),
  }),
}));
jest.mock('~/components/Voice/live/LiveVisualControls', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('~/hooks/useDiyaVoice', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('~/components/Voice/live/api', () => ({
  requestVisualTurnDetailed: jest.fn(),
  requestVisualTurn: jest.fn(),
}));
jest.mock('../api', () => ({
  requestDiyaTurn: jest.fn(),
}));

const mockVoice = {
  status: 'idle',
  supported: true,
  muted: false,
  bargeIn: false,
  transcripts: [],
  error: null,
  canRetryTurn: false,
  start: jest.fn(),
  stop: jest.fn(),
  toggle: jest.fn(),
  setMuted: jest.fn(),
  interrupt: jest.fn(),
  retryTurn: jest.fn(),
  newSession: jest.fn(),
  endUtterance: jest.fn(),
};

function renderPanel(conversationId?: string) {
  let capturedTurn: VoicePanelTurn | undefined;
  (useDiyaVoice as jest.Mock).mockImplementation((options) => {
    capturedTurn = options.turn;
    return mockVoice;
  });
  const store = createStore();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <JotaiProvider store={store}>
      <ChatContext.Provider
        value={
          (conversationId
            ? { conversation: { conversationId } }
            : { conversation: null }) as unknown as React.ContextType<typeof ChatContext>
        }
      >
        {children}
      </ChatContext.Provider>
    </JotaiProvider>
  );
  render(<VoicePanel />, { wrapper });
  return capturedTurn as VoicePanelTurn;
}

type VoicePanelTurn = (
  text: string,
  history: { role: 'user' | 'assistant'; content: string }[],
  signal: AbortSignal,
  language?: string,
  attachment?: VoiceTurnAttachment,
) => Promise<string>;

const attachment: VoiceTurnAttachment = {
  frames: [{ image: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg', source: 'screen' }],
  sources: ['screen'],
};

describe('VoicePanel default visual turn', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('passes the current concrete conversationId to requestVisualTurnDetailed', async () => {
    (requestVisualTurnDetailed as jest.Mock).mockResolvedValue({
      reply: 'A chart of sales.',
      conversationId: 'conv-1',
      language: 'ta',
    });
    const turn = renderPanel('11111111-1111-4111-8111-111111111111');
    const signal = new AbortController().signal;

    await expect(turn('read this', [], signal, 'ta', attachment)).resolves.toBe(
      'A chart of sales.',
    );
    expect(requestVisualTurnDetailed).toHaveBeenCalledWith(
      'read this',
      [],
      signal,
      'tok-123',
      'ta',
      attachment.frames,
      '11111111-1111-4111-8111-111111111111',
    );
  });

  it('omits the placeholder new-chat id so the server can create a conversation', async () => {
    (requestVisualTurnDetailed as jest.Mock).mockResolvedValue({
      reply: 'A chart.',
      conversationId: 'server-created',
    });
    const turn = renderPanel('new');
    const signal = new AbortController().signal;

    await expect(turn('read this', [], signal, 'en', attachment)).resolves.toBe('A chart.');
    expect(requestVisualTurnDetailed).toHaveBeenCalledWith(
      'read this',
      [],
      signal,
      'tok-123',
      'en',
      attachment.frames,
      undefined,
    );
  });

  it('keeps the stateless text turn fallback', async () => {
    (requestDiyaTurn as jest.Mock).mockResolvedValue('Hello from Diya.');
    const turn = renderPanel();
    const signal = new AbortController().signal;

    await expect(turn('hello', [], signal, 'en')).resolves.toBe('Hello from Diya.');
    expect(requestDiyaTurn).toHaveBeenCalledWith('hello', [], signal, 'tok-123', 'en');
    expect(requestVisualTurnDetailed).not.toHaveBeenCalled();
  });
});
