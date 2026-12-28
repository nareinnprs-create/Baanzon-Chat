import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { RecoilRoot } from 'recoil';
import { Provider, createStore } from 'jotai';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import ImportWizard, { detectImportProvider } from '../ImportWizard';
import OnboardingChecklist, { ONBOARDING_CHECKLIST_KEY } from '../OnboardingChecklist';
import ProductTour, { PRODUCT_TOUR_KEY } from '../ProductTour';
import OnboardingFlow, { ONBOARDING_STATUS_KEY } from '../OnboardingFlow';
import { chatFirstRoleAtom } from '~/components/ChatFirst/state';

const mockMutate = jest.fn();
const mockShowToast = jest.fn();
const mockLocalize = (key: string) => key;
let uploadOptions: { onSuccess?: () => void; onError?: (error: unknown) => void } = {};

jest.mock('~/data-provider', () => ({
  startupConfigKey: () => ['startupConfig'],
  useUploadConversationsMutation: (options: typeof uploadOptions) => {
    uploadOptions = options;
    return { mutate: mockMutate };
  },
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => mockLocalize,
}));

jest.mock('~/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useQueryClient: () => ({ getQueryData: () => undefined }),
}));

function makeJsonFile(content: string, name = 'conversations.json'): File {
  const file = new File([content], name, { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(content) });
  return file;
}

describe('detectImportProvider', () => {
  it('recognizes ChatGPT, Claude, LibreChat and Chatbot UI exports', () => {
    expect(detectImportProvider([{ mapping: {} }])).toEqual({ provider: 'chatgpt', count: 1 });
    expect(detectImportProvider([{ chat_messages: [] }, { chat_messages: [] }])).toEqual({
      provider: 'claude',
      count: 2,
    });
    expect(detectImportProvider({ conversationId: 'c1', messages: [] })).toEqual({
      provider: 'librechat',
      count: 1,
    });
    expect(detectImportProvider({ version: 1, history: [] })).toEqual({
      provider: 'chatbotui',
      count: 1,
    });
    expect(detectImportProvider({ nope: true })).toEqual({ provider: 'unknown', count: 0 });
  });
});

describe('ImportWizard', () => {
  beforeEach(() => {
    mockMutate.mockReset();
    mockShowToast.mockReset();
    uploadOptions = {};
  });

  it('previews a Claude export and uploads it as multipart form data', async () => {
    const payload = JSON.stringify([{ chat_messages: [{ text: 'hi' }] }, { chat_messages: [] }]);
    const file = makeJsonFile(payload);
    render(<ImportWizard />);

    fireEvent.change(screen.getByTestId('import-file-input'), { target: { files: [file] } });
    const preview = await screen.findByTestId('import-preview');
    expect(preview).toHaveTextContent('com_ui_import_wizard_detected');

    fireEvent.click(screen.getByTestId('import-upload'));
    expect(mockMutate).toHaveBeenCalledTimes(1);
    const formData = mockMutate.mock.calls[0][0] as FormData;
    expect(formData.get('file')).toBeTruthy();

    uploadOptions.onSuccess?.();
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_import_wizard_done',
      status: 'success',
    });
  });

  it('rejects invalid JSON and unknown export shapes', async () => {
    render(<ImportWizard />);
    const badFile = makeJsonFile('{oops', 'bad.json');
    fireEvent.change(screen.getByTestId('import-file-input'), { target: { files: [badFile] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'com_ui_import_wizard_invalid_json',
    );

    const unknownFile = makeJsonFile(JSON.stringify({ nope: 1 }), 'other.json');
    fireEvent.change(screen.getByTestId('import-file-input'), {
      target: { files: [unknownFile] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'com_ui_import_wizard_unknown_format',
    );
    expect(screen.getByTestId('import-upload')).toBeDisabled();
  });

  it('warns when the selected provider differs from the detected export', async () => {
    const file = makeJsonFile(JSON.stringify([{ mapping: {} }]));
    render(<ImportWizard />);
    fireEvent.click(screen.getByTestId('import-provider-claude'));
    fireEvent.change(screen.getByTestId('import-file-input'), { target: { files: [file] } });
    expect(await screen.findByTestId('import-mismatch')).toHaveTextContent(
      'com_ui_import_wizard_mismatch',
    );
  });
});

describe('OnboardingChecklist', () => {
  beforeEach(() => localStorage.clear());

  it('tracks manual items, persists progress and can be dismissed', () => {
    render(
      <MemoryRouter>
        <OnboardingChecklist />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('onboarding-checklist-progress')).toHaveTextContent(
      'com_ui_onboarding_checklist_progress',
    );
    fireEvent.click(screen.getByTestId('onboarding-checklist-toggle-chat'));
    expect(JSON.parse(localStorage.getItem(ONBOARDING_CHECKLIST_KEY) ?? '{}')).toMatchObject({
      done: { chat: true },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_onboarding_checklist_dismiss' }));
    expect(screen.queryByTestId('onboarding-checklist')).not.toBeInTheDocument();
  });

  it('marks the role item done when a role is selected', () => {
    const store = createStore();
    store.set(chatFirstRoleAtom, 'student');
    render(
      <MemoryRouter>
        <Provider store={store}>
          <OnboardingChecklist />
        </Provider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('onboarding-checklist-item-role')).toHaveTextContent(
      'com_ui_onboarding_checklist_done',
    );
  });
});

describe('ProductTour', () => {
  beforeEach(() => localStorage.clear());

  it('walks all steps once and remembers completion', () => {
    const first = render(<ProductTour />);
    expect(screen.getByTestId('product-tour-dialog')).toBeInTheDocument();
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByTestId('product-tour-next'));
    }
    fireEvent.click(screen.getByTestId('product-tour-done'));
    expect(screen.queryByTestId('product-tour-dialog')).not.toBeInTheDocument();
    expect(localStorage.getItem(PRODUCT_TOUR_KEY)).toBe('done');
    first.unmount();

    const second = render(<ProductTour />);
    expect(screen.queryByTestId('product-tour-dialog')).not.toBeInTheDocument();
    second.unmount();
    render(<ProductTour forceOpen />);
    expect(screen.getByTestId('product-tour-dialog')).toBeInTheDocument();
  });

  it('can be skipped with Escape', () => {
    render(<ProductTour />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(localStorage.getItem(PRODUCT_TOUR_KEY)).toBe('skipped');
  });
});

describe('OnboardingFlow role setup and import entry', () => {
  beforeEach(() => {
    localStorage.clear();
    mockMutate.mockReset();
  });

  it('selects a role on the preferences step and opens the import wizard on the task step', async () => {
    render(
      <RecoilRoot>
        <OnboardingFlow />
      </RecoilRoot>,
    );
    fireEvent.click(screen.getByTestId('onboarding-next'));
    fireEvent.click(screen.getByTestId('onboarding-role-student'));
    expect(screen.getByTestId('onboarding-role-student')).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('baanzon.chatFirst.role')).toContain('student');

    fireEvent.click(screen.getByTestId('onboarding-next'));
    expect(screen.getByTestId('onboarding-import-open')).toHaveAttribute(
      'href',
      '/onboarding#import',
    );
    expect(localStorage.getItem(ONBOARDING_STATUS_KEY)).toBeNull();
  });
});
