const mongoose = require('mongoose');

const emailVerificationSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true
  },
  purpose: {
    type: String,
    required: true,
    enum: [
      'SCHOOL_REG_SCHOOL',
      'SCHOOL_REG_CONTACT',
      'SCHOOL_REG_ADMIN',
      'CREATE_USER',
      'CHANGE_USER_EMAIL'
    ]
  },
  // Links school registration email verifications belonging to the same draft session
  sessionKey: {
    type: String,
    trim: true,
    default: null
  },
  schoolId: {
    type: String,
    trim: true,
    uppercase: true,
    default: null
  },
  requestedByUserId: {
    type: String,
    trim: true,
    uppercase: true,
    default: null
  },
  targetUserId: {
    type: String,
    trim: true,
    uppercase: true,
    default: null
  },
  codeHash: {
    type: String,
    required: true
  },
  attempts: {
    type: Number,
    default: 0
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  verifiedAt: {
    type: Date,
    default: null
  },
  verifiedTokenHash: {
    type: String,
    default: null
  },
  consumedAt: {
    type: Date,
    default: null
  },
  lastSentAt: {
    type: Date,
    default: Date.now
  },
  // MongoDB TTL automatically deletes unverified/temporary records after expiry
  expiresAt: {
    type: Date,
    required: true,
    default: () => new Date(Date.now() + 10 * 60 * 1000)
  }
}, {
  timestamps: true,
  collection: 'email_verification_info'
});

emailVerificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
emailVerificationSchema.index({ email: 1, purpose: 1, sessionKey: 1, schoolId: 1 });

module.exports = mongoose.model('EmailVerification', emailVerificationSchema);
