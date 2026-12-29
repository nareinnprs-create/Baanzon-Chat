import { Schema } from 'mongoose';
import {
  SystemRoles,
  STATEFUL_CODE_ENVIRONMENTS,
  PERSONALIZATION_LIMITS,
  PERSONALIZATION_RESPONSE_STYLE_IDS,
} from 'librechat-data-provider';
import { IUser } from '~/types';

// Session sub-schema
const SessionSchema = new Schema(
  {
    refreshToken: {
      type: String,
      default: '',
    },
  },
  { _id: false },
);

// Backup code sub-schema
const BackupCodeSchema = new Schema(
  {
    codeHash: { type: String, required: true },
    used: { type: Boolean, default: false },
    usedAt: { type: Date, default: null },
  },
  { _id: false },
);

const userSchema: Schema<IUser> = new Schema<IUser>(
  {
    name: {
      type: String,
    },
    username: {
      type: String,
      lowercase: true,
    },
    /** E.164 (`+<country code><number>`), collected at signup; OTP verification pending. */
    phone: {
      type: String,
    },
    /** Whether the phone number has passed OTP verification. */
    phoneVerified: {
      type: Boolean,
      default: false,
    },
    email: {
      type: String,
      required: [true, "can't be blank"],
      lowercase: true,
      match: [/\S+@\S+\.\S+/, 'is invalid'],
      index: true,
    },
    emailVerified: {
      type: Boolean,
      required: true,
      default: false,
    },
    /** Explicit opt-in for using conversation content to improve AI models.
     *  Never set by default; versioned so policy changes can re-consent. */
    trainingConsent: {
      accepted: { type: Boolean, default: false },
      at: Date,
      version: { type: String, default: '2026-11-18' },
    },
    /** Settings > Privacy. When true the telemetry writer skips this user
     *  entirely; the toggle is the only user-facing telemetry control. */
    telemetryOptOut: {
      type: Boolean,
      default: false,
    },
    telemetryOptOutAt: {
      type: Date,
      required: false,
    },
    /** Email an alert when a sign-in comes from a device not seen before. */
    loginAlerts: {
      type: Boolean,
      default: true,
    },
    password: {
      type: String,
      trim: true,
      minlength: 8,
      maxlength: 128,
      select: false,
    },
    /** Bumped on password reset; access tokens carry the value and stale tokens are rejected. */
    passwordVersion: {
      type: Number,
      default: undefined,
    },
    avatar: {
      type: String,
      required: false,
    },
    provider: {
      type: String,
      required: true,
      default: 'local',
    },
    role: {
      type: String,
      default: SystemRoles.USER,
    },
    /** SCIM provisioning lifecycle flag; absent means active. */
    scimActive: {
      type: Boolean,
      default: true,
    },
    googleId: {
      type: String,
    },
    facebookId: {
      type: String,
    },
    openidId: {
      type: String,
    },
    openidIssuer: {
      type: String,
    },
    samlId: {
      type: String,
    },
    ldapId: {
      type: String,
    },
    githubId: {
      type: String,
    },
    discordId: {
      type: String,
    },
    appleId: {
      type: String,
    },
    plugins: {
      type: Array,
    },
    twoFactorEnabled: {
      type: Boolean,
      default: false,
    },
    totpSecret: {
      type: String,
      select: false,
    },
    backupCodes: {
      type: [BackupCodeSchema],
      select: false,
    },
    pendingTotpSecret: {
      type: String,
      select: false,
    },
    pendingBackupCodes: {
      type: [BackupCodeSchema],
      select: false,
      default: undefined,
    },
    refreshToken: {
      type: [SessionSchema],
    },
    expiresAt: {
      type: Date,
      expires: 604800, // 7 days in seconds
    },
    termsAccepted: {
      type: Boolean,
      default: false,
    },
    termsAcceptedAt: {
      type: Date,
      default: null,
    },
    agentTriggerDeletionStartedAt: {
      type: Date,
      select: false,
    },
    subagentAdmissionFences: {
      type: [
        {
          token: { type: String, required: true },
          expiresAt: { type: Date, required: true },
        },
      ],
      _id: false,
      select: false,
      default: undefined,
    },
    personalization: {
      type: {
        memories: {
          type: Boolean,
          default: true,
        },
        statefulCodeEnvironment: {
          type: String,
          enum: STATEFUL_CODE_ENVIRONMENTS,
          default: 'user',
        },
        customInstructions: {
          type: String,
          maxlength: PERSONALIZATION_LIMITS.customInstructions,
          default: '',
        },
        responseStyle: {
          type: String,
          enum: PERSONALIZATION_RESPONSE_STYLE_IDS,
          default: 'default',
        },
        customStyleId: {
          type: String,
          maxlength: 64,
          default: null,
        },
        applyToNewChats: {
          type: Boolean,
          default: true,
        },
        savedInfo: {
          type: [
            {
              _id: false,
              key: { type: String, maxlength: PERSONALIZATION_LIMITS.savedInfoKey },
              value: { type: String, maxlength: PERSONALIZATION_LIMITS.savedInfoValue },
            },
          ],
          default: [],
        },
        pronunciation: {
          type: [
            {
              _id: false,
              term: { type: String, maxlength: PERSONALIZATION_LIMITS.pronunciationTerm },
              pronunciation: {
                type: String,
                maxlength: PERSONALIZATION_LIMITS.pronunciationText,
              },
            },
          ],
          default: [],
        },
        customStyles: {
          type: [
            {
              _id: false,
              id: { type: String, maxlength: 64, required: true },
              name: { type: String, maxlength: PERSONALIZATION_LIMITS.styleName, required: true },
              description: {
                type: String,
                maxlength: PERSONALIZATION_LIMITS.styleDescription,
              },
              instructions: {
                type: String,
                maxlength: PERSONALIZATION_LIMITS.styleInstructions,
                required: true,
              },
              createdAt: { type: Date },
              updatedAt: { type: Date },
            },
          ],
          default: [],
        },
      },
      default: {},
    },
    /**
     * Per-user notification delivery rules. Absent means "deliver everything":
     * a new user has no muted types and no quiet hours.
     */
    notificationPrefs: {
      type: {
        mutedTypes: {
          type: [String],
          default: [],
        },
        /** Local hours, 0-23; `start === end` or absent means no quiet window. */
        quietHours: {
          start: { type: Number, min: 0, max: 23 },
          end: { type: Number, min: 0, max: 23 },
        },
        /** Viewer's offset from UTC in minutes (east positive). */
        timezoneOffset: { type: Number, min: -840, max: 840 },
        /** Daily email summary of unread notifications. */
        digest: { type: String, enum: ['off', 'daily'], default: 'off' },
        digestLastSentAt: { type: Date },
        /** UI language the user last used, so the digest can be written in it. */
        locale: { type: String, maxlength: 16 },
      },
      default: {},
    },
    favorites: {
      type: [
        {
          _id: false,
          agentId: { type: String, maxlength: 256 },
          model: { type: String, maxlength: 256 },
          endpoint: { type: String, maxlength: 256 },
          spec: { type: String, maxlength: 256 },
        },
      ],
      default: [],
    },
    skillStates: {
      type: Map,
      of: Boolean,
      default: () => new Map(),
    },
    /** Field for external source identification (for consistency with TPrincipal schema) */
    idOnTheSource: {
      type: String,
      sparse: true,
    },
    tenantId: {
      type: String,
      index: true,
    },
  },
  { timestamps: true },
);

userSchema.index({ email: 1, tenantId: 1 }, { unique: true });
userSchema.index({ role: 1, tenantId: 1 });
userSchema.index({ idOnTheSource: 1, openidIssuer: 1, tenantId: 1 });

const oAuthIdFields = [
  'googleId',
  'facebookId',
  'openidId',
  'samlId',
  'ldapId',
  'githubId',
  'discordId',
  'appleId',
] as const;

for (const field of oAuthIdFields) {
  if (field === 'openidId') {
    userSchema.index(
      { openidId: 1, openidIssuer: 1, tenantId: 1 },
      { unique: true, partialFilterExpression: { openidId: { $exists: true } } },
    );
    continue;
  }

  userSchema.index(
    { [field]: 1, tenantId: 1 },
    { unique: true, partialFilterExpression: { [field]: { $exists: true } } },
  );
}

// username and phone are optional (no default) so the unique partial indexes
// only cover documents where the field exists; MongoDB partial indexes do not
// support $ne, so empty values are expressed as an absent field instead of ''.
userSchema.index(
  { username: 1, tenantId: 1 },
  { unique: true, partialFilterExpression: { username: { $exists: true } } },
);
userSchema.index(
  { phone: 1, tenantId: 1 },
  { unique: true, partialFilterExpression: { phone: { $exists: true } } },
);

export default userSchema;
