import { InvocationMode } from 'librechat-data-provider';
import type { SkillFrontmatter, TSkill } from 'librechat-data-provider';

type InvocationFields = Pick<
  TSkill,
  'invocationMode' | 'disableModelInvocation' | 'userInvocable'
>;

/**
 * Derives the picker value from the persisted invocation columns. The legacy
 * `invocationMode` field is only used as a fallback for older payloads.
 *   manual: model cannot invoke, user can (`$` only)
 *   auto:   model can invoke, user cannot (auto-only)
 *   both:   both model and user can invoke
 */
export function invocationModeOf(skill: InvocationFields | null | undefined): InvocationMode {
  if (!skill) {
    return InvocationMode.auto;
  }
  if (skill.disableModelInvocation === true) {
    return InvocationMode.manual;
  }
  if (skill.userInvocable === false) {
    return InvocationMode.auto;
  }
  if (skill.userInvocable === true) {
    return InvocationMode.both;
  }
  return skill.invocationMode ?? InvocationMode.auto;
}

/** Maps the picker value onto the persisted frontmatter keys the backend derives columns from. */
export function invocationModeFrontmatter(
  mode: InvocationMode,
): Partial<SkillFrontmatter> & Record<string, boolean> {
  if (mode === InvocationMode.manual) {
    return { 'user-invocable': true, 'disable-model-invocation': true };
  }
  if (mode === InvocationMode.both) {
    return { 'user-invocable': true, 'disable-model-invocation': false };
  }
  return { 'user-invocable': false, 'disable-model-invocation': false };
}
