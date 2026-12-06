import type { BrandKit } from 'librechat-data-provider';
import type * as t from '~/types';

export function createBrandKitMethods(mongoose: typeof import('mongoose')): {
  getBrandKit: (userId: string) => Promise<t.BrandKitLean | null>;
  setBrandKit: (params: { userId: string; kit: BrandKit }) => Promise<t.BrandKitLean>;
  resetBrandKit: (userId: string) => Promise<void>;
} {
  async function getBrandKit(userId: string): Promise<t.BrandKitLean | null> {
    const BrandKit = mongoose.models.BrandKit;
    const doc = await BrandKit.findOne({ user: userId })
      .select('logoUrl font colors -_id')
      .lean<t.BrandKitLean>();
    return doc ?? null;
  }

  async function setBrandKit({
    userId,
    kit,
  }: {
    userId: string;
    kit: BrandKit;
  }): Promise<t.BrandKitLean> {
    const BrandKit = mongoose.models.BrandKit;
    const doc = await BrandKit.findOneAndUpdate(
      { user: userId },
      { $set: { logoUrl: kit.logoUrl, font: kit.font, colors: kit.colors } },
      {
        upsert: true,
        new: true,
        runValidators: true,
        projection: { logoUrl: 1, font: 1, colors: 1, _id: 0 },
      },
    ).lean<t.BrandKitLean>();
    return doc as t.BrandKitLean;
  }

  async function resetBrandKit(userId: string): Promise<void> {
    const BrandKit = mongoose.models.BrandKit;
    await BrandKit.deleteOne({ user: userId });
  }

  return { getBrandKit, setBrandKit, resetBrandKit };
}

export type BrandKitMethods = ReturnType<typeof createBrandKitMethods>;
