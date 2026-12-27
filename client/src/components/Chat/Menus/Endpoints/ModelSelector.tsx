import React, { useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import { TooltipAnchor } from '@librechat/client';
import { getConfigDefaults, isAgentsEndpoint, isAssistantsEndpoint } from 'librechat-data-provider';
import type { ModelSelectorProps } from '~/common';
import {
  renderModelSpecs,
  renderEndpoints,
  renderSearchResults,
  renderCustomGroups,
} from './components';
import { ModelSelectorProvider, useModelSelectorContext } from './ModelSelectorContext';
import { useShortcutAriaKey, useShortcutHint } from '~/hooks/useKeyboardShortcuts';
import { ModelSelectorChatProvider } from './ModelSelectorChatContext';
import { formatContextLimit, isAgentSpec } from './capabilities';
import { getSelectedIcon, getDisplayValue } from './utils';
import { CustomMenu as Menu } from './CustomMenu';
import DialogManager from './DialogManager';
import { useLocalize } from '~/hooks';

const defaultInterface = getConfigDefaults().interface;

function SectionLabel({ label }: { label: string }) {
  return (
    <div
      role="presentation"
      className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-text-tertiary"
    >
      {label}
    </div>
  );
}

function ModelSelectorContent() {
  const localize = useLocalize();
  const modelSelectorHint = useShortcutHint('openModelSelector', localize('com_ui_select_model'));
  const modelSelectorAriaKey = useShortcutAriaKey('openModelSelector');

  const {
    // LibreChat
    agentsMap,
    modelSpecs,
    mappedEndpoints,
    brandedEndpoints,
    endpointsConfig,
    tokenConfig,
    // State
    searchValue,
    searchResults,
    selectedValues,
    // Functions
    setSearchValue,
    setSelectedValues,
    // Dialog
    keyDialogOpen,
    onOpenChange,
    keyDialogEndpoint,
  } = useModelSelectorContext();

  const selectedIcon = useMemo(
    () =>
      getSelectedIcon({
        mappedEndpoints: mappedEndpoints ?? [],
        selectedValues,
        modelSpecs,
        endpointsConfig,
        agentsMap,
      }),
    [mappedEndpoints, selectedValues, modelSpecs, endpointsConfig, agentsMap],
  );
  const selectedDisplayValue = useMemo(
    () =>
      getDisplayValue({
        localize,
        agentsMap,
        modelSpecs,
        selectedValues,
        mappedEndpoints,
      }),
    [localize, agentsMap, modelSpecs, selectedValues, mappedEndpoints],
  );

  const selectedSpec = useMemo(
    () =>
      selectedValues.modelSpec
        ? modelSpecs.find((spec) => spec.name === selectedValues.modelSpec)
        : undefined,
    [modelSpecs, selectedValues.modelSpec],
  );
  const selectedIsAgent = useMemo(() => {
    if (selectedSpec != null) {
      return isAgentSpec(selectedSpec);
    }
    return (
      isAgentsEndpoint(selectedValues.endpoint) || isAssistantsEndpoint(selectedValues.endpoint)
    );
  }, [selectedSpec, selectedValues.endpoint]);
  const selectedContextLimit = useMemo(() => {
    if (selectedSpec != null) {
      return formatContextLimit(
        tokenConfig?.[selectedSpec.preset?.endpoint ?? '']?.[selectedSpec.preset?.model ?? '']
          ?.context,
      );
    }
    if (selectedValues.endpoint && selectedValues.model) {
      return formatContextLimit(
        tokenConfig?.[selectedValues.endpoint]?.[selectedValues.model]?.context,
      );
    }
    return null;
  }, [selectedSpec, selectedValues.endpoint, selectedValues.model, tokenConfig]);

  const ungroupedSpecs = useMemo(
    () => modelSpecs?.filter((spec) => !spec.group) ?? [],
    [modelSpecs],
  );
  const agentSpecs = useMemo(() => ungroupedSpecs.filter(isAgentSpec), [ungroupedSpecs]);
  const modelSpecsUngrouped = useMemo(
    () => ungroupedSpecs.filter((spec) => !isAgentSpec(spec)),
    [ungroupedSpecs],
  );
  const agentEndpoints = useMemo(
    () =>
      (brandedEndpoints ?? []).filter((endpoint) =>
        isAgentsEndpoint(endpoint.value)
          ? endpoint.hasModels === true
          : isAssistantsEndpoint(endpoint.value),
      ),
    [brandedEndpoints],
  );
  const modelEndpoints = useMemo(
    () =>
      (brandedEndpoints ?? []).filter(
        (endpoint) => !isAgentsEndpoint(endpoint.value) && !isAssistantsEndpoint(endpoint.value),
      ),
    [brandedEndpoints],
  );
  const hasAgentSection = agentSpecs.length > 0 || agentEndpoints.length > 0;
  const hasModelSection = modelSpecsUngrouped.length > 0 || modelEndpoints.length > 0;
  const roleLabel = localize(selectedIsAgent ? 'com_ui_agent' : 'com_ui_model');
  const triggerDescription =
    selectedContextLimit != null
      ? `${modelSelectorHint} · ${localize('com_ui_context_window')} ${selectedContextLimit}`
      : modelSelectorHint;

  const trigger = (
    <TooltipAnchor
      aria-label={localize('com_ui_select_model')}
      description={triggerDescription}
      render={
        <button
          type="button"
          data-testid="model-selector-button"
          data-selected-kind={selectedIsAgent ? 'agent' : 'model'}
          aria-keyshortcuts={modelSelectorAriaKey}
          className="my-1 flex h-11 max-w-full items-center gap-1.5 rounded-xl border border-border-light bg-presentation px-2.5 py-1.5 text-sm text-text-primary hover:bg-surface-active-alt"
          aria-label={selectedDisplayValue}
        >
          {selectedIcon && React.isValidElement(selectedIcon) && (
            <div className="flex flex-shrink-0 items-center justify-center overflow-hidden">
              {selectedIcon}
            </div>
          )}
          <span className="hidden shrink-0 rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-text-tertiary sm:inline">
            {roleLabel}
          </span>
          <span className="truncate text-left">{selectedDisplayValue}</span>
          {selectedContextLimit != null && (
            <span className="hidden shrink-0 text-[10px] font-normal text-text-tertiary md:inline">
              {selectedContextLimit}
            </span>
          )}
          <ChevronDown className="size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
        </button>
      }
    />
  );

  return (
    <div className="relative flex min-w-0 max-w-[60vw] flex-col items-center gap-2 sm:max-w-xs">
      <Menu
        values={selectedValues}
        onValuesChange={(values: Record<string, any>) => {
          setSelectedValues({
            endpoint: values.endpoint || '',
            model: values.model || '',
            modelSpec: values.modelSpec || '',
          });
        }}
        onSearch={(value) => setSearchValue(value)}
        combobox={<input id="model-search" placeholder=" " />}
        comboboxLabel={localize('com_endpoint_search_models')}
        trigger={trigger}
      >
        {searchResults ? (
          renderSearchResults(searchResults, localize, searchValue)
        ) : (
          <>
            {hasAgentSection && <SectionLabel label={localize('com_ui_agents')} />}
            {renderModelSpecs(agentSpecs, selectedValues.modelSpec || '')}
            {renderEndpoints(agentEndpoints)}
            {hasModelSection && <SectionLabel label={localize('com_ui_providers_models')} />}
            {renderModelSpecs(modelSpecsUngrouped, selectedValues.modelSpec || '')}
            {renderEndpoints(modelEndpoints)}
            {/* Render custom groups (specs with group field not matching any endpoint) */}
            {renderCustomGroups(modelSpecs || [], brandedEndpoints ?? [])}
          </>
        )}
      </Menu>
      <DialogManager
        keyDialogOpen={keyDialogOpen}
        onOpenChange={onOpenChange}
        endpointsConfig={endpointsConfig || {}}
        keyDialogEndpoint={keyDialogEndpoint || undefined}
      />
    </div>
  );
}

export default function ModelSelector({ startupConfig }: ModelSelectorProps) {
  const interfaceConfig = startupConfig?.interface ?? defaultInterface;
  const modelSpecs = startupConfig?.modelSpecs?.list ?? [];

  // Hide the selector when modelSelect is false and there are no model specs to show
  if (interfaceConfig.modelSelect === false && modelSpecs.length === 0) {
    return null;
  }

  return (
    <ModelSelectorChatProvider>
      <ModelSelectorProvider startupConfig={startupConfig}>
        <ModelSelectorContent />
      </ModelSelectorProvider>
    </ModelSelectorChatProvider>
  );
}
