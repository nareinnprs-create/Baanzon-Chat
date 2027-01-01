import type { TVoiceConfig } from '../src/config';
import { configSchema } from '../src/config';

describe('voice config schema (V-28)', () => {
  it('accepts every voice lever with defaults', () => {
    const parsed = configSchema.shape.voice.safeParse({
      sttModel: 'nova',
      ttsModel: 'aura-2',
      llmModel: 'primary',
      llmModelChain: ['primary', 'fallback'],
      maxTokens: 200,
      temperature: 0.4,
      voiceStyle: 'Be brief.',
      voices: [{ id: 'v1', label: 'Voice 1' }],
      tierMinutes: { free: 5, pro: 60 },
      sttTimeoutMs: 12000,
      llmTimeoutMs: 15000,
      ttsTimeoutMs: 16000,
      idleTimeoutMs: 30000,
      maxSessionMs: 120000,
      heartbeatMs: 2000,
      pongTimeoutMs: 20000,
      scribeTierMultiple: 2,
      providerSpendCeilingUsd: 25,
      anomalyThresholdUsd: 3,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toMatchObject({
        sttModel: 'nova',
        ttsModel: 'aura-2',
        llmModel: 'primary',
        llmModelChain: ['primary', 'fallback'],
        maxTokens: 200,
        temperature: 0.4,
        voiceStyle: 'Be brief.',
        voices: [{ id: 'v1', label: 'Voice 1' }],
        tierMinutes: { free: 5, pro: 60 },
        idleTimeoutMs: 30000,
        maxSessionMs: 120000,
        heartbeatMs: 2000,
        pongTimeoutMs: 20000,
      });
    }
  });

  it('fills defaults when the voice block is empty', () => {
    const parsed = configSchema.shape.voice.safeParse({});
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toMatchObject({
        enabled: true,
        sttModel: '@cf/deepgram/flux',
        ttsModel: '@cf/deepgram/aura-1',
        defaultMode: 'hands-free',
        maxTokens: 300,
        temperature: 0.7,
        idleTimeoutMs: 120000,
        maxSessionMs: 1800000,
        heartbeatMs: 5000,
        pongTimeoutMs: 60000,
        scribeTierMultiple: 3,
        serverBargeIn: true,
      });
    }
  });

  it('defaults serverBargeIn to true and accepts a false operator override', () => {
    const defaults = configSchema.shape.voice.safeParse({});
    expect(defaults.success).toBe(true);
    if (defaults.success) {
      expect(defaults.data.serverBargeIn).toBe(true);
    }

    const disabled = configSchema.shape.voice.safeParse({ serverBargeIn: false });
    expect(disabled.success).toBe(true);
    if (disabled.success) {
      const config: TVoiceConfig = disabled.data;
      expect(config.serverBargeIn).toBe(false);
    }

    const invalid = configSchema.shape.voice.safeParse({ serverBargeIn: 'no' });
    expect(invalid.success).toBe(false);
  });
});
