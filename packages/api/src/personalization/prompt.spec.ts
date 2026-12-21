import { buildUserPersonalizationInstructions } from './prompt';

describe('buildUserPersonalizationInstructions', () => {
  it('returns an empty string when there is nothing to apply', () => {
    expect(buildUserPersonalizationInstructions()).toBe('');
    expect(buildUserPersonalizationInstructions(null)).toBe('');
    expect(buildUserPersonalizationInstructions({})).toBe('');
    expect(buildUserPersonalizationInstructions({ personalization: {} })).toBe('');
    expect(
      buildUserPersonalizationInstructions({ personalization: { responseStyle: 'default' } }),
    ).toBe('');
  });

  it('returns nothing when applyToNewChats is false', () => {
    expect(
      buildUserPersonalizationInstructions({
        personalization: {
          customInstructions: 'Be brief.',
          responseStyle: 'concise',
          applyToNewChats: false,
        },
      }),
    ).toBe('');
  });

  it('includes a built-in response style', () => {
    const prompt = buildUserPersonalizationInstructions({
      personalization: { responseStyle: 'tutor' },
    });
    expect(prompt).toContain('# User personalization');
    expect(prompt).toContain('## Response style: Tutor');
    expect(prompt).toContain('Explain concepts step by step');
  });

  it('includes a selected custom style', () => {
    const prompt = buildUserPersonalizationInstructions({
      personalization: {
        responseStyle: 'custom',
        customStyleId: 'style_1',
        customStyles: [
          {
            id: 'style_1',
            name: 'Editor',
            instructions: 'Edit for clarity and remove filler.',
          },
        ],
      },
    });
    expect(prompt).toContain('## Response style: Editor');
    expect(prompt).toContain('Edit for clarity and remove filler.');
  });

  it('ignores a missing custom style instead of leaking other fields', () => {
    const prompt = buildUserPersonalizationInstructions({
      personalization: { responseStyle: 'custom', customStyleId: 'missing', customStyles: [] },
    });
    expect(prompt).toBe('');
  });

  it('combines instructions, saved info, and pronunciation preferences', () => {
    const prompt = buildUserPersonalizationInstructions({
      personalization: {
        responseStyle: 'friendly',
        customInstructions: 'Always answer in English.',
        savedInfo: [
          { key: 'Role', value: 'Engineer' },
          { key: 'City', value: 'Pune' },
        ],
        pronunciation: [{ term: 'Baanzon', pronunciation: 'bahn-zone' }],
      },
    });
    expect(prompt).toContain('## Response style: Friendly');
    expect(prompt).toContain('## Custom instructions\nAlways answer in English.');
    expect(prompt).toContain('## Information about the user\n- Role: Engineer\n- City: Pune');
    expect(prompt).toContain('## Pronunciation preferences\n- Baanzon: pronounce as "bahn-zone"');
  });

  it('sanitizes malformed and oversized stored values before building the prompt', () => {
    const prompt = buildUserPersonalizationInstructions({
      personalization: {
        customInstructions: `  ${'x'.repeat(5000)}  `,
        savedInfo: [
          { key: '', value: 'ignored' },
          { key: 'Role', value: 'Engineer' },
        ],
        pronunciation: [{ term: 'SQL', pronunciation: 'sequel' }],
      },
    });
    expect(prompt).not.toContain('ignored');
    expect(prompt).toContain(`- Role: Engineer`);
    expect(prompt).toContain('x'.repeat(4000));
    expect(prompt).not.toContain('x'.repeat(4001));
  });
});
