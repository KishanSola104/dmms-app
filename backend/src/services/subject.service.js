const mongoose = require('mongoose');
const SubjectInfo = require('../models/subjectInfo.model');
const ClassInfo = require('../models/classInfo.model');
const ClassSubjectInfo = require('../models/classSubjectInfo.model');
const SubjectTeacherAssignmentInfo = require('../models/subjectTeacherAssignmentInfo.model');
const ExaminationSubjectInfo = require('../models/examinationSubjectInfo.model');
const MarksEntryInfo = require('../models/marksEntryInfo.model');
const MarksSubmissionInfo = require('../models/marksSubmissionInfo.model');
const AcademicYearInfo = require('../models/academicYearInfo.model');
const ConfirmationCodeService = require('./confirmationCode.service');
const NotificationService = require('./notification.service');
const { createValidationError } = require('../utils/validation');

class SubjectService {
  /**
   * List subjects with search, type filter, status filter, and pagination
   */
  static async listSubjects({ schoolId, search = '', type = '', status = '', page = 1, limit = 10 }) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, parseInt(limit, 10) || 10);
    const skip = (pageNum - 1) * limitNum;

    const query = { schoolId };
    if (type && type !== 'ALL') {
      query.subjectType = type.toUpperCase();
    }
    if (status && status !== 'ALL') {
      query.status = status.toUpperCase();
    }

    const subjects = await SubjectInfo.find(query).sort({ subjectName: 1 });

    const formatted = subjects.map(s => ({
      _id: s._id,
      subjectCode: s.subjectCode,
      subjectName: s.subjectName,
      subjectType: s.subjectType,
      subjectTypeLabel: s.subjectType === 'ACADEMIC' ? 'Academic (Scholastic)' : 'Co-curricular (Co-Scholastic)',
      status: s.status,
      createdAt: s.createdAt
    }));

    let filtered = formatted;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = formatted.filter(s =>
        s.subjectCode.toLowerCase().includes(q) || s.subjectName.toLowerCase().includes(q)
      );
    }

    const totalRecords = filtered.length;
    const paginated = filtered.slice(skip, skip + limitNum);

    return {
      subjects: paginated,
      pagination: {
        totalRecords,
        currentPage: pageNum,
        totalPages: Math.ceil(totalRecords / limitNum) || 1,
        limit: limitNum
      }
    };
  }

  /**
   * Create Subject
   */
  static async createSubject({ schoolId, schoolRef, subjectCode, subjectName, subjectType }) {
    if (!subjectCode || !subjectName || !subjectType) {
      throw createValidationError('Subject Code, Subject Name, and Subject Type are mandatory.');
    }

    const cleanCode = subjectCode.trim().toUpperCase();
    const cleanName = subjectName.trim();
    const typeUpper = subjectType.trim().toUpperCase();

    if (!['ACADEMIC', 'CO_CURRICULAR'].includes(typeUpper)) {
      throw createValidationError("Subject Type must be either 'Academic (Scholastic)' or 'Co-curricular (Co-Scholastic)'.");
    }

    // Check unique subjectCode within school
    const existing = await SubjectInfo.findOne({ schoolId, subjectCode: cleanCode });
    if (existing) {
      throw createValidationError(`Subject Code '${cleanCode}' already exists in this school.`, { subjectCode: 'Duplicate subject code.' }, 409);
    }

    const subject = new SubjectInfo({
      schoolRef,
      schoolId,
      subjectCode: cleanCode,
      subjectName: cleanName,
      subjectType: typeUpper,
      status: 'ACTIVE'
    });

    await subject.save();

    return {
      _id: subject._id,
      subjectCode: subject.subjectCode,
      subjectName: subject.subjectName,
      subjectType: subject.subjectType,
      status: subject.status
    };
  }

  /**
   * Resolve Edit Context for Subject (classes mapped for academicYearRef, marks existence flags)
   */
  static async getSubjectEditContext({ schoolId, subjectId, academicYearRef = null }) {
    const subject = await SubjectInfo.findOne({ _id: subjectId, schoolId }).lean();
    if (!subject) {
      throw createValidationError('Subject not found.', null, 404);
    }

    let yearDoc = null;
    if (academicYearRef && mongoose.Types.ObjectId.isValid(academicYearRef)) {
      yearDoc = await AcademicYearInfo.findOne({ _id: academicYearRef, schoolId }).lean();
    }
    if (!yearDoc) {
      yearDoc =
        (await AcademicYearInfo.findOne({ schoolId, isCurrent: true }).lean()) ||
        (await AcademicYearInfo.findOne({ schoolId }).sort({ startDate: -1 }).lean());
    }

    const classes = await ClassInfo.find({ schoolId, status: 'ACTIVE' }).sort({ className: 1 }).lean();

    const [globalMarksEntries, globalNonEmptySubs, allocsInYear, marksEntriesInYear, subsInYear] = await Promise.all([
      MarksEntryInfo.exists({ schoolId, subjectRef: subject._id }),
      MarksSubmissionInfo.exists({
        schoolId,
        subjectRef: subject._id,
        $or: [{ enteredCount: { $gt: 0 } }, { status: { $in: ['SUBMITTED', 'VERIFIED'] } }]
      }),
      yearDoc
        ? ClassSubjectInfo.find({
            schoolId,
            academicYearRef: yearDoc._id,
            subjectRef: subject._id
          }).lean()
        : Promise.resolve([]),
      yearDoc
        ? MarksEntryInfo.aggregate([
            { $match: { schoolId, academicYearRef: yearDoc._id, subjectRef: subject._id } },
            { $group: { _id: '$classRef', count: { $sum: 1 } } }
          ])
        : Promise.resolve([]),
      yearDoc
        ? MarksSubmissionInfo.find({
            schoolId,
            academicYearRef: yearDoc._id,
            subjectRef: subject._id,
            $or: [{ enteredCount: { $gt: 0 } }, { status: { $in: ['SUBMITTED', 'VERIFIED'] } }]
          }).lean()
        : Promise.resolve([])
    ]);

    const hasAnyMarks = Boolean(globalMarksEntries || globalNonEmptySubs);
    const allocByClass = new Map(allocsInYear.map((a) => [String(a.classRef), a]));
    const marksCountByClass = new Map(marksEntriesInYear.map((m) => [String(m._id), m.count]));
    const subClassSet = new Set(subsInYear.map((s) => String(s.classRef)));

    const classMappings = classes.map((c) => {
      const cid = String(c._id);
      const alloc = allocByClass.get(cid);
      const entryCount = marksCountByClass.get(cid) || 0;
      const hasMarksInClass = entryCount > 0 || subClassSet.has(cid);
      return {
        classRef: c._id,
        classCode: c.classCode,
        className: c.className,
        allocationId: alloc?._id || null,
        isMapped: Boolean(alloc && alloc.status === 'ACTIVE'),
        maximumMarks: alloc?.maximumMarks ?? '',
        passingMarks: alloc?.passingMarks ?? '',
        hasAdditionalComponents: Boolean(alloc?.hasAdditionalComponents),
        additionalComponents: (alloc?.additionalComponents || []).map((comp) => ({
          componentName: comp.componentName,
          maximumMarks: comp.maximumMarks
        })),
        hasRecordedMarks: hasMarksInClass,
        recordedMarksCount: entryCount
      };
    });

    return {
      subject: {
        _id: subject._id,
        subjectCode: subject.subjectCode,
        subjectName: subject.subjectName,
        subjectType: subject.subjectType,
        status: subject.status
      },
      academicYear: yearDoc,
      hasAnyMarks,
      classMappings
    };
  }

  /**
   * Edit Subject (Requires Admin Confirmation Code: EDIT_SUBJECT)
   * Allows editing name, code, type, class mappings, max/passing marks & additional components.
   * Blocks result-altering changes when marks already exist and explains why.
   */
  static async editSubject({
    user,
    schoolId,
    subjectId,
    subjectCode,
    subjectName,
    subjectType,
    academicYearRef = null,
    classMappings = null,
    confirmationCode
  }) {
    const subject = await SubjectInfo.findOne({ _id: subjectId, schoolId });
    if (!subject) {
      throw createValidationError('Subject not found.', null, 404);
    }

    let nextCode = subject.subjectCode;
    if (subjectCode !== undefined) {
      const cleanCode = String(subjectCode || '').trim().toUpperCase();
      if (!cleanCode) {
        throw createValidationError('Subject Code is required.');
      }
      if (cleanCode !== subject.subjectCode) {
        const existing = await SubjectInfo.findOne({ schoolId, subjectCode: cleanCode, _id: { $ne: subjectId } });
        if (existing) {
          throw createValidationError(`Subject Code '${cleanCode}' already exists in this school.`, { subjectCode: 'Duplicate subject code.' }, 409);
        }
        nextCode = cleanCode;
      }
    }

    let nextName = subject.subjectName;
    if (subjectName !== undefined) {
      const trimmedName = String(subjectName || '').trim();
      if (!trimmedName) {
        throw createValidationError('Subject Name is required.');
      }
      nextName = trimmedName;
    }

    let nextType = subject.subjectType;
    if (subjectType !== undefined) {
      const typeUpper = String(subjectType || '').trim().toUpperCase();
      if (!['ACADEMIC', 'CO_CURRICULAR'].includes(typeUpper)) {
        throw createValidationError("Subject Type must be either 'Academic (Scholastic)' or 'Co-curricular (Co-Scholastic)'.");
      }
      nextType = typeUpper;
    }

    // Check if changing Subject Type when marks exist anywhere for this subject
    if (nextType !== subject.subjectType) {
      const [hasEntries, hasSubs] = await Promise.all([
        MarksEntryInfo.exists({ schoolId, subjectRef: subject._id }),
        MarksSubmissionInfo.exists({
          schoolId,
          subjectRef: subject._id,
          $or: [{ enteredCount: { $gt: 0 } }, { status: { $in: ['SUBMITTED', 'VERIFIED'] } }]
        })
      ]);
      if (hasEntries || hasSubs) {
        throw createValidationError(
          `Cannot change Subject Type of '${subject.subjectName}' because student marks or grades have already been entered. Changing Scholastic/Co-Curricular type would invalidate saved marksheets and calculations.`
        );
      }
    }

    // Validate optional per-class mappings & marks settings for academicYearRef
    let resolvedYear = null;
    let validatedMappings = [];
    if (Array.isArray(classMappings) && classMappings.length > 0) {
      if (!academicYearRef || !mongoose.Types.ObjectId.isValid(academicYearRef)) {
        throw createValidationError('Academic Year reference is required to update class mappings.');
      }
      resolvedYear = await AcademicYearInfo.findOne({ _id: academicYearRef, schoolId }).lean();
      if (!resolvedYear) {
        throw createValidationError('Selected Academic Year was not found in this school.', null, 404);
      }

      const [existingAllocs, marksByClass, subsByClass, schoolClasses] = await Promise.all([
        ClassSubjectInfo.find({ schoolId, academicYearRef: resolvedYear._id, subjectRef: subject._id }),
        MarksEntryInfo.distinct('classRef', { schoolId, academicYearRef: resolvedYear._id, subjectRef: subject._id }),
        MarksSubmissionInfo.distinct('classRef', {
          schoolId,
          academicYearRef: resolvedYear._id,
          subjectRef: subject._id,
          $or: [{ enteredCount: { $gt: 0 } }, { status: { $in: ['SUBMITTED', 'VERIFIED'] } }]
        }),
        ClassInfo.find({ schoolId }).lean()
      ]);

      const allocMap = new Map(existingAllocs.map((a) => [String(a.classRef), a]));
      const marksClassSet = new Set([...marksByClass.map(String), ...subsByClass.map(String)]);
      const classMap = new Map(schoolClasses.map((c) => [String(c._id), c]));

      for (const m of classMappings) {
        const cid = String(m.classRef || '');
        const clsDoc = classMap.get(cid);
        if (!clsDoc) continue;

        const existingAlloc = allocMap.get(cid);
        const wantMapped = Boolean(m.isMapped ?? m.isAllocated ?? m.mapped);
        const hasMarksInClass = marksClassSet.has(cid);

        const rawMax = m.maximumMarks;
        const rawPass = m.passingMarks;
        const maxNum = rawMax !== '' && rawMax !== null && rawMax !== undefined ? Number(rawMax) : null;
        const passNum = rawPass !== '' && rawPass !== null && rawPass !== undefined ? Number(rawPass) : null;

        if (maxNum !== null && (isNaN(maxNum) || maxNum < 1)) {
          throw createValidationError(`Class ${clsDoc.className}: Maximum marks must be at least 1.`);
        }
        if (passNum !== null && (isNaN(passNum) || passNum < 0)) {
          throw createValidationError(`Class ${clsDoc.className}: Passing marks cannot be negative.`);
        }
        if (maxNum !== null && passNum !== null && passNum > maxNum) {
          throw createValidationError(`Class ${clsDoc.className}: Passing marks (${passNum}) cannot exceed Maximum marks (${maxNum}).`);
        }

        const wantAdditional = Boolean(m.hasAdditionalComponents);
        const cleanedComps = [];
        let totalAddMarks = 0;
        if (wantAdditional) {
          if (!Array.isArray(m.additionalComponents) || m.additionalComponents.length === 0) {
            throw createValidationError(`Class ${clsDoc.className}: Add at least one additional component or disable additional components.`);
          }
          const seenNames = new Set();
          for (const comp of m.additionalComponents) {
            const cname = String(comp.componentName || '').trim();
            const cmax = Number(comp.maximumMarks);
            if (!cname) throw createValidationError(`Class ${clsDoc.className}: Component name cannot be empty.`);
            if (seenNames.has(cname.toLowerCase())) throw createValidationError(`Class ${clsDoc.className}: Duplicate component '${cname}'.`);
            seenNames.add(cname.toLowerCase());
            if (isNaN(cmax) || cmax <= 0) throw createValidationError(`Class ${clsDoc.className}: Marks for '${cname}' must be greater than 0.`);
            totalAddMarks += cmax;
            cleanedComps.push({ componentName: cname, maximumMarks: cmax });
          }
        }

        // Check result-altering protection if marks already exist in this class & year
        if (hasMarksInClass) {
          const prevMapped = Boolean(existingAlloc && existingAlloc.status === 'ACTIVE');
          if (prevMapped && !wantMapped) {
            throw createValidationError(
              `Cannot unmap '${subject.subjectName}' from ${clsDoc.className} via Edit Subject because student marks already exist in this class. Use Deallocation in Subject Allocation if you want to retire future entries while keeping saved marks.`
            );
          }
          const prevMax = existingAlloc?.maximumMarks ?? null;
          const prevPass = existingAlloc?.passingMarks ?? null;
          const prevAddFlag = Boolean(existingAlloc?.hasAdditionalComponents);
          const prevCompsNorm = JSON.stringify(
            (existingAlloc?.additionalComponents || []).map((c) => ({
              componentName: String(c.componentName || '').trim(),
              maximumMarks: Number(c.maximumMarks)
            }))
          );
          const nextCompsNorm = JSON.stringify(cleanedComps);

          if (prevMax !== maxNum || prevPass !== passNum || prevAddFlag !== wantAdditional || prevCompsNorm !== nextCompsNorm) {
            throw createValidationError(
              `Cannot change Maximum Marks, Passing Marks, or Additional Components for ${clsDoc.className} because student marks have already been recorded for '${subject.subjectName}' in ${clsDoc.className}. Modifying them would alter saved results.`
            );
          }
        }

        validatedMappings.push({
          classRef: clsDoc._id,
          existingAlloc,
          wantMapped,
          maxNum,
          passNum,
          wantAdditional,
          cleanedComps,
          totalAddMarks
        });
      }
    }

    // Section 4: Enforce 6-digit single-use confirmation code bound to (adminUserId, schoolId, EDIT_SUBJECT, subjectId)
    await ConfirmationCodeService.verifyAndConsume({
      adminUserId: user?.userId,
      schoolId,
      action: 'EDIT_SUBJECT',
      targetRecordId: subject._id.toString(),
      code: confirmationCode
    });

    const metaChanged =
      nextCode !== subject.subjectCode ||
      nextName !== subject.subjectName ||
      nextType !== subject.subjectType;

    subject.subjectCode = nextCode;
    subject.subjectName = nextName;
    subject.subjectType = nextType;
    await subject.save();

    // Sync updated metadata across mapped collections so displays remain consistent
    if (metaChanged) {
      await Promise.all([
        ClassSubjectInfo.updateMany(
          { schoolId, subjectRef: subject._id },
          { $set: { subjectCode: nextCode, subjectName: nextName, subjectType: nextType } }
        ),
        SubjectTeacherAssignmentInfo.updateMany(
          { schoolId, subjectRef: subject._id },
          { $set: { subjectCode: nextCode, subjectName: nextName, subjectType: nextType } }
        ),
        ExaminationSubjectInfo.updateMany(
          { schoolId, subjectRef: subject._id },
          { $set: { subjectCode: nextCode, subjectName: nextName, subjectType: nextType } }
        )
      ]);
    }

    // Apply class mappings & marks settings for selected academicYearRef
    for (const item of validatedMappings) {
      if (item.existingAlloc) {
        item.existingAlloc.subjectCode = nextCode;
        item.existingAlloc.subjectName = nextName;
        item.existingAlloc.subjectType = nextType;
        item.existingAlloc.maximumMarks = item.maxNum;
        item.existingAlloc.passingMarks = item.passNum;
        item.existingAlloc.hasAdditionalComponents = item.wantAdditional;
        item.existingAlloc.additionalComponents = item.cleanedComps;
        item.existingAlloc.totalAdditionalMarks = item.totalAddMarks;
        item.existingAlloc.status = item.wantMapped ? 'ACTIVE' : 'INACTIVE';
        await item.existingAlloc.save();
      } else if (item.wantMapped && resolvedYear) {
        await ClassSubjectInfo.create({
          schoolRef: subject.schoolRef,
          schoolId,
          academicYearRef: resolvedYear._id,
          classRef: item.classRef,
          subjectRef: subject._id,
          subjectCode: nextCode,
          subjectName: nextName,
          subjectType: nextType,
          maximumMarks: item.maxNum,
          passingMarks: item.passNum,
          hasAdditionalComponents: item.wantAdditional,
          additionalComponents: item.cleanedComps,
          totalAdditionalMarks: item.totalAddMarks,
          status: 'ACTIVE'
        });
      }
    }

    // Section 5: Subject edited -> In-app to All staff, Email: None
    await NotificationService.notifyAllActiveStaffInApp({
      schoolRef: subject.schoolRef,
      schoolId,
      title: 'Subject Updated',
      message: `Subject '${subject.subjectName}' (${subject.subjectCode}) details were updated.`,
      type: 'info',
      actorUser: user
    });

    return {
      _id: subject._id,
      subjectCode: subject.subjectCode,
      subjectName: subject.subjectName,
      subjectType: subject.subjectType,
      status: subject.status
    };
  }

  /**
   * Toggle Subject Status (Deactivation requires Admin Confirmation Code: DEACTIVATE_SUBJECT)
   */
  static async toggleSubjectStatus({ user, schoolId, subjectId, status, confirmationCode }) {
    const subject = await SubjectInfo.findOne({ _id: subjectId, schoolId });
    if (!subject) {
      throw createValidationError('Subject not found.', null, 404);
    }

    const nextStatus = String(status || '').trim().toUpperCase();
    if (!['ACTIVE', 'INACTIVE'].includes(nextStatus)) {
      throw createValidationError("Subject status must be 'ACTIVE' or 'INACTIVE'.");
    }

    const wasActive = subject.status !== 'INACTIVE';
    if (nextStatus === 'INACTIVE' && wasActive) {
      await ConfirmationCodeService.verifyAndConsume({
        adminUserId: user?.userId,
        schoolId,
        action: 'DEACTIVATE_SUBJECT',
        targetRecordId: subject._id.toString(),
        code: confirmationCode
      });
    }

    subject.status = nextStatus;
    await subject.save();

    // Section 5: Subject deactivated -> In-app to All staff, Email: None
    if (nextStatus === 'INACTIVE' && wasActive) {
      await NotificationService.notifyAllActiveStaffInApp({
        schoolRef: subject.schoolRef,
        schoolId,
        title: 'Subject Deactivated',
        message: `Subject '${subject.subjectName}' (${subject.subjectCode}) has been deactivated.`,
        type: 'warning',
        actorUser: user
      });
    }

    return {
      _id: subject._id,
      subjectName: subject.subjectName,
      status: subject.status
    };
  }
}

module.exports = SubjectService;
