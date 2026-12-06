import type { ProjectDataSource } from './types';
import { createProjectHandlers } from './handlers';

/**
 * Decisions are pushed and pulled on the project document, so the wiring test is
 * about the handler contract: validate, scope to the caller, and answer 404 when
 * the project is not theirs.
 */
function deps(overrides: Partial<ProjectDataSource> = {}): ProjectDataSource {
  return {
    listChatProjects: jest.fn(),
    createChatProject: jest.fn(),
    getChatProject: jest.fn(),
    updateChatProject: jest.fn(),
    deleteChatProject: jest.fn(),
    assignConversationToProject: jest.fn(),
    addProjectDecision: jest.fn(async (_u, _p, text) => ({ _id: 'p1', decisions: [{ text }] })),
    removeProjectDecision: jest.fn(async () => ({ _id: 'p1', decisions: [] })),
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
const DECISION = '6b1291b66c236d5a145ddfa7';

describe('project decisions', () => {
  it('adds a decision for the caller', async () => {
    const d = deps();
    const handlers = createProjectHandlers(d);
    const { out, chain } = res();

    await handlers.addDecision(
      {
        user: { id: USER },
        params: { projectId: PROJECT },
        body: { text: 'Ship in March' },
      } as never,
      chain as never,
    );

    expect(out.status).toBe(200);
    expect(d.addProjectDecision).toHaveBeenCalledWith(USER, PROJECT, 'Ship in March');
  });

  it('rejects an empty decision', async () => {
    const d = deps();
    const handlers = createProjectHandlers(d);
    const { out, chain } = res();

    await handlers.addDecision(
      { user: { id: USER }, params: { projectId: PROJECT }, body: { text: '   ' } } as never,
      chain as never,
    );

    expect(out.status).toBe(400);
    expect(d.addProjectDecision).not.toHaveBeenCalled();
  });

  it('answers 404 when the project is not the caller\u2019s', async () => {
    const d = deps({ addProjectDecision: jest.fn(async () => null) });
    const handlers = createProjectHandlers(d);
    const { out, chain } = res();

    await handlers.addDecision(
      { user: { id: USER }, params: { projectId: PROJECT }, body: { text: 'x' } } as never,
      chain as never,
    );

    expect(out.status).toBe(404);
  });

  it('removes a decision by id', async () => {
    const d = deps();
    const handlers = createProjectHandlers(d);
    const { out, chain } = res();

    await handlers.removeDecision(
      { user: { id: USER }, params: { projectId: PROJECT, decisionId: DECISION } } as never,
      chain as never,
    );

    expect(out.status).toBe(200);
    expect(d.removeProjectDecision).toHaveBeenCalledWith(USER, PROJECT, DECISION);
  });

  it('rejects a malformed decision id without touching storage', async () => {
    const d = deps();
    const handlers = createProjectHandlers(d);
    const { out, chain } = res();

    await handlers.removeDecision(
      { user: { id: USER }, params: { projectId: PROJECT, decisionId: 'nope' } } as never,
      chain as never,
    );

    expect(out.status).toBe(404);
    expect(d.removeProjectDecision).not.toHaveBeenCalled();
  });
});
