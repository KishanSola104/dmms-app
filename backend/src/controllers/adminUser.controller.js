const AdminUserService = require('../services/adminUser.service');
const ConfirmationCodeService = require('../services/confirmationCode.service');
const NotificationService = require('../services/notification.service');

class AdminUserController {
  static async getRoles(req, res, next) {
    try {
      const roles = await AdminUserService.getAvailableRoles();
      return res.json({ success: true, roles });
    } catch (error) {
      next(error);
    }
  }

  static async listUsers(req, res, next) {
    try {
      const { search, role, status, page, limit } = req.query;
      const result = await AdminUserService.listUsers({
        schoolId: req.user.schoolId,
        search,
        role,
        status,
        page,
        limit
      });
      return res.json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  static async sendUserEmailCode(req, res, next) {
    try {
      const { email, purpose, targetUserId, recipientName } = req.body || {};
      const result = await AdminUserService.sendUserEmailVerificationCode({
        schoolId: req.user.schoolId,
        adminUser: req.user,
        email,
        purpose,
        targetUserId,
        recipientName
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  }

  static async verifyUserEmailCode(req, res, next) {
    try {
      const { email, code, purpose, targetUserId } = req.body || {};
      const result = await AdminUserService.verifyUserEmailCode({
        schoolId: req.user.schoolId,
        email,
        code,
        purpose,
        targetUserId
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  }

  static async createUser(req, res, next) {
    try {
      const { fullName, email, mobileNumber, designation, roleCode, emailVerificationToken } = req.body || {};
      const result = await AdminUserService.createUser({
        schoolId: req.user.schoolId,
        schoolRef: req.user.schoolRef,
        schoolCode: req.school.schoolCode,
        schoolName: req.school.schoolName,
        fullName,
        email,
        mobileNumber,
        designation,
        roleCode,
        emailVerificationToken,
        adminUser: req.user
      });
      return res.status(201).json({
        success: true,
        message: 'User account created and login credentials sent by email.',
        ...result
      });
    } catch (error) {
      next(error);
    }
  }

  static async editUser(req, res, next) {
    try {
      const { userId } = req.params;
      const {
        fullName,
        email,
        mobileNumber,
        designation,
        roleCode,
        address,
        qualification,
        confirmationCode,
        emailVerificationToken
      } = req.body || {};
      const result = await AdminUserService.editUser({
        schoolId: req.user.schoolId,
        userId,
        fullName,
        email,
        mobileNumber,
        designation,
        roleCode,
        address,
        qualification,
        confirmationCode,
        emailVerificationToken,
        adminUser: req.user
      });
      return res.json({
        success: true,
        message:
          result.emailFailures?.length > 0
            ? `User details updated, but ${result.emailFailures.length} notification email(s) could not be sent.`
            : 'User details updated successfully.',
        user: result.user,
        emailFailures: result.emailFailures || []
      });
    } catch (error) {
      next(error);
    }
  }

  static async requestConfirmationCode(req, res, next) {
    try {
      const { action, targetUserId } = req.body || {};
      const result = await AdminUserService.requestConfirmationCode({
        adminUser: req.user,
        school: req.school,
        action,
        targetUserId
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Generic reusable Admin confirmation code requester (Section 4 & 8)
   */
  static async requestGenericConfirmationCode(req, res, next) {
    try {
      const { action, recordType, targetRecordId, targetLabel } = req.body || {};
      const result = await ConfirmationCodeService.requestCode({
        adminUser: {
          ...req.user.toObject(),
          fullName: req.employee?.fullName || req.user.userId
        },
        school: req.school,
        action,
        recordType: recordType || 'RECORD',
        targetRecordId,
        targetLabel: targetLabel || targetRecordId
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  }

  static async deactivateUser(req, res, next) {
    try {
      const { targetUserId, confirmationCode } = req.body || {};
      const result = await AdminUserService.deactivateUser({
        adminUser: req.user,
        schoolId: req.user.schoolId,
        targetUserId,
        confirmationCode
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  }

  static async activateUser(req, res, next) {
    try {
      const { targetUserId } = req.body || {};
      const result = await AdminUserService.activateUser({
        schoolId: req.user.schoolId,
        targetUserId,
        adminUser: req.user
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  }

  static async deleteUser(req, res, next) {
    try {
      const { targetUserId, confirmationCode } = req.body || {};
      const result = await AdminUserService.deleteUser({
        adminUser: req.user,
        schoolId: req.user.schoolId,
        targetUserId,
        confirmationCode
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  }

  static async listFailedEmails(req, res, next) {
    try {
      const failures = await NotificationService.listFailedEmails(req.user.schoolId);
      return res.json({ success: true, failures });
    } catch (error) {
      next(error);
    }
  }

  static async retryFailedEmail(req, res, next) {
    try {
      const { failureId } = req.params;
      const result = await NotificationService.retryFailedEmail({
        schoolId: req.user.schoolId,
        failureId,
        school: req.school
      });
      return res.status(result.success ? 200 : 502).json(result);
    } catch (error) {
      next(error);
    }
  }
}

module.exports = AdminUserController;
