import { apiBaseUrl, request } from 'librechat-data-provider';
import type { SkillTestResult } from 'librechat-data-provider';

/** Wire shape for `GET /api/skills/:id/versions/:version`. */
export interface TSkillVersionSnapshot {
  version: number;
  createdAt: string | null;
  name: string | null;
  displayTitle: string | null;
  description: string;
  body: string;
  frontmatter: Record<string, unknown> | null;
  allowedTools: string[] | null;
}

export type TSkillSampleTestResponse = SkillTestResult & { output?: string };

export function getSkillVersion(skillId: string, version: number): Promise<TSkillVersionSnapshot> {
  return request.get(
    `${apiBaseUrl()}/api/skills/${encodeURIComponent(skillId)}/versions/${version}`,
  );
}

export function testSkillSample(
  skillId: string,
  sampleInput: string,
): Promise<TSkillSampleTestResponse> {
  return request.post(`${apiBaseUrl()}/api/skills/${encodeURIComponent(skillId)}/test`, {
    sampleInput,
  });
}
