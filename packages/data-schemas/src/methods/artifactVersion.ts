import type { Model } from 'mongoose';
import type {
  IArtifactVersion,
  IArtifactVersionDocument,
  CreateArtifactVersionInput,
  ListArtifactVersionsOptions,
} from '~/types/artifactVersion';
import type { IArtifact } from '~/types/artifact';
import { isValidObjectIdString } from '~/utils/objectId';

/** Hard cap on how many revisions one listing returns. */
export const ARTIFACT_VERSION_LIST_MAX_LIMIT = 100;
/** Cross-instance retries when the unique (artifactId, version) index races. */
export const ARTIFACT_VERSION_MAX_ATTEMPTS = 8;

function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  return code === 11000 || code === 11001;
}

function versionConflict(currentVersion: number): Error {
  return Object.assign(new Error('Artifact has a newer revision'), {
    code: 'VERSION_CONFLICT',
    currentVersion,
  });
}

function normalizeLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return ARTIFACT_VERSION_LIST_MAX_LIMIT;
  }
  return Math.min(Math.floor(limit), ARTIFACT_VERSION_LIST_MAX_LIMIT);
}

export interface ArtifactVersionMethods {
  /** Appends the next revision and advances the artifact's `currentVersion`. */
  createArtifactVersion(input: CreateArtifactVersionInput): Promise<IArtifactVersion>;
  getArtifactVersion(artifactId: string, version: number): Promise<IArtifactVersion | null>;
  getLatestArtifactVersion(artifactId: string): Promise<IArtifactVersion | null>;
  /** Newest revision first. */
  listArtifactVersions(
    artifactId: string,
    options?: ListArtifactVersionsOptions,
  ): Promise<IArtifactVersion[]>;
  /** Removes every revision of an artifact; returns how many were dropped. */
  deleteArtifactVersionsForArtifact(artifactId: string): Promise<number>;
  /** Removes one revision and recalculates the artifact's `currentVersion`. */
  deleteArtifactVersion(artifactId: string, version: number): Promise<boolean>;
}

export function createArtifactVersionMethods(
  mongoose: typeof import('mongoose'),
): ArtifactVersionMethods {
  const ArtifactVersion = (): Model<IArtifactVersionDocument> =>
    mongoose.models.ArtifactVersion as Model<IArtifactVersionDocument>;

  async function createArtifactVersion(
    input: CreateArtifactVersionInput,
  ): Promise<IArtifactVersion> {
    if (!isValidObjectIdString(input.artifactId)) {
      throw new Error('A valid artifactId is required');
    }
    if (!isValidObjectIdString(input.createdBy)) {
      throw new Error('A valid createdBy is required');
    }
    const Artifact = mongoose.models.Artifact as Model<IArtifact> | undefined;

    /**
     * Optimistic path: claim `currentVersion + 1` with a compare-and-set on the
     * artifact row so only one writer can hold a given revision across instances.
     */
    if (input.expectedVersion !== undefined) {
      if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 0) {
        throw new Error('expectedVersion must be a non-negative integer');
      }
      if (!Artifact) {
        throw Object.assign(new Error('Artifact not found'), { code: 'ARTIFACT_NOT_FOUND' });
      }
      const claimed = await Artifact.findOneAndUpdate(
        { _id: input.artifactId, currentVersion: input.expectedVersion },
        { $inc: { currentVersion: 1 } },
        { new: true },
      ).lean<Pick<IArtifact, 'currentVersion'>>();
      if (!claimed) {
        const current = await Artifact.findById(input.artifactId)
          .select('currentVersion')
          .lean<Pick<IArtifact, 'currentVersion'>>();
        if (!current) {
          throw Object.assign(new Error('Artifact not found'), { code: 'ARTIFACT_NOT_FOUND' });
        }
        throw versionConflict(current.currentVersion ?? 0);
      }
      const version = claimed.currentVersion;
      try {
        const created = await ArtifactVersion().create({
          artifactId: input.artifactId,
          version,
          content: input.content,
          language: input.language,
          createdBy: input.createdBy,
        });
        return created.toObject() as IArtifactVersion;
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          // Another writer already owns this revision; currentVersion stays in sync.
          throw versionConflict(input.expectedVersion);
        }
        const existing = await ArtifactVersion()
          .exists({ artifactId: input.artifactId, version })
          .catch(() => null);
        if (!existing) {
          await Artifact.updateOne(
            { _id: input.artifactId, currentVersion: version },
            { $inc: { currentVersion: -1 } },
          ).catch(() => undefined);
        }
        throw error;
      }
    }

    /**
     * Append path without a client revision: the unique (artifactId, version)
     * index decides races; a duplicate-key retry moves to the next free number.
     */
    for (let attempt = 0; attempt < ARTIFACT_VERSION_MAX_ATTEMPTS; attempt += 1) {
      const latest = await ArtifactVersion()
        .findOne({ artifactId: input.artifactId })
        .sort({ version: -1 })
        .select('version')
        .lean<Pick<IArtifactVersion, 'version'>>();
      const version = (latest?.version ?? 0) + 1;
      try {
        const created = await ArtifactVersion().create({
          artifactId: input.artifactId,
          version,
          content: input.content,
          language: input.language,
          createdBy: input.createdBy,
        });
        if (Artifact) {
          await Artifact.updateOne(
            { _id: input.artifactId },
            { $max: { currentVersion: version } },
          );
        }
        return created.toObject() as IArtifactVersion;
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          if (attempt === ARTIFACT_VERSION_MAX_ATTEMPTS - 1) {
            throw versionConflict(version - 1);
          }
          continue;
        }
        throw error;
      }
    }
    throw versionConflict(0);
  }

  async function getArtifactVersion(
    artifactId: string,
    version: number,
  ): Promise<IArtifactVersion | null> {
    if (!isValidObjectIdString(artifactId) || !Number.isInteger(version)) {
      return null;
    }
    return await ArtifactVersion().findOne({ artifactId, version }).lean<IArtifactVersion>();
  }

  async function getLatestArtifactVersion(artifactId: string): Promise<IArtifactVersion | null> {
    if (!isValidObjectIdString(artifactId)) {
      return null;
    }
    return await ArtifactVersion()
      .findOne({ artifactId })
      .sort({ version: -1 })
      .lean<IArtifactVersion>();
  }

  async function listArtifactVersions(
    artifactId: string,
    options?: ListArtifactVersionsOptions,
  ): Promise<IArtifactVersion[]> {
    if (!isValidObjectIdString(artifactId)) {
      return [];
    }
    return await ArtifactVersion()
      .find({ artifactId })
      .sort({ version: -1, _id: -1 })
      .limit(normalizeLimit(options?.limit))
      .lean<IArtifactVersion[]>();
  }

  async function deleteArtifactVersionsForArtifact(artifactId: string): Promise<number> {
    if (!isValidObjectIdString(artifactId)) {
      return 0;
    }
    const result = await ArtifactVersion().deleteMany({ artifactId });
    return result.deletedCount ?? 0;
  }

  async function deleteArtifactVersion(artifactId: string, version: number): Promise<boolean> {
    if (!isValidObjectIdString(artifactId) || !Number.isInteger(version) || version < 1) {
      return false;
    }
    const deleted = await ArtifactVersion().findOneAndDelete({ artifactId, version });
    if (!deleted) {
      return false;
    }
    if (mongoose.models.Artifact) {
      const latest = await ArtifactVersion()
        .findOne({ artifactId })
        .sort({ version: -1 })
        .select('version')
        .lean<Pick<IArtifactVersion, 'version'>>();
      // Only rewind when this revision was the current tip; a concurrent append
      // that already advanced the counter must not be overwritten.
      await mongoose.models.Artifact.updateOne(
        { _id: artifactId, currentVersion: version },
        { $set: { currentVersion: latest?.version ?? 0 } },
      );
    }
    return true;
  }

  return {
    createArtifactVersion,
    getArtifactVersion,
    getLatestArtifactVersion,
    listArtifactVersions,
    deleteArtifactVersionsForArtifact,
    deleteArtifactVersion,
  };
}
