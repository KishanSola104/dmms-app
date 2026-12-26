const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
require('dotenv').config();
const { createTransporter } = require('../config/mailer');

class EmailService {
  /**
   * Check whether required SMTP email configuration is present
   */
  static isEmailConfigured() {
    const sender = process.env.SMTP_EMAIL?.trim();
    const pass = process.env.SMTP_PASSWORD?.replace(/\s/g, '');
    return Boolean(sender && (pass || process.env.BREVO_API_KEY?.trim()));
  }

  /**
   * Classify email delivery errors into safe, user-friendly messages and HTTP status codes
   */
  static classifyEmailError(error) {
    const code = String(error?.code || '').toUpperCase();
    const responseCode = Number(error?.responseCode || 0);
    const errorDetails = `${error?.message || ''} ${error?.response || ''}`;

    // 1. Missing email configuration
    if (
      code === 'EMAIL_CONFIG_MISSING' ||
      /SMTP_EMAIL|SMTP_PASSWORD|not configured|missing in environment/i.test(errorDetails)
    ) {
      return {
        code: 'EMAIL_NOT_CONFIGURED',
        statusCode: 503,
        message: 'Email service is not configured. Please contact the system administrator to configure email settings before continuing.'
      };
    }

    // 2. Email sending limit / quota reached
    if (
      (responseCode === 550 && /5\.4\.5|Daily user sending limit exceeded/i.test(errorDetails)) ||
      /daily.*limit|sending limit|quota exceeded|rate limit|too many.*requests|4\.7\.0/i.test(errorDetails)
    ) {
      return {
        code: 'EMAIL_DAILY_LIMIT_EXCEEDED',
        statusCode: 429,
        message: 'The email sending limit has been reached. Please try again later or contact the system administrator.'
      };
    }

    // 3. Invalid email credentials / authentication failure
    if (
      code === 'EAUTH' ||
      responseCode === 535 ||
      responseCode === 534 ||
      /invalid login|username and password not accepted|authentication failed|badcredentials|invalid credentials/i.test(errorDetails)
    ) {
      return {
        code: 'EMAIL_AUTH_FAILED',
        statusCode: 502,
        message: 'Email authentication failed. Please contact the system administrator to verify the email configuration.'
      };
    }

    // 4. Email delivery timeout
    if (
      code === 'ETIMEDOUT' ||
      code === 'ESOCKET' && /timed?\s*out/i.test(errorDetails) ||
      /timed?\s*out|timeout/i.test(errorDetails)
    ) {
      return {
        code: 'EMAIL_TIMEOUT',
        statusCode: 504,
        message: 'The email request timed out. The operation was not completed. Please try again later.'
      };
    }

    // 5. Internet or SMTP server unavailable
    if (
      ['ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'ECONNABORTED', 'ESOCKET'].includes(code) ||
      responseCode === 421 ||
      /getaddrinfo|connect ECONNREFUSED|network|server unavailable|connection closed/i.test(errorDetails)
    ) {
      return {
        code: 'EMAIL_SERVER_UNAVAILABLE',
        statusCode: 503,
        message: 'Unable to send the email because the email server is currently unavailable. Please check the internet connection and try again.'
      };
    }

    // 6. Recipient email error
    if (
      code === 'EENVELOPE' ||
      [501, 550, 551, 552, 553].includes(responseCode) ||
      /no recipients|invalid address|recipient|user unknown|mailbox unavailable|relay access denied/i.test(errorDetails)
    ) {
      return {
        code: 'EMAIL_RECIPIENT_ERROR',
        statusCode: 400,
        message: "We couldn't send the email to this address. Check the spelling and try again."
      };
    }

    // 7. Generic email service error
    return {
      code: 'EMAIL_SEND_FAILED',
      statusCode: 502,
      message: "We couldn't send the email right now. Please check the address and try again later."
    };
  }

  /**
   * Build an Error object from a failed sendMail result
   */
  static createEmailError(mailResult) {
    const err = new Error(
      mailResult?.message ||
        'Unable to send the required email. The operation was not completed. Please try again later.'
    );
    err.statusCode = mailResult?.statusCode || 503;
    err.code = mailResult?.code || 'EMAIL_SEND_FAILED';
    return err;
  }

  /**
   * Send Email with HTML template
   */
  static async sendMail({ to, subject, html }) {
    try {
      if (!this.isEmailConfigured()) {
        const configErr = new Error('SMTP_EMAIL or SMTP_PASSWORD is missing in environment variables.');
        configErr.code = 'EMAIL_CONFIG_MISSING';
        throw configErr;
      }

      if (!to || !String(to).trim()) {
        const recipientErr = new Error('No recipients defined.');
        recipientErr.code = 'EENVELOPE';
        throw recipientErr;
      }

      const transporter = createTransporter();
      const sender = process.env.SMTP_EMAIL.trim();

      const info = await transporter.sendMail({
        from: `"DMMS Portal" <${sender}>`,
        to,
        subject,
        html
      });

      if (process.env.NODE_ENV !== 'production') {
        console.log(`[EmailService] Sent mail (MessageID: ${info.messageId})`);
      }

      return {
        success: true,
        messageId: info.messageId
      };
    } catch (error) {
      const classified = this.classifyEmailError(error);
      console.error(`[EmailService] Delivery failed [${classified.code}]`, error.message);

      return {
        success: false,
        code: classified.code,
        statusCode: classified.statusCode,
        retryable: true,
        message: classified.message
      };
    }
  }


  /**
   * Send School Credentials Email
   */
  static async sendSchoolCredentials({ schoolEmail, schoolName, schoolId, schoolPassword }) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const loginUrl = `${frontendUrl}/school-login`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #1e3a8a; padding: 24px; text-align: center; color: white;">
          <h1 style="margin: 0; font-size: 24px;">Digital Marksheet Management System</h1>
          <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">School Registration Confirmation &amp; Credentials</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <p>Dear Management of <strong>${schoolName}</strong>,</p>
          <p>Congratulations! Your school has been successfully registered on the DMMS platform.</p>
          
          <div style="background-color: #f8fafc; border-left: 4px solid #2563eb; padding: 16px; margin: 20px 0; border-radius: 4px;">
            <h3 style="margin-top: 0; color: #1e3a8a;">School Portal Credentials</h3>
            <p style="margin: 6px 0;"><strong>School Name:</strong> ${schoolName}</p>
            <p style="margin: 6px 0;"><strong>School ID:</strong> <span style="font-family: monospace; background: #e2e8f0; padding: 2px 6px; border-radius: 4px; font-size: 15px; font-weight: bold;">${schoolId}</span></p>
            <p style="margin: 6px 0;"><strong>School Password:</strong> <span style="font-family: monospace; background: #fee2e2; color: #991b1b; padding: 2px 6px; border-radius: 4px; font-size: 15px; font-weight: bold;">${schoolPassword}</span></p>
          </div>

          <h4 style="color: #1e293b; margin-bottom: 8px;">Instructions for Accessing Your School:</h4>
          <ol style="padding-left: 20px; margin-top: 4px;">
            <li>Visit the DMMS School Login page by clicking the button below.</li>
            <li>Enter your School ID and School Password.</li>
            <li>Once authenticated, staff members and administrators can proceed to User Login.</li>
          </ol>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${loginUrl}" style="background-color: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Go to School Login</a>
          </div>

          <p style="font-size: 13px; color: #64748b; margin-top: 24px;">
            <em>Security Notice: Please keep these credentials confidential. Only authorized school administrators should have access to the School Password.</em>
          </p>
        </div>
        <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0;">
          <p style="margin: 0;">Designed and Developed by <strong>Shreeji IT Solutions PVT. LTD.</strong></p>
          <p style="margin: 4px 0 0;">&copy; Digital Marksheet Management System</p>
        </div>
      </div>
    `;

    return await this.sendMail({
      to: schoolEmail,
      subject: `[DMMS] School Registration Credentials - ${schoolName} (${schoolId})`,
      html
    });
  }

  /**
   * Send Initial Administrator Credentials Email
   */
  static async sendAdminCredentials({ adminEmail, adminName, schoolName, schoolId, adminId, adminPassword }) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const loginUrl = `${frontendUrl}/school-login`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #0f766e; padding: 24px; text-align: center; color: white;">
          <h1 style="margin: 0; font-size: 24px;">Digital Marksheet Management System</h1>
          <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">Administrator Account Credentials</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <p>Dear <strong>${adminName}</strong>,</p>
          <p>You have been assigned as the <strong>School Administrator</strong> for <strong>${schoolName}</strong> on the DMMS platform.</p>
          
          <div style="background-color: #f8fafc; border-left: 4px solid #0f766e; padding: 16px; margin: 20px 0; border-radius: 4px;">
            <h3 style="margin-top: 0; color: #0f766e;">Your Administrator Login Details</h3>
            <p style="margin: 6px 0;"><strong>School Name:</strong> ${schoolName}</p>
            <p style="margin: 6px 0;"><strong>School ID:</strong> <span style="font-family: monospace; background: #e2e8f0; padding: 2px 6px; border-radius: 4px; font-weight: bold;">${schoolId}</span></p>
            <p style="margin: 6px 0;"><strong>Admin User ID:</strong> <span style="font-family: monospace; background: #e2e8f0; padding: 2px 6px; border-radius: 4px; font-size: 15px; font-weight: bold;">${adminId}</span></p>
            <p style="margin: 6px 0;"><strong>Initial Password:</strong> <span style="font-family: monospace; background: #fef3c7; color: #92400e; padding: 2px 6px; border-radius: 4px; font-size: 15px; font-weight: bold;">${adminPassword}</span></p>
          </div>

          <h4 style="color: #1e293b; margin-bottom: 8px;">Login Instructions:</h4>
          <ol style="padding-left: 20px; margin-top: 4px;">
            <li>First, authenticate the school using the <strong>School ID</strong> and <strong>School Password</strong>.</li>
            <li>On the subsequent User Login page, select role <strong>School Administrator</strong>.</li>
            <li>Enter your <strong>Admin User ID</strong> (or registered email) and initial password.</li>
            <li><strong>Important:</strong> Upon your first login, you will be prompted to set a new personal password.</li>
          </ol>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${loginUrl}" style="background-color: #0f766e; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Access DMMS Portal</a>
          </div>

          <p style="font-size: 13px; color: #64748b; margin-top: 24px;">
            <em>Security Warning: Never share your personal administrator password with anyone.</em>
          </p>
        </div>
        <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0;">
          <p style="margin: 0;">Designed and Developed by <strong>Shreeji IT Solutions PVT. LTD.</strong></p>
          <p style="margin: 4px 0 0;">&copy; Digital Marksheet Management System</p>
        </div>
      </div>
    `;

    return await this.sendMail({
      to: adminEmail,
      subject: `[DMMS] School Administrator Credentials - ${adminName} (${adminId})`,
      html
    });
  }

  /**
   * Send School Forgot Password Email
   */
  static async sendSchoolResetPassword({ schoolEmail, schoolName, schoolId, tempPassword }) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const loginUrl = `${frontendUrl}/school-login`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #b91c1c; padding: 24px; text-align: center; color: white;">
          <h1 style="margin: 0; font-size: 24px;">DMMS Security Notice</h1>
          <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">Temporary School Password Reset</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <p>Hello,</p>
          <p>A password reset was requested for school <strong>${schoolName}</strong> (School ID: <code>${schoolId}</code>).</p>
          
          <div style="background-color: #fef2f2; border-left: 4px solid #ef4444; padding: 16px; margin: 20px 0; border-radius: 4px;">
            <p style="margin: 4px 0;"><strong>Temporary Password:</strong> <span style="font-family: monospace; font-size: 16px; font-weight: bold; color: #b91c1c;">${tempPassword}</span></p>
          </div>

          <p>You can use this temporary password to authenticate your school. Upon login, your School Administrator should update this password immediately.</p>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${loginUrl}" style="background-color: #b91c1c; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Go to School Login</a>
          </div>
        </div>
        <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 12px; color: #64748b;">
          &copy; Digital Marksheet Management System | Shreeji IT Solutions PVT. LTD.
        </div>
      </div>
    `;

    return await this.sendMail({
      to: schoolEmail,
      subject: `[DMMS] Temporary School Password Reset - ${schoolId}`,
      html
    });
  }

  /**
   * Send User Forgot Password Email
   */
  static async sendUserResetPassword({ userEmail, userName, userId, tempPassword }) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const loginUrl = `${frontendUrl}/user-login`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #4338ca; padding: 24px; text-align: center; color: white;">
          <h1 style="margin: 0; font-size: 24px;">DMMS Password Reset</h1>
          <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">User Account Temporary Password</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <p>Dear <strong>${userName}</strong>,</p>
          <p>A temporary password has been generated for your account (User ID: <code>${userId}</code>).</p>
          
          <div style="background-color: #eef2ff; border-left: 4px solid #6366f1; padding: 16px; margin: 20px 0; border-radius: 4px;">
            <p style="margin: 4px 0;"><strong>Temporary Password:</strong> <span style="font-family: monospace; font-size: 16px; font-weight: bold; color: #4338ca;">${tempPassword}</span></p>
          </div>

          <p>Please log in using this temporary password. You will be required to change your password immediately upon login before accessing your dashboard.</p>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${loginUrl}" style="background-color: #4338ca; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Go to User Login</a>
          </div>
        </div>
        <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 12px; color: #64748b;">
          &copy; Digital Marksheet Management System | Shreeji IT Solutions PVT. LTD.
        </div>
      </div>
    `;

    return await this.sendMail({
      to: userEmail,
      subject: `[DMMS] Account Password Reset - ${userId}`,
      html
    });
  }

  /**
   * Send User Welcome Credentials Email (Module 2)
   */
  static async sendUserCredentials({ userEmail, userName, schoolName, schoolId, userId, tempPassword, roleName }) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const loginUrl = `${frontendUrl}/school-login`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #1e3a8a; padding: 24px; text-align: center; color: white;">
          <h1 style="margin: 0; font-size: 24px;">Digital Marksheet Management System</h1>
          <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">Welcome to ${schoolName}</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <p>Dear <strong>${userName}</strong>,</p>
          <p>An account has been created for you as <strong>${roleName}</strong> at <strong>${schoolName}</strong> on the DMMS platform.</p>
          
          <div style="background-color: #f8fafc; border-left: 4px solid #2563eb; padding: 16px; margin: 20px 0; border-radius: 4px;">
            <h3 style="margin-top: 0; color: #1e3a8a;">Your Login Credentials</h3>
            <p style="margin: 6px 0;"><strong>School ID:</strong> <span style="font-family: monospace; background: #e2e8f0; padding: 2px 6px; border-radius: 4px; font-weight: bold;">${schoolId}</span></p>
            <p style="margin: 6px 0;"><strong>User ID:</strong> <span style="font-family: monospace; background: #e2e8f0; padding: 2px 6px; border-radius: 4px; font-size: 15px; font-weight: bold;">${userId}</span></p>
            <p style="margin: 6px 0;"><strong>Temporary Password:</strong> <span style="font-family: monospace; background: #fef3c7; color: #92400e; padding: 2px 6px; border-radius: 4px; font-size: 15px; font-weight: bold;">${tempPassword}</span></p>
          </div>

          <h4 style="color: #1e293b; margin-bottom: 8px;">Login Instructions:</h4>
          <ol style="padding-left: 20px; margin-top: 4px;">
            <li>First, authenticate your school portal using the <strong>School ID</strong> and school password.</li>
            <li>On the User Login page, select your role: <strong>${roleName}</strong>.</li>
            <li>Enter your <strong>User ID</strong> (or email) and the temporary password above.</li>
            <li><strong>Mandatory:</strong> You will be required to choose a new permanent password on your first login.</li>
          </ol>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${loginUrl}" style="background-color: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Access DMMS Portal</a>
          </div>

          <p style="font-size: 13px; color: #64748b; margin-top: 24px;">
            <em>Security Warning: Please do not share your temporary password. Set your new password immediately.</em>
          </p>
        </div>
        <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0;">
          <p style="margin: 0;">Designed and Developed by <strong>Shreeji IT Solutions PVT. LTD.</strong></p>
          <p style="margin: 4px 0 0;">&copy; Digital Marksheet Management System</p>
        </div>
      </div>
    `;

    return await this.sendMail({
      to: userEmail,
      subject: `[DMMS] Account Credentials - ${userName} (${userId})`,
      html
    });
  }

  /**
   * Send Email Ownership Verification 6-digit Code
   */
  static async sendEmailVerificationCode({ to, recipientName = 'User', purposeLabel = 'Email Verification', code }) {
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #1e3a8a; padding: 24px; text-align: center; color: white;">
          <h1 style="margin: 0; font-size: 22px;">Verify Your Email Address</h1>
          <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">${purposeLabel}</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <p>Hello <strong>${recipientName}</strong>,</p>
          <p>Please use the 6-digit verification code below to confirm this email address on the DMMS platform:</p>
          <div style="background-color: #eff6ff; border: 1px solid #bfdbfe; padding: 20px; margin: 20px 0; border-radius: 8px; text-align: center;">
            <p style="margin: 0 0 8px; font-size: 12px; color: #1e40af; font-weight: bold; text-transform: uppercase; letter-spacing: 1px;">Verification Code</p>
            <div style="font-family: monospace; font-size: 32px; font-weight: bold; color: #1e3a8a; letter-spacing: 6px;">${code}</div>
            <p style="margin: 8px 0 0; font-size: 12px; color: #475569;">Valid for 10 minutes. Single use only.</p>
          </div>
          <p style="font-size: 13px; color: #64748b;">If you did not request this verification, you can safely ignore this email.</p>
        </div>
        <div style="background-color: #f1f5f9; padding: 14px; text-align: center; font-size: 12px; color: #64748b;">
          &copy; Digital Marksheet Management System | Shreeji IT Solutions PVT. LTD.
        </div>
      </div>
    `;

    return await this.sendMail({
      to,
      subject: `[DMMS] ${purposeLabel} Code`,
      html
    });
  }

  /**
   * Send School Password Changed Notification Email (contains new password — NEVER log it!)
   */
  static async sendSchoolPasswordChangedEmail({ to, recipientName = 'Staff Member', schoolName, schoolId, newPassword }) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const loginUrl = `${frontendUrl}/school-login`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #3730a3; padding: 24px; text-align: center; color: white;">
          <h1 style="margin: 0; font-size: 22px;">School Password Updated</h1>
          <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">${schoolName} (${schoolId})</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <p>Dear <strong>${recipientName}</strong>,</p>
          <p>The institutional <strong>School Password</strong> for <strong>${schoolName}</strong> has been updated by the School Administrator.</p>
          <div style="background-color: #eef2ff; border-left: 4px solid #4338ca; padding: 16px; margin: 20px 0; border-radius: 4px;">
            <p style="margin: 4px 0;"><strong>School ID:</strong> <span style="font-family: monospace; font-weight: bold;">${schoolId}</span></p>
            <p style="margin: 4px 0;"><strong>New School Password:</strong> <span style="font-family: monospace; font-size: 16px; font-weight: bold; color: #312e81;">${newPassword}</span></p>
          </div>
          <p>Please use this new School Password on the School Login page going forward.</p>
          <div style="text-align: center; margin: 24px 0;">
            <a href="${loginUrl}" style="background-color: #4338ca; color: white; padding: 10px 22px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Go to School Login</a>
          </div>
          <p style="font-size: 12px; color: #64748b;">Security Notice: Do not share this password outside authorized school staff.</p>
        </div>
        <div style="background-color: #f1f5f9; padding: 14px; text-align: center; font-size: 12px; color: #64748b;">
          &copy; Digital Marksheet Management System | Shreeji IT Solutions PVT. LTD.
        </div>
      </div>
    `;

    return await this.sendMail({
      to,
      subject: `[DMMS] School Password Updated - ${schoolName} (${schoolId})`,
      html
    });
  }

  /**
   * Send generic informational notice email
   */
  static async sendInfoNoticeEmail({ to, subject, title, bodyHtml, headerColor = '#1e3a8a' }) {
    const html = `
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

    return await this.sendMail({ to, subject, html });
  }

  /**
   * Send Admin Confirmation Code (OTP) for Sensitive Actions (Sections 4 & 8)
   */
  static async sendAdminConfirmationOtp({ adminEmail, adminName, schoolName, action, targetUserName, targetLabel, code }) {
    const actionMeta = {
      DELETE_USER: { title: 'User Account Deletion', desc: 'permanently DELETE user account', color: '#dc2626' },
      DEACTIVATE_USER: { title: 'User Account Deactivation', desc: 'DEACTIVATE user account', color: '#ea580c' },
      EDIT_USER: { title: 'User Account Update', desc: 'EDIT user account details for', color: '#2563eb' },
      CLASS_TEACHER_ASSIGN: { title: 'Class Teacher Allocation', desc: 'ASSIGN a Class Teacher to', color: '#2563eb' },
      CLASS_TEACHER_CHANGE: { title: 'Class Teacher Reallocation', desc: 'CHANGE the Class Teacher for', color: '#d97706' },
      CLASS_TEACHER_REMOVE: { title: 'Class Teacher Removal', desc: 'REMOVE the Class Teacher from', color: '#ea580c' },
      DEACTIVATE_CLASS: { title: 'Class Deactivation', desc: 'DEACTIVATE class', color: '#ea580c' },
      SECTION_TEACHER_ASSIGN: { title: 'Section Teacher Allocation', desc: 'ASSIGN a Section Teacher to', color: '#2563eb' },
      SECTION_TEACHER_CHANGE: { title: 'Section Teacher Reallocation', desc: 'CHANGE the Section Teacher for', color: '#d97706' },
      SECTION_TEACHER_REMOVE: { title: 'Section Teacher Removal', desc: 'REMOVE the Section Teacher from', color: '#ea580c' },
      DEACTIVATE_SECTION: { title: 'Section Deactivation', desc: 'DEACTIVATE section', color: '#ea580c' },
      EDIT_SUBJECT: { title: 'Subject Update', desc: 'EDIT subject', color: '#2563eb' },
      DEACTIVATE_SUBJECT: { title: 'Subject Deactivation', desc: 'DEACTIVATE subject', color: '#ea580c' },
      DELETE_GRADE: { title: 'Grade Band Deletion', desc: 'DELETE grade configuration', color: '#dc2626' },
      REOPEN_MARKSHEET: { title: 'Reopen Published Marksheet', desc: 'REOPEN published marksheet for', color: '#dc2626' }
    };

    const meta = actionMeta[action] || { title: 'Protected Admin Action', desc: 'perform the protected action on', color: '#ea580c' };
    const subjectLabel = targetLabel || targetUserName || 'selected record';

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: ${meta.color}; padding: 24px; text-align: center; color: white;">
          <h1 style="margin: 0; font-size: 22px;">Security Confirmation Required</h1>
          <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">${meta.title}</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <p>Dear Administrator <strong>${adminName}</strong>,</p>
          <p>You have initiated a protected action to <strong>${meta.desc}</strong> <strong>${subjectLabel}</strong> in <strong>${schoolName}</strong>.</p>
          
          <div style="background-color: #fef2f2; border: 1px solid #fecaca; padding: 20px; margin: 20px 0; border-radius: 8px; text-align: center;">
            <p style="margin: 0 0 8px; font-size: 13px; color: #991b1b; font-weight: bold; text-transform: uppercase; letter-spacing: 1px;">Your One-Time Confirmation Code</p>
            <div style="font-family: monospace; font-size: 32px; font-weight: bold; color: ${meta.color}; letter-spacing: 6px;">
              ${code}
            </div>
            <p style="margin: 8px 0 0; font-size: 12px; color: #7f1d1d;">This code is valid for 10 minutes, can only be used once, and allows up to 5 attempts.</p>
          </div>

          <p style="font-size: 13px; color: #64748b;">
            If you did not initiate this request, please change your administrator password immediately and contact support.
          </p>
        </div>
        <div style="background-color: #f1f5f9; padding: 14px; text-align: center; font-size: 12px; color: #64748b;">
          &copy; Digital Marksheet Management System | Shreeji IT Solutions PVT. LTD.
        </div>
      </div>
    `;

    return await this.sendMail({
      to: adminEmail,
      subject: `[DMMS Security Code] ${meta.title} Confirmation`,
      html
    });
  }
}

module.exports = EmailService;
