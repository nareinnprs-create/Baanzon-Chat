import { apiBaseUrl, request } from 'librechat-data-provider';
import type {
  PersonalizationPreviewResponse,
  PersonalizationProfileResponse,
  PersonalizationStyleResponse,
  PersonalizationStylesResponse,
  UserPersonalizationProfileUpdate,
} from 'librechat-data-provider';

export interface PersonalizationStyleInput {
  name: string;
  description?: string;
  instructions: string;
}

export interface PersonalizationDeleteStyleResponse {
  ok: boolean;
  deletedStyleId: string;
  profile: PersonalizationProfileResponse['profile'];
  styles: PersonalizationStylesResponse['styles'];
}

const base = () => `${apiBaseUrl()}/api/personalization`;

const httpGet = <T>(path: string) => request.get(path) as Promise<T>;
const httpPost = <T>(path: string, body?: unknown) => request.post(path, body) as Promise<T>;
const httpPut = <T>(path: string, body?: unknown) => request.put(path, body) as Promise<T>;
const httpPatch = <T>(path: string, body?: unknown) => request.patch(path, body) as Promise<T>;
const httpDelete = <T>(path: string) => request.delete(path) as Promise<T>;

export function getPersonalizationProfile(): Promise<PersonalizationProfileResponse> {
  return httpGet<PersonalizationProfileResponse>(`${base()}/profile`);
}

export function updatePersonalizationProfile(
  update: UserPersonalizationProfileUpdate,
): Promise<PersonalizationProfileResponse> {
  return httpPut<PersonalizationProfileResponse>(`${base()}/profile`, update);
}

export function resetPersonalizationProfile(): Promise<PersonalizationProfileResponse> {
  return httpDelete<PersonalizationProfileResponse>(`${base()}/profile`);
}

export function getPersonalizationStyles(): Promise<PersonalizationStylesResponse> {
  return httpGet<PersonalizationStylesResponse>(`${base()}/styles`);
}

export function createPersonalizationStyle(
  style: PersonalizationStyleInput,
): Promise<PersonalizationStyleResponse> {
  return httpPost<PersonalizationStyleResponse>(`${base()}/styles`, style);
}

export function updatePersonalizationStyle(
  styleId: string,
  style: Partial<PersonalizationStyleInput>,
): Promise<PersonalizationStyleResponse> {
  return httpPut<PersonalizationStyleResponse>(
    `${base()}/styles/${encodeURIComponent(styleId)}`,
    style,
  );
}

export function deletePersonalizationStyle(
  styleId: string,
): Promise<PersonalizationDeleteStyleResponse> {
  return httpDelete<PersonalizationDeleteStyleResponse>(
    `${base()}/styles/${encodeURIComponent(styleId)}`,
  );
}

export function previewPersonalizationPrompt(
  draft: UserPersonalizationProfileUpdate & {
    customStyles?: Array<{ id?: string; name: string; description?: string; instructions: string }>;
  },
): Promise<PersonalizationPreviewResponse> {
  return httpPost<PersonalizationPreviewResponse>(`${base()}/preview`, draft);
}

export function getPersonalizationErrorMessage(error: unknown): string | undefined {
  const responseData = (
    error as { response?: { data?: { message?: unknown; error?: unknown } } } | undefined
  )?.response?.data;
  if (typeof responseData?.message === 'string' && responseData.message.trim() !== '') {
    return responseData.message;
  }
  if (typeof responseData?.error === 'string' && responseData.error.trim() !== '') {
    return responseData.error;
  }
  if (error instanceof Error && error.message.trim() !== '') {
    return error.message;
  }
  return undefined;
}
