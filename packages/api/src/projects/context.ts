/**
 * Project context, handed to a new chat so it starts from what the project is
 * about instead of a blank slate.
 *
 * Kept short and declarative: this lands in the conversation's instructions,
 * which the model reads on every turn, so a paragraph of project description
 * costs tokens forever. Name plus description, nothing inferred.
 */
export interface ProjectContextSource {
  name?: string | null;
  description?: string | null;
}

const MAX_CONTEXT_CHARS = 1200;

export function buildProjectContext(project?: ProjectContextSource | null): string | undefined {
  if (!project) {
    return undefined;
  }
  const name = typeof project.name === 'string' ? project.name.trim() : '';
  const description = typeof project.description === 'string' ? project.description.trim() : '';

  if (!name && !description) {
    return undefined;
  }

  const lines = ['This conversation belongs to a project.'];
  if (name) {
    lines.push(`Project: ${name}`);
  }
  if (description) {
    lines.push(`Project brief: ${description}`);
  }

  const context = lines.join('\n');
  return context.length > MAX_CONTEXT_CHARS ? context.slice(0, MAX_CONTEXT_CHARS) : context;
}

/**
 * Whether a conversation should adopt project context: only when it has none of
 * its own. A user who wrote their own instructions keeps them.
 */
export function shouldInheritProjectContext(existingInstructions?: string | null): boolean {
  return typeof existingInstructions !== 'string' || existingInstructions.trim() === '';
}
