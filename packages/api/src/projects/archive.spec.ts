import { createProjectHandlers } from './handlers';
import type { ProjectDataSource } from './types';

/**
 * Archive is a filing action, not a delete: the project and its chats stay, and
 * the default list stops showing it. These assert the wiring, since the storage
 * behaviour is a field write and a filter.
 */
function deps(overrides: Partial<ProjectDataSource> = {}): ProjectDataSource {
  return {
    listChatProjects: jest.fn(async () => ({ projects: [], nextCursor: null })),
    createChatProject: jest.fn(),
    getChatProject: jest.fn(),
    updateChatProject: jest.fn(async (_user, _id, input) => ({ ...input, _id: 'p1' })),
    deleteChatProject: jest.fn(),
    assignConversationToProject: jest.fn(),
    ...overrides,
  } as unknown as ProjectDataSource;
}

function res() {
  const out: { status: number; body: unknown } = { status: 0, body: null };
  const chain = {
    status(code: number) {
      out.status = code;
      return chain;
    },
    json(body: unknown) {
      out.body = body;
      return out;
    },
  };
  return { out, chain };
}

const USER = '6b116c57a3e50f2b010cad8d';
const PROJECT = '6b12b430f47f26e3f0055256';

describe('project archive', () => {
  it('passes isArchived through on update', async () => {
    const d = deps();
    const handlers = createProjectHandlers(d);
    const { out, chain } = res();

    await handlers.updateProject(
      { user: { id: USER }, params: { projectId: PROJECT }, body: { isArchived: true } } as never,
      chain as never,
    );

    expect(out.status).toBe(200);
    expect(d.updateChatProject).toHaveBeenCalledWith(USER, PROJECT, { isArchived: true });
  });

  it('asks the list for archived projects only when requested', async () => {
    const d = deps();
    const handlers = createProjectHandlers(d);

    const plain = res();
    await handlers.listProjects({ user: { id: USER }, query: {} } as never, plain.chain as never);
    expect((d.listChatProjects as jest.Mock).mock.calls[0][1].includeArchived).toBe(false);

    const withArchived = res();
    await handlers.listProjects(
      { user: { id: USER }, query: { archived: '1' } } as never,
      withArchived.chain as never,
    );
    expect((d.listChatProjects as jest.Mock).mock.calls[1][1].includeArchived).toBe(true);
  });
});
