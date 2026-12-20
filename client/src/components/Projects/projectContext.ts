import type { TChatProject, TUpdateChatProjectRequest } from 'librechat-data-provider';

/** Mirrors the bounds in packages/data-schemas/src/types/chatProject.ts. */
export const MAX_CHAT_PROJECT_INSTRUCTIONS_LENGTH = 4000;
export const MAX_CHAT_PROJECT_LINKED_IDS = 50;

export type ProjectMemberRecord = {
  userId: string;
  role: 'viewer' | 'editor';
  addedAt?: string;
};

/** Project fields beyond the shared `TChatProject` declaration; kept as an alias for callers. */
export type ProjectWithContext = TChatProject;

export type ProjectContextPatch = {
  instructions?: string;
  pinned?: boolean;
  knowledgeCollectionIds?: string[];
  fileIds?: string[];
};

export function toUpdateProjectRequest(
  projectId: string,
  patch: ProjectContextPatch,
): TUpdateChatProjectRequest {
  return { projectId, ...patch };
}

export function canEditProject(project?: ProjectWithContext | null, userId?: string): boolean {
  if (!project || !userId) {
    return false;
  }
  if (project.user != null && project.user === userId) {
    return true;
  }
  return (project.members ?? []).some(
    (member) => member.userId === userId && member.role === 'editor',
  );
}
