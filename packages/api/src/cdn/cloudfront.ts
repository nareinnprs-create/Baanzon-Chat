import { logger } from '@librechat/data-schemas';
import type { CloudFrontConfig } from 'librechat-data-provider';
import { initializeS3 } from './s3';

export interface CloudFrontFullConfig extends NonNullable<CloudFrontConfig> {
  privateKey: string | null;
  keyPairId: string | null;
}

/**
 * CloudFront signed URLs are bearer credentials: config may request a shorter
 * expiry (default 1 hour) but runtime clamps anything longer to 24h, and
 * callers must re-request a fresh signed URL after expiry rather than storing
 * the signed URL as permanent state.
 */

let cloudFrontConfig: CloudFrontFullConfig | null = null;

export function initializeCloudFront(config: CloudFrontConfig): boolean {
  if (cloudFrontConfig) {
    logger.debug('[initializeCloudFront] Already initialized; skipping re-initialization.');
    return true;
  }

  if (!config?.domain) {
    logger.error('[initializeCloudFront] CloudFront domain is required in config.');
    return false;
  }

  const s3 = initializeS3();
  if (!s3) {
    logger.error('[initializeCloudFront] S3 must be initialized for CloudFront to work.');
    return false;
  }

  const keyPairId = process.env.CLOUDFRONT_KEY_PAIR_ID ?? null;
  const privateKey = process.env.CLOUDFRONT_PRIVATE_KEY ?? null;

  // Env-gated URL mode: CLOUDFRONT_IMAGE_SIGNING=url (or cookies) activates
  // signing when the YAML config leaves imageSigning unset.
  const envSigning = process.env.CLOUDFRONT_IMAGE_SIGNING;
  const imageSigning: NonNullable<CloudFrontConfig>['imageSigning'] =
    config?.imageSigning ??
    (envSigning === 'url' || envSigning === 'cookies' ? envSigning : 'none');
  const requireSignedAccess = config.requireSignedAccess === true;

  if (requireSignedAccess) {
    logger.info('[initializeCloudFront] Strict signed CloudFront access enabled at startup.');

    if (imageSigning !== 'cookies' && imageSigning !== 'url') {
      logger.error(
        `[initializeCloudFront] Strict startup failure: cloudfront.requireSignedAccess=true requires cloudfront.imageSigning="cookies" or "url" (got "${imageSigning}").`,
      );
      return false;
    }

    if (!keyPairId || !privateKey) {
      logger.error(
        '[initializeCloudFront] Strict startup failure: cloudfront.requireSignedAccess=true but CLOUDFRONT_KEY_PAIR_ID and/or CLOUDFRONT_PRIVATE_KEY are missing.',
      );
      return false;
    }
  }

  if ((imageSigning === 'cookies' || imageSigning === 'url') && (!keyPairId || !privateKey)) {
    logger.error(
      `[initializeCloudFront] imageSigning="${imageSigning}" requires CLOUDFRONT_KEY_PAIR_ID and CLOUDFRONT_PRIVATE_KEY env vars.`,
    );
    return false;
  }

  cloudFrontConfig = { ...config, imageSigning, privateKey, keyPairId };

  if (imageSigning === 'cookies' && !requireSignedAccess) {
    logger.info(
      '[initializeCloudFront] CloudFront cookie signing enabled. Cookies will be set during auth.',
    );
  } else if (imageSigning === 'url' && !requireSignedAccess) {
    logger.info(
      '[initializeCloudFront] CloudFront signed-URL image mode enabled. Image URLs will be signed with CLOUDFRONT_KEY_PAIR_ID.',
    );
  }

  if (!keyPairId || !privateKey) {
    logger.info(
      '[initializeCloudFront] CloudFront initialized without signing keys (public OAC only).',
    );
  }

  if (config.invalidateOnDelete) {
    logger.info('[initializeCloudFront] Cache invalidation on delete enabled.');
  }

  return true;
}

export function getCloudFrontConfig(): Readonly<CloudFrontFullConfig> | null {
  return cloudFrontConfig;
}

/**
 * True when signed-URL image mode is active and signing keys are available.
 * Storage strategies pass `sign: true` to CloudFront URL builders when set.
 */
export function isCloudFrontUrlSigningEnabled(): boolean {
  return (
    cloudFrontConfig?.imageSigning === 'url' &&
    Boolean(cloudFrontConfig.privateKey) &&
    Boolean(cloudFrontConfig.keyPairId)
  );
}
