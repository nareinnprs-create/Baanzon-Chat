import { randomUUID } from 'crypto';
import { logger } from '@librechat/data-schemas';
import { PERSONALIZATION_BUILTIN_STYLES } from 'librechat-data-provider';
import type { PersonalizationCustomStyle, PersonalizationConfig } from 'librechat-data-provider';
import type { Response } from 'express';
import type {
  PersonalizationHandlerDeps,
  PersonalizationHandlers,
  PersonalizationLimits,
  PersonalizationRequest,
  PersonalizationStorageProfile,
  PersonalizationValidationResult,
} from './types';
import {
  STYLE_ID_PATTERN,
  createCustomStyleRecord,
  findStyleNameConflict,
  isBuiltInStyleId,
  isPlainRecord,
  normalizePersonalization,
  resolvePersonalizationLimits,
  validateProfileUpdate,
  validateStyleInput,
} from './profile';
import { buildUserPersonalizationInstructions } from './prompt';

function getUserId(req: PersonalizationRequest): string | undefined {
  return req.user?.id ?? req.user?._id?.toString();
}

function isDisabled(req: PersonalizationRequest): boolean {
  return req.config?.personalization?.enabled === false;
}

function getLimits(req: PersonalizationRequest): PersonalizationLimits {
  return resolvePersonalizationLimits(
    req.config?.personalization as Partial<PersonalizationConfig> | undefined,
  );
}

function disabledResponse(res: Response): Response {
  return res.status(404).json({
    code: 'PERSONALIZATION_DISABLED',
    message: 'Personalization is disabled',
  });
}

function unauthorizedResponse(res: Response): Response {
  return res.status(401).json({ message: 'Unauthorized' });
}

function notFoundResponse(res: Response): Response {
  return res.status(404).json({ code: 'USER_NOT_FOUND', message: 'User not found' });
}

function validationResponse(
  res: Response,
  error: { code: string; message: string; field?: string },
) {
  return res.status(400).json({
    code: error.code,
    message: error.message,
    ...(error.field ? { field: error.field } : {}),
  });
}

function styleList(custom: PersonalizationCustomStyle[]) {
  return {
    builtIn: [...PERSONALIZATION_BUILTIN_STYLES],
    custom,
  };
}

function validatePreviewStyles(
  value: unknown,
  limits: PersonalizationLimits,
): PersonalizationValidationResult<PersonalizationCustomStyle[]> {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_CUSTOM_STYLES',
        message: 'customStyles must be an array',
        field: 'customStyles',
      },
    };
  }
  if (value.length > limits.maxCustomStyles) {
    return {
      ok: false,
      error: {
        code: 'TOO_MANY_CUSTOM_STYLES',
        message: `At most ${limits.maxCustomStyles} custom styles are allowed`,
        field: 'customStyles',
      },
    };
  }
  const styles: PersonalizationCustomStyle[] = [];
  const ids = new Set<string>();
  const now = new Date().toISOString();
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index];
    if (!isPlainRecord(item)) {
      return {
        ok: false,
        error: {
          code: 'INVALID_CUSTOM_STYLES',
          message: 'Each custom style must be an object',
          field: 'customStyles',
        },
      };
    }
    const { id: rawId, ...styleFields } = item;
    const parsed = validateStyleInput(styleFields);
    if (!parsed.ok) {
      return parsed;
    }
    const providedId = typeof rawId === 'string' ? rawId.trim() : '';
    const id =
      providedId && STYLE_ID_PATTERN.test(providedId) && !ids.has(providedId)
        ? providedId
        : `preview_${index}`;
    ids.add(id);
    styles.push(
      createCustomStyleRecord(
        {
          name: parsed.value.name as string,
          instructions: parsed.value.instructions as string,
          ...(parsed.value.description ? { description: parsed.value.description } : {}),
        },
        id,
        now,
      ),
    );
  }
  return { ok: true, value: styles };
}

export function createPersonalizationHandlers(
  deps: PersonalizationHandlerDeps,
): PersonalizationHandlers {
  async function getProfile(req: PersonalizationRequest, res: Response): Promise<Response> {
    if (isDisabled(req)) {
      return disabledResponse(res);
    }
    const userId = getUserId(req);
    if (!userId) {
      return unauthorizedResponse(res);
    }
    try {
      const raw = await deps.getUserPersonalizationProfile(userId);
      if (raw === null) {
        return notFoundResponse(res);
      }
      const normalized = normalizePersonalization(raw);
      return res.status(200).json({
        profile: normalized.profile,
        styles: styleList(normalized.customStyles),
      });
    } catch (error) {
      logger.error('[Personalization] Error loading profile:', error);
      return res.status(500).json({ message: 'Failed to load personalization profile' });
    }
  }

  async function updateProfile(req: PersonalizationRequest, res: Response): Promise<Response> {
    if (isDisabled(req)) {
      return disabledResponse(res);
    }
    const userId = getUserId(req);
    if (!userId) {
      return unauthorizedResponse(res);
    }
    try {
      const raw = await deps.getUserPersonalizationProfile(userId);
      if (raw === null) {
        return notFoundResponse(res);
      }
      const normalized = normalizePersonalization(raw);
      const parsed = validateProfileUpdate(req.body ?? {}, {
        customStyles: normalized.customStyles,
        limits: getLimits(req),
        currentProfile: normalized.profile,
      });
      if (!parsed.ok) {
        return validationResponse(res, parsed.error);
      }
      if (Object.keys(parsed.value).length === 0) {
        return res.status(200).json({
          profile: normalized.profile,
          styles: styleList(normalized.customStyles),
        });
      }
      const updated = await deps.updateUserPersonalizationProfile(userId, parsed.value);
      if (updated === null) {
        return notFoundResponse(res);
      }
      const next = normalizePersonalization(updated);
      return res.status(200).json({
        profile: next.profile,
        styles: styleList(next.customStyles),
      });
    } catch (error) {
      logger.error('[Personalization] Error updating profile:', error);
      return res.status(500).json({ message: 'Failed to update personalization profile' });
    }
  }

  async function resetProfile(req: PersonalizationRequest, res: Response): Promise<Response> {
    if (isDisabled(req)) {
      return disabledResponse(res);
    }
    const userId = getUserId(req);
    if (!userId) {
      return unauthorizedResponse(res);
    }
    try {
      const raw = await deps.getUserPersonalizationProfile(userId);
      if (raw === null) {
        return notFoundResponse(res);
      }
      const updated = await deps.updateUserPersonalizationProfile(userId, {
        customInstructions: '',
        responseStyle: 'default',
        customStyleId: null,
        applyToNewChats: true,
        savedInfo: [],
        pronunciation: [],
      });
      if (updated === null) {
        return notFoundResponse(res);
      }
      const next = normalizePersonalization(updated);
      return res.status(200).json({
        profile: next.profile,
        styles: styleList(next.customStyles),
      });
    } catch (error) {
      logger.error('[Personalization] Error resetting profile:', error);
      return res.status(500).json({ message: 'Failed to reset personalization profile' });
    }
  }

  async function listStyles(req: PersonalizationRequest, res: Response): Promise<Response> {
    if (isDisabled(req)) {
      return disabledResponse(res);
    }
    const userId = getUserId(req);
    if (!userId) {
      return unauthorizedResponse(res);
    }
    try {
      const raw = await deps.getUserPersonalizationProfile(userId);
      if (raw === null) {
        return notFoundResponse(res);
      }
      const normalized = normalizePersonalization(raw);
      return res.status(200).json({ styles: styleList(normalized.customStyles) });
    } catch (error) {
      logger.error('[Personalization] Error listing styles:', error);
      return res.status(500).json({ message: 'Failed to load response styles' });
    }
  }

  async function createStyle(req: PersonalizationRequest, res: Response): Promise<Response> {
    if (isDisabled(req)) {
      return disabledResponse(res);
    }
    const userId = getUserId(req);
    if (!userId) {
      return unauthorizedResponse(res);
    }
    try {
      const limits = getLimits(req);
      const raw = await deps.getUserPersonalizationProfile(userId);
      if (raw === null) {
        return notFoundResponse(res);
      }
      const normalized = normalizePersonalization(raw);
      if (normalized.customStyles.length >= limits.maxCustomStyles) {
        return res.status(400).json({
          code: 'MAX_CUSTOM_STYLES',
          message: `At most ${limits.maxCustomStyles} custom styles are allowed`,
        });
      }
      const parsed = validateStyleInput(req.body ?? {});
      if (!parsed.ok) {
        return validationResponse(res, parsed.error);
      }
      const name = parsed.value.name as string;
      const instructions = parsed.value.instructions as string;
      if (findStyleNameConflict(normalized.customStyles, name)) {
        return res.status(409).json({
          code: 'STYLE_NAME_EXISTS',
          message: 'A custom style with that name already exists',
          field: 'name',
        });
      }
      const now = new Date().toISOString();
      const style = createCustomStyleRecord(
        {
          name,
          instructions,
          ...(parsed.value.description ? { description: parsed.value.description } : {}),
        },
        `style_${randomUUID()}`,
        now,
      );
      const customStyles = [...normalized.customStyles, style];
      const updated = await deps.updateUserPersonalizationProfile(userId, { customStyles });
      if (updated === null) {
        return notFoundResponse(res);
      }
      const next = normalizePersonalization(updated);
      const saved = next.customStyles.find((entry) => entry.id === style.id) ?? style;
      return res.status(201).json({ style: saved, styles: styleList(next.customStyles) });
    } catch (error) {
      logger.error('[Personalization] Error creating style:', error);
      return res.status(500).json({ message: 'Failed to create response style' });
    }
  }

  async function updateStyle(req: PersonalizationRequest, res: Response): Promise<Response> {
    if (isDisabled(req)) {
      return disabledResponse(res);
    }
    const userId = getUserId(req);
    if (!userId) {
      return unauthorizedResponse(res);
    }
    const { styleId } = req.params as { styleId?: string };
    if (typeof styleId !== 'string' || !STYLE_ID_PATTERN.test(styleId)) {
      return res.status(400).json({ code: 'INVALID_STYLE_ID', message: 'Invalid style id' });
    }
    if (isBuiltInStyleId(styleId)) {
      return res.status(400).json({
        code: 'BUILT_IN_STYLE_READONLY',
        message: 'Built-in styles cannot be modified',
      });
    }
    try {
      const raw = await deps.getUserPersonalizationProfile(userId);
      if (raw === null) {
        return notFoundResponse(res);
      }
      const normalized = normalizePersonalization(raw);
      const existing = normalized.customStyles.find((style) => style.id === styleId);
      if (!existing) {
        return res.status(404).json({ code: 'STYLE_NOT_FOUND', message: 'Style not found' });
      }
      const parsed = validateStyleInput(req.body ?? {}, { partial: true });
      if (!parsed.ok) {
        return validationResponse(res, parsed.error);
      }
      if (
        parsed.value.name !== undefined &&
        findStyleNameConflict(normalized.customStyles, parsed.value.name, styleId)
      ) {
        return res.status(409).json({
          code: 'STYLE_NAME_EXISTS',
          message: 'A custom style with that name already exists',
          field: 'name',
        });
      }
      const now = new Date().toISOString();
      const updatedStyle: PersonalizationCustomStyle = {
        ...existing,
        ...(parsed.value.name !== undefined ? { name: parsed.value.name } : {}),
        ...(parsed.value.instructions !== undefined
          ? { instructions: parsed.value.instructions }
          : {}),
        updatedAt: now,
      };
      if (parsed.value.description !== undefined) {
        if (parsed.value.description) {
          updatedStyle.description = parsed.value.description;
        } else {
          delete updatedStyle.description;
        }
      }
      const customStyles = normalized.customStyles.map((style) =>
        style.id === styleId ? updatedStyle : style,
      );
      const updated = await deps.updateUserPersonalizationProfile(userId, { customStyles });
      if (updated === null) {
        return notFoundResponse(res);
      }
      const next = normalizePersonalization(updated);
      const saved = next.customStyles.find((entry) => entry.id === styleId) ?? updatedStyle;
      return res.status(200).json({ style: saved, styles: styleList(next.customStyles) });
    } catch (error) {
      logger.error('[Personalization] Error updating style:', error);
      return res.status(500).json({ message: 'Failed to update response style' });
    }
  }

  async function deleteStyle(req: PersonalizationRequest, res: Response): Promise<Response> {
    if (isDisabled(req)) {
      return disabledResponse(res);
    }
    const userId = getUserId(req);
    if (!userId) {
      return unauthorizedResponse(res);
    }
    const { styleId } = req.params as { styleId?: string };
    if (typeof styleId !== 'string' || !STYLE_ID_PATTERN.test(styleId)) {
      return res.status(400).json({ code: 'INVALID_STYLE_ID', message: 'Invalid style id' });
    }
    if (isBuiltInStyleId(styleId)) {
      return res.status(400).json({
        code: 'BUILT_IN_STYLE_READONLY',
        message: 'Built-in styles cannot be deleted',
      });
    }
    try {
      const raw = await deps.getUserPersonalizationProfile(userId);
      if (raw === null) {
        return notFoundResponse(res);
      }
      const normalized = normalizePersonalization(raw);
      if (!normalized.customStyles.some((style) => style.id === styleId)) {
        return res.status(404).json({ code: 'STYLE_NOT_FOUND', message: 'Style not found' });
      }
      const customStyles = normalized.customStyles.filter((style) => style.id !== styleId);
      const clearingActive =
        normalized.profile.responseStyle === 'custom' &&
        normalized.profile.customStyleId === styleId;
      const updated = await deps.updateUserPersonalizationProfile(userId, {
        customStyles,
        ...(clearingActive ? { responseStyle: 'default', customStyleId: null } : {}),
      });
      if (updated === null) {
        return notFoundResponse(res);
      }
      const next = normalizePersonalization(updated);
      return res.status(200).json({
        ok: true,
        deletedStyleId: styleId,
        profile: next.profile,
        styles: styleList(next.customStyles),
      });
    } catch (error) {
      logger.error('[Personalization] Error deleting style:', error);
      return res.status(500).json({ message: 'Failed to delete response style' });
    }
  }

  async function previewPrompt(req: PersonalizationRequest, res: Response): Promise<Response> {
    if (isDisabled(req)) {
      return disabledResponse(res);
    }
    const userId = getUserId(req);
    if (!userId) {
      return unauthorizedResponse(res);
    }
    try {
      const limits = getLimits(req);
      const raw = await deps.getUserPersonalizationProfile(userId);
      if (raw === null) {
        return notFoundResponse(res);
      }
      const normalized = normalizePersonalization(raw);
      const body: unknown = req.body ?? {};
      if (!isPlainRecord(body)) {
        return res
          .status(400)
          .json({ code: 'INVALID_BODY', message: 'Request body must be an object' });
      }
      const { customStyles: rawCustomStyles, ...profileFields } = body;
      let previewStyles = normalized.customStyles;
      if (rawCustomStyles !== undefined) {
        const parsedStyles = validatePreviewStyles(rawCustomStyles, limits);
        if (!parsedStyles.ok) {
          return validationResponse(res, parsedStyles.error);
        }
        previewStyles = parsedStyles.value;
      }
      const parsed = validateProfileUpdate(profileFields, {
        customStyles: previewStyles,
        limits,
        currentProfile: normalized.profile,
      });
      if (!parsed.ok) {
        return validationResponse(res, parsed.error);
      }
      const synthetic: PersonalizationStorageProfile = {
        ...normalized.profile,
        ...parsed.value,
        customStyles: previewStyles,
      };
      const prompt = buildUserPersonalizationInstructions({ personalization: synthetic });
      return res.status(200).json({ prompt });
    } catch (error) {
      logger.error('[Personalization] Error previewing prompt:', error);
      return res.status(500).json({ message: 'Failed to preview personalization prompt' });
    }
  }

  return {
    getProfile,
    updateProfile,
    resetProfile,
    listStyles,
    createStyle,
    updateStyle,
    deleteStyle,
    previewPrompt,
  };
}
