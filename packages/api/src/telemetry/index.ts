export { getTelemetryConfig } from './config';
export { initializeTelemetry, shutdownTelemetry } from './sdk';
export { telemetryErrorMiddleware, telemetryMiddleware } from './middleware';
export { createSseStreamTelemetry } from './stream';
export type { SseStreamTelemetry } from './stream';
export type { TelemetryConfig, TelemetryStatus } from './config';
export type { TelemetryController } from './sdk';

/* Product telemetry (prompt/response capture) - distinct from the OpenTelemetry
 * wiring above, which is infrastructure tracing. */
export * from './crypto';
export * from './buffer';
export * from './writer';
export * from './reader';
export * from './retention';
