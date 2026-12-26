const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const EmailVerification = require('../models/emailVerification.model');
const EmailService = require('./email.service');
const { checkEmailDomainMx, createValidationError } = require('../utils/validation');
const { runWithTransactionFallback } = require('../utils/dbTransaction');

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const VERIFIED_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes to complete form submit after verifying
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const MAX_ATTEMPTS = 5;

const PURPOSE_LABELS = {
  SCHOOL_REG_SCHOOL: 'School Official Email Verification',
  SCHOOL_REG_CONTACT: 'Contact Person Email Verification',
  SCHOOL_REG_ADMIN: 'Administrator Email Verification',
  CREATE_USER: 'New User Email Verification',
  CHANGE_USER_EMAIL: 'Email Address Change Verification'
};

class EmailVerificationService {
  static hashToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
  }

  /**
   * Send a 6-digit verification code after format + typo + MX checks.
   * Uses a transaction (or compensating rollback on standalone MongoDB) so failed sends save nothing.
   */
  static async sendVerificationCode({
    email,
    purpose,
    sessionKey = null,
    schoolId = null,
    requestedByUserId = null,
    targetUserId = null,
    recipientName = 'User'
  }) {
    if (!PURPOSE_LABELS[purpose]) {
      throw createValidationError('Invalid verification purpose.');
    }

    const mxCheck = await checkEmailDomainMx(email);
    if (!mxCheck.valid) {
      throw createValidationError(mxCheck.message, { email: mxCheck.message }, 400, {
        suggestion: mxCheck.suggestion || null,
        suggestedDomain: mxCheck.suggestedDomain || null,
        isTypo: Boolean(mxCheck.isTypo),
        code: mxCheck.code || 'INVALID_EMAIL'
      });
    }

    const cleanEmail = mxCheck.value;
    const lookup = { email: cleanEmail, purpose };
    if (sessionKey) lookup.sessionKey = sessionKey;
    if (schoolId) lookup.schoolId = schoolId.toUpperCase();
    if (targetUserId) lookup.targetUserId = targetUserId.toUpperCase();

    const existing = await EmailVerification.findOne(lookup).sort({ createdAt: -1 });
    if (existing && !existing.isVerified && existing.lastSentAt) {
      const elapsed = Date.now() - new Date(existing.lastSentAt).getTime();
      if (elapsed < RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
        throw createValidationError(
          `Please wait ${waitSec} seconds before requesting another verification code.`,
          null,
          429,
          { retryAfterSeconds: waitSec, code: 'RESEND_COOLDOWN' }
        );
      }
    }

    const rawCode = crypto.randomInt(100000, 1000000).toString();
    const codeHash = await bcrypt.hash(rawCode, 10);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    let createdDocId = null;

    await runWithTransactionFallback(
      async (session) => {
        const opts = session ? { session } : {};
        await EmailVerification.deleteMany(lookup, opts);

        const doc = new EmailVerification({
          email: cleanEmail,
          purpose,
          sessionKey: sessionKey || null,
          schoolId: schoolId ? schoolId.toUpperCase() : null,
          requestedByUserId: requestedByUserId ? requestedByUserId.toUpperCase() : null,
          targetUserId: targetUserId ? targetUserId.toUpperCase() : null,
          codeHash,
          attempts: 0,
          isVerified: false,
          lastSentAt: new Date(),
          expiresAt
        });
        await doc.save(opts);
        createdDocId = doc._id;

        const mailResult = await EmailService.sendEmailVerificationCode({
          to: cleanEmail,
          recipientName: recipientName || 'User',
          purposeLabel: PURPOSE_LABELS[purpose],
          code: rawCode
        });

        if (!mailResult.success) {
          throw createValidationError(
            "We couldn't send the code to this address. Check the spelling and try again.",
            { email: "We couldn't send the code to this address. Check the spelling and try again." },
            mailResult.statusCode || 503,
            { code: mailResult.code || 'EMAIL_SEND_FAILED' }
          );
        }
      },
      async () => {
        if (createdDocId) {
          await EmailVerification.deleteOne({ _id: createdDocId }).catch(() => {});
        }
      }
    );

    return {
      success: true,
      email: cleanEmail,
      expiresAt,
      resendAfterSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
      message: `A 6-digit verification code was sent to ${cleanEmail}. It expires in 10 minutes.`
    };
  }

  /**
   * Verify a 6-digit code and return a single-use verification token.
   */
  static async verifyCode({
    email,
    purpose,
    code,
    sessionKey = null,
    schoolId = null,
    targetUserId = null
  }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim();

    if (!cleanEmail || !/^\d{6}$/.test(cleanCode)) {
      throw createValidationError('Please enter a valid 6-digit verification code.', null, 400, {
        code: 'INVALID_OTP_FORMAT'
      });
    }

    const lookup = { email: cleanEmail, purpose, consumedAt: null };
    if (sessionKey) lookup.sessionKey = sessionKey;
    if (schoolId) lookup.schoolId = schoolId.toUpperCase();
    if (targetUserId) lookup.targetUserId = targetUserId.toUpperCase();

    const record = await EmailVerification.findOne(lookup).sort({ createdAt: -1 });
    if (!record || record.expiresAt < new Date()) {
      throw createValidationError(
        'This verification code has expired or was not found. Please request a new code.',
        null,
        400,
        { code: 'OTP_EXPIRED' }
      );
    }

    if (record.isVerified) {
      throw createValidationError('This verification code has already been used. Request a new code if needed.', null, 400, {
        code: 'OTP_ALREADY_USED'
      });
    }

    const computeWaitSeconds = (sentAt) => {
      if (!sentAt) return 0;
      const elapsed = Date.now() - new Date(sentAt).getTime();
      return elapsed < RESEND_COOLDOWN_MS ? Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000) : 0;
    };

    if (record.attempts >= MAX_ATTEMPTS) {
      const waitSec = computeWaitSeconds(record.lastSentAt);
      await EmailVerification.deleteOne({ _id: record._id });
      throw createValidationError(
        'Too many wrong attempts. Please request a new verification code.',
        null,
        400,
        {
          code: 'OTP_TOO_MANY_ATTEMPTS',
          retryAfterSeconds: waitSec || null
        }
      );
    }

    const isMatch = await bcrypt.compare(cleanCode, record.codeHash);
    if (!isMatch) {
      record.attempts += 1;
      if (record.attempts >= MAX_ATTEMPTS) {
        const waitSec = computeWaitSeconds(record.lastSentAt);
        await EmailVerification.deleteOne({ _id: record._id });
        throw createValidationError(
          'Too many wrong attempts. This verification code has been invalidated. Please request a new code.',
          null,
          400,
          {
            code: 'OTP_TOO_MANY_ATTEMPTS',
            retryAfterSeconds: waitSec || null
          }
        );
      }
      await record.save();
      const remaining = MAX_ATTEMPTS - record.attempts;
      throw createValidationError(
        `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        null,
        400,
        {
          code: 'OTP_INCORRECT',
          remainingAttempts: remaining
        }
      );
    }

    const rawToken = crypto.randomBytes(24).toString('hex');
    record.isVerified = true;
    record.verifiedAt = new Date();
    record.verifiedTokenHash = this.hashToken(rawToken);
    record.expiresAt = new Date(Date.now() + VERIFIED_TOKEN_TTL_MS);
    await record.save();

    return {
      success: true,
      email: cleanEmail,
      verificationToken: rawToken,
      message: `${cleanEmail} has been verified.`
    };
  }

  /**
   * Validate a previously verified email token without consuming it yet (allows multi-step checks).
   */
  static async checkVerifiedToken({
    email,
    purpose,
    verificationToken,
    sessionKey = null,
    schoolId = null,
    targetUserId = null
  }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanToken = String(verificationToken || '').trim();
    if (!cleanEmail || !cleanToken) {
      return null;
    }

    const lookup = {
      email: cleanEmail,
      purpose,
      isVerified: true,
      consumedAt: null,
      verifiedTokenHash: this.hashToken(cleanToken),
      expiresAt: { $gt: new Date() }
    };
    if (sessionKey) lookup.sessionKey = sessionKey;
    if (schoolId) lookup.schoolId = schoolId.toUpperCase();
    if (targetUserId) lookup.targetUserId = targetUserId.toUpperCase();

    return EmailVerification.findOne(lookup);
  }

  /**
   * Consume (mark single-use done & delete) verified token(s) once the school/user is persisted.
   */
  static async consumeVerifiedTokens(ids = [], session = null) {
    if (!Array.isArray(ids) || ids.length === 0) return;
    const opts = session ? { session } : {};
    await EmailVerification.deleteMany({ _id: { $in: ids } }, opts);
  }
}

module.exports = EmailVerificationService;
