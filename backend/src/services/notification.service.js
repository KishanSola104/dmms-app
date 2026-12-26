const UserInfo = require('../models/userInfo.model');
const NotificationInfo = require('../models/notificationInfo.model');
const PendingEmailFailure = require('../models/pendingEmailFailure.model');
const EmailService = require('./email.service');
const { encryptSecret, decryptSecret } = require('../utils/cryptoBox');

class NotificationService {
  /**
   * Per-user notification audience filter:
   * - Personal notifications match strictly by targetUserRef === user._id
   * - Legacy role/school broadcasts (targetUserRef === null) match targetRoleCode === roleCode or 'ALL'
   */
  static buildAudienceFilter(user) {
    return {
      schoolId: String(user?.schoolId || '').toUpperCase(),
      $or: [
        { targetUserRef: user._id },
        { targetUserRef: null, targetRoleCode: user.roleCode },
        { targetUserRef: null, targetRoleCode: 'ALL' }
      ]
    };
  }

  /**
   * Send an in-app notification to ALL active staff in the school (no emails).
   */
  static async notifyAllActiveStaffInApp({
    schoolRef,
    schoolId,
    title,
    message,
    type = 'info',
    actorUser = null,
    batchId = null
  }) {
    const activeUsers = await this.getAllActiveStaff(schoolId);
    return this.createInAppForUsers({
      schoolRef,
      schoolId,
      users: activeUsers,
      title,
      message,
      type,
      actorUser,
      batchId
    });
  }

  /**
   * Resolve active UserInfo accounts for a list of EmployeeInfo ObjectIds within the school.
   */
  static async findActiveUsersByEmployeeRefs(schoolId, employeeRefs = []) {
    const ids = (employeeRefs || []).filter(Boolean);
    if (ids.length === 0) return [];
    return UserInfo.find({
      schoolId: String(schoolId || '').toUpperCase(),
      employeeRef: { $in: ids },
      status: 'ACTIVE'
    })
      .populate('employeeRef', 'fullName')
      .lean();
  }

  /**
   * Dispatch Section 5 Teacher Allocation / Reallocation / Deallocation notifications.
   * For bulk operations, sends ONE summary email per affected teacher (plus targeted in-app notification).
   *
   * changes: Array<{
   *   type: 'ALLOCATED' | 'REALLOCATED' | 'DEALLOCATED',
   *   label: string, // e.g. "Class I - Section A (Mathematics)" or "Class Teacher for Class I"
   *   newTeacherUser?: UserDoc,
   *   oldTeacherUser?: UserDoc,
   *   reason?: string
   * }>
   */
  static async dispatchTeacherAllocationChanges({
    schoolRef,
    schoolId,
    changes = [],
    actorUser = null,
    eventType = 'TEACHER_ALLOCATION_CHANGE'
  }) {
    if (!Array.isArray(changes) || changes.length === 0) return [];
    const sId = String(schoolId || '').toUpperCase();

    // Group by affected userId so each teacher receives ONLY relevant lines & at most ONE summary email
    const perUser = new Map();
    const ensureBucket = (u) => {
      if (!u || !u._id) return null;
      const key = String(u._id);
      if (!perUser.has(key)) {
        perUser.set(key, {
          user: u,
          allocated: [],
          reallocatedTo: [],
          reallocatedFrom: [],
          deallocated: []
        });
      }
      return perUser.get(key);
    };

    for (const ch of changes) {
      if (!ch || !ch.label) continue;
      if (ch.type === 'ALLOCATED') {
        const b = ensureBucket(ch.newTeacherUser);
        if (b) b.allocated.push(ch.label);
      } else if (ch.type === 'REALLOCATED') {
        if (ch.newTeacherUser) {
          const bNew = ensureBucket(ch.newTeacherUser);
          if (bNew) bNew.reallocatedTo.push(ch.label);
        }
        if (ch.oldTeacherUser && (!ch.newTeacherUser || String(ch.oldTeacherUser._id) !== String(ch.newTeacherUser._id))) {
          const bOld = ensureBucket(ch.oldTeacherUser);
          if (bOld) bOld.reallocatedFrom.push(ch.label);
        }
      } else if (ch.type === 'DEALLOCATED') {
        const bOld = ensureBucket(ch.oldTeacherUser);
        if (bOld) bOld.deallocated.push(ch.reason ? `${ch.label} (${ch.reason})` : ch.label);
      }
    }

    const emailFailures = [];

    for (const bucket of perUser.values()) {
      const { user, allocated, reallocatedTo, reallocatedFrom, deallocated } = bucket;
      const name = user.employeeRef?.fullName || user.fullName || user.userId;

      const summaryParts = [];
      const htmlSections = [];

      if (allocated.length > 0) {
        summaryParts.push(`Assigned: ${allocated.join(', ')}`);
        htmlSections.push(`<p><strong>New Assignments:</strong></p><ul>${allocated.map((l) => `<li>${l}</li>`).join('')}</ul>`);
      }
      if (reallocatedTo.length > 0) {
        summaryParts.push(`Reassigned to you: ${reallocatedTo.join(', ')}`);
        htmlSections.push(`<p><strong>Reassigned To You:</strong></p><ul>${reallocatedTo.map((l) => `<li>${l}</li>`).join('')}</ul>`);
      }
      if (reallocatedFrom.length > 0) {
        summaryParts.push(`Transferred away: ${reallocatedFrom.join(', ')}`);
        htmlSections.push(`<p><strong>Transferred To Another Teacher:</strong></p><ul>${reallocatedFrom.map((l) => `<li>${l}</li>`).join('')}</ul>`);
      }
      if (deallocated.length > 0) {
        summaryParts.push(`Deallocated: ${deallocated.join(', ')}`);
        htmlSections.push(`<p><strong>Deallocated Assignments:</strong></p><ul>${deallocated.map((l) => `<li>${l}</li>`).join('')}</ul>`);
      }

      if (summaryParts.length === 0) continue;

      const totalCount = allocated.length + reallocatedTo.length + reallocatedFrom.length + deallocated.length;
      const isSingle = totalCount === 1;

      let title = 'Teacher Allocation Summary';
      if (isSingle) {
        if (allocated.length === 1) title = 'New Teaching Allocation';
        else if (reallocatedTo.length === 1) title = 'Allocation Assigned to You';
        else if (reallocatedFrom.length === 1) title = 'Allocation Reassigned';
        else if (deallocated.length === 1) title = 'Teaching Allocation Removed';
      }

      await this.createInAppForUsers({
        schoolRef,
        schoolId: sId,
        users: [user],
        title,
        message: summaryParts.join(' | '),
        type: deallocated.length > 0 || reallocatedFrom.length > 0 ? 'warning' : 'info',
        actorUser
      });

      if (user.email) {
        const res = await this.sendInfoEmailWithTracking({
          schoolRef,
          schoolId: sId,
          to: user.email,
          recipientName: name,
          recipientUserId: user.userId,
          subject: `[DMMS] ${title}`,
          title,
          headerColor: deallocated.length > 0 ? '#ea580c' : '#1e3a8a',
          bodyHtml: `<p>Hello <strong>${name}</strong>,</p><p>Here is your teaching allocation update:</p>${htmlSections.join('')}`,
          eventType,
          actorUser
        });
        if (!res.success && !res.skipped) {
          emailFailures.push(res);
        }
      }
    }

    return emailFailures;
  }

  /**
   * Create individual in-app notification docs for specific users (ensures independent read/unread state!).
   */
  static async createInAppForUsers({
    schoolRef,
    schoolId,
    users = [],
    title,
    message,
    type = 'info',
    actorUser = null,
    batchId = null
  }) {
    const sId = String(schoolId || '').toUpperCase();
    const seen = new Set();
    const docs = [];

    for (const u of users) {
      if (!u || !u._id) continue;
      const key = String(u._id);
      if (seen.has(key)) continue;
      seen.add(key);

      docs.push({
        schoolRef,
        schoolId: sId,
        targetUserRef: u._id,
        targetUserId: u.userId || null,
        targetRoleCode: u.roleCode || 'ALL',
        title,
        message,
        type,
        isRead: false,
        readAt: null,
        sentByUserRef: actorUser?._id || null,
        sentByName: actorUser?.employeeRef?.fullName || actorUser?.fullName || actorUser?.userId || 'System',
        sentByRole: actorUser?.roleCode || 'SYSTEM',
        batchId
      });
    }

    if (docs.length > 0) {
      await NotificationInfo.insertMany(docs);
    }
    return docs.length;
  }

  /**
   * Fetch all active users in a school (used for "All staff" notifications).
   */
  static async getAllActiveStaff(schoolId) {
    return UserInfo.find({
      schoolId: String(schoolId || '').toUpperCase(),
      status: 'ACTIVE'
    })
      .populate('employeeRef', 'fullName')
      .lean();
  }

  /**
   * Send an informational email safely.
   * On failure, record in PendingEmailFailure so UI can display:
   * "Saved, but the email to <email> could not be sent" with a Retry option.
   */
  static async sendInfoEmailWithTracking({
    schoolRef,
    schoolId,
    to,
    recipientName = 'User',
    recipientUserId = null,
    subject,
    title,
    bodyHtml,
    headerColor = '#1e3a8a',
    eventType = 'GENERAL',
    actorUser = null
  }) {
    const cleanTo = String(to || '').trim().toLowerCase();
    if (!cleanTo) return { success: false, skipped: true };

    const mailRes = await EmailService.sendInfoNoticeEmail({
      to: cleanTo,
      subject,
      title,
      bodyHtml,
      headerColor
    });

    if (mailRes.success) {
      return { success: true, email: cleanTo };
    }

    const htmlBody = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: ${headerColor}; padding: 20px 24px; text-align: center; color: white;">
          <h1 style="margin: 0; font-size: 20px;">${title}</h1>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6; font-size: 14px;">
          ${bodyHtml}
        </div>
        <div style="background-color: #f1f5f9; padding: 14px; text-align: center; font-size: 12px; color: #64748b;">
          &copy; Digital Marksheet Management System | Shreeji IT Solutions PVT. LTD.
        </div>
      </div>
    `;

    const failure = await PendingEmailFailure.create({
      schoolRef,
      schoolId: String(schoolId || '').toUpperCase(),
      recipientEmail: cleanTo,
      recipientName: recipientName || '',
      recipientUserId: recipientUserId || null,
      subject,
      htmlBody,
      emailType: 'INFO_NOTICE',
      failureCode: mailRes.code || 'EMAIL_SEND_FAILED',
      failureMessage: `Saved, but the email to ${cleanTo} could not be sent.`,
      eventType,
      status: 'FAILED',
      createdByUserId: actorUser?.userId || null
    });

    return {
      success: false,
      email: cleanTo,
      failureId: failure._id,
      message: `Saved, but the email to ${cleanTo} could not be sent.`
    };
  }

  /**
   * Send School Password Changed email to EVERY active user individually,
   * creating an in-app notification WITHOUT the password, and recording failures with encrypted payload for Retry.
   */
  static async notifySchoolPasswordChanged({ school, newPassword, actorUser }) {
    const activeUsers = await this.getAllActiveStaff(school.schoolId);

    // In-app notification WITHOUT the password for every active user
    await this.createInAppForUsers({
      schoolRef: school._id,
      schoolId: school.schoolId,
      users: activeUsers,
      title: 'School Password Changed',
      message: `The institutional School Password for ${school.schoolName} was updated by ${actorUser?.fullName || actorUser?.userId}. Check your email for the updated school login credentials.`,
      type: 'warning',
      actorUser
    });

    const emailFailures = [];
    let sentCount = 0;

    for (const user of activeUsers) {
      const recipientEmail = String(user.email || '').trim().toLowerCase();
      const recipientName = user.employeeRef?.fullName || user.userId;

      const mailRes = await EmailService.sendSchoolPasswordChangedEmail({
        to: recipientEmail,
        recipientName,
        schoolName: school.schoolName,
        schoolId: school.schoolId,
        newPassword
      });

      if (mailRes.success) {
        sentCount += 1;
      } else {
        const failure = await PendingEmailFailure.create({
          schoolRef: school._id,
          schoolId: school.schoolId,
          recipientEmail,
          recipientName,
          recipientUserId: user.userId,
          subject: `[DMMS] School Password Updated - ${school.schoolName} (${school.schoolId})`,
          emailType: 'SCHOOL_PASSWORD_CHANGED',
          // Encrypted transiently so Retry works without ever storing plaintext password or logging it
          encryptedSecretPayload: encryptSecret(newPassword),
          failureCode: mailRes.code || 'EMAIL_SEND_FAILED',
          failureMessage: `Saved, but the email to ${recipientEmail} could not be sent.`,
          eventType: 'SCHOOL_PASSWORD_CHANGED',
          status: 'FAILED',
          createdByUserId: actorUser?.userId || null,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
        });
        emailFailures.push({
          failureId: failure._id,
          email: recipientEmail,
          recipientName,
          message: `Saved, but the email to ${recipientEmail} could not be sent.`
        });
      }
    }

    return {
      totalRecipients: activeUsers.length,
      sentCount,
      failedCount: emailFailures.length,
      emailFailures
    };
  }

  /**
   * Retry a failed informational or school-password-changed email.
   */
  static async retryFailedEmail({ schoolId, failureId, school }) {
    const failure = await PendingEmailFailure.findOne({
      _id: failureId,
      schoolId: String(schoolId || '').toUpperCase()
    });
    if (!failure) {
      const err = new Error('Failed email record not found or has expired.');
      err.statusCode = 404;
      throw err;
    }
    if (failure.status === 'SENT') {
      return { success: true, alreadySent: true, message: `Email to ${failure.recipientEmail} was already sent.` };
    }

    let mailRes;
    if (failure.emailType === 'SCHOOL_PASSWORD_CHANGED') {
      if (!failure.encryptedSecretPayload) {
        const err = new Error('This retry record has expired. Please update the school password again to notify staff.');
        err.statusCode = 410;
        throw err;
      }
      const newPassword = decryptSecret(failure.encryptedSecretPayload);
      mailRes = await EmailService.sendSchoolPasswordChangedEmail({
        to: failure.recipientEmail,
        recipientName: failure.recipientName || failure.recipientUserId || 'Staff Member',
        schoolName: school?.schoolName || failure.schoolId,
        schoolId: failure.schoolId,
        newPassword
      });
    } else {
      mailRes = await EmailService.sendMail({
        to: failure.recipientEmail,
        subject: failure.subject,
        html: failure.htmlBody
      });
    }

    failure.retryCount = (failure.retryCount || 0) + 1;
    if (mailRes.success) {
      failure.status = 'SENT';
      failure.sentAt = new Date();
      failure.encryptedSecretPayload = null;
      await failure.save();
      return {
        success: true,
        email: failure.recipientEmail,
        message: `Email resent to ${failure.recipientEmail}.`
      };
    }

    failure.failureCode = mailRes.code || 'EMAIL_SEND_FAILED';
    await failure.save();
    return {
      success: false,
      email: failure.recipientEmail,
      failureId: failure._id,
      message: `Still unable to send email to ${failure.recipientEmail}. Check the address and try again.`
    };
  }

  /**
   * List failed emails for a school (used by Admin retry panel)
   */
  static async listFailedEmails(schoolId) {
    return PendingEmailFailure.find({
      schoolId: String(schoolId || '').toUpperCase(),
      status: 'FAILED'
    })
      .select('-encryptedSecretPayload -htmlBody')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
  }
}

module.exports = NotificationService;
