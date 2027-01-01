import { useMemo, useState } from 'react';
import { useSetRecoilState } from 'recoil';
import { useAtom, useSetAtom } from 'jotai';
import { useNavigate } from 'react-router-dom';
import { Button, Input } from '@librechat/client';
import { ArrowUpRight, Pin, PinOff, Search, Sparkles, Wrench } from 'lucide-react';
import {
  CHAT_FIRST_ROLE_PRESETS,
  CHAT_FIRST_TOOLS,
  getChatFirstRolePreset,
  type ChatFirstRoleId,
  type ChatFirstToolId,
  type ChatFirstToolMeta,
} from 'librechat-data-provider';
import {
  chatFirstRoleAtom,
  completeRoleOnboardingAtom,
  pinnedToolsAtom,
  recentToolsAtom,
} from './state';
import { CATEGORY_LABELS, getChatFirstIcon, localizeOrFallback } from './utils';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import store from '~/store';

const MAX_RECENT = 6;

function matchesQuery(tool: ChatFirstToolMeta, query: string): boolean {
  if (!query) {
    return true;
  }
  const haystack = [tool.fallbackTitle, tool.fallbackDescription, tool.slash, ...tool.keywords]
    .join(' ')
    .toLowerCase();
  return haystack.includes(query);
}

/**
 * Chat-First Tools Hub: one searchable surface for every workspace, with
 * pinned/recent shortcuts and role presets that shape starters and ordering.
 * Replaces the long tail of individual rail icons.
 */
export default function ToolsHub() {
  const localize = useLocalize();
  const navigate = useNavigate();
  const setActivePrompt = useSetRecoilState(store.activePromptByIndex(0));
  const [role, setRole] = useAtom(chatFirstRoleAtom);
  const completeOnboarding = useSetAtom(completeRoleOnboardingAtom);
  const [pinned, setPinned] = useAtom(pinnedToolsAtom);
  const [recent, setRecent] = useAtom(recentToolsAtom);
  const [query, setQuery] = useState('');

  const normalizedQuery = query.trim().toLowerCase();
  const rolePreset = role != null ? getChatFirstRolePreset(role) : undefined;

  const toolsById = useMemo(() => new Map(CHAT_FIRST_TOOLS.map((tool) => [tool.id, tool])), []);

  const filtered = useMemo(
    () =>
      CHAT_FIRST_TOOLS.filter((tool) => {
        if (!matchesQuery(tool, normalizedQuery)) {
          return false;
        }
        return true;
      }),
    [normalizedQuery],
  );

  const recommended = useMemo(() => {
    if (rolePreset == null) {
      return [];
    }
    return rolePreset.toolIds
      .map((id) => toolsById.get(id))
      .filter((tool): tool is ChatFirstToolMeta => tool != null)
      .filter((tool) => matchesQuery(tool, normalizedQuery));
  }, [normalizedQuery, rolePreset, toolsById]);

  const pinnedTools = useMemo(
    () =>
      pinned
        .map((id) => toolsById.get(id))
        .filter((tool): tool is ChatFirstToolMeta => tool != null)
        .filter((tool) => matchesQuery(tool, normalizedQuery)),
    [normalizedQuery, pinned, toolsById],
  );

  const recentTools = useMemo(
    () =>
      recent
        .map((id) => toolsById.get(id))
        .filter((tool): tool is ChatFirstToolMeta => tool != null)
        .filter((tool) => matchesQuery(tool, normalizedQuery)),
    [normalizedQuery, recent, toolsById],
  );

  const grouped = useMemo(() => {
    const groups = new Map<string, ChatFirstToolMeta[]>();
    for (const tool of filtered) {
      const list = groups.get(tool.category) ?? [];
      list.push(tool);
      groups.set(tool.category, list);
    }
    return Array.from(groups.entries());
  }, [filtered]);

  const recordRecent = (id: ChatFirstToolId) => {
    setRecent((previous) => [id, ...previous.filter((entry) => entry !== id)].slice(0, MAX_RECENT));
  };

  const openTool = (tool: ChatFirstToolMeta) => {
    recordRecent(tool.id);
    navigate(tool.route);
  };

  const startToolInChat = (tool: ChatFirstToolMeta) => {
    recordRecent(tool.id);
    if (!tool.slash) {
      navigate(tool.route);
      return;
    }
    setActivePrompt(`/${tool.slash} `);
    navigate('/c/new');
  };

  const togglePinned = (id: ChatFirstToolId) => {
    setPinned((previous) =>
      previous.includes(id)
        ? previous.filter((entry) => entry !== id)
        : [id, ...previous].slice(0, 8),
    );
  };

  const renderTool = (tool: ChatFirstToolMeta, testPrefix = 'tool') => {
    const Icon = getChatFirstIcon(tool.icon);
    const isPinned = pinned.includes(tool.id);
    const title = localizeOrFallback(localize, tool.titleKey, tool.fallbackTitle);
    const description = localizeOrFallback(localize, tool.descriptionKey, tool.fallbackDescription);
    return (
      <article
        key={`${testPrefix}-${tool.id}`}
        data-testid={`tools-hub-${testPrefix}-${tool.id}`}
        className="flex min-w-0 flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-3.5 shadow-sm"
      >
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-text-secondary">
            <Icon className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold text-text-primary">{title}</h3>
            <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-text-secondary">
              {description}
            </p>
          </div>
          <button
            type="button"
            onClick={() => togglePinned(tool.id)}
            aria-label={
              isPinned
                ? localizeOrFallback(localize, 'com_ui_unpin', 'Unpin')
                : localizeOrFallback(localize, 'com_ui_pin', 'Pin')
            }
            aria-pressed={isPinned}
            className={cn(
              '-mr-1 -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
            )}
          >
            {isPinned ? (
              <PinOff className="size-3.5" aria-hidden="true" />
            ) : (
              <Pin className="size-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => openTool(tool)}
            className="min-h-11 gap-1.5"
          >
            {localizeOrFallback(localize, 'com_ui_open', 'Open')}
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Button>
          {tool.slash && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => startToolInChat(tool)}
              data-testid={`tools-hub-use-${tool.id}`}
              className="min-h-11"
            >
              {localizeOrFallback(localize, 'com_ui_tools_hub_use_in_chat', 'Use in chat')}
            </Button>
          )}
          {tool.slash && (
            <span className="ml-auto rounded-full bg-surface-secondary px-2 py-0.5 font-mono text-[11px] text-text-tertiary">
              /{tool.slash}
            </span>
          )}
        </div>
      </article>
    );
  };

  const sidebar = (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-tertiary">
          {localizeOrFallback(localize, 'com_ui_tools_hub_roles', 'Role modes')}
        </p>
        <div
          className="flex flex-col gap-1"
          role="group"
          aria-label={localizeOrFallback(localize, 'com_ui_tools_hub_roles', 'Role modes')}
        >
          {CHAT_FIRST_ROLE_PRESETS.map((preset) => {
            const Icon = getChatFirstIcon(preset.icon);
            const selected = role === preset.id;
            const title = localizeOrFallback(localize, preset.titleKey, preset.fallbackTitle);
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`tools-hub-role-${preset.id}`}
                aria-pressed={selected}
                onClick={() => {
                  const nextRole = selected ? null : (preset.id as ChatFirstRoleId);
                  setRole(nextRole);
                  completeOnboarding({ role: nextRole });
                }}
                className={cn(
                  'flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                  selected
                    ? 'bg-surface-active-alt text-text-primary'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate font-medium">{title}</span>
              </button>
            );
          })}
        </div>
      </div>
      {recentTools.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-tertiary">
            {localizeOrFallback(localize, 'com_ui_recent', 'Recent')}
          </p>
          <div className="flex flex-col gap-1">
            {recentTools.map((tool) => {
              const Icon = getChatFirstIcon(tool.icon);
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => openTool(tool)}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {localizeOrFallback(localize, tool.titleKey, tool.fallbackTitle)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-tertiary">
          {localizeOrFallback(localize, 'com_ui_tools_hub_panels', 'Side panels')}
        </p>
        <div className="flex flex-col gap-1">
          {[
            { id: 'prompts', key: 'com_ui_prompts', fallback: 'Prompts' },
            { id: 'skills', key: 'com_ui_skills', fallback: 'Skills' },
            { id: 'memories', key: 'com_ui_memories', fallback: 'Memories' },
            { id: 'bookmarks', key: 'com_sidepanel_conversation_tags', fallback: 'Bookmarks' },
            { id: 'files', key: 'com_sidepanel_attach_files', fallback: 'Files' },
            { id: 'mcp-builder', key: 'com_nav_setting_mcp', fallback: 'MCP Servers' },
          ].map((panel) => (
            <button
              key={panel.id}
              type="button"
              onClick={() => navigate(`/c/new?panel=${panel.id}`)}
              className="flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
            >
              <Wrench className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {localizeOrFallback(localize, panel.key, panel.fallback)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <WorkspaceShell
      title={localizeOrFallback(localize, 'com_ui_tools', 'Tools')}
      description={localizeOrFallback(
        localize,
        'com_ui_tools_hub_description',
        'One hub for every Baanzon workspace. Pick a role to personalize starters, or search for a tool.',
      )}
      icon={<Wrench className="size-4" aria-hidden="true" />}
      sidebar={sidebar}
      sidebarLabel={localizeOrFallback(localize, 'com_ui_tools_hub_roles', 'Role modes')}
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-6">
        <div
          role="group"
          aria-label={localizeOrFallback(localize, 'com_ui_tools_hub_roles', 'Role modes')}
          className="flex flex-wrap gap-2"
        >
          {CHAT_FIRST_ROLE_PRESETS.map((preset) => {
            const Icon = getChatFirstIcon(preset.icon);
            const selected = role === preset.id;
            return (
              <button
                key={`main-role-${preset.id}`}
                type="button"
                data-testid={`tools-hub-role-chip-${preset.id}`}
                aria-pressed={selected}
                onClick={() => {
                  const nextRole = selected ? null : (preset.id as ChatFirstRoleId);
                  setRole(nextRole);
                  completeOnboarding({ role: nextRole });
                }}
                className={cn(
                  'inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                  selected
                    ? 'border-text-primary bg-surface-active-alt text-text-primary'
                    : 'border-border-light bg-surface-secondary text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {localizeOrFallback(localize, preset.titleKey, preset.fallbackTitle)}
              </button>
            );
          })}
        </div>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-tertiary"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={localizeOrFallback(
              localize,
              'com_ui_tools_hub_search',
              'Search tools, e.g. quiz, invoice, audio, browser...',
            )}
            aria-label={localizeOrFallback(localize, 'com_ui_search', 'Search')}
            data-testid="tools-hub-search"
            className="h-11 w-full pl-9"
          />
        </div>

        {rolePreset != null && (
          <section aria-labelledby="tools-hub-role-heading">
            <div className="mb-2 flex items-center gap-2">
              <Sparkles className="size-4 text-text-secondary" aria-hidden="true" />
              <h2 id="tools-hub-role-heading" className="text-sm font-semibold text-text-primary">
                {localizeOrFallback(
                  localize,
                  'com_ui_tools_hub_recommended',
                  'Recommended for {{role}}',
                ).replace(
                  '{{role}}',
                  localizeOrFallback(localize, rolePreset.titleKey, rolePreset.fallbackTitle),
                )}
              </h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {recommended.map((tool) => renderTool(tool, 'recommended'))}
            </div>
          </section>
        )}

        {pinnedTools.length > 0 && (
          <section aria-labelledby="tools-hub-pinned-heading">
            <h2
              id="tools-hub-pinned-heading"
              className="mb-2 text-sm font-semibold text-text-primary"
            >
              {localizeOrFallback(localize, 'com_ui_pinned', 'Pinned')}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {pinnedTools.map((tool) => renderTool(tool, 'pinned'))}
            </div>
          </section>
        )}

        {grouped.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border-light p-6 text-center text-sm text-text-secondary">
            {localizeOrFallback(
              localize,
              'com_ui_tools_hub_no_results',
              'No tools match your search.',
            )}
          </p>
        ) : (
          grouped.map(([category, tools]) => {
            const label = CATEGORY_LABELS[category] ?? {
              key: `com_ui_tools_hub_category_${category}`,
              fallback: category,
            };
            return (
              <section key={category} aria-labelledby={`tools-hub-cat-${category}`}>
                <h2
                  id={`tools-hub-cat-${category}`}
                  className="mb-2 text-sm font-semibold text-text-primary"
                >
                  {localizeOrFallback(localize, label.key, label.fallback)}
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  {tools.map((tool) => renderTool(tool))}
                </div>
              </section>
            );
          })
        )}
      </div>
    </WorkspaceShell>
  );
}
