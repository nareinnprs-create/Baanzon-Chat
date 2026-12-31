import {
  createVoiceToolBridge,
  isReadOnlyVoiceTool,
  voiceToolApproval,
  VOICE_TOOL_NAMES,
} from './toolBridge';

describe('voice tool bridge', () => {
  it('exposes only the allowlisted feature tools', () => {
    const bridge = createVoiceToolBridge({
      definitions: [
        { name: 'task_list', description: 'List tasks' },
        { name: 'task_create', description: 'Create task' },
        { name: 'browser_navigate', description: 'Browser' },
        { name: 'admin_actions', description: 'Admin' },
      ],
      execute: async () => 'ok',
    });
    expect(bridge.definitions.map((d) => d.name)).toEqual(['task_list', 'task_create']);
    expect(VOICE_TOOL_NAMES).toContain('task_list');
  });

  it('classifies read-only tools conservatively', () => {
    expect(isReadOnlyVoiceTool('task_list')).toBe(true);
    expect(isReadOnlyVoiceTool('developer_get_usage')).toBe(true);
    expect(isReadOnlyVoiceTool('task_create')).toBe(false);
    expect(isReadOnlyVoiceTool('office_create_document')).toBe(false);
    expect(isReadOnlyVoiceTool('browser_navigate')).toBe(false);
    expect(isReadOnlyVoiceTool('unknown_tool')).toBe(false);
  });

  it('requires approval for side-effect tools and never for read-only tools', () => {
    expect(voiceToolApproval('task_list', { limit: 5 })).toBeNull();
    // Read-only even when arguments happen to contain approval trigger words.
    expect(voiceToolApproval('data_lab_analyze', { text: 'payment delete' })).toBeNull();

    const create = voiceToolApproval('task_create', { title: 'Call mom' });
    expect(create).toMatchObject({
      category: 'side_effect',
      allowedDecisions: ['approve', 'reject'],
    });
    expect(create?.reason).toMatch(/confirmation/i);

    // Existing chat-first approval policy is reused where it applies.
    const edit = voiceToolApproval('office_create_document', {
      kind: 'doc',
      prompt: 'delete the old draft',
    });
    expect(edit).toMatchObject({ category: 'destructive' });
  });
});
