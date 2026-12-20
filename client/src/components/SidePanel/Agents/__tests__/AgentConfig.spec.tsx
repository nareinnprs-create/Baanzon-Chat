import React from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { AgentForm } from '~/common';
import AgentConfig from '../AgentConfig';

const mockSetActivePanel = jest.fn();

jest.mock('@librechat/client', () => {
  const ReactMock = jest.requireActual<typeof import('react')>('react');
  const Input = ReactMock.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
    (props, ref) => ReactMock.createElement('input', { ...props, ref }),
  );
  return {
    Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) =>
      ReactMock.createElement('button', props, children),
    Input,
    Label: ({ children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) =>
      ReactMock.createElement('label', props, children),
  };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAgentCapabilities: () => ({ contextEnabled: false }),
}));

jest.mock('~/hooks/Endpoint', () => ({
  useProviderIcon: () => ({ provider: 'openai', imageURL: '' }),
}));

jest.mock('~/Providers', () => ({
  useAgentPanelContext: () => ({
    setActivePanel: mockSetActivePanel,
    endpointsConfig: {},
    agentsConfig: {},
  }),
}));

jest.mock('~/components/Endpoints/ResolvedProviderIcon', () => ({
  ResolvedProviderIcon: () => null,
}));

jest.mock('~/common', () => ({
  Panel: { model: 'model', builder: 'builder', advanced: 'advanced' },
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
  validateEmail: () => '',
  renderAgentAvatar: () => <div data-testid="preview-avatar" />,
}));

jest.mock('../AgentAvatar', () => ({
  __esModule: true,
  default: () => <div data-testid="agent-avatar" />,
}));

jest.mock('../AgentCategorySelector', () => ({
  __esModule: true,
  default: () => <div data-testid="category-selector" />,
}));

jest.mock('../Instructions', () => ({
  __esModule: true,
  default: () => <div data-testid="instructions" />,
}));

jest.mock('../FileContext', () => ({
  __esModule: true,
  default: () => <div data-testid="file-context" />,
}));

jest.mock('../Tools/ToolsSection', () => ({
  __esModule: true,
  default: () => <div data-testid="tools-section" />,
}));

jest.mock('../Tools/hooks', () => ({
  useAgentFileEntries: () => ({ contextFiles: [] }),
}));

function Harness({ defaults }: { defaults?: Partial<AgentForm> }) {
  const methods = useForm<AgentForm>({
    defaultValues: {
      id: 'agent-1',
      name: 'Test Agent',
      description: 'Test description',
      model: 'gpt-4',
      provider: 'openai',
      instructions: 'Be helpful',
      category: 'general',
      tools: [],
      skills: [],
      skills_enabled: false,
      agent: { avatar: null },
      ...defaults,
    } as AgentForm,
  });
  return (
    <FormProvider {...methods}>
      <AgentConfig />
    </FormProvider>
  );
}

describe('AgentConfig builder steps', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders step navigation and moves between steps', () => {
    render(<Harness />);

    const identityButton = screen.getByRole('button', { name: 'com_ui_agent_step_identity' });
    expect(identityButton).toHaveAttribute('aria-current', 'step');
    expect(screen.getByTestId('agent-avatar')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_next' }));

    const modelButton = screen.getByRole('button', { name: 'com_ui_model' });
    expect(modelButton).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_preview' }));
    expect(screen.getByTestId('preview-avatar')).toBeInTheDocument();
    expect(screen.getByText('Test Agent')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_agent_step_publish' }));
    expect(screen.getByText('com_ui_agent_ready_title')).toBeInTheDocument();
  });

  it('opens the model panel from the model step', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_model' }));
    fireEvent.click(document.getElementById('provider') as HTMLElement);

    expect(mockSetActivePanel).toHaveBeenCalledWith('model');
  });

  it('lists missing required fields on the publish step', () => {
    render(<Harness defaults={{ name: '', model: '', instructions: '' }} />);

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_agent_step_publish' }));

    expect(screen.getByText('com_ui_agent_validation_title')).toBeInTheDocument();
    expect(screen.getByText('com_ui_agent_name_is_required')).toBeInTheDocument();
    expect(screen.getByText('com_agents_missing_provider_model')).toBeInTheDocument();
  });

  it('disables previous on the first step and next on the last step', () => {
    render(<Harness />);

    expect(screen.getByRole('button', { name: 'com_ui_prev' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_agent_step_publish' }));
    expect(screen.getByRole('button', { name: 'com_ui_next' })).toBeDisabled();
  });
});
