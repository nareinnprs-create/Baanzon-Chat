import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { TModelSpec } from 'librechat-data-provider';
import type { Endpoint, SelectedValues } from '~/common';

const mockHandleSelectSpec = jest.fn();
const mockHandleSelectEndpoint = jest.fn();
const mockHandleSelectModel = jest.fn();
const mockSetSelectedValues = jest.fn();
const mockSetSearchValue = jest.fn();

let mockContext: Record<string, unknown> = {};

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/hooks/useKeyboardShortcuts', () => ({
  useShortcutHint: () => 'shortcut hint',
  useShortcutAriaKey: () => 'Meta+M',
}));

jest.mock('@librechat/client', () => ({
  TooltipAnchor: ({ render }: { render: React.ReactNode }) => render,
}));

jest.mock('../ModelSelectorChatContext', () => ({
  ModelSelectorChatProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('../ModelSelectorContext', () => ({
  ModelSelectorProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useModelSelectorContext: () => mockContext,
}));

jest.mock('../CustomMenu', () => ({
  CustomMenu: ({ trigger, children }: { trigger: React.ReactNode; children: React.ReactNode }) => (
    <div>
      {trigger}
      <div data-testid="menu-body">{children}</div>
    </div>
  ),
}));

jest.mock('../DialogManager', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../utils', () => ({
  getSelectedIcon: () => null,
  getDisplayValue: ({
    selectedValues,
    modelSpecs,
    mappedEndpoints,
  }: {
    selectedValues: SelectedValues;
    modelSpecs: TModelSpec[];
    mappedEndpoints: Endpoint[];
  }) => {
    if (selectedValues.modelSpec) {
      return (
        modelSpecs.find((spec) => spec.name === selectedValues.modelSpec)?.label ??
        selectedValues.modelSpec
      );
    }
    if (selectedValues.model) {
      return selectedValues.model;
    }
    return (
      mappedEndpoints.find((endpoint) => endpoint.value === selectedValues.endpoint)?.label ??
      'Select a model'
    );
  },
}));

jest.mock('../components', () => ({
  renderModelSpecs: (specs: TModelSpec[]) =>
    specs.length > 0 ? (
      <div data-testid="spec-rows">{specs.map((spec) => spec.label).join(',')}</div>
    ) : null,
  renderEndpoints: (endpoints: Endpoint[]) =>
    endpoints.length > 0 ? (
      <div data-testid="endpoint-rows">{endpoints.map((endpoint) => endpoint.label).join(',')}</div>
    ) : null,
  renderSearchResults: () => null,
  renderCustomGroups: () => null,
}));

import ModelSelector from '../ModelSelector';

const openaiEndpoint: Endpoint = {
  value: 'openai',
  label: 'OpenAI',
  hasModels: true,
  models: [{ name: 'gpt-5' }],
  icon: null,
};

const agentsEndpoint: Endpoint = {
  value: 'agents',
  label: 'My Agents',
  hasModels: true,
  models: [{ name: 'agent-1' }],
  agentNames: { 'agent-1': 'Support Agent' },
  icon: null,
};

const modelSpec: TModelSpec = {
  name: 'gpt-spec',
  label: 'GPT-5 Spec',
  preset: { endpoint: 'openai', model: 'gpt-5' },
};

const agentSpec: TModelSpec = {
  name: 'agent-spec',
  label: 'Support Spec',
  preset: { endpoint: 'agents', agent_id: 'agent-1' },
};

function makeContext(overrides: Record<string, unknown> = {}) {
  const selectedValues: SelectedValues = {
    endpoint: 'openai',
    model: 'gpt-5',
    modelSpec: 'gpt-spec',
  };
  return {
    agentsMap: {},
    modelSpecs: [modelSpec],
    mappedEndpoints: [openaiEndpoint, agentsEndpoint],
    brandedEndpoints: [openaiEndpoint, agentsEndpoint],
    endpointsConfig: {},
    tokenConfig: { openai: { 'gpt-5': { context: 128000 } } },
    searchValue: '',
    searchResults: null,
    selectedValues,
    setSearchValue: mockSetSearchValue,
    setSelectedValues: mockSetSelectedValues,
    handleSelectSpec: mockHandleSelectSpec,
    handleSelectEndpoint: mockHandleSelectEndpoint,
    handleSelectModel: mockHandleSelectModel,
    endpointRequiresUserKey: () => false,
    keyDialogOpen: false,
    onOpenChange: jest.fn(),
    keyDialogEndpoint: undefined,
    ...overrides,
  };
}

const startupConfig = {
  interface: { modelSelect: true },
  modelSpecs: { list: [modelSpec] },
} as never;

describe('ModelSelector', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockContext = makeContext();
  });

  it('labels the selected pill as a model and shows its context limit', () => {
    render(<ModelSelector startupConfig={startupConfig} />);

    const trigger = screen.getByTestId('model-selector-button');
    expect(trigger).toHaveAttribute('data-selected-kind', 'model');
    expect(trigger).toHaveTextContent('com_ui_model');
    expect(trigger).toHaveTextContent('GPT-5 Spec');
    expect(trigger).toHaveTextContent('128K');
  });

  it('labels the selected pill as an agent when an agent spec is active', () => {
    mockContext = makeContext({
      modelSpecs: [modelSpec, agentSpec],
      selectedValues: { endpoint: 'agents', model: 'agent-1', modelSpec: 'agent-spec' },
    });
    render(<ModelSelector startupConfig={startupConfig} />);

    const trigger = screen.getByTestId('model-selector-button');
    expect(trigger).toHaveAttribute('data-selected-kind', 'agent');
    expect(trigger).toHaveTextContent('com_ui_agent');
    expect(trigger).toHaveTextContent('Support Spec');
  });

  it('separates agent choices from model choices with section labels', () => {
    mockContext = makeContext({
      modelSpecs: [modelSpec, agentSpec],
      selectedValues: { endpoint: '', model: '', modelSpec: '' },
    });
    render(<ModelSelector startupConfig={startupConfig} />);

    const body = screen.getByTestId('menu-body');
    expect(body).toHaveTextContent('com_ui_agents');
    expect(body).toHaveTextContent('com_ui_providers_models');
    expect(screen.getAllByTestId('endpoint-rows').map((node) => node.textContent)).toEqual([
      'My Agents',
      'OpenAI',
    ]);
    expect(screen.getAllByTestId('spec-rows').map((node) => node.textContent)).toEqual([
      'Support Spec',
      'GPT-5 Spec',
    ]);
  });

  it('hides the selector when modelSelect is off and no specs exist', () => {
    const { container } = render(
      <ModelSelector
        startupConfig={{ interface: { modelSelect: false }, modelSpecs: { list: [] } } as never}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the auto-route lane badge and fallback chain for a Baanzon model', () => {
    const baanzonSpec: TModelSpec = {
      name: 'baanzon-reasoning',
      label: 'Baanzon Deep Reasoning',
      preset: { endpoint: 'Opraiz', model: 'baanzon-reasoning' },
    };
    mockContext = makeContext({
      modelSpecs: [baanzonSpec],
      selectedValues: {
        endpoint: 'Opraiz',
        model: 'baanzon-reasoning',
        modelSpec: 'baanzon-reasoning',
      },
    });
    render(<ModelSelector startupConfig={startupConfig} />);

    const badge = screen.getByTestId('auto-route-badge');
    expect(badge).toHaveAttribute('data-lane', 'reasoning');
    expect(badge).toHaveTextContent('Reasoning');
    const indicator = screen.getByTestId('route-indicator');
    expect(indicator).toHaveTextContent('Baanzon Deep Reasoning → Baanzon Intelligence');
  });

  it('offers auto/low/medium/high thinking effort and updates the trigger state', () => {
    render(<ModelSelector startupConfig={startupConfig} />);

    expect(screen.getByTestId('model-effort-auto')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('model-effort-high'));
    expect(screen.getByTestId('model-effort-high')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('model-effort-auto')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('model-selector-button')).toHaveAttribute('data-effort', 'high');
  });
});
