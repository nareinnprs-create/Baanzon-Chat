import { atom } from 'jotai';
import { atomFamily } from 'jotai/utils';
import type { ConnectorProviderId, ConnectorToolExecutionResponse } from './types';

export type ConnectorTab = 'catalog' | 'browse';

/** Feature-owned view state; server data is fetched by the view, not mirrored here. */
export const connectorActiveTabAtom = atom<ConnectorTab>('catalog');
export const connectorSearchAtom = atom<string>('');
export const connectorSelectedProviderAtom = atom<ConnectorProviderId | null>(null);
export const connectorSelectedOperationAtom = atom<string>('');

export type ConnectorToolFormValues = Record<string, string>;

export const connectorToolInputsFamily = atomFamily((_key: string) =>
  atom<ConnectorToolFormValues>({}),
);

export const connectorToolResultFamily = atomFamily((_key: string) =>
  atom<ConnectorToolExecutionResponse | null>(null),
);

export const connectorToolErrorFamily = atomFamily((_key: string) => atom<string | null>(null));

export function connectorToolKey(provider: ConnectorProviderId, operation: string): string {
  return `${provider}:${operation}`;
}
