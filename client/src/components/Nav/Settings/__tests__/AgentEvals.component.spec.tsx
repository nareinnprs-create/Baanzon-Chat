import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AgentEvals from '../AgentEvals';

const mockShowToast = jest.fn();
const mockListAgents = jest.fn();
const mockListWorkflows = jest.fn();
const mockCreateEvalRun = jest.fn();

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
  Spinner: () => <div data-testid="spinner" />,
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/data-provider', () => ({
  useEvalRuns: () => ({
    isLoading: false,
    isError: false,
    isFetching: false,
    data: { runs: [] },
    refetch: jest.fn(),
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      listAgents: (...args: unknown[]) => mockListAgents(...args),
      listWorkflows: (...args: unknown[]) => mockListWorkflows(...args),
      createEvalRun: (...args: unknown[]) => mockCreateEvalRun(...args),
    },
  };
});

function renderEvals() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AgentEvals />
    </QueryClientProvider>,
  );
}

describe('AgentEvals UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockListAgents.mockResolvedValue({ data: [] });
    mockListWorkflows.mockResolvedValue({ workflows: [] });
  });

  it('shows case validation feedback while typing', () => {
    renderEvals();

    const input = screen.getByTestId('eval-cases-input');
    fireEvent.change(input, { target: { value: 'missing arrow' } });
    expect(screen.getByText('com_ui_eval_cases_invalid')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'What is 2+2? => exact: 4' } });
    expect(screen.queryByText('com_ui_eval_cases_invalid')).not.toBeInTheDocument();
    expect(screen.getByText('com_ui_eval_cases_count')).toBeInTheDocument();
  });

  it('warns when running without a target or valid cases', () => {
    renderEvals();

    fireEvent.click(screen.getByTestId('eval-run-button'));

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_eval_invalid_input',
      status: 'warning',
    });
    expect(mockCreateEvalRun).not.toHaveBeenCalled();
  });

  it('shows the empty history state', () => {
    renderEvals();

    expect(screen.getByText('com_ui_eval_no_runs')).toBeInTheDocument();
  });
});
