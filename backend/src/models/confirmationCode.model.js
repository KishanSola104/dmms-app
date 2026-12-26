const mongoose = require('mongoose');

const CONFIRMATION_ACTIONS = [
  'EDIT_USER',
  'DEACTIVATE_USER',
  'DELETE_USER',
  'CLASS_TEACHER_ASSIGN',
  'CLASS_TEACHER_CHANGE',
  'CLASS_TEACHER_REMOVE',
  'DEACTIVATE_CLASS',
  'SECTION_TEACHER_ASSIGN',
  'SECTION_TEACHER_CHANGE',
  'SECTION_TEACHER_REMOVE',
  'DEACTIVATE_SECTION',
  'EDIT_SUBJECT',
  'DEACTIVATE_SUBJECT',
  'DELETE_GRADE',
  'REOPEN_MARKSHEET'
];

const confirmationCodeSchema = new mongoose.Schema({
  adminUserId: {
    type: String,
    required: true,
    trim: true,
    uppercase: true
  },
  adminEmail: {
    type: String,
    required: true,
    trim: true,
    lowercase: true
  },
  schoolId: {
    type: String,
    required: true,
    trim: true,
    uppercase: true
  },
  action: {
    type: String,
    required: true,
    enum: CONFIRMATION_ACTIONS
  },
  recordType: {
    type: String,
    trim: true,
    uppercase: true,
    default: 'USER'
  },
  targetRecordId: {
    type: String,
    required: true,
    trim: true
  },
  // Kept for backward compatibility with existing user confirmation code documents
  targetUserId: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },
  codeHash: {
    type: String,
    required: true
  },
  attempts: {
    type: Number,
    default: 0
  },
  isUsed: {
    type: Boolean,
    default: false
  },
  lastSentAt: {
    type: Date,
    default: Date.now
  },
  createdAt: {
    type: Date,
    default: Date.now,
    expires: 600 // Automatically removed after 10 minutes (TTL)
  }
}, {
  collection: 'confirmation_code_info'
});

confirmationCodeSchema.index({ adminUserId: 1, schoolId: 1, action: 1, targetRecordId: 1 });

const ConfirmationCode = mongoose.model('ConfirmationCode', confirmationCodeSchema);
ConfirmationCode.CONFIRMATION_ACTIONS = CONFIRMATION_ACTIONS;

module.exports = ConfirmationCode;
