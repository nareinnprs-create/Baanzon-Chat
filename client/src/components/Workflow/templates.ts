import type { WorkflowDefinition } from './types';
import type { WorkflowLabelKey } from './labels';

/**
 * Starter workflows offered in the builder. Each definition is a valid
 * `WorkflowDefinition` under the same normalizer rules the editor validates
 * against, so applying one always yields a runnable draft.
 */

export type WorkflowTemplateId = 'http-transform' | 'delay-transform' | 'branch-demo';

export interface WorkflowTemplate {
  id: WorkflowTemplateId;
  nameKey: WorkflowLabelKey;
  descriptionKey: WorkflowLabelKey;
  definition: WorkflowDefinition;
}

export const WORKFLOW_TEMPLATES: ReadonlyArray<WorkflowTemplate> = [
  {
    id: 'http-transform',
    nameKey: 'templateHttpTransform',
    descriptionKey: 'templateHttpTransformDesc',
    definition: {
      steps: [
        {
          id: 'check',
          type: 'http',
          name: 'Check endpoint',
          input: { url: 'https://example.com/health', method: 'GET', json: true },
          timeoutMs: 5000,
          retry: { maxAttempts: 2, backoffMs: 500 },
        },
        {
          id: 'shape',
          type: 'transform',
          name: 'Shape response',
          input: { set: { ok: true } },
        },
      ],
    },
  },
  {
    id: 'delay-transform',
    nameKey: 'templateDelayTransform',
    descriptionKey: 'templateDelayTransformDesc',
    definition: {
      steps: [
        {
          id: 'wait',
          type: 'delay',
          name: 'Wait briefly',
          delayMs: 1000,
        },
        {
          id: 'shape',
          type: 'transform',
          name: 'Shape payload',
          input: { set: { waited: true } },
        },
      ],
    },
  },
  {
    id: 'branch-demo',
    nameKey: 'templateBranchDemo',
    descriptionKey: 'templateBranchDemoDesc',
    definition: {
      steps: [
        {
          id: 'check',
          type: 'http',
          name: 'Check endpoint',
          input: { url: 'https://example.com/health', method: 'GET', json: true },
        },
        {
          id: 'decide',
          type: 'branch',
          name: 'Healthy?',
          input: { variable: 'ok', equals: true },
          onTrue: 'on-ok',
          onFalse: 'on-fail',
        },
        {
          id: 'on-ok',
          type: 'transform',
          name: 'Handle success',
          input: { set: { message: 'healthy' } },
        },
        {
          id: 'on-fail',
          type: 'transform',
          name: 'Handle failure',
          input: { set: { message: 'unhealthy' } },
        },
      ],
    },
  },
];

export function findWorkflowTemplate(templateId: WorkflowTemplateId): WorkflowTemplate {
  const template = WORKFLOW_TEMPLATES.find((item) => item.id === templateId);
  if (template == null) {
    throw new Error(`Unknown workflow template "${templateId}"`);
  }
  return template;
}
