import { render, screen } from '@testing-library/react';
import MemoryPanel from '../MemoryPanel';

const mockMemData: {
  memories: unknown[];
  expiringSoon: Array<{ key: string; expiresAt: string }>;
  tokenLimit: number | null;
  totalTokens: number;
  usagePercentage: number | null;
} = {
  memories: [],
  expiringSoon: [],
  tokenLimit: null,
  totalTokens: 0,
  usagePercentage: null,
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

jest.mock('~/hooks/AuthContext', () => ({ useAuthToken: () => 'token' }));

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
  Checkbox: () => null,
  Dropdown: () => null,
  FilterInput: () => <input aria-label="filter" />,
  TooltipAnchor: ({ render }: { render: React.ReactNode }) => <>{render}</>,
  OGDialogTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useToastContext: () => ({ showToast: jest.fn() }),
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
  default: () => <div data-testid="memory-list" />,
}));

describe('MemoryPanel expiring soon section', () => {
  beforeEach(() => {
    mockMemData.memories = [];
    mockMemData.expiringSoon = [];
  });

  it('lists memories expiring soon with their dates', () => {
    mockMemData.expiringSoon = [
      { key: 'city', expiresAt: '2026-12-28T00:00:00.000Z' },
      { key: 'timezone', expiresAt: '2026-12-30T00:00:00.000Z' },
    ];

    render(<MemoryPanel />);

    const section = screen.getByTestId('memory-expiring-soon');
    expect(section).toHaveTextContent('Expiring soon');
    expect(section).toHaveTextContent('city');
    expect(section).toHaveTextContent('timezone');
  });

  it('hides the section when nothing is expiring', () => {
    render(<MemoryPanel />);

    expect(screen.queryByTestId('memory-expiring-soon')).not.toBeInTheDocument();
  });
});
