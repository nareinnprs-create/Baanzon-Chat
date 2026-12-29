import { z } from 'zod';
import { tool } from '@librechat/agents/langchain/tools';
import type { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { LCTool, LCToolRegistry } from '@librechat/agents';
import type { ConnectorProviderId } from './types';
import type { ConnectorService } from './service';
import type { ConnectorParams } from './params';
import {
  findConnectorToolByName,
  getConnectorToolDefinitions as listConnectorToolDefinitions,
} from './providers';
import { sanitizeUntrustedContent } from '../protection/promptInjection';
import { ConnectorError } from './types';

export const CONNECTOR_TOOL_PREFIX = 'connector_';
const MAX_TOOL_RESULT_CHARS = 100_000;

export interface ConnectorToolInvocation {
  userId: string;
  provider: ConnectorProviderId;
  operation: string;
  toolName: string;
  mode: 'oauth' | 'mock';
}

export type ConnectorToolInvokeHook = (invocation: ConnectorToolInvocation) => void;

export function isConnectorToolName(toolName: string): boolean {
  return findConnectorToolByName(toolName) != null;
}

export function getConnectorAgentToolDefinitions(): LCTool[] {
  return listConnectorToolDefinitions().map((definition) => ({
    name: definition.name,
    description: definition.description,
    parameters: {
      type: 'object',
      properties: definition.parameters.properties,
      ...(definition.parameters.required ? { required: definition.parameters.required } : {}),
    },
  }));
}

export function registerConnectorTools({
  toolRegistry,
  toolDefinitions,
  toolNames,
}: {
  toolRegistry?: LCToolRegistry;
  toolDefinitions?: LCTool[];
  toolNames?: string[];
}): { toolDefinitions: LCTool[]; registered: string[]; toolNames: string[] } {
  const requested = toolNames ? new Set(toolNames) : null;
  const definitions = getConnectorAgentToolDefinitions().filter(
    (definition) => requested == null || requested.has(definition.name),
  );
  const names = definitions.map((definition) => definition.name);
  const inputDefinitions = toolDefinitions ?? [];
  const newDefs: LCTool[] = [];
  const registered: string[] = [];

  for (const definition of definitions) {
    const inRegistry = toolRegistry?.has(definition.name) === true;
    const inDefs = inputDefinitions.some((entry) => entry.name === definition.name);
    if (inRegistry || inDefs) {
      continue;
    }
    toolRegistry?.set(definition.name, { ...definition, allowed_callers: ['direct'] });
    newDefs.push(definition);
    registered.push(definition.name);
  }

  if (newDefs.length === 0) {
    return { toolDefinitions: inputDefinitions, registered, toolNames: names };
  }
  return { toolDefinitions: [...inputDefinitions, ...newDefs], registered, toolNames: names };
}

function truncateResult(value: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(value);
  } catch {
    text = String(value);
  }
  if (text == null) {
    return '';
  }
  if (text.length <= MAX_TOOL_RESULT_CHARS) {
    return text;
  }
  return `${text.slice(0, MAX_TOOL_RESULT_CHARS)}\n...[truncated]`;
}

export function createConnectorToolInstance({
  userId,
  toolName,
  service,
  onInvoke,
}: {
  userId: string;
  toolName: string;
  service: Pick<ConnectorService, 'executeTool'>;
  onInvoke?: ConnectorToolInvokeHook;
}): DynamicStructuredTool {
  const resolved = findConnectorToolByName(toolName);
  if (!resolved) {
    throw new ConnectorError('unknown_operation', `Unknown connector tool: ${toolName}`, 404);
  }
  const { provider, tool: definition } = resolved;
  return tool(
    async (input: ConnectorParams): Promise<string> => {
      try {
        const execution = await service.executeTool(
          userId,
          provider,
          definition.operation,
          input ?? {},
        );
        onInvoke?.({
          userId,
          provider,
          operation: definition.operation,
          toolName,
          mode: execution.mode,
        });
        return sanitizeUntrustedContent(truncateResult(execution.result), {
          wrap: true,
          source: 'connector',
          maxLength: MAX_TOOL_RESULT_CHARS,
        });
      } catch (error) {
        if (error instanceof ConnectorError) {
          return `Connector tool "${toolName}" failed (${error.code}): ${error.message}`;
        }
        return `Connector tool "${toolName}" failed: ${error instanceof Error ? error.message : 'unknown error'}`;
      }
    },
    {
      name: definition.name,
      description: definition.description,
      schema: z.object({}).passthrough(),
    },
  );
}

export async function loadConnectorToolsForExecution({
  userId,
  toolNames,
  service,
  onInvoke,
}: {
  userId: string;
  toolNames: string[];
  service: Pick<ConnectorService, 'executeTool'>;
  onInvoke?: ConnectorToolInvokeHook;
}): Promise<DynamicStructuredTool[]> {
  const instances: DynamicStructuredTool[] = [];
  for (const toolName of toolNames) {
    if (!isConnectorToolName(toolName)) {
      continue;
    }
    instances.push(createConnectorToolInstance({ userId, toolName, service, onInvoke }));
  }
  return instances;
}

export interface ConnectorToolProvider {
  definitions: LCTool[];
  isConnectorToolName: typeof isConnectorToolName;
  registerTools: (input: {
    toolRegistry?: LCToolRegistry;
    toolDefinitions?: LCTool[];
    toolNames?: string[];
  }) => { toolDefinitions: LCTool[]; registered: string[]; toolNames: string[] };
  createTool: (input: { userId: string; toolName: string }) => DynamicStructuredTool;
  loadTools: (input: { userId: string; toolNames: string[] }) => Promise<DynamicStructuredTool[]>;
}

export function createConnectorToolProvider({
  service,
  onInvoke,
}: {
  service: Pick<ConnectorService, 'executeTool'>;
  onInvoke?: ConnectorToolInvokeHook;
}): ConnectorToolProvider {
  return {
    definitions: getConnectorAgentToolDefinitions(),
    isConnectorToolName,
    registerTools: registerConnectorTools,
    createTool: ({ userId, toolName }) =>
      createConnectorToolInstance({ userId, toolName, service, onInvoke }),
    loadTools: ({ userId, toolNames }) =>
      loadConnectorToolsForExecution({ userId, toolNames, service, onInvoke }),
  };
}
