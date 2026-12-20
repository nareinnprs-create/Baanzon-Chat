import { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { useNavigate } from 'react-router-dom';
import { PermissionTypes, Permissions } from 'librechat-data-provider';
import type { CommandPaletteEntry } from './types';
import { useGetAllPromptGroups, useListSkillsQuery } from '~/data-provider';
import useCommandPaletteActions from './useCommandPaletteActions';
import { useAgentsMapContext } from '~/Providers';
import { commandPaletteOpenAtom } from './state';
import CommandPalette from './CommandPalette';
import { useHasAccess } from '~/hooks';

/**
 * Mounts the command palette once at the app shell. Kept separate from the
 * presentational component so the action list (router, theme, chat wiring) and
 * entity catalogs are injectable and the palette itself stays testable.
 */
export default function CommandPaletteHost() {
  const items = useCommandPaletteActions();
  const navigate = useNavigate();
  const open = useAtomValue(commandPaletteOpenAtom);
  const agentsMap = useAgentsMapContext();
  const hasSkillsAccess = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });
  const hasPromptsAccess = useHasAccess({
    permissionType: PermissionTypes.PROMPTS,
    permission: Permissions.USE,
  });
  const { data: skillsData } = useListSkillsQuery(
    { limit: 50 },
    { enabled: open && hasSkillsAccess === true },
  );
  const { data: promptsData } = useGetAllPromptGroups(undefined, {
    enabled: open && hasPromptsAccess === true,
  });

  const agents = useMemo<CommandPaletteEntry[]>(
    () =>
      Object.values(agentsMap ?? {}).flatMap((agent) =>
        agent == null
          ? []
          : [
              {
                id: agent.id,
                name: agent.name ?? agent.id,
                description: agent.description ?? undefined,
                href: '/agents',
                kind: 'agent' as const,
              },
            ],
      ),
    [agentsMap],
  );

  const skills = useMemo<CommandPaletteEntry[]>(
    () =>
      (skillsData?.skills ?? []).map((skill) => ({
        id: skill._id,
        name: skill.name,
        description: skill.description,
        href: `/skills/${skill._id}`,
        kind: 'skill' as const,
      })),
    [skillsData],
  );

  const prompts = useMemo<CommandPaletteEntry[]>(
    () =>
      (Array.isArray(promptsData) ? promptsData : []).map((group) => ({
        id: group._id ?? group.name,
        name: group.name,
        description: group.oneliner ?? undefined,
        href: `/prompts/${group._id ?? ''}`,
        kind: 'prompt' as const,
      })),
    [promptsData],
  );

  return (
    <CommandPalette
      items={items}
      onNavigate={navigate}
      agents={agents}
      skills={skills}
      prompts={prompts}
    />
  );
}
