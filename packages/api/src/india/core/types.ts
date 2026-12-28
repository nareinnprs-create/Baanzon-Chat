export interface IndiaRecordLike {
  id: string;
  user?: string;
  kind?: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface IndiaRecordListOptionsLike {
  limit?: number;
  filter?: Record<string, unknown>;
  sort?: 'asc' | 'desc';
  cursor?: string;
}

export interface IndiaRecordPageLike<T> {
  items: T[];
  nextCursor: string | null;
}

import type { IndiaCreditEnforcementDeps } from '../commerce/credits';

export interface IndiaCoreDb {
  createIndiaRecord(
    userId: string,
    kind: string,
    data: Record<string, unknown>,
  ): Promise<IndiaRecordLike>;
  listIndiaRecords(
    userId: string,
    kind: string,
    options?: IndiaRecordListOptionsLike,
  ): Promise<IndiaRecordLike[]>;
  listIndiaRecordsPage?(
    userId: string,
    kind: string,
    options?: IndiaRecordListOptionsLike,
  ): Promise<IndiaRecordPageLike<IndiaRecordLike>>;
  getIndiaRecord(userId: string, kind: string, id: string): Promise<IndiaRecordLike | null>;
  updateIndiaRecord(
    userId: string,
    kind: string,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<IndiaRecordLike | null>;
  deleteIndiaRecord(userId: string, kind: string, id: string): Promise<boolean>;
  countIndiaRecords?(userId: string, kind: string): Promise<number>;
  listTasks?(
    userId: string,
    options?: Record<string, unknown>,
  ): Promise<Array<Record<string, unknown>>>;
  listStudySets?(userId: string): Promise<Array<Record<string, unknown>>>;
  listNotifications?(
    userId: string,
    options?: Record<string, unknown>,
  ): Promise<Array<Record<string, unknown>>>;
  getSchedulesByUser?(userId: string): Promise<Array<Record<string, unknown>>>;
}

export type EnvLike = Record<string, string | undefined>;

export interface LlmCompleter {
  complete(prompt: string): Promise<string>;
}
