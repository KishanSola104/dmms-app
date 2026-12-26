const XLSX = require('xlsx');
const PDFDocument = require('pdfkit');
const mongoose = require('mongoose');
const StudentInfo = require('../models/studentInfo.model');
const StudentEnrollmentInfo = require('../models/studentEnrollmentInfo.model');
const StudentEnrollmentHistoryInfo = require('../models/studentEnrollmentHistoryInfo.model');
const StudentImportBatchInfo = require('../models/studentImportBatchInfo.model');
const AcademicYearInfo = require('../models/academicYearInfo.model');
const ClassInfo = require('../models/classInfo.model');
const SectionInfo = require('../models/sectionInfo.model');
const SchoolInfo = require('../models/schoolInfo.model');
const StudentService = require('./student.service');
const {
  validatePersonName,
  validateMobileNumber,
  validateEmailFormat,
  createValidationError
} = require('../utils/validation');
const { runWithTransactionFallback } = require('../utils/dbTransaction');

/**
 * Helper: Parse Excel Date (handles JS Date, serial numbers, YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY)
 */
function parseExcelDate(val) {
  if (!val && val !== 0) return null;
  if (val instanceof Date) {
    if (!isNaN(val.getTime())) {
      const y = val.getUTCFullYear();
      const m = String(val.getUTCMonth() + 1).padStart(2, '0');
      const d = String(val.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return null;
  }
  if (typeof val === 'number') {
    // Excel serial date code
    const ms = Math.round((val - 25569) * 86400 * 1000);
    const date = new Date(ms);
    if (!isNaN(date.getTime())) {
      const y = date.getUTCFullYear();
      const m = String(date.getUTCMonth() + 1).padStart(2, '0');
      const d = String(date.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return null;
  }
  const str = String(val).trim();
  if (!str) return null;

  // Check YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  const ymdMatch = str.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
  if (ymdMatch) {
    const y = parseInt(ymdMatch[1], 10);
    const m = parseInt(ymdMatch[2], 10);
    const d = parseInt(ymdMatch[3], 10);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Check DD-MM-YYYY or DD/MM/YYYY or DD.MM.YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10);
    const y = parseInt(dmyMatch[3], 10);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Fallback to standard Date.parse
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return null;
}

/**
 * Helper: Parse full name into firstName, middleName, lastName without losing any parts
 */
function parseStudentName(nameStr) {
  const trimmed = String(nameStr || '').trim();
  if (!trimmed) {
    return { firstName: '', middleName: '', lastName: '', fullName: '' };
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) {
    return {
      firstName: parts[0],
      middleName: '',
      lastName: '',
      fullName: parts[0]
    };
  }
  if (parts.length === 2) {
    return {
      firstName: parts[0],
      middleName: '',
      lastName: parts[1],
      fullName: trimmed
    };
  }
  return {
    firstName: parts[0],
    middleName: parts.slice(1, -1).join(' '),
    lastName: parts[parts.length - 1],
    fullName: trimmed
  };
}

class StudentImportExportService {
  /**
   * 1. Generate downloadable Excel Template
   */
  static generateImportTemplate(importType = 'NEW_ADMISSION') {
    const isNew = importType === 'NEW_ADMISSION';

    // Official 15-column format for NEW_ADMISSION
    const sampleHeaders = isNew
      ? [
          'ROLL NO.',
          'NAME',
          'CLASS',
          'SEC',
          'ADDRESS',
          'DATE OF BIRTH',
          'BLOOD GROUP',
          "FATHER'S NAME",
          'OCCUPATION',
          'CONTACT NO. OF FATHER',
          "MOTHER'S NAME",
          'OCCUPATION',
          'CONTACT NO. OF MOTHER',
          'RELIGION',
          'School Admission No'
        ]
      : [
          'Admission Number',
          'Class Name',
          'Section Name',
          'Roll Number',
          'Enrollment Date (YYYY-MM-DD)',
          'Remarks'
        ];

    const sampleRows = isNew
      ? [
          [
            '1',
            'Aarav Sharma',
            'Class 5',
            'Section A',
            '123 Park Street, City',
            '2012-05-15',
            'O+',
            'Rajesh Sharma',
            'Business',
            '9876500111',
            'Sunita Sharma',
            'Teacher',
            '9876500222',
            'Hinduism',
            'ADM-2026-0001'
          ],
          [
            '2',
            'Ananya Verma',
            'Class 5',
            'Section B',
            '45 Lake Road, City',
            '2012-08-20',
            'B+',
            'Vikram Verma',
            'Engineer',
            '9876500333',
            'Pooja Verma',
            'Doctor',
            '9876500444',
            'Hinduism',
            ''
          ]
        ]
      : [
          [
            'ADM-2026-0001',
            'Class 6',
            'Section A',
            '1',
            '2026-06-15',
            'Re-enrolling existing student in new year'
          ]
        ];

    const ws = XLSX.utils.aoa_to_sheet([sampleHeaders, ...sampleRows]);

    // Instructions sheet
    const instructions = isNew
      ? [
          ['DMMS - Student Import Instructions (Official School Format)'],
          [''],
          ['Import Type:', importType],
          ['Rules:'],
          ['1. ROLL NO.: Student roll number for the section (optional, must be unique within section if provided).'],
          ['2. NAME: Full student name (e.g. "Aarav Sharma" or single name "Aarav").'],
          ['3. CLASS: Class name (e.g. "Class 5" or "5"). Must match an active class in the school.'],
          ['4. SEC: Section name (e.g. "Section A" or "A"). Must belong to the specified class.'],
          ['5. ADDRESS: Student address (optional).'],
          ['6. DATE OF BIRTH: Date of birth (e.g. YYYY-MM-DD or DD/MM/YYYY). Must be a valid past date.'],
          ['7. BLOOD GROUP: Student blood group (optional, e.g. "O+", "A+").'],
          ["8. FATHER'S NAME: Father full name (optional)."],
          ['9. OCCUPATION: Father\'s occupation (first OCCUPATION column, optional).'],
          ['10. CONTACT NO. OF FATHER: Father\'s mobile/contact number (optional).'],
          ["11. MOTHER'S NAME: Mother full name (optional)."],
          ['12. OCCUPATION: Mother\'s occupation (second OCCUPATION column, optional).'],
          ['13. CONTACT NO. OF MOTHER: Mother\'s mobile/contact number (optional).'],
          ['14. RELIGION: Student religion (optional).'],
          ['15. School Admission No: Unique admission number (optional; leave blank to auto-generate).']
        ]
      : [
          ['DMMS - Student Import Instructions (Existing Student Enrollment)'],
          [''],
          ['Import Type:', importType],
          ['Rules:'],
          ['1. Admission Number is strictly mandatory to match the student master record.'],
          ['2. Class Name and Section Name must match existing active classes/sections in your school.'],
          ['3. Roll Number is optional. If provided, it must be unique in that section.']
        ];
    const wsInstructions = XLSX.utils.aoa_to_sheet(instructions);

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Student_Data');
    XLSX.utils.book_append_sheet(wb, wsInstructions, 'Instructions');

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  /**
   * 2. Parse and Preview Uploaded Excel File
   */
  static async parseAndPreviewImport({ schoolId, academicYearRef, importType, fileBuffer, fileName }) {
    const sId = schoolId.toUpperCase();
    if (!academicYearRef) {
      throw createValidationError('Target academic year is required for import.', null, 400);
    }
    if (!mongoose.Types.ObjectId.isValid(academicYearRef)) {
      throw createValidationError('Invalid academic year ID.', null, 400);
    }

    const academicYear = await AcademicYearInfo.findOne({ _id: academicYearRef, schoolId: sId });
    if (!academicYear) {
      throw createValidationError('Academic year not found in this school.', null, 404);
    }
    if (academicYear.status === 'COMPLETED') {
      throw createValidationError('Cannot import students into a completed academic year.', null, 400);
    }

    // Load all classes and sections in school for fast memory lookup
    const [allClasses, allSections] = await Promise.all([
      ClassInfo.find({ schoolId: sId, status: 'ACTIVE' }).lean(),
      SectionInfo.find({ schoolId: sId, status: 'ACTIVE' }).lean()
    ]);

    const classMap = new Map();
    allClasses.forEach((c) => {
      const name = c.className.toLowerCase().trim();
      const code = c.classCode.toLowerCase().trim();
      classMap.set(name, c);
      classMap.set(code, c);
      const nameWithoutPrefix = name.replace(/^class\s*/i, '').trim();
      if (nameWithoutPrefix) {
        classMap.set(nameWithoutPrefix, c);
        classMap.set(`class ${nameWithoutPrefix}`, c);
      }
      const codeWithoutPrefix = code.replace(/^[a-z]+-?/i, '').trim();
      if (codeWithoutPrefix) {
        classMap.set(codeWithoutPrefix, c);
      }
    });

    const sectionMap = new Map();
    allSections.forEach((s) => {
      const cIdStr = s.classRef.toString();
      const sName = s.sectionName.toLowerCase().trim();
      const sCode = s.sectionCode.toLowerCase().trim();
      sectionMap.set(`${cIdStr}_${sName}`, s);
      sectionMap.set(`${cIdStr}_${sCode}`, s);
      const nameWithoutSec = sName.replace(/^sec(tion)?\s*/i, '').trim();
      if (nameWithoutSec) {
        sectionMap.set(`${cIdStr}_${nameWithoutSec}`, s);
        sectionMap.set(`${cIdStr}_section ${nameWithoutSec}`, s);
        sectionMap.set(`${cIdStr}_sec ${nameWithoutSec}`, s);
      }
      const codeWithoutSec = sCode.replace(/^sec(tion)?-?/i, '').trim();
      if (codeWithoutSec) {
        sectionMap.set(`${cIdStr}_${codeWithoutSec}`, s);
      }
    });

    const findClass = (classNameInput) => {
      if (!classNameInput) return null;
      const trimmed = classNameInput.toLowerCase().trim();
      return (
        classMap.get(trimmed) ||
        classMap.get(`class ${trimmed}`) ||
        classMap.get(trimmed.replace(/^class\s*/i, '')) ||
        null
      );
    };

    const findSection = (matchedClass, sectionNameInput) => {
      if (!matchedClass || !sectionNameInput) return null;
      const cIdStr = matchedClass._id.toString();
      const trimmed = sectionNameInput.toLowerCase().trim();
      return (
        sectionMap.get(`${cIdStr}_${trimmed}`) ||
        sectionMap.get(`${cIdStr}_${trimmed.replace(/^sec(tion)?\s*/i, '')}`) ||
        sectionMap.get(`${cIdStr}_section ${trimmed}`) ||
        sectionMap.get(`${cIdStr}_sec ${trimmed}`) ||
        null
      );
    };

    // Read Excel Workbook
    const wb = XLSX.read(fileBuffer, { type: 'buffer', cellDates: true });
    const sheetName = wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', blankrows: false });

    if (!aoa || aoa.length <= 1) {
      throw createValidationError('The uploaded Excel file contains no data rows.', null, 400);
    }

    const headerRow = aoa[0] || [];
    const normalizedHeaders = headerRow.map((h) => String(h || '').trim().toUpperCase());

    // Determine format: official 15-column format vs legacy template
    const hasFirstName = normalizedHeaders.some((h) => h.includes('FIRST NAME'));
    const isOfficial =
      !hasFirstName &&
      (normalizedHeaders.includes('CLASS') ||
        normalizedHeaders.includes('SEC') ||
        normalizedHeaders.includes('ROLL NO.') ||
        normalizedHeaders.includes('ROLL NO'));

    const validRows = [];
    const invalidRows = [];
    const seenAdmNos = new Set();
    const seenRollMap = new Map(); // sectionId -> Set of rollNumbers

    const getCellStr = (val) => (val === undefined || val === null ? '' : String(val).trim());

    if (isOfficial) {
      // ---------------------------------------------------------
      // OFFICIAL 15-COLUMN FORMAT PARSER
      // ---------------------------------------------------------
      let rollNoCol = -1;
      let nameCol = -1;
      let classCol = -1;
      let secCol = -1;
      let addressCol = -1;
      let dobCol = -1;
      let bloodGroupCol = -1;
      let fatherNameCol = -1;
      let fatherOccCol = -1;
      let fatherContactCol = -1;
      let motherNameCol = -1;
      let motherOccCol = -1;
      let motherContactCol = -1;
      let religionCol = -1;
      let admNoCol = -1;

      for (let c = 0; c < headerRow.length; c++) {
        const h = String(headerRow[c] || '').trim().toUpperCase();
        if (h.includes('ROLL')) {
          rollNoCol = c;
        } else if (h === 'NAME' || h === 'STUDENT NAME') {
          nameCol = c;
        } else if (h === 'CLASS' || h === 'CLASS NAME') {
          classCol = c;
        } else if (h === 'SEC' || h === 'SECTION' || h === 'SECTION NAME') {
          secCol = c;
        } else if (h.includes('ADDRESS')) {
          addressCol = c;
        } else if (h.includes('BIRTH') || h === 'DOB') {
          dobCol = c;
        } else if (h.includes('BLOOD')) {
          bloodGroupCol = c;
        } else if (h.includes('FATHER') && h.includes('NAME')) {
          fatherNameCol = c;
        } else if (h.includes('OCCUPATION')) {
          // Distinguish Father's Occupation (1st) from Mother's Occupation (2nd)
          if (fatherOccCol === -1) {
            fatherOccCol = c;
          } else {
            motherOccCol = c;
          }
        } else if (
          h.includes('FATHER') &&
          (h.includes('CONTACT') || h.includes('PHONE') || h.includes('MOBILE') || h.includes('NO'))
        ) {
          fatherContactCol = c;
        } else if (h.includes('MOTHER') && h.includes('NAME')) {
          motherNameCol = c;
        } else if (
          h.includes('MOTHER') &&
          (h.includes('CONTACT') || h.includes('PHONE') || h.includes('MOBILE') || h.includes('NO'))
        ) {
          motherContactCol = c;
        } else if (h.includes('RELIGION')) {
          religionCol = c;
        } else if (h.includes('ADMISSION')) {
          admNoCol = c;
        }
      }

      // Positional fallbacks for official 15 columns if headers weren't named identically
      if (rollNoCol === -1) rollNoCol = 0;
      if (nameCol === -1) nameCol = 1;
      if (classCol === -1) classCol = 2;
      if (secCol === -1) secCol = 3;
      if (addressCol === -1) addressCol = 4;
      if (dobCol === -1) dobCol = 5;
      if (bloodGroupCol === -1) bloodGroupCol = 6;
      if (fatherNameCol === -1) fatherNameCol = 7;
      if (fatherOccCol === -1) fatherOccCol = 8;
      if (fatherContactCol === -1) fatherContactCol = 9;
      if (motherNameCol === -1) motherNameCol = 10;
      if (motherOccCol === -1) motherOccCol = 11;
      if (motherContactCol === -1) motherContactCol = 12;
      if (religionCol === -1) religionCol = 13;
      if (admNoCol === -1) admNoCol = 14;

      for (let i = 1; i < aoa.length; i++) {
        const r = aoa[i] || [];
        const isBlank = r.every((c) => c === undefined || c === null || String(c).trim() === '');
        if (isBlank) continue;

        const rowNum = i + 1; // 1-indexed (row 1 is header)
        const errors = [];

        const rollNumber = getCellStr(r[rollNoCol]);
        const rawName = getCellStr(r[nameCol]);
        const classNameInput = getCellStr(r[classCol]);
        const sectionNameInput = getCellStr(r[secCol]);
        const address = getCellStr(r[addressCol]);
        const rawDob = r[dobCol];
        const bloodGroup = getCellStr(r[bloodGroupCol]);
        const fatherName = getCellStr(r[fatherNameCol]);
        const fatherOccupation = getCellStr(r[fatherOccCol]);
        const fatherContact = getCellStr(r[fatherContactCol]);
        const motherName = getCellStr(r[motherNameCol]);
        const motherOccupation = getCellStr(r[motherOccCol]);
        const motherContact = getCellStr(r[motherContactCol]);
        const religion = getCellStr(r[religionCol]);
        const admNo = getCellStr(r[admNoCol]).toUpperCase();

        // 1. Validate Student Name
        let cleanRawName = rawName;
        if (!rawName) {
          errors.push('Student Name is required.');
        } else {
          const nameCheck = validatePersonName(rawName, 'Student Name');
          if (!nameCheck.valid) {
            errors.push(nameCheck.message);
          } else {
            cleanRawName = nameCheck.value;
          }
        }
        const { firstName, middleName, lastName, fullName } = parseStudentName(cleanRawName);

        // 2. Validate Class & Section
        if (!classNameInput) {
          errors.push('Class Name is required.');
        }
        const matchedClass = findClass(classNameInput);
        if (classNameInput && !matchedClass) {
          errors.push(`Class '${classNameInput}' not found or is inactive in this school.`);
        }

        if (!sectionNameInput) {
          errors.push('Section Name is required.');
        }
        let matchedSection = null;
        if (matchedClass && sectionNameInput) {
          matchedSection = findSection(matchedClass, sectionNameInput);
          if (!matchedSection) {
            errors.push(`Section '${sectionNameInput}' not found under '${matchedClass.className}'.`);
          }
        }

        // 3. Validate Roll Number (Unique within Section & AY)
        if (matchedSection && rollNumber) {
          const secKey = matchedSection._id.toString();
          if (!seenRollMap.has(secKey)) {
            seenRollMap.set(secKey, new Set());
          }
          const sectionRolls = seenRollMap.get(secKey);
          if (sectionRolls.has(rollNumber)) {
            errors.push(
              `Duplicate roll number '${rollNumber}' in section '${matchedSection.sectionName}' within this Excel file.`
            );
          } else {
            sectionRolls.add(rollNumber);
          }

          // Check DB for existing roll number in this section & academic year
          const rollExistsInDb = await StudentEnrollmentInfo.exists({
            schoolId: sId,
            academicYearRef: academicYear._id,
            classRef: matchedClass._id,
            sectionRef: matchedSection._id,
            rollNumber,
            status: 'ACTIVE'
          });
          if (rollExistsInDb) {
            errors.push(
              `Roll number '${rollNumber}' is already assigned in section '${matchedSection.sectionName}' for this academic year.`
            );
          }
        }

        // 4. Validate Date of Birth
        let dobFormatted = '';
        if (!rawDob && rawDob !== 0) {
          errors.push('Date of Birth is required.');
        } else {
          dobFormatted = parseExcelDate(rawDob);
          if (!dobFormatted) {
            errors.push('Date of Birth must be a valid date (e.g. YYYY-MM-DD or DD/MM/YYYY).');
          } else {
            const dobObj = new Date(dobFormatted);
            if (isNaN(dobObj.getTime()) || dobObj >= new Date()) {
              errors.push('Date of Birth must be a valid past date.');
            }
          }
        }

        // 5. Validate Parent Names / Contacts when provided & Build Guardian Records
        let cleanFatherName = fatherName;
        if (fatherName) {
          const fnCheck = validatePersonName(fatherName, "Father's Name");
          if (!fnCheck.valid) errors.push(fnCheck.message);
          else cleanFatherName = fnCheck.value;
        }
        let cleanFatherContact = fatherContact;
        if (fatherContact) {
          const fcCheck = validateMobileNumber(fatherContact, "Father's Contact");
          if (!fcCheck.valid) errors.push(fcCheck.message);
          else cleanFatherContact = fcCheck.value;
        }
        let cleanMotherName = motherName;
        if (motherName) {
          const mnCheck = validatePersonName(motherName, "Mother's Name");
          if (!mnCheck.valid) errors.push(mnCheck.message);
          else cleanMotherName = mnCheck.value;
        }
        let cleanMotherContact = motherContact;
        if (motherContact) {
          const mcCheck = validateMobileNumber(motherContact, "Mother's Contact");
          if (!mcCheck.valid) errors.push(mcCheck.message);
          else cleanMotherContact = mcCheck.value;
        }

        const guardianDetails = [];
        if (cleanFatherName) {
          guardianDetails.push({
            fullName: cleanFatherName,
            relationship: 'Father',
            occupation: fatherOccupation,
            mobileNumber: cleanFatherContact,
            email: '',
            isPrimaryContact: true
          });
        }
        if (cleanMotherName) {
          guardianDetails.push({
            fullName: cleanMotherName,
            relationship: 'Mother',
            occupation: motherOccupation,
            mobileNumber: cleanMotherContact,
            email: '',
            isPrimaryContact: guardianDetails.length === 0
          });
        }

        let studentDoc = null;

        if (importType === 'NEW_ADMISSION') {
          // Admission number uniqueness validation (if provided)
          if (admNo) {
            if (seenAdmNos.has(admNo)) {
              errors.push(`Duplicate admission number '${admNo}' within this Excel file.`);
            } else {
              seenAdmNos.add(admNo);
              const exists = await StudentInfo.exists({ schoolId: sId, admissionNumber: admNo });
              if (exists) {
                errors.push(`Admission number '${admNo}' already exists in this school.`);
              }
            }
          }
        } else {
          // EXISTING_ENROLLMENT
          if (!admNo) {
            errors.push('Admission Number is required for existing student enrollment.');
          } else if (seenAdmNos.has(admNo)) {
            errors.push(`Duplicate admission number '${admNo}' within this Excel file.`);
          } else {
            seenAdmNos.add(admNo);
            studentDoc = await StudentInfo.findOne({ schoolId: sId, admissionNumber: admNo }).lean();
            if (!studentDoc) {
              errors.push(`No student found with admission number '${admNo}' in this school.`);
            } else if (studentDoc.status !== 'ACTIVE') {
              errors.push(`Student '${admNo}' has status '${studentDoc.status}'. Only ACTIVE students can be enrolled.`);
            } else {
              const alreadyEnrolled = await StudentEnrollmentInfo.exists({
                schoolId: sId,
                academicYearRef: academicYear._id,
                studentRef: studentDoc._id
              });
              if (alreadyEnrolled) {
                errors.push(`Student '${admNo}' is already enrolled in this academic year.`);
              }
            }
          }
        }

        const rowData = {
          rowNumber: rowNum,
          rollNumber,
          admissionNumber: admNo,
          firstName: firstName || studentDoc?.firstName || '',
          middleName: middleName || studentDoc?.middleName || '',
          lastName: lastName || studentDoc?.lastName || '',
          fullName: cleanRawName || fullName || studentDoc?.fullName || '',
          dateOfBirth: dobFormatted || (studentDoc?.dateOfBirth ? new Date(studentDoc.dateOfBirth).toISOString().split('T')[0] : ''),
          gender: 'UNAVAILABLE',
          address,
          bloodGroup,
          religion,
          fatherName: cleanFatherName,
          fatherOccupation,
          fatherContact: cleanFatherContact,
          motherName: cleanMotherName,
          motherOccupation,
          motherContact: cleanMotherContact,
          studentPhone: '',
          studentEmail: '',
          guardianDetails: guardianDetails.length > 0 ? guardianDetails : (studentDoc?.guardianDetails || []),
          classId: matchedClass?._id,
          className: matchedClass?.className || classNameInput,
          sectionId: matchedSection?._id,
          sectionName: matchedSection?.sectionName || sectionNameInput,
          enrollmentDate: new Date().toISOString().split('T')[0],
          remarks: `Imported via ${importType}`,
          matchedStudentId: studentDoc?._id || null
        };

        if (errors.length > 0) {
          invalidRows.push({ ...rowData, errors });
        } else {
          validRows.push(rowData);
        }
      }

      return {
        fileName,
        importType,
        academicYearName: academicYear.yearName,
        totalRows: validRows.length + invalidRows.length,
        validCount: validRows.length,
        invalidCount: invalidRows.length,
        validRows,
        invalidRows
      };
    } else {
      // ---------------------------------------------------------
      // LEGACY TEMPLATE PARSER (Preserved for backward compatibility)
      // ---------------------------------------------------------
      const rawRows = XLSX.utils.sheet_to_json(ws, { defval: '' });

      for (let i = 0; i < rawRows.length; i++) {
        const row = rawRows[i];
        const rowNum = i + 2;
        const errors = [];

        const admNo = String(row['Admission Number'] || '').trim().toUpperCase();
        const firstName = String(row['First Name'] || '').trim();
        const middleName = String(row['Middle Name'] || '').trim();
        const lastName = String(row['Last Name'] || '').trim();
        const dobStr = String(row['Date of Birth (YYYY-MM-DD)'] || '').trim();
        const gender = String(row['Gender (MALE/FEMALE/OTHER)'] || '').trim().toUpperCase();
        const studentPhone = String(row['Student Phone'] || '').trim();
        const studentEmail = String(row['Student Email'] || '').trim();
        const guardianName = String(row['Guardian Name'] || '').trim();
        const guardianRel = String(row['Guardian Relationship (FATHER/MOTHER/GUARDIAN)'] || '').trim().toUpperCase();
        const guardianMobile = String(row['Guardian Mobile'] || '').trim();
        const guardianEmail = String(row['Guardian Email'] || '').trim();
        const classNameInput = String(row['Class Name'] || '').trim();
        const sectionNameInput = String(row['Section Name'] || '').trim();
        const rollNumber = String(row['Roll Number'] || '').trim();
        const enrollmentDateStr = String(row['Enrollment Date (YYYY-MM-DD)'] || '').trim();
        const remarks = String(row['Remarks'] || '').trim();

        // Validate Class & Section
        if (!classNameInput) {
          errors.push('Class Name is required.');
        }
        const matchedClass = findClass(classNameInput);
        if (classNameInput && !matchedClass) {
          errors.push(`Class '${classNameInput}' not found or is inactive in this school.`);
        }

        if (!sectionNameInput) {
          errors.push('Section Name is required.');
        }
        let matchedSection = null;
        if (matchedClass && sectionNameInput) {
          matchedSection = findSection(matchedClass, sectionNameInput);
          if (!matchedSection) {
            errors.push(`Section '${sectionNameInput}' not found under '${matchedClass.className}'.`);
          }
        }

        // Roll Number Validation in Section
        if (matchedSection && rollNumber) {
          const secKey = matchedSection._id.toString();
          if (!seenRollMap.has(secKey)) {
            seenRollMap.set(secKey, new Set());
          }
          const sectionRolls = seenRollMap.get(secKey);
          if (sectionRolls.has(rollNumber)) {
            errors.push(
              `Duplicate roll number '${rollNumber}' in section '${matchedSection.sectionName}' within this Excel file.`
            );
          } else {
            sectionRolls.add(rollNumber);
          }

          const rollExistsInDb = await StudentEnrollmentInfo.exists({
            schoolId: sId,
            academicYearRef: academicYear._id,
            classRef: matchedClass._id,
            sectionRef: matchedSection._id,
            rollNumber,
            status: 'ACTIVE'
          });
          if (rollExistsInDb) {
            errors.push(
              `Roll number '${rollNumber}' is already assigned in section '${matchedSection.sectionName}' for this academic year.`
            );
          }
        }

        let studentDoc = null;
        let cleanFirstName = firstName;
        let cleanMiddleName = middleName;
        let cleanLastName = lastName;
        let cleanStudentPhone = studentPhone;
        let cleanStudentEmail = studentEmail;
        let cleanGuardianName = guardianName;
        let cleanGuardianMobile = guardianMobile;
        let cleanGuardianEmail = guardianEmail;

        if (importType === 'NEW_ADMISSION') {
          const fnCheck = validatePersonName(firstName, 'First Name');
          if (!fnCheck.valid) errors.push(fnCheck.message);
          else cleanFirstName = fnCheck.value;

          if (middleName) {
            const mnCheck = validatePersonName(middleName, 'Middle Name');
            if (!mnCheck.valid) errors.push(mnCheck.message);
            else cleanMiddleName = mnCheck.value;
          }

          const lnCheck = validatePersonName(lastName, 'Last Name');
          if (!lnCheck.valid) errors.push(lnCheck.message);
          else cleanLastName = lnCheck.value;

          if (!dobStr) {
            errors.push('Date of Birth is required.');
          } else {
            const dob = new Date(dobStr);
            if (isNaN(dob.getTime()) || dob >= new Date()) {
              errors.push('Date of Birth must be a valid past date (YYYY-MM-DD).');
            }
          }

          if (!['MALE', 'FEMALE', 'OTHER'].includes(gender)) {
            errors.push('Gender must be MALE, FEMALE, or OTHER.');
          }

          const gnCheck = validatePersonName(guardianName, 'Guardian Name');
          if (!gnCheck.valid) errors.push(gnCheck.message);
          else cleanGuardianName = gnCheck.value;

          if (!guardianRel) errors.push('Guardian Relationship is required.');

          const gmCheck = validateMobileNumber(guardianMobile, 'Guardian Mobile');
          if (!gmCheck.valid) errors.push(gmCheck.message);
          else cleanGuardianMobile = gmCheck.value;

          if (studentPhone) {
            const spCheck = validateMobileNumber(studentPhone, 'Student Phone');
            if (!spCheck.valid) errors.push(spCheck.message);
            else cleanStudentPhone = spCheck.value;
          }
          if (studentEmail) {
            const seCheck = validateEmailFormat(studentEmail, 'Student Email');
            if (!seCheck.valid) errors.push(seCheck.message);
            else cleanStudentEmail = seCheck.value;
          }
          if (guardianEmail) {
            const geCheck = validateEmailFormat(guardianEmail, 'Guardian Email');
            if (!geCheck.valid) errors.push(geCheck.message);
            else cleanGuardianEmail = geCheck.value;
          }

          if (admNo) {
            if (seenAdmNos.has(admNo)) {
              errors.push(`Duplicate admission number '${admNo}' within this Excel file.`);
            } else {
              seenAdmNos.add(admNo);
              const exists = await StudentInfo.exists({ schoolId: sId, admissionNumber: admNo });
              if (exists) {
                errors.push(`Admission number '${admNo}' already exists in this school.`);
              }
            }
          }
        } else {
          // EXISTING_ENROLLMENT
          if (!admNo) {
            errors.push('Admission Number is required for existing student enrollment.');
          } else if (seenAdmNos.has(admNo)) {
            errors.push(`Duplicate admission number '${admNo}' within this Excel file.`);
          } else {
            seenAdmNos.add(admNo);
            studentDoc = await StudentInfo.findOne({ schoolId: sId, admissionNumber: admNo }).lean();
            if (!studentDoc) {
              errors.push(`No student found with admission number '${admNo}' in this school.`);
            } else if (studentDoc.status !== 'ACTIVE') {
              errors.push(`Student '${admNo}' has status '${studentDoc.status}'. Only ACTIVE students can be enrolled.`);
            } else {
              const alreadyEnrolled = await StudentEnrollmentInfo.exists({
                schoolId: sId,
                academicYearRef: academicYear._id,
                studentRef: studentDoc._id
              });
              if (alreadyEnrolled) {
                errors.push(`Student '${admNo}' is already enrolled in this academic year.`);
              }
            }
          }
        }

        const rowData = {
          rowNumber: rowNum,
          admissionNumber: admNo,
          firstName: cleanFirstName || studentDoc?.firstName || '',
          middleName: cleanMiddleName || studentDoc?.middleName || '',
          lastName: cleanLastName || studentDoc?.lastName || '',
          fullName: [cleanFirstName || studentDoc?.firstName, cleanMiddleName || studentDoc?.middleName, cleanLastName || studentDoc?.lastName]
            .filter(Boolean)
            .join(' '),
          dateOfBirth: dobStr || (studentDoc?.dateOfBirth ? new Date(studentDoc.dateOfBirth).toISOString().split('T')[0] : ''),
          gender: gender || studentDoc?.gender || '',
          studentPhone: cleanStudentPhone || studentDoc?.contact?.phone || '',
          studentEmail: cleanStudentEmail || studentDoc?.contact?.email || '',
          guardianDetails: [
            {
              fullName: cleanGuardianName,
              relationship: guardianRel || 'GUARDIAN',
              mobileNumber: cleanGuardianMobile,
              email: cleanGuardianEmail,
              isPrimaryContact: true
            }
          ],
          classId: matchedClass?._id,
          className: matchedClass?.className || classNameInput,
          sectionId: matchedSection?._id,
          sectionName: matchedSection?.sectionName || sectionNameInput,
          rollNumber,
          enrollmentDate: enrollmentDateStr || new Date().toISOString().split('T')[0],
          remarks,
          matchedStudentId: studentDoc?._id || null
        };

        if (errors.length > 0) {
          invalidRows.push({ ...rowData, errors });
        } else {
          validRows.push(rowData);
        }
      }

      return {
        fileName,
        importType,
        academicYearName: academicYear.yearName,
        totalRows: rawRows.length,
        validCount: validRows.length,
        invalidCount: invalidRows.length,
        validRows,
        invalidRows
      };
    }
  }

  /**
   * 3. Commit Validated Import Batch
   */
  static async commitImportBatch({
    schoolId,
    schoolRef,
    userId,
    academicYearRef,
    importType,
    fileName,
    validRows = []
  }) {
    const sId = schoolId.toUpperCase();
    if (!academicYearRef || !Array.isArray(validRows) || validRows.length === 0) {
      throw createValidationError('academicYearRef and validRows are required.', null, 400);
    }
    if (!mongoose.Types.ObjectId.isValid(academicYearRef)) {
      throw createValidationError('Invalid academic year ID.', null, 400);
    }

    const academicYear = await AcademicYearInfo.findOne({ _id: academicYearRef, schoolId: sId });
    if (!academicYear) {
      throw createValidationError('Academic year not found in this school.', null, 404);
    }
    if (academicYear.status === 'COMPLETED') {
      throw createValidationError('Cannot import students into a completed academic year.', null, 400);
    }

    const cleanImportType = importType === 'EXISTING_ENROLLMENT' ? 'EXISTING_ENROLLMENT' : 'NEW_ADMISSION';

    // Load active classes and sections scoped to this school so client-supplied IDs cannot cross school boundaries
    const [schoolClasses, schoolSections] = await Promise.all([
      ClassInfo.find({ schoolId: sId, status: 'ACTIVE' }).lean(),
      SectionInfo.find({ schoolId: sId, status: 'ACTIVE' }).lean()
    ]);
    const classById = new Map(schoolClasses.map((c) => [String(c._id), c]));
    const sectionById = new Map(schoolSections.map((s) => [String(s._id), s]));

    // Create Audit Batch Record
    const batch = new StudentImportBatchInfo({
      schoolRef,
      schoolId: sId,
      academicYearRef: academicYear._id,
      fileName: fileName || 'student_import.xlsx',
      importType: cleanImportType,
      totalRecords: validRows.length,
      status: 'PROCESSING',
      importedBy: userId || null,
      importedAt: new Date()
    });
    await batch.save();

    let successfulRecords = 0;
    let failedRecords = 0;
    const batchErrors = [];

    for (const row of validRows) {
      try {
        const classDoc = row.classId && mongoose.Types.ObjectId.isValid(row.classId)
          ? classById.get(String(row.classId))
          : null;
        const sectionDoc = row.sectionId && mongoose.Types.ObjectId.isValid(row.sectionId)
          ? sectionById.get(String(row.sectionId))
          : null;

        if (!classDoc || !sectionDoc || String(sectionDoc.classRef) !== String(classDoc._id)) {
          throw new Error('Selected class or section is invalid, inactive, or does not belong to this school.');
        }

        // Re-check section capacity right before enrollment
        const currentCount = await StudentEnrollmentInfo.countDocuments({
          schoolId: sId,
          academicYearRef: academicYear._id,
          classRef: classDoc._id,
          sectionRef: sectionDoc._id,
          status: 'ACTIVE'
        });
        if (currentCount >= sectionDoc.maxCapacity) {
          throw new Error(
            `Section '${sectionDoc.sectionName}' has reached its maximum capacity of ${sectionDoc.maxCapacity}.`
          );
        }

        // Re-check roll number conflict within section & academic year
        const cleanRoll = String(row.rollNumber || '').trim();
        if (cleanRoll) {
          const rollTaken = await StudentEnrollmentInfo.exists({
            schoolId: sId,
            academicYearRef: academicYear._id,
            classRef: classDoc._id,
            sectionRef: sectionDoc._id,
            rollNumber: cleanRoll,
            status: 'ACTIVE'
          });
          if (rollTaken) {
            throw new Error(`Roll number '${cleanRoll}' is already assigned in section '${sectionDoc.sectionName}'.`);
          }
        }

        let studentId = row.matchedStudentId;

        if (cleanImportType === 'NEW_ADMISSION') {
          const fnCheck = validatePersonName(row.firstName, 'First Name');
          if (!fnCheck.valid) throw new Error(fnCheck.message);
          if (row.lastName) {
            const lnCheck = validatePersonName(row.lastName, 'Last Name');
            if (!lnCheck.valid) throw new Error(lnCheck.message);
          }

          if (row.admissionNumber) {
            const cleanAdmNo = String(row.admissionNumber).trim().toUpperCase();
            const admExists = await StudentInfo.exists({ schoolId: sId, admissionNumber: cleanAdmNo });
            if (admExists) {
              throw new Error(`Admission number '${cleanAdmNo}' already exists in this school.`);
            }
          }
        } else {
          if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
            throw new Error('Matched student ID is invalid or missing.');
          }
          const existingStudent = await StudentInfo.findOne({
            _id: studentId,
            schoolId: sId,
            status: 'ACTIVE'
          }).lean();
          if (!existingStudent) {
            throw new Error('Student not found, inactive, or does not belong to this school.');
          }
          const alreadyEnrolled = await StudentEnrollmentInfo.exists({
            schoolId: sId,
            academicYearRef: academicYear._id,
            studentRef: existingStudent._id
          });
          if (alreadyEnrolled) {
            throw new Error(`Student '${existingStudent.admissionNumber}' is already enrolled in this academic year.`);
          }
          studentId = existingStudent._id;
        }

        let createdStudentId = null;
        let createdEnrollmentId = null;
        let createdHistoryId = null;

        await runWithTransactionFallback(
          async (session) => {
            const saveOpts = session ? { session } : {};

            if (cleanImportType === 'NEW_ADMISSION') {
              let finalAdmNo = row.admissionNumber ? String(row.admissionNumber).trim().toUpperCase() : '';
              if (!finalAdmNo) {
                finalAdmNo = await StudentService.generateAdmissionNumber(sId);
              }

              const newStudent = new StudentInfo({
                schoolRef,
                schoolId: sId,
                admissionNumber: finalAdmNo,
                firstName: String(row.firstName || '').trim(),
                middleName: String(row.middleName || '').trim(),
                lastName: String(row.lastName || '').trim(),
                dateOfBirth: new Date(row.dateOfBirth),
                gender: row.gender || 'UNAVAILABLE',
                address: row.address || '',
                bloodGroup: row.bloodGroup || '',
                religion: row.religion || '',
                fatherOccupation: row.fatherOccupation || '',
                motherOccupation: row.motherOccupation || '',
                contact: {
                  phone: row.studentPhone || '',
                  email: row.studentEmail || ''
                },
                guardianDetails: Array.isArray(row.guardianDetails) ? row.guardianDetails : [],
                admissionAcademicYearRef: academicYear._id,
                admissionClassRef: classDoc._id,
                admissionDate: new Date(row.enrollmentDate || Date.now()),
                status: 'ACTIVE'
              });

              await newStudent.save(saveOpts);
              createdStudentId = newStudent._id;
              studentId = newStudent._id;
            }

            const newEnrollment = new StudentEnrollmentInfo({
              schoolRef,
              schoolId: sId,
              studentRef: studentId,
              academicYearRef: academicYear._id,
              classRef: classDoc._id,
              sectionRef: sectionDoc._id,
              rollNumber: cleanRoll,
              enrollmentDate: new Date(row.enrollmentDate || Date.now()),
              status: 'ACTIVE',
              remarks: row.remarks || `Imported via ${cleanImportType}`
            });

            await newEnrollment.save(saveOpts);
            createdEnrollmentId = newEnrollment._id;

            const history = new StudentEnrollmentHistoryInfo({
              schoolRef,
              schoolId: sId,
              studentRef: studentId,
              enrollmentRef: newEnrollment._id,
              academicYearRef: academicYear._id,
              previousClassRef: null,
              previousSectionRef: null,
              newClassRef: classDoc._id,
              newSectionRef: sectionDoc._id,
              changeType: 'ADMISSION',
              remarks: `Excel Batch Import (${cleanImportType})`,
              changedBy: userId || null,
              changedAt: new Date()
            });

            await history.save(saveOpts);
            createdHistoryId = history._id;
          },
          async () => {
            if (createdHistoryId) await StudentEnrollmentHistoryInfo.deleteOne({ _id: createdHistoryId });
            if (createdEnrollmentId) await StudentEnrollmentInfo.deleteOne({ _id: createdEnrollmentId });
            if (createdStudentId) await StudentInfo.deleteOne({ _id: createdStudentId });
          }
        );

        successfulRecords++;
      } catch (rowErr) {
        failedRecords++;
        batchErrors.push({
          row: row.rowNumber,
          admissionNumber: row.admissionNumber,
          studentName: row.fullName,
          reason: rowErr.message
        });
      }
    }

    // Finalize Batch Record
    batch.successfulRecords = successfulRecords;
    batch.failedRecords = failedRecords;
    batch.status = failedRecords === validRows.length ? 'FAILED' : 'COMPLETED';
    batch.errors = batchErrors;
    await batch.save();

    return {
      batchId: batch._id,
      totalRecords: validRows.length,
      successfulRecords,
      failedRecords,
      status: batch.status,
      errors: batchErrors
    };
  }

  /**
   * 4. Export Students to Excel
   */
  static async exportStudentsToExcel({ schoolId, academicYearRef, classRef, sectionRef, status, enrollmentStatus, gender, search }) {
    const sId = schoolId.toUpperCase();
    const result = await StudentService.listStudents({
      schoolId: sId,
      academicYearRef,
      classRef,
      sectionRef,
      status,
      enrollmentStatus,
      gender,
      search,
      page: 1,
      limit: 10000 // Export up to 10k rows
    });

    const students = result.students || [];
    if (students.length === 0) {
      const err = new Error('No student records found matching the selected filters.');
      err.statusCode = 404;
      throw err;
    }

    const headers = [
      'Admission Number',
      'Full Name',
      'First Name',
      'Middle Name',
      'Last Name',
      'Gender',
      'Date of Birth',
      'Academic Year',
      'Class',
      'Section',
      'Roll Number',
      'Enrollment Status',
      'Primary Guardian Name',
      'Guardian Relationship',
      'Guardian Mobile',
      'Guardian Email',
      'Student Phone',
      'Student Email',
      'Status',
      'Admission Date'
    ];

    const rows = students.map((s) => [
      s.admissionNumber || '',
      s.fullName || '',
      s.firstName || '',
      s.middleName || '',
      s.lastName || '',
      s.gender || '',
      s.dateOfBirth ? new Date(s.dateOfBirth).toISOString().split('T')[0] : '',
      s.academicYearName || '',
      s.className || '',
      s.sectionName || '',
      s.rollNumber || '',
      s.enrollmentStatus || '',
      s.primaryGuardian?.fullName || '',
      s.primaryGuardian?.relationship || '',
      s.primaryGuardian?.mobileNumber || '',
      s.primaryGuardian?.email || '',
      s.studentPhone || '',
      s.studentEmail || '',
      s.status || '',
      s.admissionDate ? new Date(s.admissionDate).toISOString().split('T')[0] : ''
    ]);

    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    ws['!cols'] = [
      { wch: 18 },
      { wch: 24 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 10 },
      { wch: 13 },
      { wch: 15 },
      { wch: 14 },
      { wch: 12 },
      { wch: 12 },
      { wch: 16 },
      { wch: 22 },
      { wch: 16 },
      { wch: 16 },
      { wch: 24 },
      { wch: 15 },
      { wch: 24 },
      { wch: 12 },
      { wch: 14 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Students');

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  /**
   * 5. Export Single Student Profile to PDF
   */
  static async exportStudentProfileToPDF({ schoolId, studentId, academicYearRef }) {
    const sId = schoolId.toUpperCase();
    const [profile, school] = await Promise.all([
      StudentService.getStudentById(sId, studentId, academicYearRef),
      SchoolInfo.findOne({ schoolId: sId }).lean()
    ]);

    const s = profile.student;
    const curr = profile.currentEnrollment;
    const fullName = [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');

    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 40, size: 'A4' });
        const buffers = [];

        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));

        // Header
        doc.fontSize(18).font('Helvetica-Bold').text(school?.schoolName || 'DIGITAL MARKSHEET MANAGEMENT SYSTEM', { align: 'center' });
        doc.fontSize(10).font('Helvetica').text(school?.address || '', { align: 'center' });
        doc.moveDown(0.5);
        doc.fontSize(14).font('Helvetica-Bold').fillColor('#1e40af').text('STUDENT PROFILE REPORT', { align: 'center' });
        doc.moveDown(0.5);
        doc.strokeColor('#cbd5e1').lineWidth(1).moveTo(40, doc.y).lineTo(555, doc.y).stroke();
        doc.moveDown(1);

        // Student Info Box
        doc.fillColor('#0f172a').fontSize(12).font('Helvetica-Bold').text('Personal Information');
        doc.moveDown(0.4);
        doc.fontSize(10).font('Helvetica');
        doc.text(`Full Name: ${fullName}`);
        doc.text(`Admission Number: ${s.admissionNumber}`);
        doc.text(`Date of Birth: ${s.dateOfBirth ? new Date(s.dateOfBirth).toLocaleDateString('en-GB') : 'N/A'}`);
        doc.text(`Gender: ${s.gender}`);
        doc.text(`Student Mobile: ${s.contact?.phone || 'N/A'}`);
        doc.text(`Student Email: ${s.contact?.email || 'N/A'}`);
        doc.text(`Account Status: ${s.status}`);
        doc.moveDown(1);

        // Academic Placement Box
        doc.fontSize(12).font('Helvetica-Bold').text('Current Academic Placement');
        doc.moveDown(0.4);
        doc.fontSize(10).font('Helvetica');
        doc.text(`Academic Year: ${curr?.academicYearRef?.yearName || 'N/A'}`);
        doc.text(`Class: ${curr?.classRef?.className || 'N/A'}`);
        doc.text(`Section: ${curr?.sectionRef?.sectionName || 'N/A'}`);
        doc.text(`Roll Number: ${curr?.rollNumber ? '#' + curr.rollNumber : 'Not Assigned'}`);
        doc.text(`Enrollment Date: ${curr?.enrollmentDate ? new Date(curr.enrollmentDate).toLocaleDateString('en-GB') : 'N/A'}`);
        doc.moveDown(1);

        // Guardians
        doc.fontSize(12).font('Helvetica-Bold').text('Guardian Details');
        doc.moveDown(0.4);
        (s.guardianDetails || []).forEach((g, idx) => {
          doc.fontSize(10).font('Helvetica');
          doc.text(`Guardian #${idx + 1}: ${g.fullName} (${g.relationship})${g.isPrimaryContact ? ' [Primary Contact]' : ''}`);
          doc.text(`  Mobile: ${g.mobileNumber} | Email: ${g.email || 'N/A'}`);
        });
        doc.moveDown(1);

        // Enrollment History
        doc.fontSize(12).font('Helvetica-Bold').text('Academic Enrollment History');
        doc.moveDown(0.4);
        (profile.allEnrollments || []).forEach((enr) => {
          doc.fontSize(10).font('Helvetica');
          doc.text(
            `• ${enr.academicYearRef?.yearName || 'N/A'}: ${enr.classRef?.className || 'N/A'} - ${enr.sectionRef?.sectionName || 'N/A'} (Roll #${enr.rollNumber || '—'}) - Status: ${enr.status}`
          );
        });

        // Footer
        doc.fontSize(8).fillColor('#64748b').text(`Generated on ${new Date().toLocaleString()} | Official DMMS Document`, 40, 780, { align: 'center', width: 515 });

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * 6. Export Class/Section Student Enrollment Roster to PDF
   */
  static async exportClassListToPDF({ schoolId, academicYearRef, classRef, sectionRef }) {
    const sId = schoolId.toUpperCase();
    const [summary, transferData, school] = await Promise.all([
      StudentService.getSectionEnrollmentSummary({ schoolId: sId, academicYearRef, classRef, sectionRef }),
      StudentService.listSectionTransfers({ schoolId: sId, academicYearRef, classRef, sectionRef }),
      SchoolInfo.findOne({ schoolId: sId }).lean()
    ]);

    const enrollments = summary.enrollments || [];
    if (enrollments.length === 0) {
      const err = new Error('No enrolled students found for the selected class, section, and academic year.');
      err.statusCode = 404;
      throw err;
    }

    const transfers = transferData?.transfers || [];

    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 36, size: 'A4', bufferPages: true });
        const buffers = [];

        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));

        const pageWidth = doc.page.width - 72; // 595.28 - 72 = 523.28
        const leftX = 36;
        const rightX = leftX + pageWidth;
        const bottomLimit = doc.page.height - 54;

        const drawHeader = () => {
          doc.rect(0, 0, doc.page.width, doc.page.height).fill('#ffffff');
          doc.fillColor('#0f172a').fontSize(15).font('Helvetica-Bold').text(
            (school?.schoolName || 'DIGITAL MARKSHEET MANAGEMENT SYSTEM').toUpperCase(),
            leftX,
            30,
            { width: pageWidth, align: 'center' }
          );
          if (school?.address) {
            doc.fontSize(8.5).font('Helvetica').fillColor('#475569').text(school.address, leftX, doc.y + 2, {
              width: pageWidth,
              align: 'center'
            });
          }
          doc.moveDown(0.35);
          doc.fontSize(11.5).font('Helvetica-Bold').fillColor('#1e3a8a').text(
            'STUDENT ENROLLMENT ROSTER',
            leftX,
            doc.y,
            { width: pageWidth, align: 'center' }
          );
          doc.moveDown(0.4);
          doc.strokeColor('#0f172a').lineWidth(1).moveTo(leftX, doc.y).lineTo(rightX, doc.y).stroke();
          doc.moveDown(0.5);

          const metaY = doc.y;
          doc.fontSize(9).font('Helvetica-Bold').fillColor('#0f172a');
          doc.text(`Academic Year: `, leftX, metaY, { continued: true }).font('Helvetica').text(summary.academicYear.yearName);
          doc.font('Helvetica-Bold').text(`Class & Section: `, leftX + 190, metaY, { continued: true })
            .font('Helvetica').text(`${summary.class.className} - ${summary.section.sectionName}`);
          doc.font('Helvetica-Bold').text(`Active / Cap: `, leftX + 400, metaY, { continued: true })
            .font('Helvetica').text(`${summary.capacity.activeEnrolled} / ${summary.capacity.maxCapacity}`);
          doc.y = metaY + 18;
        };

        const cols = [
          { label: '#', x: leftX, w: 26, align: 'center' },
          { label: 'Roll', x: leftX + 26, w: 46, align: 'center' },
          { label: 'Adm No', x: leftX + 72, w: 86, align: 'left' },
          { label: 'Student Name', x: leftX + 158, w: 175, align: 'left' },
          { label: 'Gender', x: leftX + 333, w: 58, align: 'center' },
          { label: 'Enrolled On', x: leftX + 391, w: 72, align: 'center' },
          { label: 'Status', x: leftX + 463, w: pageWidth - 463, align: 'center' }
        ];

        const drawTableHeader = (yPos) => {
          doc.save();
          doc.rect(leftX, yPos, pageWidth, 20).fill('#f1f5f9');
          doc.strokeColor('#94a3b8').lineWidth(0.6).rect(leftX, yPos, pageWidth, 20).stroke();
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a');
          cols.forEach((c) => {
            doc.text(c.label, c.x + 3, yPos + 6, { width: c.w - 6, align: c.align, lineBreak: false, ellipsis: true });
          });
          doc.restore();
          return yPos + 20;
        };

        drawHeader();
        let y = drawTableHeader(doc.y);
        const rowH = 19;

        enrollments.forEach((enr, idx) => {
          if (y + rowH > bottomLimit) {
            doc.addPage();
            drawHeader();
            y = drawTableHeader(doc.y);
          }

          if (idx % 2 === 1) {
            doc.save();
            doc.rect(leftX, y, pageWidth, rowH).fill('#f8fafc');
            doc.restore();
          }
          doc.strokeColor('#cbd5e1').lineWidth(0.5).rect(leftX, y, pageWidth, rowH).stroke();

          const vals = [
            String(idx + 1),
            enr.rollNumber ? `#${enr.rollNumber}` : '—',
            enr.admissionNumber || '—',
            enr.fullName || '—',
            enr.gender ? enr.gender.charAt(0) + enr.gender.slice(1).toLowerCase() : '—',
            enr.enrollmentDate ? new Date(enr.enrollmentDate).toLocaleDateString('en-GB') : '—',
            enr.status || '—'
          ];

          doc.font('Helvetica').fontSize(8.2).fillColor('#0f172a');
          cols.forEach((c, ci) => {
            doc.text(vals[ci], c.x + 3, y + 5.5, {
              width: c.w - 6,
              align: c.align,
              lineBreak: false,
              ellipsis: true
            });
          });

          y += rowH;
        });

        // Optional Section Transfer Activity summary if transfers exist for this section
        if (transfers.length > 0) {
          y += 14;
          if (y + 56 > bottomLimit) {
            doc.addPage();
            drawHeader();
            y = doc.y;
          }

          doc.font('Helvetica-Bold').fontSize(10).fillColor('#1e3a8a').text(
            `Section Transfer Records (${transfers.length})`,
            leftX,
            y
          );
          y += 16;

          const tCols = [
            { label: 'Adm No', x: leftX, w: 80, align: 'left' },
            { label: 'Student Name', x: leftX + 80, w: 135, align: 'left' },
            { label: 'From', x: leftX + 215, w: 95, align: 'left' },
            { label: 'To', x: leftX + 310, w: 95, align: 'left' },
            { label: 'Date', x: leftX + 405, w: 62, align: 'center' },
            { label: 'Dir', x: leftX + 467, w: pageWidth - 467, align: 'center' }
          ];

          const drawTransferHeader = (ty) => {
            doc.save();
            doc.rect(leftX, ty, pageWidth, 18).fill('#f1f5f9');
            doc.strokeColor('#94a3b8').lineWidth(0.6).rect(leftX, ty, pageWidth, 18).stroke();
            doc.font('Helvetica-Bold').fontSize(8).fillColor('#0f172a');
            tCols.forEach((c) => {
              doc.text(c.label, c.x + 3, ty + 5, { width: c.w - 6, align: c.align, lineBreak: false, ellipsis: true });
            });
            doc.restore();
            return ty + 18;
          };

          y = drawTransferHeader(y);
          transfers.forEach((tr) => {
            if (y + 18 > bottomLimit) {
              doc.addPage();
              drawHeader();
              y = drawTransferHeader(doc.y);
            }
            doc.strokeColor('#cbd5e1').lineWidth(0.5).rect(leftX, y, pageWidth, 18).stroke();
            const tVals = [
              tr.admissionNumber || '—',
              tr.fullName || '—',
              `${tr.fromClassName} - ${tr.fromSectionName}`,
              `${tr.toClassName} - ${tr.toSectionName}`,
              tr.changedAt ? new Date(tr.changedAt).toLocaleDateString('en-GB') : '—',
              tr.direction || 'TRANSFER'
            ];
            doc.font('Helvetica').fontSize(7.8).fillColor('#0f172a');
            tCols.forEach((c, ci) => {
              doc.text(tVals[ci], c.x + 3, y + 5, {
                width: c.w - 6,
                align: c.align,
                lineBreak: false,
                ellipsis: true
              });
            });
            y += 18;
          });
        }

        // Page footers across all pages
        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i++) {
          doc.switchToPage(i);
          doc.fontSize(7.5).font('Helvetica').fillColor('#64748b').text(
            `Generated on ${new Date().toLocaleString()} | Official DMMS Document   •   Page ${i + 1} of ${range.count}`,
            leftX,
            doc.page.height - 32,
            { width: pageWidth, align: 'center' }
          );
        }

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * 7. Export Section Transfer Roster to PDF
   */
  static async exportSectionTransferRosterToPDF({ schoolId, academicYearRef, classRef, sectionRef }) {
    const sId = schoolId.toUpperCase();
    const [transferData, school] = await Promise.all([
      StudentService.listSectionTransfers({ schoolId: sId, academicYearRef, classRef, sectionRef }),
      SchoolInfo.findOne({ schoolId: sId }).lean()
    ]);

    const transfers = transferData?.transfers || [];
    if (transfers.length === 0) {
      const err = new Error('No section transfer records found for the selected filters.');
      err.statusCode = 404;
      throw err;
    }

    const ayLabel = transferData.academicYear?.yearName || transferData.academicYear?.yearCode || 'All Years';
    const classLabel = transferData.class?.className || 'All Classes';
    const sectionLabel = transferData.section?.sectionName || 'All Sections';

    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 36, size: 'A4', bufferPages: true });
        const buffers = [];

        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));

        const pageWidth = doc.page.width - 72;
        const leftX = 36;
        const rightX = leftX + pageWidth;
        const bottomLimit = doc.page.height - 54;

        const drawHeader = () => {
          doc.rect(0, 0, doc.page.width, doc.page.height).fill('#ffffff');
          doc.fillColor('#0f172a').fontSize(15).font('Helvetica-Bold').text(
            (school?.schoolName || 'DIGITAL MARKSHEET MANAGEMENT SYSTEM').toUpperCase(),
            leftX,
            30,
            { width: pageWidth, align: 'center' }
          );
          if (school?.address) {
            doc.fontSize(8.5).font('Helvetica').fillColor('#475569').text(school.address, leftX, doc.y + 2, {
              width: pageWidth,
              align: 'center'
            });
          }
          doc.moveDown(0.35);
          doc.fontSize(11.5).font('Helvetica-Bold').fillColor('#1e3a8a').text(
            'SECTION TRANSFER ROSTER',
            leftX,
            doc.y,
            { width: pageWidth, align: 'center' }
          );
          doc.moveDown(0.4);
          doc.strokeColor('#0f172a').lineWidth(1).moveTo(leftX, doc.y).lineTo(rightX, doc.y).stroke();
          doc.moveDown(0.5);

          const metaY = doc.y;
          doc.fontSize(9).font('Helvetica-Bold').fillColor('#0f172a');
          doc.text('Academic Year: ', leftX, metaY, { continued: true }).font('Helvetica').text(ayLabel);
          doc.font('Helvetica-Bold').text('Class: ', leftX + 180, metaY, { continued: true }).font('Helvetica').text(classLabel);
          doc.font('Helvetica-Bold').text('Section: ', leftX + 310, metaY, { continued: true }).font('Helvetica').text(sectionLabel);
          doc.font('Helvetica-Bold').text('Records: ', leftX + 440, metaY, { continued: true }).font('Helvetica').text(String(transfers.length));
          doc.y = metaY + 18;
        };

        const cols = [
          { label: '#', x: leftX, w: 22, align: 'center' },
          { label: 'Adm No', x: leftX + 22, w: 72, align: 'left' },
          { label: 'Student Name', x: leftX + 94, w: 112, align: 'left' },
          { label: 'From', x: leftX + 206, w: 86, align: 'left' },
          { label: 'To', x: leftX + 292, w: 86, align: 'left' },
          { label: 'Date', x: leftX + 378, w: 58, align: 'center' },
          { label: 'Remarks', x: leftX + 436, w: pageWidth - 436, align: 'left' }
        ];

        const drawTableHeader = (yPos) => {
          doc.save();
          doc.rect(leftX, yPos, pageWidth, 20).fill('#f1f5f9');
          doc.strokeColor('#94a3b8').lineWidth(0.6).rect(leftX, yPos, pageWidth, 20).stroke();
          doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#0f172a');
          cols.forEach((c) => {
            doc.text(c.label, c.x + 3, yPos + 6, { width: c.w - 6, align: c.align, lineBreak: false, ellipsis: true });
          });
          doc.restore();
          return yPos + 20;
        };

        drawHeader();
        let y = drawTableHeader(doc.y);

        transfers.forEach((tr, idx) => {
          const remarksText = tr.remarks || '—';
          doc.font('Helvetica').fontSize(7.8);
          const remarksH = doc.heightOfString(remarksText, { width: cols[6].w - 6 });
          const rowH = Math.max(20, Math.ceil(remarksH) + 8);

          if (y + rowH > bottomLimit) {
            doc.addPage();
            drawHeader();
            y = drawTableHeader(doc.y);
          }

          if (idx % 2 === 1) {
            doc.save();
            doc.rect(leftX, y, pageWidth, rowH).fill('#f8fafc');
            doc.restore();
          }
          doc.strokeColor('#cbd5e1').lineWidth(0.5).rect(leftX, y, pageWidth, rowH).stroke();

          const vals = [
            String(idx + 1),
            tr.admissionNumber || '—',
            tr.fullName || '—',
            `${tr.fromClassName} - ${tr.fromSectionName}`,
            `${tr.toClassName} - ${tr.toSectionName}`,
            tr.changedAt ? new Date(tr.changedAt).toLocaleDateString('en-GB') : '—',
            remarksText
          ];

          doc.font('Helvetica').fontSize(7.8).fillColor('#0f172a');
          cols.forEach((c, ci) => {
            if (ci === 6) {
              doc.text(vals[ci], c.x + 3, y + 4.5, { width: c.w - 6, align: c.align });
            } else {
              doc.text(vals[ci], c.x + 3, y + 5.5, {
                width: c.w - 6,
                align: c.align,
                lineBreak: false,
                ellipsis: true
              });
            }
          });

          y += rowH;
        });

        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i++) {
          doc.switchToPage(i);
          doc.fontSize(7.5).font('Helvetica').fillColor('#64748b').text(
            `Generated on ${new Date().toLocaleString()} | Official DMMS Document   •   Page ${i + 1} of ${range.count}`,
            leftX,
            doc.page.height - 32,
            { width: pageWidth, align: 'center' }
          );
        }

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }
}

module.exports = StudentImportExportService;
