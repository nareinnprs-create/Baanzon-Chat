import { buildProjectContext, shouldInheritProjectContext } from './context';

describe('buildProjectContext', () => {
  it('carries the project name and brief', () => {
    const context = buildProjectContext({ name: 'Client work', description: 'Acme rebrand, Q1' });
    expect(context).toContain('Project: Client work');
    expect(context).toContain('Project brief: Acme rebrand, Q1');
    expect(context).toContain('belongs to a project');
  });

  it('returns nothing for a project with neither name nor brief', () => {
    expect(buildProjectContext({ name: '  ', description: '' })).toBeUndefined();
    expect(buildProjectContext(null)).toBeUndefined();
    expect(buildProjectContext(undefined)).toBeUndefined();
  });

  it('keeps the name when there is no brief', () => {
    const context = buildProjectContext({ name: 'Research', description: null });
    expect(context).toContain('Project: Research');
    expect(context).not.toContain('Project brief');
  });

  it('caps the context so a long brief cannot cost tokens on every turn', () => {
    const context = buildProjectContext({ name: 'P', description: 'x'.repeat(5000) });
    expect(context!.length).toBeLessThanOrEqual(1200);
  });

  it('carries the project standing instructions when present', () => {
    const context = buildProjectContext({
      name: 'Client work',
      description: 'Acme rebrand',
      instructions: '  Always answer in British English.  ',
    });
    expect(context).toContain('Project instructions: Always answer in British English.');
  });

  it('still returns context when only instructions are set, and caps long instructions', () => {
    expect(buildProjectContext({ name: '', description: '', instructions: 'Be brief.' })).toContain(
      'Project instructions: Be brief.',
    );
    const capped = buildProjectContext({
      name: 'P',
      description: '',
      instructions: 'y'.repeat(5000),
    });
    expect(capped!.length).toBeLessThanOrEqual(1200);
  });
});

describe('shouldInheritProjectContext', () => {
  it('inherits when the conversation has no instructions of its own', () => {
    expect(shouldInheritProjectContext(undefined)).toBe(true);
    expect(shouldInheritProjectContext(null)).toBe(true);
    expect(shouldInheritProjectContext('   ')).toBe(true);
  });

  it('keeps the user\u2019s own instructions', () => {
    expect(shouldInheritProjectContext('Answer in Hindi.')).toBe(false);
  });
});
