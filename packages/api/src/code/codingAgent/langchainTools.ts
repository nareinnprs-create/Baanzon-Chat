import { tool } from '@librechat/agents/langchain/tools';
import type { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { LCTool } from '@librechat/agents';
import type { CodingAgentService } from './service';
import { getCodingAgentToolDefinition } from './toolDefinitions';
import { isCodingAgentToolName } from './types';

const MAX_TOOL_RESULT_CHARS = 200_000;

function capResult(value: string): string {
  if (value.length <= MAX_TOOL_RESULT_CHARS) return value;
  return `${value.slice(0, MAX_TOOL_RESULT_CHARS)}…[truncated]`;
}

/**
 * Wraps the bounded coding-agent service as LangChain tools for agents and
 * chat-first callers. Mutating tools still go through the service approval
 * gate; `approved` must be true for write/run/commit/PR calls to execute.
 */
export function createCodingAgentLangChainTools({
  service,
  toolNames,
  approved = false,
}: {
  service: CodingAgentService;
  toolNames?: string[];
  approved?: boolean;
}): DynamicStructuredTool[] {
  const wanted = (toolNames ?? []).filter(isCodingAgentToolName);
  const unique = [...new Set(wanted)];
  const tools: DynamicStructuredTool[] = [];
  for (const name of unique) {
    const definition = getCodingAgentToolDefinition(name);
    if (definition == null) continue;
    const instance = tool(
      async (input: Record<string, unknown>) => {
        const result = await service.executeTool({
          name,
          input: input ?? {},
          approved: approved === true,
        });
        return capResult(JSON.stringify(result));
      },
      {
        name: definition.name,
        description: definition.description,
        schema: structuredClone(definition.parameters) as unknown as NonNullable<
          LCTool['parameters']
        >,
      },
    );
    tools.push(instance as unknown as DynamicStructuredTool);
  }
  return tools;
}
