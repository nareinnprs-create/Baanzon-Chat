import { InvocationMode } from 'librechat-data-provider';
import { invocationModeFrontmatter, invocationModeOf } from '../invocationMode';

describe('invocationMode helpers', () => {
  it('derives the picker value from persisted columns before the legacy field', () => {
    expect(invocationModeOf({ disableModelInvocation: true, userInvocable: true })).toBe(
      InvocationMode.manual,
    );
    expect(invocationModeOf({ disableModelInvocation: false, userInvocable: false })).toBe(
      InvocationMode.auto,
    );
    expect(invocationModeOf({ disableModelInvocation: false, userInvocable: true })).toBe(
      InvocationMode.both,
    );
    expect(invocationModeOf({ invocationMode: InvocationMode.manual })).toBe(
      InvocationMode.manual,
    );
    expect(invocationModeOf(undefined)).toBe(InvocationMode.auto);
  });

  it('maps each mode onto the persisted frontmatter keys', () => {
    expect(invocationModeFrontmatter(InvocationMode.manual)).toEqual({
      'user-invocable': true,
      'disable-model-invocation': true,
    });
    expect(invocationModeFrontmatter(InvocationMode.both)).toEqual({
      'user-invocable': true,
      'disable-model-invocation': false,
    });
    expect(invocationModeFrontmatter(InvocationMode.auto)).toEqual({
      'user-invocable': false,
      'disable-model-invocation': false,
    });
  });
});
