import type { ChatFirstActionHandlerMap } from './types';
import { createIndiaResearchBusinessActionHandlers } from './indiaResearchBusiness';
import { createIndiaStudentActionHandlers } from './indiaStudent';
import { createCorePlatformActionHandlers } from './corePlatform';
import { createCoreContentActionHandlers } from './coreContent';
import { createIndiaCoreActionHandlers } from './indiaCore';
import { createMediaActionHandlers } from './media';

export interface ChatFirstActionDeps {
  db: any;
  llm?: any;
  ocr?: any;
  env?: Record<string, string | undefined>;
  now?: () => Date;
  fetchImpl?: typeof fetch;
  services?: Record<string, any>;
  upiVpa?: string;
  businessName?: string;
}

/**
 * Build the handler map for every generic chat-first action tool. The API
 * layer injects the database and app services; the action modules hold the
 * behavior so the CJS route/tool files stay thin wiring.
 */
export function createChatFirstActionHandlers(
  deps: ChatFirstActionDeps,
): ChatFirstActionHandlerMap {
  const env = deps.env ?? (process.env as Record<string, string | undefined>);
  return {
    ...createIndiaCoreActionHandlers({
      db: deps.db,
      env,
      now: deps.now,
      fetchImpl: deps.fetchImpl,
      llm: deps.llm,
    }),
    ...createIndiaStudentActionHandlers({
      db: deps.db,
      llm: deps.llm,
      env,
    }),
    ...createIndiaResearchBusinessActionHandlers({
      db: deps.db,
      llm: deps.llm,
      ocr: deps.ocr,
      env,
      upiVpa: deps.upiVpa ?? env.UPI_VPA,
      businessName: deps.businessName ?? env.BUSINESS_NAME,
    }),
    ...createCoreContentActionHandlers({
      db: deps.db,
      services: deps.services,
    }),
    ...createCorePlatformActionHandlers({
      db: deps.db,
      services: deps.services,
      env,
      fetchImpl: deps.fetchImpl,
    }),
    ...createMediaActionHandlers({
      services: deps.services,
      env,
      fetchImpl: deps.fetchImpl,
    }),
  };
}

export type {
  ChatFirstActionContext,
  ChatFirstActionHandler,
  ChatFirstActionHandlerMap,
  ChatFirstActionResult,
} from './types';
