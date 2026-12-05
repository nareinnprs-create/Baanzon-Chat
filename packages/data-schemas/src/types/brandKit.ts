import type { BrandKit } from 'librechat-data-provider';
import type { Types } from 'mongoose';

/** A user's stored kit. Absent means the account renders with the shipped kit. */
export interface IBrandKit extends BrandKit {
  user: Types.ObjectId;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

/** What the data layer hands back: plain fields, no Mongoose document. */
export type BrandKitLean = BrandKit;
