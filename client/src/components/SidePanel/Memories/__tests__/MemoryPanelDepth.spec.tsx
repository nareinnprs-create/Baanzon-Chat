import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TUserMemory } from 'librechat-data-provider';
import MemoryPanel from '../MemoryPanel';

const mockShowToast = jest.fn();
const mockMemories: TUserMemory[] = [
  {
    _id: 'm1',
    key: 'apollo_deadline',
    value: 'Apollo ships in March',
    updated_at: '2026-12-20T00:00:00.000Z',
    metadata: { projectId: 'apollo' },
  },
  {
    _id: 'm2',
    key: 'gemini_owner',
    value: 'Gemini owned by Asha',
    updated_at: '2026-12-20T00:00:00.000Z',
    metadata: { projectId: 'gemini' },
  },
  {
    _id: 'm3',
    key: 'personal_city',
    value: 'Pune',
    updated_at: '2026-12-20T00:00:00.000Z',
  },
];

const mockMemData = {
  memories: mockMemories,
  expiringSoon: [],
  tokenLimit: null,
  totalTokens: 0,
  usagePercentage: null,
  excludeTemporaryChats: true,
};

jest.mock('~/data-provider', () => ({
  useUpdateMemoryPreferencesMutation: () => ({ mutate: jest.fn(), isLoading: false }),
  useMemoriesQuery: () => ({ data: mockMemData, isLoading: false }),
  useGetUserQuery: () => ({ data: {} }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: { role: 'USER' } }),
  useHasAccess: () => true,
}));

jest.mock('~/hooks/AuthContext', () => ({ useAuthToken: () => 'token-1' }));

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  Checkbox: () => null,
  Dropdown: ({
    value,
    onChange,
    options,
    testId,
    ariaLabel,
  }: {
    value: string;
    onChange: (value: string) => void;
    options: Array<{ value: string; label: string }>;
    testId?: string;
    ariaLabel?: string;
  }) => (
    <select
      aria-label={ariaLabel}
      data-testid={testId}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
  FilterInput: () => <input aria-label="filter" />,
  TooltipAnchor: ({ render }: { render: React.ReactNode }) => <>{render}</>,
  OGDialogTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/components/ui', () => ({
  PanelFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PanelContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock('../MemoryCreateDialog', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('../AdminSettings', () => () => null);
jest.mock('../MemoryUsageBadge', () => () => null);
jest.mock('../MemoryCardSkeleton', () => () => null);
jest.mock('../MemoryList', () => ({
  __esModule: true,
  default: ({ memories }: { memories: TUserMemory[] }) => (
    <div data-testid="memory-list">
      {memories.map((memory) => (
        <span key={memory._id}>{memory.key}</span>
      ))}
    </div>
  ),
}));

const mockFetch = jest.fn();

describe('MemoryPanel project scope and temporary chat exclusion', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockShowToast.mockClear();
    mockFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({}) });
    global.fetch = mockFetch as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('filters memories by project metadata', () => {
    render(<MemoryPanel />);

    expect(screen.getByTestId('memory-list')).toHaveTextContent('apollo_deadline');
    expect(screen.getByTestId('memory-list')).toHaveTextContent('gemini_owner');

    fireEvent.change(screen.getByTestId('memory-project-filter'), {
      target: { value: 'apollo' },
    });

    expect(screen.getByTestId('memory-list')).toHaveTextContent('apollo_deadline');
    expect(screen.getByTestId('memory-list')).not.toHaveTextContent('gemini_owner');
    expect(screen.getByTestId('memory-list')).not.toHaveTextContent('personal_city');
  });

  it('toggles temporary chat exclusion and persists the preference', async () => {
    render(<MemoryPanel />);

    const toggle = screen.getByTestId('memory-temp-exclusion-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/memories/preferences',
        expect.objectContaining({
          method: 'PATCH',
          headers: expect.objectContaining({ Authorization: 'Bearer token-1' }),
          body: JSON.stringify({ excludeTemporaryChats: false }),
        }),
      );
    });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'success' }),
    );
  });

  it('reverts the toggle when saving the preference fails', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500 });
    render(<MemoryPanel />);

    const toggle = screen.getByTestId('memory-temp-exclusion-toggle');
    fireEvent.click(toggle);

    await waitFor(() => {
      expect(toggle).toHaveAttribute('aria-pressed', 'true');
    });
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
  });
});
