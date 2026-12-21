import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IAudioOverviewDocument } from '~/types/audioOverview';
import { createAudioOverviewMethods, AUDIO_OVERVIEW_LIST_MAX_LIMIT } from './audioOverview';
import { createAudioOverviewModel } from '~/models/audioOverview';

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));

let mongoServer: MongoMemoryServer;
let AudioOverview: mongoose.Model<IAudioOverviewDocument>;
let methods: ReturnType<typeof createAudioOverviewMethods>;

const user = new mongoose.Types.ObjectId().toString();
const otherUser = new mongoose.Types.ObjectId().toString();

const baseInput = {
  user,
  title: 'Launch recap',
  description: 'A short overview',
  sourceType: 'paste' as const,
  sourceId: null,
  sourceTitle: 'Launch notes',
  sourceText: 'We launched today.',
  style: 'conversational' as const,
  length: 'short' as const,
  language: 'en',
  segments: [
    { speaker: 'host' as const, text: 'Welcome.', startMs: 0, endMs: 1000, citations: ['s1'] },
    { speaker: 'guest' as const, text: 'Thanks.', startMs: 1000, endMs: 2000 },
  ],
  sources: [{ id: 's1', title: 'Launch notes', snippet: 'We launched today.' }],
  transcript: 'Host: Welcome.\nGuest: Thanks.',
  audio: Buffer.from('fake-audio-bytes'),
  audioMime: 'audio/wav',
  audioSize: 16,
  audioDurationMs: 2000,
  audioEngine: 'silent',
  scriptEngine: 'template' as const,
};

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  AudioOverview = createAudioOverviewModel(mongoose);
  methods = createAudioOverviewMethods(mongoose);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await AudioOverview.deleteMany({});
});

describe('audioOverview persistence', () => {
  it('creates and reads metadata without exposing the audio buffer', async () => {
    const created = await methods.createAudioOverview(baseInput);
    const id = created._id.toString();

    expect(created.title).toBe('Launch recap');
    expect(created.segments).toHaveLength(2);
    expect('audio' in created).toBe(false);

    const fetched = await methods.getAudioOverview(user, id);
    expect(fetched?.title).toBe('Launch recap');
    expect(fetched != null && 'audio' in fetched).toBe(false);
    expect(fetched?.sourceText).toBe('We launched today.');

    const listed = await methods.listAudioOverviews(user);
    expect(listed).toHaveLength(1);
    expect('audio' in listed[0]).toBe(false);
    expect(listed[0].sourceText).toBeUndefined();

    const audio = await methods.getAudioOverviewAudio(user, id);
    expect(audio?.mime).toBe('audio/wav');
    expect(audio?.title).toBe('Launch recap');
    expect(audio?.buffer.toString()).toBe('fake-audio-bytes');
  });

  it('scopes reads, updates and deletes to the owner', async () => {
    const created = await methods.createAudioOverview(baseInput);
    const id = created._id.toString();

    expect(await methods.getAudioOverview(otherUser, id)).toBeNull();
    expect(await methods.getAudioOverviewAudio(otherUser, id)).toBeNull();
    expect(await methods.listAudioOverviews(otherUser)).toEqual([]);
    expect(await methods.updateAudioOverview(otherUser, id, { title: 'Hacked' })).toBeNull();
    expect(await methods.deleteAudioOverview(otherUser, id)).toBe(false);

    expect(await methods.getAudioOverview(user, 'not-an-id')).toBeNull();
    expect(await methods.getAudioOverviewAudio(user, 'not-an-id')).toBeNull();
    expect(await methods.deleteAudioOverview(user, 'not-an-id')).toBe(false);
  });

  it('updates metadata and replaces the audio on regenerate', async () => {
    const created = await methods.createAudioOverview(baseInput);
    const id = created._id.toString();
    const newAudio = Buffer.from('new-audio-bytes');

    const updated = await methods.updateAudioOverview(user, id, {
      title: 'Regenerated',
      style: 'news',
      length: 'long',
      audio: newAudio,
      audioSize: newAudio.length,
      audioMime: 'audio/mpeg',
      audioDurationMs: 5000,
      audioEngine: 'aura-1:host+aura-1:guest',
      segments: [{ speaker: 'host', text: 'New script.', startMs: 0, endMs: 5000 }],
      transcript: 'Host: New script.',
    });

    expect(updated).toMatchObject({
      title: 'Regenerated',
      style: 'news',
      length: 'long',
      audioSize: newAudio.length,
      audioMime: 'audio/mpeg',
      audioDurationMs: 5000,
    });
    expect(updated != null && 'audio' in updated).toBe(false);

    const audio = await methods.getAudioOverviewAudio(user, id);
    expect(audio?.buffer.toString()).toBe('new-audio-bytes');
    expect(audio?.mime).toBe('audio/mpeg');
  });

  it('validates input and deletes the record', async () => {
    await expect(methods.createAudioOverview({ ...baseInput, title: '   ' })).rejects.toThrow(
      /title is required/i,
    );
    await expect(methods.createAudioOverview({ ...baseInput, user: 'bad' })).rejects.toThrow(
      /user is required/i,
    );

    const created = await methods.createAudioOverview(baseInput);
    const id = created._id.toString();
    expect(await methods.deleteAudioOverview(user, id)).toBe(true);
    expect(await methods.getAudioOverview(user, id)).toBeNull();
    expect(await methods.getAudioOverviewAudio(user, id)).toBeNull();
  });

  it('caps list page size', async () => {
    await methods.createAudioOverview(baseInput);
    const listed = await methods.listAudioOverviews(user, {
      limit: AUDIO_OVERVIEW_LIST_MAX_LIMIT + 50,
    });
    expect(listed).toHaveLength(1);
  });
});
