import type {
  PersonalizationConfig,
  PersonalizationCustomStyle,
  PersonalizationPronunciation,
  PersonalizationResponseStyleId,
  PersonalizationSavedInfo,
  UserPersonalizationProfile,
} from 'librechat-data-provider';
import type { Response } from 'express';
import type { ServerRequest } from '~/types';

export interface PersonalizationStorageProfile {
  memories?: boolean;
  statefulCodeEnvironment?: string;
  customInstructions?: string;
  responseStyle?: string;
  customStyleId?: string | null;
  applyToNewChats?: boolean;
  savedInfo?: PersonalizationSavedInfo[];
  pronunciation?: PersonalizationPronunciation[];
  customStyles?: Array<
    Omit<PersonalizationCustomStyle, 'createdAt' | 'updatedAt'> & {
      createdAt?: string | Date;
      updatedAt?: string | Date;
    }
  >;
}

export interface PersonalizationStorageUpdate {
  customInstructions?: string;
  responseStyle?: PersonalizationResponseStyleId;
  customStyleId?: string | null;
  applyToNewChats?: boolean;
  savedInfo?: PersonalizationSavedInfo[];
  pronunciation?: PersonalizationPronunciation[];
  customStyles?: PersonalizationCustomStyle[];
}

export interface PersonalizationLimits {
  maxCustomInstructionsLength: number;
  maxCustomStyles: number;
}

export interface NormalizedPersonalization {
  profile: UserPersonalizationProfile;
  customStyles: PersonalizationCustomStyle[];
}

export interface PersonalizationValidationError {
  code: string;
  message: string;
  field?: string;
}

export type PersonalizationValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: PersonalizationValidationError };

export interface PersonalizationHandlerDeps {
  /** Storage read scoped to the authenticated user; `{}` when never set, null when missing. */
  getUserPersonalizationProfile: (userId: string) => Promise<PersonalizationStorageProfile | null>;
  /** Partial write of profile/style fields; preserves memories and code environment settings. */
  updateUserPersonalizationProfile: (
    userId: string,
    update: PersonalizationStorageUpdate,
  ) => Promise<PersonalizationStorageProfile | null>;
}

export type PersonalizationRequest = Omit<ServerRequest, 'config'> & {
  config?: { personalization?: Partial<PersonalizationConfig> };
};

export interface PersonalizationHandlers {
  getProfile: (req: PersonalizationRequest, res: Response) => Promise<Response>;
  updateProfile: (req: PersonalizationRequest, res: Response) => Promise<Response>;
  resetProfile: (req: PersonalizationRequest, res: Response) => Promise<Response>;
  listStyles: (req: PersonalizationRequest, res: Response) => Promise<Response>;
  createStyle: (req: PersonalizationRequest, res: Response) => Promise<Response>;
  updateStyle: (req: PersonalizationRequest, res: Response) => Promise<Response>;
  deleteStyle: (req: PersonalizationRequest, res: Response) => Promise<Response>;
  previewPrompt: (req: PersonalizationRequest, res: Response) => Promise<Response>;
}
