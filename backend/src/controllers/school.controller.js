const SchoolInfo = require('../models/schoolInfo.model');
const EmployeeInfo = require('../models/employeeInfo.model');
const RoleInfo = require('../models/roleInfo.model');
const UserInfo = require('../models/userInfo.model');
const AcademicYearInfo = require('../models/academicYearInfo.model');
const NotificationInfo = require('../models/notificationInfo.model');
const SchoolIdService = require('../services/schoolId.service');
const UserIdService = require('../services/userId.service');
const PasswordService = require('../services/password.service');
const EmailService = require('../services/email.service');
const AuthService = require('../services/auth.service');
const EmailVerificationService = require('../services/emailVerification.service');
const NotificationService = require('../services/notification.service');
const { runWithTransactionFallback } = require('../utils/dbTransaction');
const {
  validateSchoolName,
  validatePersonName,
  validateMobileNumber,
  validateSchoolContactNumber,
  validateEmailFormat,
  checkEmailDomainMx,
  validateDesignation,
  createValidationError
} = require('../utils/validation');

class SchoolController {
  static _formatWaitDuration(seconds) {
    const secs = Math.max(1, Math.ceil(Number(seconds) || 0));
    if (secs >= 60) {
      const mins = Math.ceil(secs / 60);
      return `${mins} minute${mins === 1 ? '' : 's'}`;
    }
    return `${secs} second${secs === 1 ? '' : 's'}`;
  }

  static _redactSensitive(text) {
    if (!text) return '';
    return String(text)
      .replace(/(password|pass|pwd|secret|token|code)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
      .replace(/\b\d{6}\b/g, '[CODE]')
      .replace(/:\/\/[^@\s]+@/g, '://[REDACTED]@');
  }

  static _logRegistrationFailure(req, error, statusCode) {
    console.error('[SchoolRegistration Error]', {
      method: req.method,
      path: req.originalUrl,
      statusCode,
      name: error?.name || 'Error',
      code: error?.code || null,
      message: SchoolController._redactSensitive(error?.message || ''),
      ...(statusCode >= 500 && error?.stack ? { stack: SchoolController._redactSensitive(error.stack) } : {})
    });
  }

  static _handleRegistrationError(req, res, error) {
    const emailFailureCodes = new Set([
      'EMAIL_NOT_CONFIGURED',
      'EMAIL_CONFIG_MISSING',
      'EMAIL_DAILY_LIMIT_EXCEEDED',
      'EMAIL_AUTH_FAILED',
      'EMAIL_TIMEOUT',
      'EMAIL_SERVER_UNAVAILABLE',
      'EMAIL_RECIPIENT_ERROR',
      'EMAIL_SEND_FAILED'
    ]);

    // Race condition duplicate key errors on DB unique indexes
    if (error?.code === 11000) {
      const dupField = error?.keyValue ? Object.keys(error.keyValue)[0] : '';
      SchoolController._logRegistrationFailure(req, error, 409);
      if (dupField === 'email') {
        const msg =
          'This email address is already registered to a school. Please use a different email address or sign in on the School Login page.';
        return res.status(409).json({
          success: false,
          code: 'SCHOOL_EMAIL_ALREADY_REGISTERED',
          field: 'email',
          fieldErrors: { email: msg },
          message: msg
        });
      }
      return res.status(409).json({
        success: false,
        code: 'REGISTRATION_CONFLICT',
        message: 'We could not finish registering your school because of a temporary conflict. Please try submitting again.'
      });
    }

    // Explicit SMTP / email sending failure (preserve statusCode such as 502/503/504/400/429)
    if (emailFailureCodes.has(error?.code)) {
      const status = error.statusCode || 503;
      SchoolController._logRegistrationFailure(req, error, status);
      const emailMsg = "We couldn't send an email to this address. Please check it and try again.";
      const body = {
        success: false,
        code: error.code,
        message: emailMsg
      };
      if (error.fieldErrors) {
        const mappedFields = {};
        for (const key of Object.keys(error.fieldErrors)) {
          mappedFields[key] = emailMsg;
        }
        body.fieldErrors = mappedFields;
        const firstField = Object.keys(mappedFields)[0];
        if (firstField) body.field = firstField;
      }
      return res.status(status).json(body);
    }

    const status = Number(error?.statusCode);
    const isClientError = Number.isInteger(status) && status >= 400 && status < 500;
    const looksInternal = /smtp|econn|enotfound|etimedout|stack|mongo|cast to objectid|syntaxerror|typeerror|referenceerror/i.test(
      String(error?.message || '')
    );

    if (isClientError && !looksInternal) {
      const body = {
        success: false,
        message: error.message || 'Please check the highlighted information and try again.'
      };
      if (error.code && typeof error.code === 'string') body.code = error.code;
      if (error.fieldErrors) {
        body.fieldErrors = error.fieldErrors;
        const firstField = Object.keys(error.fieldErrors)[0];
        if (firstField) body.field = firstField;
      }
      if (error.suggestion) body.suggestion = error.suggestion;
      if (error.suggestedDomain) body.suggestedDomain = error.suggestedDomain;
      if (error.isTypo) body.isTypo = true;
      if (error.retryAfterSeconds) body.retryAfterSeconds = error.retryAfterSeconds;
      if (error.remainingAttempts !== undefined) body.remainingAttempts = error.remainingAttempts;
      return res.status(status).json(body);
    }

    // Unexpected server / database / runtime error: log safely & never leak internals
    const finalStatus = Number.isInteger(status) && status >= 500 ? status : 500;
    SchoolController._logRegistrationFailure(req, error, finalStatus);
    return res.status(finalStatus).json({
      success: false,
      code: 'REGISTRATION_UNEXPECTED_ERROR',
      message: 'Something went wrong while registering your school. Please try again.'
    });
  }

  /**
   * Public Email Validation (format + typo suggestion + MX lookup)
   */
  static async validateEmail(req, res, next) {
    try {
      const { email, checkMx = true } = req.body || {};
      const fmt = validateEmailFormat(email);
      if (!fmt.valid) {
        return res.status(400).json({
          success: false,
          valid: false,
          email: fmt.value,
          suggestion: fmt.suggestion || null,
          suggestedDomain: fmt.suggestedDomain || null,
          isTypo: Boolean(fmt.isTypo),
          message: fmt.message
        });
      }

      if (!checkMx) {
        return res.json({ success: true, valid: true, email: fmt.value });
      }

      const mx = await checkEmailDomainMx(fmt.value);
      if (!mx.valid) {
        return res.status(400).json({
          success: false,
          valid: false,
          email: mx.value,
          code: mx.code || 'NO_MX_RECORDS',
          message: mx.message
        });
      }

      return res.json({
        success: true,
        valid: true,
        email: mx.value,
        message: 'Email format and mail domain look valid.'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Send 6-digit verification code during school registration
   * purpose: 'SCHOOL_REG_SCHOOL' | 'SCHOOL_REG_CONTACT' | 'SCHOOL_REG_ADMIN'
   */
  static async sendRegistrationCode(req, res) {
    try {
      const { email, purpose, sessionKey, recipientName } = req.body || {};
      const targetFieldKey = purpose === 'SCHOOL_REG_ADMIN' ? 'adminEmail' : 'email';
      const allowedPurposes = ['SCHOOL_REG_SCHOOL', 'SCHOOL_REG_CONTACT', 'SCHOOL_REG_ADMIN'];
      if (!allowedPurposes.includes(purpose)) {
        const msg = 'We could not identify which email field you are verifying. Please refresh the page and try again.';
        return res.status(400).json({
          success: false,
          field: targetFieldKey,
          fieldErrors: { [targetFieldKey]: msg },
          message: msg
        });
      }
      if (!sessionKey || String(sessionKey).trim().length < 8) {
        const msg = 'Your registration session has expired. Please refresh the page and try again.';
        return res.status(400).json({
          success: false,
          field: targetFieldKey,
          fieldErrors: { [targetFieldKey]: msg },
          message: msg
        });
      }

      const fmt = validateEmailFormat(email);
      if (!fmt.valid) {
        const msg = fmt.isTypo
          ? `Did you mean ${fmt.suggestedDomain}? Click the suggestion or check the email spelling.`
          : 'Please enter a valid email address (for example, name@school.edu) and try again.';
        return res.status(400).json({
          success: false,
          suggestion: fmt.suggestion || null,
          suggestedDomain: fmt.suggestedDomain || null,
          isTypo: Boolean(fmt.isTypo),
          field: targetFieldKey,
          fieldErrors: { [targetFieldKey]: msg },
          message: msg
        });
      }

      if (purpose === 'SCHOOL_REG_SCHOOL') {
        const existingSchool = await SchoolInfo.findOne({ email: fmt.value });
        if (existingSchool) {
          const msg =
            'This email address is already registered to a school. Please use a different email address or sign in on the School Login page.';
          return res.status(409).json({
            success: false,
            code: 'SCHOOL_EMAIL_ALREADY_REGISTERED',
            field: 'email',
            fieldErrors: { email: msg },
            message: msg
          });
        }
      }
      if (purpose === 'SCHOOL_REG_ADMIN') {
        const existingAdmin = await UserInfo.findOne({ email: fmt.value });
        if (existingAdmin) {
          const msg =
            'This email address is already used by an existing user account. Please enter a different email address.';
          return res.status(409).json({
            success: false,
            code: 'ADMIN_EMAIL_ALREADY_REGISTERED',
            field: 'adminEmail',
            fieldErrors: { adminEmail: msg },
            message: msg
          });
        }
      }

      const result = await EmailVerificationService.sendVerificationCode({
        email: fmt.value,
        purpose,
        sessionKey: String(sessionKey).trim(),
        recipientName: recipientName ? String(recipientName).trim() : 'User'
      });

      return res.json(result);
    } catch (error) {
      if (error?.code === 'RESEND_COOLDOWN' && error.retryAfterSeconds) {
        const waitText = SchoolController._formatWaitDuration(error.retryAfterSeconds);
        error.message = `Too many resend requests. Please wait ${waitText} before requesting a new code.`;
      }
      return SchoolController._handleRegistrationError(req, res, error);
    }
  }

  /**
   * Verify 6-digit verification code during school registration
   */
  static async verifyRegistrationCode(req, res) {
    try {
      const { email, purpose, code, sessionKey } = req.body || {};
      const allowedPurposes = ['SCHOOL_REG_SCHOOL', 'SCHOOL_REG_CONTACT', 'SCHOOL_REG_ADMIN'];
      if (!allowedPurposes.includes(purpose)) {
        const msg = 'We could not verify this email field. Please refresh the page and try again.';
        return res.status(400).json({
          success: false,
          field: 'code',
          fieldErrors: { code: msg },
          message: msg
        });
      }

      const result = await EmailVerificationService.verifyCode({
        email,
        purpose,
        code,
        sessionKey: String(sessionKey || '').trim()
      });

      return res.json(result);
    } catch (error) {
      if (error?.code === 'INVALID_OTP_FORMAT') {
        error.message = 'Please enter all 6 digits of the verification code sent to your email.';
      } else if (error?.code === 'OTP_EXPIRED' || error?.code === 'OTP_ALREADY_USED') {
        error.message = 'This code has expired. Please request a new one.';
      } else if (error?.code === 'OTP_INCORRECT') {
        error.message = 'That code is incorrect. Please check and try again.';
      } else if (error?.code === 'OTP_TOO_MANY_ATTEMPTS') {
        error.statusCode = 429;
        if (error.retryAfterSeconds) {
          const waitText = SchoolController._formatWaitDuration(error.retryAfterSeconds);
          error.message = `Too many incorrect attempts. Please wait ${waitText} and request a new code.`;
        } else {
          error.message = 'Too many incorrect attempts. Please request a new code and try again.';
        }
      }
      if (!error.fieldErrors && Number(error?.statusCode) >= 400 && Number(error?.statusCode) < 500) {
        error.fieldErrors = { code: error.message };
      }
      return SchoolController._handleRegistrationError(req, res, error);
    }
  }

  /**
   * Check uniqueness of email / mobile
   */
  static async checkUniqueness(req, res, next) {
    try {
      const { email, type } = req.body;
      if (!email) {
        return res.status(400).json({ success: false, message: 'Email is required for verification.' });
      }

      const fmt = validateEmailFormat(email);
      if (!fmt.valid) {
        return res.status(400).json({
          success: false,
          isAvailable: false,
          suggestion: fmt.suggestion || null,
          message: fmt.message
        });
      }

      if (type === 'school') {
        const existing = await SchoolInfo.findOne({ email: fmt.value });
        return res.json({ success: true, isAvailable: !existing, email: fmt.value });
      } else if (type === 'admin') {
        const existing = await UserInfo.findOne({ email: fmt.value });
        return res.json({ success: true, isAvailable: !existing, email: fmt.value });
      }

      return res.status(400).json({ success: false, message: 'Invalid verification type.' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Complete 4-Step School Registration
   */
  static async registerSchool(req, res) {
    try {
      const {
        schoolName,
        establishedYear,
        email: schoolEmail,
        mobileNumber: schoolMobile,
        address,
        websiteUrl,
        schoolEmailVerificationToken,
        verificationSessionKey,
        contactPersons,
        adminFullName,
        adminEmail,
        adminMobile,
        termsAccepted
      } = req.body || {};

      const fieldErrors = {};

      // 1. Validate School Details
      const sNameCheck = validateSchoolName(schoolName, 'School full name');
      if (!sNameCheck.valid) {
        fieldErrors.schoolName = !String(schoolName || '').trim()
          ? 'Please enter the school full name.'
          : !/[A-Za-z]/.test(String(schoolName || '').trim())
            ? 'School full name must include letters (e.g. "School No. 12"). Please enter a valid school name.'
            : 'School full name must be at least 2 characters long. Please enter the complete name.';
      }

      const estYearNum = parseInt(establishedYear, 10);
      const currentYear = new Date().getFullYear();
      if (isNaN(estYearNum) || estYearNum < 1800 || estYearNum > currentYear) {
        fieldErrors.establishedYear = `Please enter an established year between 1800 and ${currentYear}.`;
      }

      const sContactCheck = validateSchoolContactNumber(schoolMobile, 'Official contact number');
      if (!sContactCheck.valid) {
        fieldErrors.mobileNumber = !String(schoolMobile || '').trim()
          ? 'Please enter the official school contact number.'
          : 'Please enter a valid 10-digit mobile number (starting with 6–9) or an 11-digit STD landline starting with 0.';
      }

      const cleanAddress = typeof address === 'string' ? address.trim() : '';
      if (!cleanAddress) {
        fieldErrors.address = 'Please enter the complete school address (street, city, and PIN code).';
      }

      const sEmailMx = await checkEmailDomainMx(schoolEmail);
      if (!sEmailMx.valid) {
        fieldErrors.email = sEmailMx.isTypo
          ? `Did you mean ${sEmailMx.suggestedDomain}? Please check the school email address.`
          : sEmailMx.message || 'Please enter a valid official school email address.';
      }

      // 2. Validate Contact Persons (2 to 3)
      if (!Array.isArray(contactPersons) || contactPersons.length < 2 || contactPersons.length > 3) {
        fieldErrors.contactPersons = 'Please add between 2 and 3 contact persons before continuing.';
      }

      const normalizedContacts = [];
      if (Array.isArray(contactPersons)) {
        for (let i = 0; i < contactPersons.length; i++) {
          const cp = contactPersons[i] || {};
          const cpName = validatePersonName(cp.fullName, `Contact person #${i + 1} full name`);
          if (!cpName.valid) {
            fieldErrors[`contactPersons.${i}.fullName`] = !String(cp.fullName || '').trim()
              ? `Please enter contact person #${i + 1}'s full name.`
              : `Contact person #${i + 1}'s name must contain only letters (at least 2 characters). Please correct it.`;
          }

          const cpEmailMx = await checkEmailDomainMx(cp.email);
          if (!cpEmailMx.valid) {
            fieldErrors[`contactPersons.${i}.email`] = cpEmailMx.isTypo
              ? `Did you mean ${cpEmailMx.suggestedDomain}? Please check contact person #${i + 1}'s email.`
              : cpEmailMx.message || `Please enter a valid email address for contact person #${i + 1}.`;
          }

          const cpMobile = validateMobileNumber(cp.mobileNumber, `Contact person #${i + 1} mobile number`);
          if (!cpMobile.valid) {
            fieldErrors[`contactPersons.${i}.mobileNumber`] = !String(cp.mobileNumber || '').trim()
              ? `Please enter a mobile number for contact person #${i + 1}.`
              : `Please enter a valid 10-digit mobile number starting with 6–9 for contact person #${i + 1}.`;
          }

          const cpDesig = validateDesignation(cp.designation, cp.specifyPosition);
          if (!cpDesig.valid) {
            fieldErrors[`contactPersons.${i}.designation`] =
              cp.designation === 'Other'
                ? `Please specify contact person #${i + 1}'s position (must contain letters).`
                : `Please select a designation for contact person #${i + 1}.`;
          }

          normalizedContacts.push({
            fullName: cpName.value,
            email: cpEmailMx.value,
            mobileNumber: cpMobile.value,
            designation: cpDesig.value,
            emailVerificationToken: cp.emailVerificationToken || ''
          });
        }
      }

      // 3. Validate Administrator
      const aNameCheck = validatePersonName(adminFullName, 'Administrator full name');
      if (!aNameCheck.valid) {
        fieldErrors.adminFullName = !String(adminFullName || '').trim()
          ? 'Please enter the Administrator full name.'
          : 'Administrator name must contain only letters (at least 2 characters). Please correct it.';
      }

      const aEmailMx = await checkEmailDomainMx(adminEmail);
      if (!aEmailMx.valid) {
        fieldErrors.adminEmail = aEmailMx.isTypo
          ? `Did you mean ${aEmailMx.suggestedDomain}? Please check the Administrator email.`
          : aEmailMx.message || 'Please enter a valid email address for the Administrator.';
      }

      const aMobileCheck = validateMobileNumber(adminMobile, 'Administrator mobile number');
      if (!aMobileCheck.valid) {
        fieldErrors.adminMobile = !String(adminMobile || '').trim()
          ? 'Please enter the Administrator mobile number.'
          : 'Please enter a valid 10-digit mobile number starting with 6–9 for the Administrator.';
      }

      if (!termsAccepted) {
        fieldErrors.termsAccepted = 'Please tick the Terms and Conditions box to complete school registration.';
      }

      if (Object.keys(fieldErrors).length > 0) {
        const firstMsg = Object.values(fieldErrors)[0];
        throw createValidationError(firstMsg, fieldErrors, 400);
      }

      const cleanSchoolEmail = sEmailMx.value;
      const cleanSchoolPhone = sContactCheck.value;
      const cleanAdminEmail = aEmailMx.value;
      const cleanAdminPhone = aMobileCheck.value;
      const normName = (val) => String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');

      // 4. Duplicate Prevention Checks (collect all conflicts with fieldErrors attached)
      const dupErrors = {};
      for (let i = 0; i < normalizedContacts.length; i++) {
        const cpA = normalizedContacts[i];
        if (cleanSchoolEmail === cpA.email && !dupErrors[`contactPersons.${i}.email`]) {
          dupErrors[`contactPersons.${i}.email`] =
            'This email is already used as the School email. Please enter a different email.';
        }
        if (cleanSchoolPhone === cpA.mobileNumber && !dupErrors[`contactPersons.${i}.mobileNumber`]) {
          dupErrors[`contactPersons.${i}.mobileNumber`] =
            'This mobile number is already used as the Official School Contact Number. Please enter a different number.';
        }
        for (let j = i + 1; j < normalizedContacts.length; j++) {
          const cpB = normalizedContacts[j];
          if (cpA.email === cpB.email && !dupErrors[`contactPersons.${j}.email`]) {
            dupErrors[`contactPersons.${j}.email`] =
              `This email is already used for Contact Person ${i + 1}. Please enter a different email.`;
          }
          if (cpA.mobileNumber === cpB.mobileNumber && !dupErrors[`contactPersons.${j}.mobileNumber`]) {
            dupErrors[`contactPersons.${j}.mobileNumber`] =
              `This mobile number is already used for Contact Person ${i + 1}. Please enter a different number.`;
          }
          if (normName(cpA.fullName) === normName(cpB.fullName) && !dupErrors[`contactPersons.${j}.fullName`]) {
            dupErrors[`contactPersons.${j}.fullName`] =
              `This full name is already used for Contact Person ${i + 1}. Please enter a different person.`;
          }
        }
      }

      if (cleanSchoolEmail === cleanAdminEmail) {
        dupErrors.adminEmail = 'This email is already used as the School email. Please enter a different email.';
      }
      if (cleanSchoolPhone === cleanAdminPhone) {
        dupErrors.adminMobile =
          'This mobile number is already used as the Official School Contact Number. Please enter a different number.';
      }
      for (let i = 0; i < normalizedContacts.length; i++) {
        const cpA = normalizedContacts[i];
        if (cleanAdminEmail === cpA.email && !dupErrors.adminEmail) {
          dupErrors.adminEmail = `This email is already used for Contact Person ${i + 1}. Please enter a different email.`;
        }
        if (cleanAdminPhone === cpA.mobileNumber && !dupErrors.adminMobile) {
          dupErrors.adminMobile =
            `This mobile number is already used for Contact Person ${i + 1}. Please enter a different number.`;
        }
        if (normName(aNameCheck.value) === normName(cpA.fullName) && !dupErrors.adminFullName) {
          dupErrors.adminFullName =
            `This full name is already used for Contact Person ${i + 1}. Please enter the Administrator's full name.`;
        }
      }

      if (Object.keys(dupErrors).length > 0) {
        const firstDupMsg = Object.values(dupErrors)[0];
        throw createValidationError(firstDupMsg, dupErrors, 400);
      }

      // 5. Require Verified 6-Digit Codes for School Email and Each Contact Person Email
      const sessionKey = String(verificationSessionKey || '').trim();
      const verifiedTokenIds = [];

      const schoolTokenDoc = await EmailVerificationService.checkVerifiedToken({
        email: cleanSchoolEmail,
        purpose: 'SCHOOL_REG_SCHOOL',
        verificationToken: schoolEmailVerificationToken,
        sessionKey
      });
      if (!schoolTokenDoc) {
        const msg = 'Official school email verification is missing or has expired. Please request a new 6-digit code and verify it.';
        throw createValidationError(
          msg,
          { email: msg },
          400,
          { code: 'VERIFICATION_TOKEN_INVALID' }
        );
      }
      verifiedTokenIds.push(schoolTokenDoc._id);

      for (let i = 0; i < normalizedContacts.length; i++) {
        const cp = normalizedContacts[i];
        const cpTokenDoc = await EmailVerificationService.checkVerifiedToken({
          email: cp.email,
          purpose: 'SCHOOL_REG_CONTACT',
          verificationToken: cp.emailVerificationToken,
          sessionKey
        });
        if (!cpTokenDoc) {
          const msg = `Contact person #${i + 1}'s email verification is missing or has expired. Please request a new 6-digit code and verify it.`;
          throw createValidationError(
            msg,
            { [`contactPersons.${i}.email`]: msg },
            400,
            { code: 'VERIFICATION_TOKEN_INVALID' }
          );
        }
        verifiedTokenIds.push(cpTokenDoc._id);
      }

      // 6. Uniqueness Checks against DB
      const existingSchool = await SchoolInfo.findOne({ email: cleanSchoolEmail });
      if (existingSchool) {
        const msg =
          'This email address is already registered to a school. Please use a different email address or sign in on the School Login page.';
        throw createValidationError(
          msg,
          { email: msg },
          409,
          { code: 'SCHOOL_EMAIL_ALREADY_REGISTERED' }
        );
      }

      const existingAdmin = await UserInfo.findOne({ email: cleanAdminEmail });
      if (existingAdmin) {
        const msg =
          'This email address is already used by an existing user account. Please enter a different email address for the Administrator.';
        throw createValidationError(
          msg,
          { adminEmail: msg },
          409,
          { code: 'ADMIN_EMAIL_ALREADY_REGISTERED' }
        );
      }

      // 7. Generate Credentials
      const { schoolCode, schoolId } = await SchoolIdService.generateUniqueSchoolId(sNameCheck.value);
      const rawSchoolPassword = PasswordService.generateSecurePassword(10);
      const schoolPasswordHash = await PasswordService.hashPassword(rawSchoolPassword);

      const adminId = await UserIdService.generateUniqueUserId(aNameCheck.value, schoolCode);
      let rawAdminPassword = PasswordService.generateSecurePassword(10);
      while (rawAdminPassword === rawSchoolPassword) {
        rawAdminPassword = PasswordService.generateSecurePassword(10);
      }
      const adminPasswordHash = await PasswordService.hashPassword(rawAdminPassword);

      // 8. Persist inside MongoDB transaction (or compensating rollback on standalone MongoDB)
      //    AND send essential credential emails before committing — if either fails, nothing is saved!
      let savedSchool = null;
      let savedAdminEmployee = null;
      let savedAdminUser = null;
      let savedAcademicYear = null;
      let savedNotification = null;

      await runWithTransactionFallback(
        async (session) => {
          const opts = session ? { session } : {};

          const newSchool = new SchoolInfo({
            schoolId,
            schoolCode,
            schoolName: sNameCheck.value,
            establishedYear: estYearNum,
            email: cleanSchoolEmail,
            mobileNumber: cleanSchoolPhone,
            address: cleanAddress,
            websiteUrl: websiteUrl ? String(websiteUrl).trim() : '',
            passwordHash: schoolPasswordHash,
            contactPersons: normalizedContacts.map((cp) => ({
              fullName: cp.fullName,
              email: cp.email,
              mobileNumber: cp.mobileNumber,
              designation: cp.designation
            })),
            termsAccepted: true,
            termsAcceptedAt: new Date(),
            status: 'ACTIVE'
          });
          savedSchool = await newSchool.save(opts);

          const adminEmployee = new EmployeeInfo({
            schoolRef: savedSchool._id,
            schoolId: savedSchool.schoolId,
            fullName: aNameCheck.value,
            email: cleanAdminEmail,
            mobileNumber: cleanAdminPhone,
            designation: 'School Administrator',
            joiningDate: new Date()
          });
          savedAdminEmployee = await adminEmployee.save(opts);

          let adminRole = await RoleInfo.findOne({ roleCode: 'ADMIN' }, null, opts);
          if (!adminRole) {
            const roleDoc = new RoleInfo({
              roleCode: 'ADMIN',
              roleName: 'School Administrator',
              description: 'Primary administrator for school setup, users, and credentials'
            });
            adminRole = await roleDoc.save(opts);
          }

          const adminUser = new UserInfo({
            userId: adminId,
            schoolRef: savedSchool._id,
            schoolId: savedSchool.schoolId,
            employeeRef: savedAdminEmployee._id,
            roleRef: adminRole._id,
            roleCode: 'ADMIN',
            roleName: 'School Administrator',
            email: cleanAdminEmail,
            passwordHash: adminPasswordHash,
            isFirstLogin: true,
            mustChangePassword: true,
            status: 'ACTIVE'
          });
          savedAdminUser = await adminUser.save(opts);

          const yrStart = currentYear;
          const yrEnd = currentYear + 1;
          const defaultYearCode = `${yrStart}-${yrEnd}`;
          const ayDoc = new AcademicYearInfo({
            schoolRef: savedSchool._id,
            schoolId: savedSchool.schoolId,
            yearCode: defaultYearCode,
            yearName: `Academic Year ${defaultYearCode}`,
            startDate: new Date(yrStart, 5, 1),
            endDate: new Date(yrEnd, 4, 31),
            isCurrent: true,
            status: 'ACTIVE'
          });
          savedAcademicYear = await ayDoc.save(opts);

          const notifDoc = new NotificationInfo({
            schoolRef: savedSchool._id,
            schoolId: savedSchool.schoolId,
            targetUserRef: savedAdminUser._id,
            targetUserId: savedAdminUser.userId,
            targetRoleCode: 'ADMIN',
            title: 'Welcome to DMMS!',
            message: `Welcome to Digital Marksheet Management System for ${savedSchool.schoolName}. Please complete your profile and update your default credentials.`,
            type: 'success'
          });
          savedNotification = await notifDoc.save(opts);

          // Essential credential emails — failure aborts transaction / triggers rollback so nothing remains
          const schoolMailResult = await EmailService.sendSchoolCredentials({
            schoolEmail: cleanSchoolEmail,
            schoolName: sNameCheck.value,
            schoolId,
            schoolPassword: rawSchoolPassword
          });
          if (!schoolMailResult.success) {
            throw createValidationError(
              "We couldn't send the login credentials to the school email address. Registration was not saved. Check the spelling and try again.",
              { email: "Couldn't deliver email to this address." },
              schoolMailResult.statusCode || 503,
              { code: schoolMailResult.code || 'EMAIL_SEND_FAILED' }
            );
          }

          const adminMailResult = await EmailService.sendAdminCredentials({
            adminEmail: cleanAdminEmail,
            adminName: aNameCheck.value,
            schoolName: sNameCheck.value,
            schoolId,
            adminId,
            adminPassword: rawAdminPassword
          });
          if (!adminMailResult.success) {
            throw createValidationError(
              "We couldn't send the login credentials to the administrator email address. Registration was not saved. Check the spelling and try again.",
              { adminEmail: "Couldn't deliver email to this address." },
              adminMailResult.statusCode || 503,
              { code: adminMailResult.code || 'EMAIL_SEND_FAILED' }
            );
          }

          await EmailVerificationService.consumeVerifiedTokens(verifiedTokenIds, session);
        },
        async () => {
          await Promise.allSettled([
            savedNotification ? NotificationInfo.deleteOne({ _id: savedNotification._id }) : Promise.resolve(),
            savedAcademicYear ? AcademicYearInfo.deleteOne({ _id: savedAcademicYear._id }) : Promise.resolve(),
            savedAdminUser ? UserInfo.deleteOne({ _id: savedAdminUser._id }) : Promise.resolve(),
            savedAdminEmployee ? EmployeeInfo.deleteOne({ _id: savedAdminEmployee._id }) : Promise.resolve(),
            savedSchool ? SchoolInfo.deleteOne({ _id: savedSchool._id }) : Promise.resolve()
          ]);
        }
      );

      return res.status(201).json({
        success: true,
        message: 'School registered. Login credentials have been emailed to the school and administrator addresses.',
        data: {
          schoolId: savedSchool.schoolId,
          schoolName: savedSchool.schoolName,
          adminId: savedAdminUser.userId,
          emailDeliveryStatus: 'DELIVERED'
        }
      });
    } catch (error) {
      return SchoolController._handleRegistrationError(req, res, error);
    }
  }

  /**
   * School Authentication (School Login)
   */
  static async login(req, res, next) {
    try {
      const { schoolId, password } = req.body || {};

      if (!schoolId || !password) {
        return res.status(400).json({
          success: false,
          message: 'Both School ID and Password are required.'
        });
      }

      const school = await SchoolInfo.findOne({ schoolId: String(schoolId).toUpperCase().trim() });
      if (!school) {
        return res.status(401).json({
          success: false,
          message: 'The entered credentials are incorrect. Please try again.'
        });
      }

      if (school.status !== 'ACTIVE') {
        return res.status(403).json({
          success: false,
          message: 'This school account is currently inactive. Please contact support.'
        });
      }

      const isMatch = await PasswordService.comparePassword(password, school.passwordHash);
      if (!isMatch) {
        return res.status(401).json({
          success: false,
          message: 'The entered credentials are incorrect. Please try again.'
        });
      }

      const schoolToken = AuthService.generateSchoolToken(school);

      return res.json({
        success: true,
        message: 'School authentication successful.',
        schoolToken,
        school: {
          schoolId: school.schoolId,
          schoolName: school.schoolName,
          schoolCode: school.schoolCode,
          email: school.email,
          schoolLogoUrl: school.schoolLogoUrl || '',
          mustChangePassword: school.mustChangePassword
        }
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * School Forgot Password
   */
  static async forgotPassword(req, res, next) {
    try {
      const { identifier } = req.body || {};
      if (!identifier || !String(identifier).trim()) {
        return res.status(400).json({
          success: false,
          message: 'Please provide either School ID or registered school email.'
        });
      }

      const clean = String(identifier).trim();
      const school = await SchoolInfo.findOne({
        $or: [
          { schoolId: clean.toUpperCase() },
          { email: clean.toLowerCase() }
        ]
      });

      if (!school) {
        return res.status(404).json({
          success: false,
          message: 'No school found matching the provided details.'
        });
      }

      const tempPassword = PasswordService.generateSecurePassword(10);
      const hash = await PasswordService.hashPassword(tempPassword);

      const mailResult = await EmailService.sendSchoolResetPassword({
        schoolEmail: school.email,
        schoolName: school.schoolName,
        schoolId: school.schoolId,
        tempPassword
      });

      if (!mailResult.success) {
        return res.status(mailResult.statusCode || 503).json({
          success: false,
          code: mailResult.code,
          message: "We couldn't send the reset password email. The password was not changed. Please try again later."
        });
      }

      school.passwordHash = hash;
      school.mustChangePassword = true;
      await school.save();

      return res.json({
        success: true,
        message: "A temporary password has been sent to the school's registered email address.",
        emailDelivered: true
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Change School Password (Only School Administrator permitted)
   * Emails every active user separately with the new password, creates an in-app notification WITHOUT the password,
   * never logs the password, and reports any failed recipients with a Retry option.
   */
  static async changeSchoolPassword(req, res, next) {
    try {
      const { currentPassword, newPassword, confirmPassword } = req.body || {};

      if (!req.user || req.user.roleCode !== 'ADMIN') {
        return res.status(403).json({
          success: false,
          message: 'Only the School Administrator is permitted to change the School Password.'
        });
      }

      if (!currentPassword || !newPassword || !confirmPassword) {
        return res.status(400).json({
          success: false,
          message: 'Current password, new password, and confirmation password are all required.'
        });
      }

      if (newPassword !== confirmPassword) {
        return res.status(400).json({
          success: false,
          message: 'The new passwords do not match.'
        });
      }

      const complexity = PasswordService.validatePasswordComplexity(newPassword);
      if (!complexity.isValid) {
        return res.status(400).json({
          success: false,
          message: complexity.error
        });
      }

      const school = await SchoolInfo.findOne({ schoolId: req.user.schoolId });
      if (!school) {
        return res.status(404).json({
          success: false,
          message: 'School not found.'
        });
      }

      const isCurrentMatch = await PasswordService.comparePassword(currentPassword, school.passwordHash);
      if (!isCurrentMatch) {
        return res.status(400).json({
          success: false,
          message: 'The current school password entered is incorrect.'
        });
      }

      const isSameAsCurrent = await PasswordService.comparePassword(newPassword, school.passwordHash);
      if (isSameAsCurrent) {
        return res.status(400).json({
          success: false,
          message: 'New password cannot be the same as the current school password.'
        });
      }

      const newHash = await PasswordService.hashPassword(newPassword);
      school.passwordHash = newHash;
      school.mustChangePassword = false;
      await school.save();

      // Notify every active user individually (never log the password; in-app omits password)
      const delivery = await NotificationService.notifySchoolPasswordChanged({
        school,
        newPassword,
        actorUser: {
          _id: req.user._id,
          userId: req.user.userId,
          roleCode: req.user.roleCode,
          fullName: req.employee?.fullName || req.user.userId
        }
      });

      const message =
        delivery.failedCount > 0
          ? `School password changed. Emailed ${delivery.sentCount} of ${delivery.totalRecipients} active user(s); ${delivery.failedCount} could not be reached.`
          : `School password changed and emailed to all ${delivery.sentCount} active user(s).`;

      return res.json({
        success: true,
        message,
        emailSummary: {
          totalRecipients: delivery.totalRecipients,
          sentCount: delivery.sentCount,
          failedCount: delivery.failedCount
        },
        emailFailures: delivery.emailFailures
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = SchoolController;
