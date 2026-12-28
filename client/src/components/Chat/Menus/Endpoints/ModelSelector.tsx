import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { TooltipAnchor } from '@librechat/client';
import { getConfigDefaults, isAgentsEndpoint, isAssistantsEndpoint } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import type { EffortLevel } from './modelRoutingMeta';
import type { ModelSelectorProps } from '~/common';
import {
  EFFORT_LABELS,
  EFFORT_LEVELS,
  costLatencyLabel,
  fallbackChainLabels,
  normalizeEffort,
  resolveRouteMeta,
  routeBadgeLabel,
  toReasoningEffort,
} from './modelRoutingMeta';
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
import { ChatContext } from '~/Providers/ChatContext';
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

  const chatContext = React.useContext(ChatContext);
  const conversation = chatContext?.conversation;
  const setConversation = chatContext?.setConversation;
  const [localEffort, setLocalEffort] = useState<EffortLevel>(() =>
    normalizeEffort(conversation?.reasoning_effort),
  );
  useEffect(() => {
    setLocalEffort(normalizeEffort(conversation?.reasoning_effort));
  }, [conversation?.reasoning_effort]);
  const effort = chatContext ? normalizeEffort(conversation?.reasoning_effort) : localEffort;
  const handleEffortChange = (next: EffortLevel) => {
    setLocalEffort(next);
    const value = toReasoningEffort(next);
    setConversation?.((prev: any) => ({ ...(prev ?? {}), reasoning_effort: value }));
  };

  const routeTarget =
    selectedSpec?.preset?.model ?? selectedValues.model ?? selectedSpec?.name ?? '';
  const routeMeta = resolveRouteMeta(routeTarget);
  const routeLabel = routeBadgeLabel(routeMeta);
  const fallbackLabels = fallbackChainLabels(routeMeta);
  const routeSummary = `${localize('com_ui_auto_route' as TranslationKeys)}: ${routeLabel} · ${localize('com_ui_fallback_chain' as TranslationKeys)}: ${fallbackLabels.join(' → ')}`;

  const trigger = (
    <TooltipAnchor
      aria-label={localize('com_ui_select_model')}
      description={triggerDescription}
      render={
        <button
          type="button"
          data-testid="model-selector-button"
          data-selected-kind={selectedIsAgent ? 'agent' : 'model'}
          data-effort={effort}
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
          {!selectedIsAgent && (
            <span
              data-testid="auto-route-badge"
              data-lane={routeMeta?.lane ?? 'auto'}
              title={routeSummary}
              className="hidden shrink-0 rounded-full border border-border-light bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium text-text-secondary sm:inline"
            >
              {routeLabel}
            </span>
          )}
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
        {!selectedIsAgent && (
          <div className="mx-3 mb-2 flex flex-col gap-1.5 rounded-lg border border-border-light bg-surface-secondary/50 px-2.5 py-2">
            <span className="text-[11px] font-medium uppercase tracking-wide text-text-tertiary">
              {localize('com_ui_thinking_effort' as TranslationKeys)}
            </span>
            <div
              className="flex flex-wrap gap-1"
              role="group"
              aria-label={localize('com_ui_thinking_effort' as TranslationKeys)}
            >
              {EFFORT_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  data-testid={`model-effort-${level}`}
                  aria-pressed={effort === level}
                  onClick={() => handleEffortChange(level)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary ${
                    effort === level
                      ? 'border-border-medium bg-surface-primary text-text-primary'
                      : 'border-transparent text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {EFFORT_LABELS[level]}
                </button>
              ))}
            </div>
            <div
              className="flex flex-wrap items-center gap-1.5 text-[11px] text-text-secondary"
              data-testid="route-indicator"
              title={routeSummary}
            >
              <span className="rounded-full border border-border-light bg-surface-primary px-1.5 py-0.5 font-medium">
                {routeLabel}
              </span>
              <span className="truncate">
                {localize('com_ui_fallback_chain' as TranslationKeys)}:{' '}
                {fallbackLabels.join(' → ')}
              </span>
              {routeMeta && (
                <span className="text-text-tertiary">{costLatencyLabel(routeMeta)}</span>
              )}
            </div>
          </div>
        )}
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
