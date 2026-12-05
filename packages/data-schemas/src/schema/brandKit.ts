import { Schema } from 'mongoose';
import { BRAND_KIT_FONTS } from 'librechat-data-provider';
import type { IBrandKit } from '~/types/brandKit';

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

const BrandKitColorsSchema = new Schema(
  {
    primary: { type: String, required: true, match: HEX_COLOR },
    accent: { type: String, required: true, match: HEX_COLOR },
    surface: { type: String, required: true, match: HEX_COLOR },
  },
  { _id: false },
);

const BrandKitSchema: Schema<IBrandKit> = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    logoUrl: {
      type: String,
      default: null,
      maxlength: 2048,
    },
    font: {
      type: String,
      enum: BRAND_KIT_FONTS,
      required: true,
    },
    colors: {
      type: BrandKitColorsSchema,
      required: true,
    },
    tenantId: {
      type: String,
      index: true,
    },
  },
  { timestamps: true },
);

/** One kit per user: the unique index makes the upsert idempotent. */
BrandKitSchema.index({ user: 1 }, { unique: true });

export default BrandKitSchema;
