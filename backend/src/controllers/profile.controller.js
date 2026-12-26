const UserInfo = require('../models/userInfo.model');
const EmployeeInfo = require('../models/employeeInfo.model');
const SchoolInfo = require('../models/schoolInfo.model');
const PasswordService = require('../services/password.service');
const TeacherAccessService = require('../services/teacherAccess.service');
const { validatePersonName, validateMobileNumber } = require('../utils/validation');
const fs = require('fs');
const path = require('path');

class ProfileController {
  /**
   * Get Current User Profile
   */
  static async getProfile(req, res, next) {
    try {
      const user = await UserInfo.findById(req.user._id).populate('roleRef');
      const employee = await EmployeeInfo.findById(user.employeeRef);
      const school = await SchoolInfo.findOne({ schoolId: user.schoolId });
      const teachingAccess = await TeacherAccessService.getTeacherAccessContext(user);

      return res.json({
        success: true,
        profile: {
          userId: user.userId,
          email: user.email,
          roleCode: user.roleCode,
          roleName: user.roleName,
          status: user.status,
          isFirstLogin: user.isFirstLogin,
          mustChangePassword: user.mustChangePassword,
          lastLogin: user.lastLogin,
          teachingAccess,

          // Employee Details
          fullName: employee ? employee.fullName : '',
          mobileNumber: employee ? employee.mobileNumber : '',
          designation: employee ? employee.designation : '',
          profileImage: employee && employee.profileImage ? employee.profileImage : null,
          signatureUrl: employee && employee.signatureUrl ? employee.signatureUrl : null,
          address: employee ? employee.address : '',
          qualification: employee ? employee.qualification : '',
          joiningDate: employee ? employee.joiningDate : null,

          // School Details
          school: school ? {
            schoolId: school.schoolId,
            schoolName: school.schoolName,
            schoolCode: school.schoolCode,
            email: school.email,
            mobileNumber: school.mobileNumber
          } : null
        }
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Update Permitted Profile Details
   */
  static async updateProfile(req, res, next) {
    try {
      const { fullName, mobileNumber, address, qualification } = req.body;

      const nameCheck = validatePersonName(fullName, 'Full name');
      const mobileCheck = validateMobileNumber(mobileNumber, 'Mobile number');
      const fieldErrors = {};
      if (!nameCheck.valid) fieldErrors.fullName = nameCheck.message;
      if (!mobileCheck.valid) fieldErrors.mobileNumber = mobileCheck.message;
      if (Object.keys(fieldErrors).length > 0) {
        return res.status(400).json({
          success: false,
          fieldErrors,
          message: Object.values(fieldErrors)[0]
        });
      }

      const employee = await EmployeeInfo.findById(req.user.employeeRef);
      if (!employee) {
        return res.status(404).json({ success: false, message: 'Employee profile record not found.' });
      }

      employee.fullName = nameCheck.value;
      employee.mobileNumber = mobileCheck.value;
      if (address !== undefined) employee.address = address.trim();
      if (qualification !== undefined) employee.qualification = qualification.trim();

      await employee.save();

      return res.json({
        success: true,
        message: 'Profile updated successfully.',
        employee: {
          fullName: employee.fullName,
          mobileNumber: employee.mobileNumber,
          designation: employee.designation,
          address: employee.address,
          qualification: employee.qualification,
          profileImage: employee.profileImage
        }
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Upload / Update Profile Image
   */
  static async uploadProfileImage(req, res, next) {
    try {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: 'Please select an image file to upload.'
        });
      }

      const employee = await EmployeeInfo.findById(req.user.employeeRef);
      if (!employee) {
        return res.status(404).json({ success: false, message: 'Employee profile record not found.' });
      }

      // If user had an existing custom uploaded image, delete the old file
      if (employee.profileImage) {
        const oldPath = path.join(__dirname, '../../uploads/profiles', path.basename(employee.profileImage));
        if (fs.existsSync(oldPath)) {
          try {
            fs.unlinkSync(oldPath);
          } catch (e) {
            console.warn('[ProfileImage] Could not delete old image file:', e.message);
          }
        }
      }

      const imageRelativeUrl = `/uploads/profiles/${req.file.filename}`;
      employee.profileImage = imageRelativeUrl;
      await employee.save();

      return res.json({
        success: true,
        message: 'Profile image updated successfully.',
        profileImage: imageRelativeUrl
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Change Own Password
   */
  static async changePassword(req, res, next) {
    try {
      const { currentPassword, newPassword, confirmPassword } = req.body;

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

      const user = await UserInfo.findById(req.user._id);
      if (!user) {
        return res.status(404).json({ success: false, message: 'User not found.' });
      }

      const isCurrentValid = await PasswordService.comparePassword(currentPassword, user.passwordHash);
      if (!isCurrentValid) {
        return res.status(400).json({
          success: false,
          message: 'The current password entered is incorrect.'
        });
      }

      const isSame = await PasswordService.comparePassword(newPassword, user.passwordHash);
      if (isSame) {
        return res.status(400).json({
          success: false,
          message: 'New password cannot be the same as your current password.'
        });
      }

      const newHash = await PasswordService.hashPassword(newPassword);
      user.passwordHash = newHash;
      user.mustChangePassword = false;
      user.isFirstLogin = false;
      await user.save();

      return res.json({
        success: true,
        message: 'Password changed successfully.'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Upload / Replace E-Signature (TEACHER and HEAD_TEACHER)
   */
  static async uploadSignature(req, res, next) {
    try {
      if (!['TEACHER', 'HEAD_TEACHER'].includes(req.user.roleCode)) {
        if (req.file?.path && fs.existsSync(req.file.path)) {
          try { fs.unlinkSync(req.file.path); } catch (e) {}
        }
        return res.status(403).json({
          success: false,
          message: 'Only Teachers and Head Teachers can manage marksheet e-signatures.'
        });
      }

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: 'Please select a signature image file (JPG, JPEG, or PNG) to upload.'
        });
      }

      const employee = await EmployeeInfo.findById(req.user.employeeRef);
      if (!employee) {
        return res.status(404).json({ success: false, message: 'Employee profile record not found.' });
      }

      if (employee.signatureUrl) {
        const oldPath = path.join(__dirname, '../../uploads/signatures', path.basename(employee.signatureUrl));
        if (fs.existsSync(oldPath)) {
          try { fs.unlinkSync(oldPath); } catch (e) {}
        }
      }

      const signatureUrl = `/uploads/signatures/${req.file.filename}`;
      employee.signatureUrl = signatureUrl;
      await employee.save();

      return res.json({
        success: true,
        message: 'E-Signature uploaded successfully.',
        signatureUrl
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Delete E-Signature (TEACHER and HEAD_TEACHER)
   */
  static async deleteSignature(req, res, next) {
    try {
      if (!['TEACHER', 'HEAD_TEACHER'].includes(req.user.roleCode)) {
        return res.status(403).json({
          success: false,
          message: 'Only Teachers and Head Teachers can manage marksheet e-signatures.'
        });
      }

      const employee = await EmployeeInfo.findById(req.user.employeeRef);
      if (!employee) {
        return res.status(404).json({ success: false, message: 'Employee profile record not found.' });
      }

      if (employee.signatureUrl) {
        const oldPath = path.join(__dirname, '../../uploads/signatures', path.basename(employee.signatureUrl));
        if (fs.existsSync(oldPath)) {
          try { fs.unlinkSync(oldPath); } catch (e) {}
        }
      }

      employee.signatureUrl = null;
      await employee.save();

      return res.json({
        success: true,
        message: 'E-Signature removed successfully.'
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = ProfileController;
