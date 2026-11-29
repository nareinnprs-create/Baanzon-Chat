import { act, renderHook } from '@testing-library/react';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import { useChatContext, useChatFormContext, useAddedChatContext } from '~/Providers';
import { useGetLatestMessage } from '~/hooks/Messages/useLatestMessage';
import { useAuthContext } from '~/hooks/AuthContext';
import useSubmitMessage from '../useSubmitMessage';

const mockSetActivePrompt = jest.fn();
const mockShowToast = jest.fn();
const mockGenerateImageFile = jest.fn();
const mockUploadGeneratedImage = jest.fn();

jest.mock('recoil', () => ({
  ...jest.requireActual('recoil'),
  atom: (options: Record<string, unknown>) =>
    jest.requireActual('recoil').atom({
      ...options,
      key: options.key || `use-submit-message-test-${Math.random()}`,
    }),
  atomFamily: (options: Record<string, unknown>) =>
    jest.requireActual('recoil').atomFamily({
      ...options,
      key: options.key || `use-submit-message-family-test-${Math.random()}`,
    }),
  useRecoilValue: jest.fn(),
  useSetRecoilState: jest.fn(),
}));

/** `@librechat/client` resolves through the real barrel here, which needs the
 *  data-provider's `ProviderId` — mocked away in this suite. The offline queue
 *  only consumes the toast context, so a stub keeps the module graph loadable. */
jest.mock('@librechat/client', () => ({
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/utils/imageIntent', () => ({
  isImageRequest: jest.requireActual('~/utils/imageIntent').isImageRequest,
  isImageEditRequest: jest.requireActual('~/utils/imageIntent').isImageEditRequest,
  fileToReferenceDataUri: jest.fn(async () => null),
  generateImageFile: (...args: unknown[]) => mockGenerateImageFile(...args),
  uploadGeneratedImage: (...args: unknown[]) => mockUploadGeneratedImage(...args),
}));

jest.mock('librechat-data-provider', () => ({
  ...jest.requireActual('librechat-data-provider'),
  replaceSpecialVars: jest.fn(({ text }) => text),
  fileConfig: { checkType: jest.fn(() => true) },
  ResourceType: {
    AGENT: 'agent',
    PROMPTGROUP: 'promptGroup',
    MCPSERVER: 'mcpServer',
    REMOTE_AGENT: 'remoteAgent',
    SKILL: 'skill',
    SHARED_LINK: 'sharedLink',
  },
  AccessRoleIds: {
    AGENT_VIEWER: 'agent_viewer',
    AGENT_EDITOR: 'agent_editor',
    AGENT_OWNER: 'agent_owner',
    PROMPTGROUP_VIEWER: 'promptGroup_viewer',
    PROMPTGROUP_EDITOR: 'promptGroup_editor',
    PROMPTGROUP_OWNER: 'promptGroup_owner',
    MCPSERVER_VIEWER: 'mcpServer_viewer',
    MCPSERVER_EDITOR: 'mcpServer_editor',
    MCPSERVER_OWNER: 'mcpServer_owner',
    REMOTE_AGENT_VIEWER: 'remoteAgent_viewer',
    REMOTE_AGENT_EDITOR: 'remoteAgent_editor',
    REMOTE_AGENT_OWNER: 'remoteAgent_owner',
    SKILL_VIEWER: 'skill_viewer',
    SKILL_EDITOR: 'skill_editor',
    SKILL_OWNER: 'skill_owner',
    SHARED_LINK_VIEWER: 'sharedLink_viewer',
    SHARED_LINK_OWNER: 'sharedLink_owner',
  },
  ContentTypes: {
    TEXT: 'text',
    THINK: 'think',
    TEXT_DELTA: 'text_delta',
    TOOL_CALL: 'tool_call',
    IMAGE_FILE: 'image_file',
    IMAGE_URL: 'image_url',
    VIDEO_URL: 'video_url',
    INPUT_AUDIO: 'input_audio',
    AGENT_UPDATE: 'agent_update',
    SUMMARY: 'summary',
    ACTIVITY_LABEL: 'activity_label',
    STEER: 'steer',
    ERROR: 'error',
  },
  LocalStorageKeys: {
    LAST_MCP_: 'last_mcp_',
    LAST_CODE_TOGGLE_: 'last_code_toggle_',
    LAST_WEB_SEARCH_TOGGLE_: 'last_web_search_toggle_',
    LAST_FILE_SEARCH_TOGGLE_: 'last_file_search_toggle_',
    LAST_ARTIFACTS_TOGGLE_: 'last_artifacts_toggle_',
    LAST_MEMORY_TOGGLE_: 'last_memory_toggle_',
    PIN_MCP_: 'pin_mcp_',
  },
}));

jest.mock('~/Providers', () => ({
  useChatContext: jest.fn(),
  useChatFormContext: jest.fn(),
  useAddedChatContext: jest.fn(),
}));

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: jest.fn(),
}));

jest.mock('~/hooks/Messages/useLatestMessage', () => ({
  useGetLatestMessage: jest.fn(),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: jest.fn(() => ({ data: undefined })),
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    autoSendPrompts: 'autoSendPrompts',
    activePromptByIndex: jest.fn(() => 'activePromptByIndex'),
  },
}));

const mockUseRecoilValue = useRecoilValue as jest.Mock;
const mockUseSetRecoilState = useSetRecoilState as jest.Mock;
const mockUseChatContext = useChatContext as jest.Mock;
const mockUseChatFormContext = useChatFormContext as jest.Mock;
const mockUseAddedChatContext = useAddedChatContext as jest.Mock;
const mockUseAuthContext = useAuthContext as jest.Mock;
const mockUseGetLatestMessage = useGetLatestMessage as jest.Mock;

describe('useSubmitMessage', () => {
  const ask = jest.fn();
  const reset = jest.fn();
  const setMessages = jest.fn();
  const getMessages = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseRecoilValue.mockReturnValue(false);
    mockUseSetRecoilState.mockReturnValue(mockSetActivePrompt);
    mockUseAuthContext.mockReturnValue({ user: { id: 'user-1' }, token: 'tok-1' });
    mockUseAddedChatContext.mockReturnValue({ conversation: null });
    mockUseChatFormContext.mockReturnValue({ reset, getValues: jest.fn(() => '') });
    mockUseGetLatestMessage.mockReturnValue(() => ({ messageId: 'assistant-message' }));
    getMessages.mockReturnValue([{ messageId: 'assistant-message' }]);
    mockUseChatContext.mockReturnValue({
      ask,
      index: 0,
      getMessages,
      setMessages,
    });
  });

  it('propagates blocked submits so direct callers can preserve their text', () => {
    ask.mockReturnValue(false);

    const { result } = renderHook(() => useSubmitMessage());

    let submitted: false | void = undefined;
    act(() => {
      submitted = result.current.submitMessage({ text: 'dictated follow-up' });
    });

    expect(submitted).toBe(false);
    expect(reset).not.toHaveBeenCalled();
  });

  it('reads the tail at call time and appends it to root when missing', () => {
    const rootMessages = [{ messageId: 'root-user' }];
    const latest = { messageId: 'assistant-tail', text: 'tail' };
    const reader = jest.fn(() => latest);
    mockUseGetLatestMessage.mockReturnValue(reader);
    getMessages.mockReturnValue(rootMessages);
    ask.mockReturnValue(true);

    const { result } = renderHook(() => useSubmitMessage());
    act(() => {
      result.current.submitMessage({ text: 'hello' });
    });

    expect(reader).toHaveBeenCalled();
    expect(setMessages).toHaveBeenCalledWith([...rootMessages, latest]);
    expect(ask).toHaveBeenCalled();
    expect(reset).toHaveBeenCalled();
  });

  it('does not append when the latest message is already in root', () => {
    const latest = { messageId: 'assistant-tail' };
    mockUseGetLatestMessage.mockReturnValue(() => latest);
    getMessages.mockReturnValue([latest]);
    ask.mockReturnValue(true);

    const { result } = renderHook(() => useSubmitMessage());
    act(() => {
      result.current.submitMessage({ text: 'hello' });
    });

    expect(setMessages).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalled();
  });

  it('does not append when there is no latest message', () => {
    mockUseGetLatestMessage.mockReturnValue(() => null);
    getMessages.mockReturnValue([{ messageId: 'root-user' }]);
    ask.mockReturnValue(true);

    const { result } = renderHook(() => useSubmitMessage());
    act(() => {
      result.current.submitMessage({ text: 'hello' });
    });

    expect(setMessages).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalled();
  });

  it('forwards a per-turn model lane without changing conversation state', () => {
    ask.mockReturnValue(true);
    const { result } = renderHook(() => useSubmitMessage());

    act(() => {
      result.current.submitMessage({ text: 'inspect this', overrideLane: 'vision' });
    });

    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'inspect this' }),
      expect.objectContaining({ overrideLane: 'vision' }),
    );
  });

  it('uses the recovery source as the stable user row and forwards the attempt fields', () => {
    ask.mockReturnValue(true);
    const { result } = renderHook(() => useSubmitMessage());

    act(() => {
      result.current.submitMessage({
        text: 'recover once',
        overrideClientRequestId: 'attempt-uuid',
        overrideRecoverySteerId: 'source-steer',
      });
    });

    expect(ask).toHaveBeenCalledWith(
      { text: 'recover once', overrideUserMessageId: 'source-steer' },
      expect.objectContaining({
        overrideClientRequestId: 'attempt-uuid',
        overrideRecoverySteerId: 'source-steer',
      }),
    );
  });

  describe('image intent interception', () => {
    it('generates, uploads, and submits the message with the file attached', async () => {
      ask.mockReturnValue(true);
      mockGenerateImageFile.mockResolvedValue(new File(['x'], 'img.png', { type: 'image/png' }));
      mockUploadGeneratedImage.mockResolvedValue({
        file_id: 'file-1',
        filepath: '/images/file-1.png',
        filename: 'img.png',
        type: 'image/png',
        height: 512,
        width: 512,
      });
      const { result } = renderHook(() => useSubmitMessage());

      await act(async () => {
        result.current.submitMessage({ text: 'generate an image of a cat' });
      });

      expect(mockGenerateImageFile).toHaveBeenCalledWith('generate an image of a cat', 'tok-1');
      expect(mockUploadGeneratedImage).toHaveBeenCalledWith({
        file: expect.any(File),
        conversation: undefined,
        isTemporary: false,
      });
      expect(ask).toHaveBeenCalledWith(
        { text: 'generate an image of a cat' },
        expect.objectContaining({
          overrideFiles: [
            {
              file_id: 'file-1',
              filepath: '/images/file-1.png',
              filename: 'img.png',
              type: 'image/png',
              height: 512,
              width: 512,
            },
          ],
        }),
      );
      expect(reset).toHaveBeenCalled();
    });

    it('falls back to a plain send and toasts the server message when generation fails', async () => {
      ask.mockReturnValue(true);
      mockGenerateImageFile.mockRejectedValue(
        Object.assign(new Error('Too many images this minute'), {
          serverMessage: 'Too many images this minute',
        }),
      );
      const { result } = renderHook(() => useSubmitMessage());

      await act(async () => {
        result.current.submitMessage({ text: 'draw a picture of the moon' });
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Too many images this minute', status: 'error' }),
      );
      expect(ask).toHaveBeenCalledWith(
        { text: 'draw a picture of the moon' },
        expect.objectContaining({ overrideFiles: undefined }),
      );
      expect(reset).toHaveBeenCalled();
    });

    it('does not intercept when the composer already carries attachments', () => {
      ask.mockReturnValue(true);
      mockUseChatContext.mockReturnValue({
        ask,
        index: 0,
        getMessages,
        setMessages,
        files: new Map([['a', { file_id: 'a' }]]),
      });
      const { result } = renderHook(() => useSubmitMessage());

      act(() => {
        result.current.submitMessage({ text: 'generate an image of a cat' });
      });

      expect(mockGenerateImageFile).not.toHaveBeenCalled();
      expect(ask).toHaveBeenCalledWith(
        { text: 'generate an image of a cat' },
        expect.objectContaining({ overrideFiles: undefined }),
      );
    });

    it('does not intercept caller-supplied files (queued drains carry their own)', () => {
      ask.mockReturnValue(true);
      const queuedFile = { file_id: 'queued-1', filepath: '/images/queued-1.png' };
      const { result } = renderHook(() => useSubmitMessage());

      act(() => {
        result.current.submitMessage({
          text: 'generate an image of a cat',
          overrideFiles: [queuedFile],
        });
      });

      expect(mockGenerateImageFile).not.toHaveBeenCalled();
      expect(ask).toHaveBeenCalledWith(
        { text: 'generate an image of a cat' },
        expect.objectContaining({ overrideFiles: [queuedFile] }),
      );
    });
  });
});
