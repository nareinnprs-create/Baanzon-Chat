import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { localizeOrFallback } from '~/components/India/shared/localize';
import DocumentAIWorkspace from '../core/DocumentAIWorkspace';
import MessagingWorkspace from '../core/MessagingWorkspace';
import LanguageWorkspace from '../core/LanguageWorkspace';
import { indiaApi } from '~/components/India/shared/api';
import TodayWorkspace from '../core/TodayWorkspace';
import TrustWorkspace from '../core/TrustWorkspace';

jest.setTimeout(30_000);

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: { defaultValue?: string }) =>
    options?.defaultValue ?? key,
}));

jest.mock('~/components/India/shared/api', () => ({
  indiaApi: {
    getToday: jest.fn(),
    getHabits: jest.fn(),
    createHabit: jest.fn(),
    checkinHabit: jest.fn(),
    getDocuments: jest.fn(),
    deleteDocument: jest.fn(),
    ocrDocument: jest.fn(),
    documentAction: jest.fn(),
    getTrustSettings: jest.fn(),
    updateTrustSettings: jest.fn(),
    redactPii: jest.fn(),
    getAudit: jest.fn(),
    verifyCitations: jest.fn(),
    getLanguages: jest.fn(),
    detectLanguage: jest.fn(),
    transformLanguage: jest.fn(),
    getMessagingStatus: jest.fn(),
    sendMessage: jest.fn(),
    getConversations: jest.fn(),
    getConversationMessages: jest.fn(),
  },
  errorMessage: (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback,
}));

const api = indiaApi as jest.Mocked<typeof indiaApi>;

function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  jest.resetAllMocks();
});

describe('localizeOrFallback', () => {
  it('falls back when the key is missing and keeps real translations', () => {
    const missing = ((key: string) => key) as unknown as Parameters<typeof localizeOrFallback>[0];
    expect(localizeOrFallback(missing, 'com_ui_missing', 'English fallback')).toBe(
      'English fallback',
    );
    const translated = (() => 'Translated') as unknown as Parameters<typeof localizeOrFallback>[0];
    expect(localizeOrFallback(translated, 'com_ui_present', 'English fallback')).toBe('Translated');
  });
});

describe('TodayWorkspace', () => {
  it('shows the day summary, habits, creates a habit and checks in', async () => {
    api.getToday.mockResolvedValue({
      dateKey: '2026-12-22',
      timezone: 'Asia/Kolkata',
      greeting: 'Good morning',
      summary: '3 tasks due today',
      sections: {
        tasks: [{ title: 'Pay rent' }],
        habits: [],
        study: ['Read chapter 1'],
        business: [],
        research: [],
        reminders: ['Call mom'],
        notifications: [],
      },
      proactive: {
        dateKey: '2026-12-22',
        timezone: 'Asia/Kolkata',
        generatedAt: '2026-12-22T03:30:00.000Z',
        greeting: 'Good morning',
        summary: 'Good morning. 1 task due today, 1 unread notification.',
        counts: { dueTodayTasks: 1, unreadNotifications: 1 },
        nextActions: [
          {
            kind: 'due_today_task',
            title: 'Pay rent',
            detail: 'high, due 2026-12-22T10:00:00.000Z',
            link: '/tasks?task=t1',
          },
          { kind: 'notification', title: 'Welcome', detail: 'system' },
        ],
        text: '## Daily brief — 2026-12-22\n\n### Due today\n- [ ] Pay rent',
      },
    });
    api.getHabits.mockResolvedValue({
      habits: [{ id: 'h1', title: 'Walk', cadence: 'daily', streak: 3 }],
    });
    api.createHabit.mockResolvedValue({
      habit: { id: 'h2', title: 'Drink water', cadence: 'daily' },
    });
    api.checkinHabit.mockResolvedValue({
      habit: { id: 'h1', title: 'Walk', cadence: 'daily', doneToday: true },
    });

    renderWithQuery(<TodayWorkspace />);

    expect(await screen.findByText('Good morning')).toBeInTheDocument();
    expect(screen.getByText('3 tasks due today')).toBeInTheDocument();
    expect(screen.getAllByText('Pay rent').length).toBeGreaterThan(0);
    expect(screen.getByText('Call mom')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your proactive brief' })).toBeInTheDocument();
    expect(
      screen.getByText('Good morning. 1 task due today, 1 unread notification.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/## Daily brief — 2026-12-22/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Next actions' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pay rent' })).toHaveAttribute(
      'href',
      '/tasks?task=t1',
    );
    expect(screen.getByText('Welcome')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Document AI' })).toHaveAttribute(
      'href',
      '/document-ai',
    );
    expect(await screen.findByText('Walk')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('New habit'), { target: { value: 'Drink water' } });
    fireEvent.change(screen.getByLabelText('Per week'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add habit' }));
    await waitFor(() =>
      expect(api.createHabit).toHaveBeenCalledWith({
        title: 'Drink water',
        cadence: 'daily',
        targetPerWeek: 5,
        timezone: expect.any(String),
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Check in Walk' }));
    await waitFor(() => expect(api.checkinHabit).toHaveBeenCalledWith('h1', expect.any(String)));
  });

  it('shows a fallback proactive brief card when the API omits it', async () => {
    api.getToday.mockResolvedValue({
      dateKey: '2026-12-22',
      timezone: 'Asia/Kolkata',
      greeting: 'Good morning',
      summary: 'Nothing due',
      sections: {},
    });
    api.getHabits.mockResolvedValue({ habits: [] });

    renderWithQuery(<TodayWorkspace />);

    expect(await screen.findByText('No proactive brief for today yet.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your proactive brief' })).toBeInTheDocument();
  });

  it('shows an error with retry when today fails', async () => {
    api.getToday.mockRejectedValue(new Error('today down'));
    api.getHabits.mockResolvedValue({ habits: [] });

    renderWithQuery(<TodayWorkspace />);

    expect(await screen.findByText('today down')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(api.getToday).toHaveBeenCalledTimes(2));
  });
});

describe('DocumentAIWorkspace', () => {
  it('extracts pasted text, displays fields, runs an action and deletes history', async () => {
    api.getDocuments.mockResolvedValue({
      documents: [{ id: 'd1', title: 'Electricity bill', type: 'bill', createdAt: '2026-12-21' }],
    });
    api.ocrDocument.mockResolvedValue({
      document: {
        id: 'd2',
        title: 'Grocery receipt',
        type: 'receipt',
        text: 'Total 450',
        fields: { vendor: 'Kirana', total: 450 },
        tables: [
          ['Item', 'Price'],
          ['Rice', '50'],
        ],
        piiRedacted: true,
        confidence: 0.92,
        createdAt: '2026-12-22',
      },
    });
    api.documentAction.mockResolvedValue({
      ok: true,
      result: { created: true, type: 'expense', amount: 450 },
    });
    api.deleteDocument.mockResolvedValue({ ok: true });

    renderWithQuery(<DocumentAIWorkspace />);

    expect(await screen.findByText('Electricity bill')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Document text'), { target: { value: 'Total 450' } });
    fireEvent.click(screen.getByRole('button', { name: 'Extract document' }));
    await waitFor(() => expect(api.ocrDocument).toHaveBeenCalledWith({ text: 'Total 450' }));

    expect(await screen.findByText('Grocery receipt')).toBeInTheDocument();
    expect(screen.getByText('Kirana')).toBeInTheDocument();
    expect(screen.getByText('Rice')).toBeInTheDocument();
    expect(screen.getByText('92%', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('PII redacted')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Turn into'), { target: { value: 'expense' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run action' }));
    await waitFor(() => expect(api.documentAction).toHaveBeenCalledWith('d2', 'expense'));
    expect(await screen.findByText('Action result: expense')).toBeInTheDocument();
    expect(screen.getByText('created')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Electricity bill' }));
    await waitFor(() => expect(api.deleteDocument).toHaveBeenCalledWith('d1'));
  });
});

describe('TrustWorkspace', () => {
  it('updates settings, tests redaction and citations, and shows the audit log', async () => {
    api.getTrustSettings.mockResolvedValue({
      settings: { noTraining: true, piiRedaction: true, dataResidency: false, auditLog: true },
    });
    api.updateTrustSettings.mockResolvedValue({
      settings: { noTraining: true, piiRedaction: true, dataResidency: true, auditLog: true },
    });
    api.getAudit.mockResolvedValue({
      entries: [{ action: 'settings.update', createdAt: '2026-12-22T10:00:00Z' }],
    });
    api.redactPii.mockResolvedValue({
      text: 'Call [PHONE]',
      redactions: [{ type: 'phone', value: '9876543210' }],
    });
    api.verifyCitations.mockResolvedValue({
      citations: [{ text: 'Some claim', verified: true }],
      disclaimers: ['Educational use only'],
      flags: [],
      trustScore: 82,
    });

    renderWithQuery(<TrustWorkspace />);

    const residency = await screen.findByRole('switch', { name: 'Keep data in India region' });
    await waitFor(() => expect(residency).toHaveAttribute('aria-checked', 'false'));
    fireEvent.click(residency);
    expect(residency).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() =>
      expect(api.updateTrustSettings).toHaveBeenCalledWith({
        noTraining: true,
        piiRedaction: true,
        dataResidency: true,
        auditLog: true,
      }),
    );
    expect(await screen.findByText('Privacy settings saved.')).toBeInTheDocument();
    expect(await screen.findByText('settings.update')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Text to redact'), {
      target: { value: 'Call 9876543210' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Redact PII' }));
    await waitFor(() => expect(api.redactPii).toHaveBeenCalledWith('Call 9876543210'));
    expect(await screen.findByText('Call [PHONE]')).toBeInTheDocument();
    expect(screen.getByText('9876543210')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Text to verify'), {
      target: { value: 'Some claim' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify citations' }));
    await waitFor(() => expect(api.verifyCitations).toHaveBeenCalledWith({ text: 'Some claim' }));
    expect(await screen.findByText('82')).toBeInTheDocument();
    expect(screen.getByText('Educational use only')).toBeInTheDocument();
  });
});

describe('LanguageWorkspace', () => {
  it('lists languages, detects text and transforms with target and mode', async () => {
    api.getLanguages.mockResolvedValue({
      languages: [
        { code: 'en', name: 'English', nativeName: 'English', script: 'Latin', tts: true },
        { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', script: 'Devanagari', tts: true },
      ],
    });
    api.detectLanguage.mockResolvedValue({
      language: 'hi',
      script: 'Devanagari',
      confidence: 0.97,
      hinglish: false,
    });
    api.transformLanguage.mockResolvedValue({
      text: 'नमस्ते',
      language: 'hi',
      mode: 'transliterate',
      sourceLanguage: 'en',
    });

    renderWithQuery(<LanguageWorkspace />);

    expect(await screen.findByText('हिन्दी')).toBeInTheDocument();
    expect(screen.getAllByText('Hindi').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Text to detect'), { target: { value: 'namaste' } });
    fireEvent.click(screen.getByRole('button', { name: 'Detect language' }));
    await waitFor(() => expect(api.detectLanguage).toHaveBeenCalledWith('namaste'));
    expect(await screen.findByText('Language: hi')).toBeInTheDocument();
    expect(screen.getByText('Confidence: 97%')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Text to transform'), { target: { value: 'namaste' } });
    await waitFor(() => expect(screen.getByLabelText('Target language')).toHaveValue('hi'));
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'transliterate' } });
    fireEvent.click(screen.getByRole('button', { name: 'Transform' }));
    await waitFor(() =>
      expect(api.transformLanguage).toHaveBeenCalledWith({
        text: 'namaste',
        targetLanguage: 'hi',
        mode: 'transliterate',
      }),
    );
    expect(await screen.findByText('नमस्ते')).toBeInTheDocument();
  });
});

describe('MessagingWorkspace', () => {
  it('shows channel status, sends a test message and reads conversation messages', async () => {
    api.getMessagingStatus.mockResolvedValue({
      channels: [
        {
          channel: 'whatsapp',
          configured: true,
          mode: 'live',
          webhookPath: '/api/india/messaging/whatsapp/webhook',
        },
        {
          channel: 'telegram',
          configured: false,
          mode: 'mock',
          webhookPath: '/api/india/messaging/telegram/webhook',
        },
      ],
    });
    api.getConversations.mockResolvedValue({
      conversations: [{ id: 'c1', channel: 'whatsapp', name: 'Ravi', updatedAt: '2026-12-22' }],
    });
    api.getConversationMessages.mockResolvedValue({
      messages: [{ id: 'm1', direction: 'inbound', text: 'Hello there', createdAt: '09:00' }],
    });
    api.sendMessage.mockResolvedValue({ ok: true, messageId: 'msg-1', mode: 'mock' });

    renderWithQuery(<MessagingWorkspace />);

    expect(await screen.findByText('/api/india/messaging/whatsapp/webhook')).toBeInTheDocument();
    expect(screen.getByText('Configured')).toBeInTheDocument();
    expect(screen.getByText('Not configured')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Recipient'), {
      target: { value: '+919876543210' },
    });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Test ping' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send test message' }));
    await waitFor(() =>
      expect(api.sendMessage).toHaveBeenCalledWith({
        channel: 'whatsapp',
        to: '+919876543210',
        text: 'Test ping',
      }),
    );
    expect(await screen.findByText('Message sent · msg-1 · mock')).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: /Ravi/ }));
    await waitFor(() => expect(api.getConversationMessages).toHaveBeenCalledWith('c1'));
    expect(await screen.findByText('Hello there')).toBeInTheDocument();
    expect(
      within(screen.getByText('Hello there').closest('li') as HTMLElement).getByText('inbound'),
    ).toBeInTheDocument();
  });
});
