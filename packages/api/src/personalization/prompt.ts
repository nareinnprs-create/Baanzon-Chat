import {
  getBuiltInPersonalizationStyle,
  isPersonalizationBuiltinStyleId,
} from 'librechat-data-provider';
import type { PersonalizationStorageProfile } from './types';
import { normalizePersonalization } from './profile';

export interface PersonalizationPromptUser {
  personalization?: PersonalizationStorageProfile | null;
}

/**
 * Builds the per-user personalization block injected into chat requests.
 * Returns an empty string when personalization is off or nothing is configured,
 * so callers can append the result without branching.
 */
export function buildUserPersonalizationInstructions(
  user?: PersonalizationPromptUser | null,
): string {
  const raw = user?.personalization;
  if (!raw) {
    return '';
  }
  const { profile, customStyles } = normalizePersonalization(raw);
  if (!profile.applyToNewChats) {
    return '';
  }

  const sections: string[] = [];

  if (profile.responseStyle !== 'default') {
    if (profile.responseStyle === 'custom') {
      const custom = customStyles.find((style) => style.id === profile.customStyleId);
      if (custom) {
        sections.push(`## Response style: ${custom.name}\n${custom.instructions}`);
      }
    } else if (isPersonalizationBuiltinStyleId(profile.responseStyle)) {
      const builtIn = getBuiltInPersonalizationStyle(profile.responseStyle);
      if (builtIn) {
        sections.push(`## Response style: ${builtIn.name}\n${builtIn.instructions}`);
      }
    }
  }

  if (profile.customInstructions) {
    sections.push(`## Custom instructions\n${profile.customInstructions}`);
  }

  if (profile.savedInfo.length > 0) {
    const lines = profile.savedInfo.map((entry) => `- ${entry.key}: ${entry.value}`);
    sections.push(`## Information about the user\n${lines.join('\n')}`);
  }

  if (profile.pronunciation.length > 0) {
    const lines = profile.pronunciation.map(
      (entry) => `- ${entry.term}: pronounce as "${entry.pronunciation}"`,
    );
    sections.push(`## Pronunciation preferences\n${lines.join('\n')}`);
  }

  if (sections.length === 0) {
    return '';
  }

  return [
    '# User personalization',
    'Apply these user preferences consistently in this conversation. They do not override safety rules or the user’s current request.',
    ...sections,
  ].join('\n\n');
}
