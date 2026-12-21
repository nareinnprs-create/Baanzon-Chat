import type { Model } from 'mongoose';
import type {
  AudioOverviewLean,
  CreateAudioOverviewInput,
  IAudioOverviewDocument,
  UpdateAudioOverviewInput,
} from '~/types/audioOverview';
import { isValidObjectIdString } from '~/utils/objectId';

export const AUDIO_OVERVIEW_LIST_DEFAULT_LIMIT = 50;
export const AUDIO_OVERVIEW_LIST_MAX_LIMIT = 100;

const UPDATABLE_FIELDS = [
  'title',
  'description',
  'sourceType',
  'sourceId',
  'sourceTitle',
  'sourceText',
  'style',
  'length',
  'language',
  'status',
  'segments',
  'sources',
  'transcript',
  'audio',
  'audioMime',
  'audioSize',
  'audioDurationMs',
  'audioEngine',
  'scriptEngine',
  'error',
] as const;

function normalizeLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return AUDIO_OVERVIEW_LIST_DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(limit), AUDIO_OVERVIEW_LIST_MAX_LIMIT);
}

export interface AudioOverviewAudio {
  buffer: Buffer;
  mime: string;
  title: string;
}

export interface AudioOverviewMethods {
  createAudioOverview(input: CreateAudioOverviewInput): Promise<AudioOverviewLean>;
  listAudioOverviews(userId: string, options?: { limit?: number }): Promise<AudioOverviewLean[]>;
  getAudioOverview(userId: string, overviewId: string): Promise<AudioOverviewLean | null>;
  getAudioOverviewAudio(userId: string, overviewId: string): Promise<AudioOverviewAudio | null>;
  updateAudioOverview(
    userId: string,
    overviewId: string,
    patch: UpdateAudioOverviewInput,
  ): Promise<AudioOverviewLean | null>;
  deleteAudioOverview(userId: string, overviewId: string): Promise<boolean>;
}

export function createAudioOverviewMethods(
  mongoose: typeof import('mongoose'),
): AudioOverviewMethods {
  const AudioOverview = (): Model<IAudioOverviewDocument> =>
    mongoose.models.AudioOverview as Model<IAudioOverviewDocument>;

  async function createAudioOverview(input: CreateAudioOverviewInput): Promise<AudioOverviewLean> {
    if (!isValidObjectIdString(input.user)) {
      throw new Error('A valid user is required');
    }
    const title = input.title?.trim();
    if (!title) {
      throw new Error('Audio overview title is required');
    }
    const created = await AudioOverview().create({
      ...input,
      title,
      status: input.status ?? 'ready',
    });
    const plain = created.toObject() as IAudioOverviewDocument;
    const { audio: _audio, ...metadata } = plain;
    return metadata as AudioOverviewLean;
  }

  async function listAudioOverviews(
    userId: string,
    options?: { limit?: number },
  ): Promise<AudioOverviewLean[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    return await AudioOverview()
      .find({ user: userId })
      .select('-audio -sourceText')
      .sort({ createdAt: -1, _id: -1 })
      .limit(normalizeLimit(options?.limit))
      .lean<AudioOverviewLean[]>();
  }

  async function getAudioOverview(
    userId: string,
    overviewId: string,
  ): Promise<AudioOverviewLean | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(overviewId)) {
      return null;
    }
    return await AudioOverview()
      .findOne({ _id: overviewId, user: userId })
      .select('-audio')
      .lean<AudioOverviewLean>();
  }

  async function getAudioOverviewAudio(
    userId: string,
    overviewId: string,
  ): Promise<AudioOverviewAudio | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(overviewId)) {
      return null;
    }
    const doc = await AudioOverview()
      .findOne({ _id: overviewId, user: userId })
      .select('+audio title audioMime');
    if (!doc?.audio) {
      return null;
    }
    const rawAudio = doc.audio as unknown as { buffer?: Buffer } | Buffer;
    let buffer: Buffer;
    if (Buffer.isBuffer(rawAudio)) {
      buffer = Buffer.from(rawAudio);
    } else if (Buffer.isBuffer(rawAudio?.buffer)) {
      buffer = Buffer.from(rawAudio.buffer);
    } else {
      buffer = Buffer.from(rawAudio as ArrayBufferLike);
    }
    if (buffer.length === 0) {
      return null;
    }
    return {
      buffer,
      mime: doc.audioMime || 'audio/wav',
      title: doc.title,
    };
  }

  async function updateAudioOverview(
    userId: string,
    overviewId: string,
    patch: UpdateAudioOverviewInput,
  ): Promise<AudioOverviewLean | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(overviewId)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    for (const field of UPDATABLE_FIELDS) {
      if (patch[field] !== undefined) {
        update[field] = patch[field];
      }
    }
    if (typeof update.title === 'string') {
      const title = update.title.trim();
      if (!title) {
        throw new Error('Audio overview title is required');
      }
      update.title = title;
    }
    if (Object.keys(update).length === 0) {
      return await getAudioOverview(userId, overviewId);
    }
    return await AudioOverview()
      .findOneAndUpdate(
        { _id: overviewId, user: userId },
        { $set: update },
        { new: true, runValidators: true },
      )
      .select('-audio')
      .lean<AudioOverviewLean>();
  }

  async function deleteAudioOverview(userId: string, overviewId: string): Promise<boolean> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(overviewId)) {
      return false;
    }
    const deleted = await AudioOverview().deleteOne({ _id: overviewId, user: userId });
    return (deleted.deletedCount ?? 0) > 0;
  }

  return {
    createAudioOverview,
    listAudioOverviews,
    getAudioOverview,
    getAudioOverviewAudio,
    updateAudioOverview,
    deleteAudioOverview,
  };
}
