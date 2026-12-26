const SchoolInfo = require('../models/schoolInfo.model');
const fs = require('fs');
const path = require('path');
const {
  validateSchoolName,
  validatePersonName,
  validateMobileNumber,
  validateSchoolContactNumber,
  checkEmailDomainMx,
  validateDesignation,
  createValidationError
} = require('../utils/validation');

class SchoolProfileService {
  /**
   * Helper to format sanitized school profile response
   */
  static formatProfile(school) {
    return {
      _id: school._id,
      schoolId: school.schoolId,
      schoolCode: school.schoolCode,
      schoolName: school.schoolName,
      establishedYear: school.establishedYear,
      email: school.email,
      mobileNumber: school.mobileNumber,
      address: school.address,
      websiteUrl: school.websiteUrl || '',
      contactPersons: school.contactPersons || [],
      schoolLogoUrl: school.schoolLogoUrl || '',
      status: school.status,
      createdAt: school.createdAt,
      updatedAt: school.updatedAt
    };
  }

  /**
   * Get School Profile by School ID
   */
  static async getSchoolProfile(schoolId) {
    if (!schoolId) {
      const err = new Error('School ID is required.');
      err.statusCode = 400;
      throw err;
    }

    const school = await SchoolInfo.findOne({ schoolId: schoolId.toUpperCase().trim() });
    if (!school) {
      const err = new Error('School profile not found.');
      err.statusCode = 404;
      throw err;
    }

    return this.formatProfile(school);
  }

  /**
   * Update School Profile Details
   * Strictly enforces that schoolId, email, passwordHash, and schoolCode are immutable.
   */
  static async updateSchoolProfile(schoolId, updateData = {}) {
    if (!schoolId) {
      const err = new Error('School ID is required.');
      err.statusCode = 400;
      throw err;
    }

    const school = await SchoolInfo.findOne({ schoolId: schoolId.toUpperCase().trim() });
    if (!school) {
      const err = new Error('School profile not found.');
      err.statusCode = 404;
      throw err;
    }

    const {
      schoolName,
      establishedYear,
      mobileNumber,
      address,
      websiteUrl,
      contactPersons,
      schoolLogoUrl
    } = updateData;

    const fieldErrors = {};

    // 1. Validate School Name (must contain letters; digits allowed)
    const sNameCheck = validateSchoolName(schoolName, 'School name');
    if (!sNameCheck.valid) fieldErrors.schoolName = sNameCheck.message;

    // 2. Validate Established Year
    const currentYear = new Date().getFullYear();
    const estYearNum = parseInt(establishedYear, 10);
    if (isNaN(estYearNum) || estYearNum < 1800 || estYearNum > currentYear) {
      fieldErrors.establishedYear = `Established year must be a valid year between 1800 and ${currentYear}.`;
    }

    // 3. Validate School Contact Number (valid mobile OR 11-digit STD landline starting 0)
    const sContactCheck = validateSchoolContactNumber(mobileNumber, 'School contact number');
    if (!sContactCheck.valid) fieldErrors.mobileNumber = sContactCheck.message;

    // 4. Validate Address
    if (!address || typeof address !== 'string' || !address.trim()) {
      fieldErrors.address = 'School address is required.';
    }

    // 5. Validate Contact Persons (Must be between 2 and 3)
    const validatedContactPersons = [];
    if (!contactPersons || !Array.isArray(contactPersons) || contactPersons.length < 2 || contactPersons.length > 3) {
      fieldErrors.contactPersons = 'School must have between 2 and 3 contact persons.';
    } else {
      for (let i = 0; i < contactPersons.length; i++) {
        const cp = contactPersons[i] || {};
        const nameCheck = validatePersonName(cp.fullName, `Contact person #${i + 1} full name`);
        if (!nameCheck.valid) fieldErrors[`contactPersons.${i}.fullName`] = nameCheck.message;

        const emailCheck = await checkEmailDomainMx(cp.email);
        if (!emailCheck.valid) fieldErrors[`contactPersons.${i}.email`] = emailCheck.message;

        const mobCheck = validateMobileNumber(cp.mobileNumber, `Contact person #${i + 1} mobile number`);
        if (!mobCheck.valid) fieldErrors[`contactPersons.${i}.mobileNumber`] = mobCheck.message;

        const desigCheck = validateDesignation(cp.designation, cp.specifyPosition);
        if (!desigCheck.valid) fieldErrors[`contactPersons.${i}.designation`] = desigCheck.message;

        validatedContactPersons.push({
          _id: cp._id,
          fullName: nameCheck.value,
          email: emailCheck.value,
          mobileNumber: mobCheck.value,
          designation: desigCheck.value
        });
      }
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw createValidationError(Object.values(fieldErrors)[0], fieldErrors, 400);
    }

    // Apply allowed updates
    school.schoolName = sNameCheck.value;
    school.establishedYear = estYearNum;
    school.mobileNumber = sContactCheck.value;
    school.address = address.trim();
    school.websiteUrl = websiteUrl ? websiteUrl.trim() : '';
    school.contactPersons = validatedContactPersons;

    if (typeof schoolLogoUrl === 'string') {
      school.schoolLogoUrl = schoolLogoUrl.trim();
    }

    // Save
    await school.save();

    return this.formatProfile(school);
  }

  /**
   * Upload / Replace School Logo
   */
  static async uploadSchoolLogo(schoolId, file) {
    if (!schoolId) {
      const err = new Error('School ID is required.');
      err.statusCode = 400;
      throw err;
    }

    if (!file) {
      const err = new Error('Please select an image file to upload.');
      err.statusCode = 400;
      throw err;
    }

    const school = await SchoolInfo.findOne({ schoolId: schoolId.toUpperCase().trim() });
    if (!school) {
      // Remove uploaded file if school doesn't exist
      try {
        fs.unlinkSync(file.path);
      } catch (e) {}
      const err = new Error('School profile not found.');
      err.statusCode = 404;
      throw err;
    }

    // If an existing logo is stored on disk, remove it safely
    if (school.schoolLogoUrl && school.schoolLogoUrl.startsWith('/uploads/logos/')) {
      const oldFileName = path.basename(school.schoolLogoUrl);
      const oldPath = path.join(__dirname, '../../uploads/logos', oldFileName);
      if (fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch (unlinkErr) {
          console.warn('[SchoolProfile] Could not delete old logo:', unlinkErr.message);
        }
      }
    }

    const logoUrl = `/uploads/logos/${file.filename}`;
    school.schoolLogoUrl = logoUrl;
    await school.save();

    return {
      schoolLogoUrl: logoUrl
    };
  }
}

module.exports = SchoolProfileService;
