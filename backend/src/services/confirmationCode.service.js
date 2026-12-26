const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const ConfirmationCode = require('../models/confirmationCode.model');
const EmailService = require('./email.service');
const { createValidationError } = require('../utils/validation');
const { runWithTransactionFallback } = require('../utils/dbTransaction');

const RESEND_COOLDOWN_MS = 60 * 1000;
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;

class ConfirmationCodeService {
  static getAllowedActions() {
    return ConfirmationCode.CONFIRMATION_ACTIONS || [];
  }

  /**
   * Issue a 6-digit single-use confirmation code emailed to the Admin performing the action.
   * Tied strictly to (adminUserId, schoolId, action, targetRecordId).
   * If email fails, nothing is stored (transaction / compensating rollback).
   */
  static async requestCode({
    adminUser,
    school,
    action,
    recordType = 'RECORD',
    targetRecordId,
    targetLabel = ''
  }) {
    if (!adminUser || adminUser.roleCode !== 'ADMIN') {
      throw createValidationError('Only a School Administrator can request a confirmation code.', null, 403);
    }

    const cleanAction = String(action || '').trim().toUpperCase();
    if (!this.getAllowedActions().includes(cleanAction)) {
      throw createValidationError(`Invalid confirmation action '${cleanAction}'.`);
    }

    const cleanTargetId = String(targetRecordId || '').trim();
    if (!cleanTargetId) {
      throw createValidationError('A target record identifier is required to request a confirmation code.');
    }

    const schoolId = adminUser.schoolId.toUpperCase();
    const adminUserId = adminUser.userId.toUpperCase();

    const existing = await ConfirmationCode.findOne({
      adminUserId,
      schoolId,
      action: cleanAction,
      targetRecordId: cleanTargetId,
      isUsed: false
    }).sort({ createdAt: -1 });

    if (existing && existing.lastSentAt) {
      const elapsed = Date.now() - new Date(existing.lastSentAt).getTime();
      if (elapsed < RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
        throw createValidationError(
          `Please wait ${waitSec} seconds before requesting another confirmation code.`,
          null,
          429,
          { retryAfterSeconds: waitSec, code: 'RESEND_COOLDOWN' }
        );
      }
    }

    const rawCode = crypto.randomInt(100000, 1000000).toString();
    const codeHash = await bcrypt.hash(rawCode, 10);

    let createdId = null;

    await runWithTransactionFallback(
      async (session) => {
        const opts = session ? { session } : {};
        await ConfirmationCode.deleteMany(
          {
            adminUserId,
            schoolId,
            action: cleanAction,
            targetRecordId: cleanTargetId
          },
          opts
        );

        const doc = new ConfirmationCode({
          adminUserId,
          adminEmail: adminUser.email,
          schoolId,
          action: cleanAction,
          recordType: String(recordType || 'RECORD').toUpperCase(),
          targetRecordId: cleanTargetId,
          targetUserId: recordType === 'USER' ? cleanTargetId.toUpperCase() : '',
          codeHash,
          attempts: 0,
          isUsed: false,
          lastSentAt: new Date()
        });
        await doc.save(opts);
        createdId = doc._id;

        const mailResult = await EmailService.sendAdminConfirmationOtp({
          adminEmail: adminUser.email,
          adminName: adminUser.fullName || adminUser.employeeRef?.fullName || adminUser.userId,
          schoolName: school?.schoolName || schoolId,
          action: cleanAction,
          targetLabel: targetLabel || cleanTargetId,
          targetUserName: targetLabel || cleanTargetId,
          code: rawCode
        });

        if (!mailResult.success) {
          throw createValidationError(
            "We couldn't send the confirmation code to your administrator email. Please try again shortly.",
            null,
            mailResult.statusCode || 503,
            { code: mailResult.code || 'EMAIL_SEND_FAILED' }
          );
        }
      },
      async () => {
        if (createdId) {
          await ConfirmationCode.deleteOne({ _id: createdId }).catch(() => {});
        }
      }
    );

    return {
      success: true,
      action: cleanAction,
      targetRecordId: cleanTargetId,
      resendAfterSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
      message: `A 6-digit confirmation code has been sent to your registered email (${adminUser.email}). It is valid for 10 minutes.`,
      emailDelivered: true
    };
  }

  /**
   * Verify and consume (single-use) a confirmation code strictly bound to (adminUserId, schoolId, action, targetRecordId).
   */
  static async verifyAndConsume({ adminUserId, schoolId, action, targetRecordId, code }) {
    const cleanCode = String(code || '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      throw createValidationError(
        'A valid 6-digit confirmation code is required to complete this action.',
        { confirmationCode: 'Enter the 6-digit confirmation code sent to your email.' },
        400,
        { requiresConfirmationCode: true, code: 'CONFIRMATION_CODE_REQUIRED' }
      );
    }

    const cleanAction = String(action || '').trim().toUpperCase();
    const cleanTargetId = String(targetRecordId || '').trim();
    const cleanSchoolId = String(schoolId || '').trim().toUpperCase();
    const cleanAdminId = String(adminUserId || '').trim().toUpperCase();

    const record = await ConfirmationCode.findOne({
      adminUserId: cleanAdminId,
      schoolId: cleanSchoolId,
      action: cleanAction,
      $or: [
        { targetRecordId: cleanTargetId },
        { targetUserId: cleanTargetId.toUpperCase() }
      ],
      isUsed: false
    }).sort({ createdAt: -1 });

    if (!record) {
      throw createValidationError(
        'No active confirmation code found for this action, or the code has expired. Please request a new code.',
        { confirmationCode: 'Request a new confirmation code and try again.' },
        400,
        { requiresConfirmationCode: true, code: 'CONFIRMATION_CODE_INVALID' }
      );
    }

    if (record.createdAt && Date.now() - new Date(record.createdAt).getTime() > CODE_TTL_MS) {
      await ConfirmationCode.deleteOne({ _id: record._id });
      throw createValidationError(
        'This confirmation code has expired (valid for 10 minutes). Please request a new code.',
        { confirmationCode: 'Code expired. Request a new one.' },
        400,
        { requiresConfirmationCode: true, code: 'CONFIRMATION_CODE_EXPIRED' }
      );
    }

    if (record.attempts >= MAX_ATTEMPTS) {
      await ConfirmationCode.deleteOne({ _id: record._id });
      throw createValidationError(
        'Too many incorrect attempts. This confirmation code has been invalidated. Please request a new code.',
        null,
        400,
        { requiresConfirmationCode: true, code: 'CONFIRMATION_CODE_LOCKED' }
      );
    }

    const isMatch = await bcrypt.compare(cleanCode, record.codeHash);
    if (!isMatch) {
      record.attempts += 1;
      if (record.attempts >= MAX_ATTEMPTS) {
        await ConfirmationCode.deleteOne({ _id: record._id });
        throw createValidationError(
          'Too many incorrect attempts. This confirmation code has been invalidated. Please request a new code.',
          null,
          400,
          { requiresConfirmationCode: true, code: 'CONFIRMATION_CODE_LOCKED' }
        );
      }
      await record.save();
      const remaining = MAX_ATTEMPTS - record.attempts;
      throw createValidationError(
        `Invalid confirmation code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        { confirmationCode: `Invalid code (${remaining} left).` },
        400,
        { requiresConfirmationCode: true, code: 'CONFIRMATION_CODE_MISMATCH' }
      );
    }

    // Atomic single-use deletion to prevent race condition double-spend
    const deleted = await ConfirmationCode.findOneAndDelete({
      _id: record._id,
      isUsed: false
    });
    if (!deleted) {
      throw createValidationError(
        'This confirmation code has already been used. Please request a new code.',
        null,
        400,
        { requiresConfirmationCode: true, code: 'CONFIRMATION_CODE_USED' }
      );
    }

    return true;
  }
}

module.exports = ConfirmationCodeService;
