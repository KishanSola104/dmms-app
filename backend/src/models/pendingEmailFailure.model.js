const mongoose = require('mongoose');

const pendingEmailFailureSchema = new mongoose.Schema({
  schoolRef: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SchoolInfo',
    required: true
  },
  schoolId: {
    type: String,
    required: true,
    trim: true,
    uppercase: true
  },
  recipientEmail: {
    type: String,
    required: true,
    trim: true,
    lowercase: true
  },
  recipientName: {
    type: String,
    trim: true,
    default: ''
  },
  recipientUserId: {
    type: String,
    trim: true,
    default: null
  },
  subject: {
    type: String,
    required: true,
    trim: true
  },
  // Optional htmlBody for normal info emails; never used to store plaintext passwords
  htmlBody: {
    type: String,
    default: ''
  },
  // For sensitive notices (e.g., school password change), encrypted payload cleared on success/TTL
  emailType: {
    type: String,
    enum: ['INFO_NOTICE', 'SCHOOL_PASSWORD_CHANGED'],
    default: 'INFO_NOTICE'
  },
  encryptedSecretPayload: {
    type: String,
    default: null
  },
  failureCode: {
    type: String,
    default: 'EMAIL_SEND_FAILED'
  },
  failureMessage: {
    type: String,
    default: 'The email could not be sent.'
  },
  eventType: {
    type: String,
    trim: true,
    default: 'GENERAL'
  },
  status: {
    type: String,
    enum: ['FAILED', 'SENT'],
    default: 'FAILED'
  },
  retryCount: {
    type: Number,
    default: 0
  },
  createdByUserId: {
    type: String,
    trim: true,
    default: null
  },
  sentAt: {
    type: Date,
    default: null
  },
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  }
}, {
  timestamps: true,
  collection: 'pending_email_failures'
});

pendingEmailFailureSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
pendingEmailFailureSchema.index({ schoolId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('PendingEmailFailure', pendingEmailFailureSchema);
