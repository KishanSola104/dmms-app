const UserInfo = require('../models/userInfo.model');
const EmployeeInfo = require('../models/employeeInfo.model');
const RoleInfo = require('../models/roleInfo.model');
const SchoolInfo = require('../models/schoolInfo.model');
const ClassInfo = require('../models/classInfo.model');
const SectionInfo = require('../models/sectionInfo.model');
const UserIdService = require('./userId.service');
const PasswordService = require('./password.service');
const EmailService = require('./email.service');
const AuditLogService = require('./auditLog.service');
const EmailVerificationService = require('./emailVerification.service');
const ConfirmationCodeService = require('./confirmationCode.service');
const NotificationService = require('./notification.service');
const { runWithTransactionFallback } = require('../utils/dbTransaction');
const {
  validatePersonName,
  validateMobileNumber,
  checkEmailDomainMx,
  createValidationError
} = require('../utils/validation');

class AdminUserService {
  /**
   * Get dynamic active roles from role_info
   */
  static async getAvailableRoles() {
    return await RoleInfo.find({ status: 'ACTIVE' })
      .select('roleCode roleName description')
      .sort({ roleCode: 1 });
  }

  /**
   * List users for a school with search, filters, and pagination
   */
  static async listUsers({ schoolId, search = '', role = '', status = '', page = 1, limit = 10 }) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, parseInt(limit, 10) || 10);
    const skip = (pageNum - 1) * limitNum;

    const query = { schoolId };

    if (role && role !== 'ALL') {
      query.roleCode = role.toUpperCase();
    }

    if (status && status !== 'ALL') {
      if (status === 'ACTIVE') {
        query.status = 'ACTIVE';
      } else if (status === 'INACTIVE' || status === 'DEACTIVATED') {
        query.status = 'INACTIVE';
      }
    }

    const allMatching = await UserInfo.find(query)
      .populate('employeeRef')
      .populate('roleRef')
      .sort({ createdAt: -1 });

    let filtered = allMatching;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = allMatching.filter((u) => {
        const fullName = u.employeeRef?.fullName?.toLowerCase() || '';
        const email = u.email?.toLowerCase() || '';
        const userId = u.userId?.toLowerCase() || '';
        return fullName.includes(q) || email.includes(q) || userId.includes(q);
      });
    }

    const totalRecords = filtered.length;
    const paginated = filtered.slice(skip, skip + limitNum);

    const schoolDoc = await SchoolInfo.findOne({ schoolId }).select('email').lean();
    const schoolEmailLower = (schoolDoc?.email || '').trim().toLowerCase();

    const formatted = paginated.map((u) => {
      const normalizedUserEmail = (u.email || '').trim().toLowerCase();
      return {
        _id: u._id,
        userId: u.userId,
        fullName: u.employeeRef?.fullName || 'N/A',
        email: u.email,
        mobileNumber: u.employeeRef?.mobileNumber || 'N/A',
        designation: u.employeeRef?.designation || u.roleName,
        roleCode: u.roleCode,
        roleName: u.roleName,
        roleRef: u.roleRef?._id,
        employeeRef: u.employeeRef?._id,
        address: u.employeeRef?.address || '',
        qualification: u.employeeRef?.qualification || '',
        status: u.status,
        isFirstLogin: u.isFirstLogin,
        hasSchoolEmailConflict: Boolean(schoolEmailLower && normalizedUserEmail === schoolEmailLower),
        createdAt: u.createdAt
      };
    });

    return {
      users: formatted,
      pagination: {
        totalRecords,
        currentPage: pageNum,
        totalPages: Math.ceil(totalRecords / limitNum) || 1,
        limit: limitNum
      }
    };
  }

  /**
   * Validate role limits
   */
  static async validateRoleLimit(schoolId, targetRoleCode, excludeUserId = null) {
    const code = targetRoleCode.toUpperCase();
    const query = { schoolId, roleCode: code, status: { $ne: 'DELETED' } };
    if (excludeUserId) {
      query.userId = { $ne: excludeUserId };
    }

    const currentCount = await UserInfo.countDocuments(query);

    if (code === 'ADMIN' && currentCount >= 2) {
      throw createValidationError('Maximum limit reached for School Administrator (Limit: 2 per school).');
    }
    if (code === 'HEAD_TEACHER' && currentCount >= 1) {
      throw createValidationError('Maximum limit reached for Head Teacher (Limit: 1 per school).');
    }

    return true;
  }

  /**
   * Send 6-digit email verification code for Create User or Change User Email
   */
  static async sendUserEmailVerificationCode({ schoolId, adminUser, email, purpose = 'CREATE_USER', targetUserId = null, recipientName = 'User' }) {
    const cleanPurpose = purpose === 'CHANGE_USER_EMAIL' ? 'CHANGE_USER_EMAIL' : 'CREATE_USER';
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

    const schoolDoc = await SchoolInfo.findOne({ schoolId }).select('email').lean();
    if (schoolDoc && schoolDoc.email && cleanEmail === schoolDoc.email.trim().toLowerCase()) {
      throw createValidationError(
        `A user cannot use the school's official email address (${schoolDoc.email}). Please provide a distinct email.`,
        { email: 'Cannot match the school official email.' }
      );
    }

    const dupQuery = { schoolId, email: cleanEmail };
    if (cleanPurpose === 'CHANGE_USER_EMAIL' && targetUserId) {
      dupQuery.userId = { $ne: targetUserId.toUpperCase() };
    }
    const existing = await UserInfo.findOne(dupQuery);
    if (existing) {
      throw createValidationError(
        `A user with email '${cleanEmail}' already exists in this school.`,
        { email: 'This email is already assigned to another user.' }
      );
    }

    return EmailVerificationService.sendVerificationCode({
      email: cleanEmail,
      purpose: cleanPurpose,
      schoolId,
      requestedByUserId: adminUser.userId,
      targetUserId: cleanPurpose === 'CHANGE_USER_EMAIL' ? targetUserId : null,
      recipientName
    });
  }

  /**
   * Verify 6-digit email verification code for Create User or Change User Email
   */
  static async verifyUserEmailCode({ schoolId, email, code, purpose = 'CREATE_USER', targetUserId = null }) {
    const cleanPurpose = purpose === 'CHANGE_USER_EMAIL' ? 'CHANGE_USER_EMAIL' : 'CREATE_USER';
    return EmailVerificationService.verifyCode({
      email,
      purpose: cleanPurpose,
      code,
      schoolId,
      targetUserId: cleanPurpose === 'CHANGE_USER_EMAIL' ? targetUserId : null
    });
  }

  /**
   * Create a new user account (requires verified email token + sends credentials inside txn/rollback)
   */
  static async createUser({
    schoolId,
    schoolRef,
    schoolCode,
    schoolName,
    fullName,
    email,
    mobileNumber,
    designation,
    roleCode,
    emailVerificationToken,
    adminUser = null
  }) {
    const fieldErrors = {};
    const nameCheck = validatePersonName(fullName, 'Full name');
    if (!nameCheck.valid) fieldErrors.fullName = nameCheck.message;

    const emailMx = await checkEmailDomainMx(email);
    if (!emailMx.valid) fieldErrors.email = emailMx.message;

    const mobileCheck = validateMobileNumber(mobileNumber, 'Mobile number');
    if (!mobileCheck.valid) fieldErrors.mobileNumber = mobileCheck.message;

    if (!roleCode) fieldErrors.roleCode = 'Role is required.';

    if (Object.keys(fieldErrors).length > 0) {
      throw createValidationError(Object.values(fieldErrors)[0], fieldErrors, 400);
    }

    const cleanEmail = emailMx.value;

    // Prevent registration using the school's registered email
    const schoolDoc = await SchoolInfo.findOne({ schoolId }).select('email').lean();
    if (schoolDoc && schoolDoc.email && cleanEmail === schoolDoc.email.trim().toLowerCase()) {
      throw createValidationError(
        `A user cannot be registered using the school's official email address (${schoolDoc.email}). Please provide a distinct user email.`,
        { email: 'Cannot match the school official email.' }
      );
    }

    // Check duplicate email within this school
    const existingUser = await UserInfo.findOne({ schoolId, email: cleanEmail });
    if (existingUser) {
      throw createValidationError(
        `A user with email '${cleanEmail}' already exists in this school.`,
        { email: 'This email already belongs to another user.' }
      );
    }

    // Verify role exists
    const roleDoc = await RoleInfo.findOne({ roleCode: String(roleCode).toUpperCase(), status: 'ACTIVE' });
    if (!roleDoc) {
      throw createValidationError(`Role '${roleCode}' is invalid or inactive.`, { roleCode: 'Invalid role selected.' });
    }

    // Enforce role limits
    await this.validateRoleLimit(schoolId, roleDoc.roleCode);

    // Require email ownership verification (Section 2.2)
    const tokenDoc = await EmailVerificationService.checkVerifiedToken({
      email: cleanEmail,
      purpose: 'CREATE_USER',
      verificationToken: emailVerificationToken,
      schoolId
    });
    if (!tokenDoc) {
      throw createValidationError(
        'Please verify this email address with the 6-digit code before creating the user account.',
        { email: 'Verify this email address first.' },
        400,
        { code: 'EMAIL_VERIFICATION_REQUIRED' }
      );
    }

    const userId = await UserIdService.generateUniqueUserId(nameCheck.value, schoolCode);
    const rawPassword = PasswordService.generateSecurePassword(10);
    const passwordHash = await PasswordService.hashPassword(rawPassword);

    let savedEmployee = null;
    let savedUser = null;

    await runWithTransactionFallback(
      async (session) => {
        const opts = session ? { session } : {};

        const employee = new EmployeeInfo({
          schoolRef,
          schoolId,
          fullName: nameCheck.value,
          email: cleanEmail,
          mobileNumber: mobileCheck.value,
          designation: designation?.trim() || roleDoc.roleName,
          joiningDate: new Date()
        });
        savedEmployee = await employee.save(opts);

        const user = new UserInfo({
          userId,
          schoolRef,
          schoolId,
          employeeRef: savedEmployee._id,
          roleRef: roleDoc._id,
          roleCode: roleDoc.roleCode,
          roleName: roleDoc.roleName,
          email: cleanEmail,
          passwordHash,
          isFirstLogin: true,
          mustChangePassword: true,
          status: 'ACTIVE'
        });
        savedUser = await user.save(opts);

        // Send credentials email — failure aborts transaction / triggers rollback so no half-created user remains
        const mailRes = await EmailService.sendUserCredentials({
          userEmail: cleanEmail,
          userName: nameCheck.value,
          schoolName,
          schoolId,
          userId,
          tempPassword: rawPassword,
          roleName: roleDoc.roleName
        });

        if (!mailRes.success) {
          throw createValidationError(
            "We couldn't send login credentials to this email address. The user account was not created. Check the spelling and try again.",
            { email: "Couldn't deliver email to this address." },
            mailRes.statusCode || 503,
            { code: mailRes.code || 'EMAIL_SEND_FAILED' }
          );
        }

        await EmailVerificationService.consumeVerifiedTokens([tokenDoc._id], session);
      },
      async () => {
        await Promise.allSettled([
          savedUser ? UserInfo.deleteOne({ _id: savedUser._id }) : Promise.resolve(),
          savedEmployee ? EmployeeInfo.deleteOne({ _id: savedEmployee._id }) : Promise.resolve()
        ]);
      }
    );

    if (adminUser) {
      await AuditLogService.log({
        schoolRef,
        schoolId,
        module: 'USERS',
        entityType: 'UserInfo',
        entityId: savedUser.userId,
        action: 'USER_CREATED',
        details: `Created ${roleDoc.roleName} account '${savedUser.userId}' (${savedEmployee.fullName})`,
        newValue: { userId: savedUser.userId, fullName: savedEmployee.fullName, email: savedUser.email, roleCode: savedUser.roleCode, status: savedUser.status },
        user: adminUser
      });
    }

    return {
      user: {
        userId: savedUser.userId,
        employeeRef: savedEmployee._id,
        employeeId: savedEmployee._id,
        fullName: savedEmployee.fullName,
        email: savedUser.email,
        mobileNumber: savedEmployee.mobileNumber,
        roleCode: savedUser.roleCode,
        roleName: savedUser.roleName,
        status: savedUser.status,
        emailDelivered: true
      }
    };
  }

  /**
   * Edit existing user (requires Admin confirmation code for EDIT_USER; if email changes, requires new email verification!)
   * Dispatches Section 5 notifications (in-app: Admin + affected user; email: both; if email changed, notify old AND new address).
   */
  static async editUser({
    schoolId,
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
    adminUser = null
  }) {
    const user = await UserInfo.findOne({ schoolId, userId }).populate('roleRef');
    if (!user) {
      throw createValidationError('User not found.', null, 404);
    }

    const employee = await EmployeeInfo.findById(user.employeeRef);
    if (!employee) {
      throw createValidationError('Employee profile not found.', null, 404);
    }

    const fieldErrors = {};
    const nextFullName = fullName !== undefined ? fullName : employee.fullName;
    const nameCheck = validatePersonName(nextFullName, 'Full name');
    if (!nameCheck.valid) fieldErrors.fullName = nameCheck.message;

    const nextMobile = mobileNumber !== undefined ? mobileNumber : employee.mobileNumber;
    const mobileCheck = validateMobileNumber(nextMobile, 'Mobile number');
    if (!mobileCheck.valid) fieldErrors.mobileNumber = mobileCheck.message;

    const oldEmail = String(user.email || '').trim().toLowerCase();
    const emailChanged = email !== undefined && String(email).trim().toLowerCase() !== oldEmail;
    let nextEmail = oldEmail;
    let emailTokenDoc = null;

    if (emailChanged) {
      const mxCheck = await checkEmailDomainMx(email);
      if (!mxCheck.valid) fieldErrors.email = mxCheck.message;
      else nextEmail = mxCheck.value;
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw createValidationError(Object.values(fieldErrors)[0], fieldErrors, 400);
    }

    if (emailChanged) {
      const schoolDoc = await SchoolInfo.findOne({ schoolId }).select('email').lean();
      if (schoolDoc && schoolDoc.email && nextEmail === schoolDoc.email.trim().toLowerCase()) {
        throw createValidationError(
          `A user email cannot match the school's official registered email address (${schoolDoc.email}).`,
          { email: 'Cannot match school official email.' }
        );
      }
      const duplicate = await UserInfo.findOne({ schoolId, email: nextEmail, userId: { $ne: userId } });
      if (duplicate) {
        throw createValidationError(
          `Another user with email '${nextEmail}' already exists in this school.`,
          { email: 'This email is already in use by another user.' }
        );
      }

      emailTokenDoc = await EmailVerificationService.checkVerifiedToken({
        email: nextEmail,
        purpose: 'CHANGE_USER_EMAIL',
        verificationToken: emailVerificationToken,
        schoolId,
        targetUserId: userId
      });
      if (!emailTokenDoc) {
        throw createValidationError(
          'Please verify the new email address with the 6-digit code before saving the email change.',
          { email: 'Verify the new email address first.' },
          400,
          { code: 'EMAIL_VERIFICATION_REQUIRED' }
        );
      }
    }

    // Validate role change before consuming OTP
    let nextRoleDoc = null;
    if (roleCode && String(roleCode).toUpperCase() !== user.roleCode) {
      nextRoleDoc = await RoleInfo.findOne({ roleCode: String(roleCode).toUpperCase(), status: 'ACTIVE' });
      if (!nextRoleDoc) {
        throw createValidationError(`Role '${roleCode}' is invalid.`);
      }
      await this.validateRoleLimit(schoolId, nextRoleDoc.roleCode, userId);

      if (user.roleCode === 'ADMIN') {
        const remainingAdmins = await UserInfo.countDocuments({
          schoolId,
          roleCode: 'ADMIN',
          status: 'ACTIVE',
          userId: { $ne: userId }
        });
        if (remainingAdmins < 1) {
          throw createValidationError('Cannot change role of the last remaining School Administrator.');
        }
      }
    }

    // Enforce Admin Confirmation Code (Section 4)
    await ConfirmationCodeService.verifyAndConsume({
      adminUserId: adminUser.userId,
      schoolId,
      action: 'EDIT_USER',
      targetRecordId: userId,
      code: confirmationCode
    });

    const prevSnapshot = {
      fullName: employee.fullName,
      email: user.email,
      mobileNumber: employee.mobileNumber,
      designation: employee.designation,
      roleCode: user.roleCode
    };

    if (emailChanged) {
      user.email = nextEmail;
      employee.email = nextEmail;
    }
    if (nextRoleDoc) {
      user.roleRef = nextRoleDoc._id;
      user.roleCode = nextRoleDoc.roleCode;
      user.roleName = nextRoleDoc.roleName;
    }
    employee.fullName = nameCheck.value;
    employee.mobileNumber = mobileCheck.value;
    if (designation !== undefined && String(designation).trim()) {
      employee.designation = String(designation).trim();
    }
    if (address !== undefined) {
      employee.address = String(address).trim();
    }
    if (qualification !== undefined) {
      employee.qualification = String(qualification).trim();
    }

    await employee.save();
    await user.save();

    if (emailTokenDoc) {
      await EmailVerificationService.consumeVerifiedTokens([emailTokenDoc._id]);
    }

    if (adminUser) {
      await AuditLogService.log({
        schoolRef: user.schoolRef,
        schoolId,
        module: 'USERS',
        entityType: 'UserInfo',
        entityId: user.userId,
        action: 'USER_UPDATED',
        details: `Updated user account '${user.userId}' (${employee.fullName})`,
        previousValue: prevSnapshot,
        newValue: {
          fullName: employee.fullName,
          email: user.email,
          mobileNumber: employee.mobileNumber,
          designation: employee.designation,
          roleCode: user.roleCode
        },
        user: adminUser
      });
    }

    // Section 5 notifications:
    // In-app: Admin who did it + affected user
    // Email: Both (if email changed, notify old AND new address!)
    const actorName = adminUser?.employeeRef?.fullName || adminUser?.fullName || adminUser?.userId || 'Admin';
    const notifUsers = [adminUser, user];
    await NotificationService.createInAppForUsers({
      schoolRef: user.schoolRef,
      schoolId,
      users: notifUsers,
      title: 'User Account Updated',
      message: `Account details for ${employee.fullName} (${user.userId}) were updated by ${actorName}.`,
      type: 'info',
      actorUser: adminUser
    });

    const emailFailures = [];
    const emailTargets = new Map();
    if (adminUser?.email) {
      emailTargets.set(adminUser.email.toLowerCase(), { to: adminUser.email, name: actorName, userId: adminUser.userId });
    }
    if (emailChanged) {
      emailTargets.set(oldEmail, { to: oldEmail, name: employee.fullName, userId: user.userId, isOldEmail: true });
      emailTargets.set(nextEmail, { to: nextEmail, name: employee.fullName, userId: user.userId, isNewEmail: true });
    } else if (user.email) {
      emailTargets.set(user.email.toLowerCase(), { to: user.email, name: employee.fullName, userId: user.userId });
    }

    for (const target of emailTargets.values()) {
      const extraNote = emailChanged
        ? target.isOldEmail
          ? `<p>The email address on this account has been changed from <strong>${oldEmail}</strong> to <strong>${nextEmail}</strong>.</p>`
          : target.isNewEmail
            ? `<p>Your account email address has been updated from <strong>${oldEmail}</strong> to <strong>${nextEmail}</strong>.</p>`
            : `<p>The user's email address was changed from <strong>${oldEmail}</strong> to <strong>${nextEmail}</strong>.</p>`
        : '';

      const res = await NotificationService.sendInfoEmailWithTracking({
        schoolRef: user.schoolRef,
        schoolId,
        to: target.to,
        recipientName: target.name,
        recipientUserId: target.userId,
        subject: `[DMMS] Account Updated - ${user.userId}`,
        title: 'User Account Updated',
        bodyHtml: `<p>Hello <strong>${target.name}</strong>,</p><p>Account details for <strong>${employee.fullName}</strong> (<code>${user.userId}</code>) were updated by <strong>${actorName}</strong>.</p>${extraNote}`,
        eventType: 'USER_UPDATED',
        actorUser: adminUser
      });
      if (!res.success && !res.skipped) emailFailures.push(res);
    }

    return {
      user: {
        userId: user.userId,
        fullName: employee.fullName,
        email: user.email,
        mobileNumber: employee.mobileNumber,
        designation: employee.designation,
        roleCode: user.roleCode,
        roleName: user.roleName,
        status: user.status
      },
      emailFailures
    };
  }

  /**
   * Request confirmation code for user actions (EDIT_USER, DEACTIVATE_USER, DELETE_USER)
   */
  static async requestConfirmationCode({ adminUser, school, action, targetUserId }) {
    if (!['EDIT_USER', 'DEACTIVATE_USER', 'DELETE_USER'].includes(action)) {
      throw createValidationError('Invalid action for confirmation code.');
    }

    if (['DEACTIVATE_USER', 'DELETE_USER'].includes(action) && adminUser.userId === targetUserId) {
      throw createValidationError(`Administrators cannot ${action === 'DELETE_USER' ? 'delete' : 'deactivate'} their own account.`);
    }

    const targetUser = await UserInfo.findOne({ schoolId: adminUser.schoolId, userId: targetUserId }).populate('employeeRef');
    if (!targetUser) {
      throw createValidationError('Target user not found.', null, 404);
    }

    if (['DEACTIVATE_USER', 'DELETE_USER'].includes(action) && targetUser.roleCode === 'ADMIN') {
      const activeAdmins = await UserInfo.countDocuments({
        schoolId: adminUser.schoolId,
        roleCode: 'ADMIN',
        status: 'ACTIVE',
        userId: { $ne: targetUserId }
      });
      if (activeAdmins < 1) {
        throw createValidationError('Operation denied: school must retain at least one active School Administrator.');
      }
    }

    return ConfirmationCodeService.requestCode({
      adminUser,
      school,
      action,
      recordType: 'USER',
      targetRecordId: targetUserId,
      targetLabel: `${targetUser.employeeRef?.fullName || targetUser.userId} (${targetUser.userId})`
    });
  }

  /**
   * Deactivate User (requires confirmation code)
   * Dispatches Section 5 notifications (in-app & email: Admin who did it + affected user).
   */
  static async deactivateUser({ adminUser, schoolId, targetUserId, confirmationCode }) {
    if (adminUser.userId === targetUserId) {
      throw createValidationError('Administrators cannot deactivate their own account.');
    }

    const targetUser = await UserInfo.findOne({ schoolId, userId: targetUserId }).populate('employeeRef');
    if (!targetUser) {
      throw createValidationError('Target user not found.', null, 404);
    }

    if (targetUser.roleCode === 'ADMIN') {
      const activeAdmins = await UserInfo.countDocuments({
        schoolId,
        roleCode: 'ADMIN',
        status: 'ACTIVE',
        userId: { $ne: targetUserId }
      });
      if (activeAdmins < 1) {
        throw createValidationError('Cannot deactivate the last remaining School Administrator.');
      }
    }

    await ConfirmationCodeService.verifyAndConsume({
      adminUserId: adminUser.userId,
      schoolId,
      action: 'DEACTIVATE_USER',
      targetRecordId: targetUserId,
      code: confirmationCode
    });

    targetUser.status = 'INACTIVE';
    await targetUser.save();

    await AuditLogService.log({
      schoolRef: targetUser.schoolRef,
      schoolId,
      module: 'USERS',
      entityType: 'UserInfo',
      entityId: targetUser.userId,
      action: 'USER_DEACTIVATED',
      details: `Deactivated user account '${targetUserId}' (${targetUser.roleCode})`,
      previousValue: { status: 'ACTIVE' },
      newValue: { status: 'INACTIVE' },
      user: adminUser
    });

    const actorName = adminUser.employeeRef?.fullName || adminUser.fullName || adminUser.userId;
    const targetName = targetUser.employeeRef?.fullName || targetUser.userId;

    await NotificationService.createInAppForUsers({
      schoolRef: targetUser.schoolRef,
      schoolId,
      users: [adminUser, targetUser],
      title: 'User Account Deactivated',
      message: `Account for ${targetName} (${targetUser.userId}) was deactivated by ${actorName}.`,
      type: 'warning',
      actorUser: adminUser
    });

    const emailFailures = [];
    for (const recipient of [
      { to: adminUser.email, name: actorName, userId: adminUser.userId },
      { to: targetUser.email, name: targetName, userId: targetUser.userId }
    ]) {
      if (!recipient.to) continue;
      const res = await NotificationService.sendInfoEmailWithTracking({
        schoolRef: targetUser.schoolRef,
        schoolId,
        to: recipient.to,
        recipientName: recipient.name,
        recipientUserId: recipient.userId,
        subject: `[DMMS] Account Deactivated - ${targetUser.userId}`,
        title: 'User Account Deactivated',
        headerColor: '#ea580c',
        bodyHtml: `<p>Hello <strong>${recipient.name}</strong>,</p><p>The DMMS account for <strong>${targetName}</strong> (<code>${targetUser.userId}</code>) has been deactivated by <strong>${actorName}</strong>.</p>`,
        eventType: 'USER_DEACTIVATED',
        actorUser: adminUser
      });
      if (!res.success && !res.skipped) emailFailures.push(res);
    }

    return {
      success: true,
      message:
        emailFailures.length > 0
          ? `User account '${targetUserId}' deactivated, but ${emailFailures.length} notification email(s) could not be sent.`
          : `User account '${targetUserId}' has been deactivated.`,
      emailFailures
    };
  }

  /**
   * Activate User
   */
  static async activateUser({ schoolId, targetUserId, adminUser = null }) {
    const targetUser = await UserInfo.findOne({ schoolId, userId: targetUserId });
    if (!targetUser) {
      throw createValidationError('User not found.', null, 404);
    }

    const prevStatus = targetUser.status;
    targetUser.status = 'ACTIVE';
    await targetUser.save();

    if (adminUser) {
      await AuditLogService.log({
        schoolRef: targetUser.schoolRef,
        schoolId,
        module: 'USERS',
        entityType: 'UserInfo',
        entityId: targetUser.userId,
        action: 'USER_ACTIVATED',
        details: `Activated user account '${targetUserId}' (${targetUser.roleCode})`,
        previousValue: { status: prevStatus },
        newValue: { status: 'ACTIVE' },
        user: adminUser
      });
    }

    return {
      success: true,
      message: `User account '${targetUserId}' has been activated.`
    };
  }

  /**
   * Delete User (requires confirmation code and safety checks)
   */
  static async deleteUser({ adminUser, schoolId, targetUserId, confirmationCode }) {
    if (adminUser.userId === targetUserId) {
      throw createValidationError('Administrators cannot delete their own account.');
    }

    const targetUser = await UserInfo.findOne({ schoolId, userId: targetUserId });
    if (!targetUser) {
      throw createValidationError('Target user not found.', null, 404);
    }

    if (targetUser.roleCode === 'ADMIN') {
      const activeAdmins = await UserInfo.countDocuments({
        schoolId,
        roleCode: 'ADMIN',
        status: 'ACTIVE',
        userId: { $ne: targetUserId }
      });
      if (activeAdmins < 1) {
        throw createValidationError('Cannot delete the last remaining School Administrator.');
      }
    }

    const classAssigned = await ClassInfo.findOne({ schoolId, classTeacherRef: targetUser.employeeRef });
    if (classAssigned) {
      throw createValidationError(`Cannot delete user: assigned as Class Teacher for '${classAssigned.className}'. Reassign the class teacher first.`);
    }

    const sectionAssigned = await SectionInfo.findOne({ schoolId, sectionTeacherRef: targetUser.employeeRef });
    if (sectionAssigned) {
      throw createValidationError(`Cannot delete user: assigned as Section Teacher for '${sectionAssigned.sectionName}' (${sectionAssigned.className}). Reassign the section teacher first.`);
    }

    await ConfirmationCodeService.verifyAndConsume({
      adminUserId: adminUser.userId,
      schoolId,
      action: 'DELETE_USER',
      targetRecordId: targetUserId,
      code: confirmationCode
    });

    await EmployeeInfo.deleteOne({ _id: targetUser.employeeRef });
    await UserInfo.deleteOne({ _id: targetUser._id });

    await AuditLogService.log({
      schoolRef: targetUser.schoolRef,
      schoolId,
      module: 'USERS',
      entityType: 'UserInfo',
      entityId: targetUser.userId,
      action: 'USER_DELETED',
      details: `Deleted user account '${targetUserId}' (${targetUser.roleCode})`,
      previousValue: { userId: targetUser.userId, email: targetUser.email, roleCode: targetUser.roleCode },
      newValue: null,
      user: adminUser
    });

    return {
      success: true,
      message: `User account '${targetUserId}' and employee record have been deleted.`
    };
  }
}

module.exports = AdminUserService;
