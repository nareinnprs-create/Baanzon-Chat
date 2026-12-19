/** Fields captured in a skill version snapshot and restored from one. */
export const SKILL_SNAPSHOT_FIELDS = [
  'name',
  'displayTitle',
  'description',
  'body',
  'frontmatter',
  'disableModelInvocation',
  'userInvocable',
  'allowedTools',
  'category',
  'alwaysApply',
  'author',
  'authorName',
] as const;

export interface SkillSnapshotSource {
  _id?: unknown;
  version?: unknown;
  [key: string]: unknown;
}

export interface SkillVersionSnapshot {
  skillId: string;
  version: number;
  createdAt: Date | string;
  name?: string;
  displayTitle?: string;
  description?: string;
  body?: string;
  frontmatter?: Record<string, unknown>;
  disableModelInvocation?: boolean;
  userInvocable?: boolean;
  allowedTools?: string[];
  category?: string;
  alwaysApply?: boolean;
  author?: unknown;
  authorName?: string;
}

/** Builds the snapshot document stored under `skillversions`. */
export function buildSkillSnapshot(
  skill: SkillSnapshotSource,
  now: Date = new Date(),
): SkillVersionSnapshot {
  const snapshot: Record<string, unknown> = {
    skillId: String(skill._id),
    version: typeof skill.version === 'number' ? skill.version : 1,
    createdAt: now,
  };
  for (const field of SKILL_SNAPSHOT_FIELDS) {
    if (skill[field] !== undefined) {
      snapshot[field] = skill[field];
    }
  }
  return snapshot as unknown as SkillVersionSnapshot;
}

/** Extracts the restorable fields from a stored snapshot. */
export function snapshotToUpdate(snapshot: Record<string, unknown>): Record<string, unknown> {
  const update: Record<string, unknown> = {};
  for (const field of SKILL_SNAPSHOT_FIELDS) {
    if (snapshot[field] !== undefined) {
      update[field] = snapshot[field];
    }
  }
  return update;
}

/** Wire shape for `GET /api/skills/:id/versions/:version`. */
export function serializeSkillVersionSnapshot(snapshot: Record<string, unknown>) {
  let createdAt: string | null = null;
  if (snapshot.createdAt instanceof Date) {
    createdAt = snapshot.createdAt.toISOString();
  } else if (typeof snapshot.createdAt === 'string') {
    createdAt = snapshot.createdAt;
  }
  return {
    version: typeof snapshot.version === 'number' ? snapshot.version : Number(snapshot.version),
    createdAt,
    name: typeof snapshot.name === 'string' ? snapshot.name : null,
    displayTitle: typeof snapshot.displayTitle === 'string' ? snapshot.displayTitle : null,
    description: typeof snapshot.description === 'string' ? snapshot.description : '',
    body: typeof snapshot.body === 'string' ? snapshot.body : '',
    frontmatter:
      snapshot.frontmatter != null &&
      typeof snapshot.frontmatter === 'object' &&
      !Array.isArray(snapshot.frontmatter)
        ? (snapshot.frontmatter as Record<string, unknown>)
        : null,
    allowedTools: Array.isArray(snapshot.allowedTools)
      ? snapshot.allowedTools.filter((tool): tool is string => typeof tool === 'string')
      : null,
  };
}
