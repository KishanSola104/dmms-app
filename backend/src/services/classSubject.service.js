const mongoose = require('mongoose');
const ClassSubjectInfo = require('../models/classSubjectInfo.model');
const ClassInfo = require('../models/classInfo.model');
const SubjectInfo = require('../models/subjectInfo.model');
const AcademicYearInfo = require('../models/academicYearInfo.model');
const SubjectTeacherAssignmentInfo = require('../models/subjectTeacherAssignmentInfo.model');
const ExaminationSubjectInfo = require('../models/examinationSubjectInfo.model');
const MarksEntryInfo = require('../models/marksEntryInfo.model');
const MarksSubmissionInfo = require('../models/marksSubmissionInfo.model');
const UserInfo = require('../models/userInfo.model');
const NotificationService = require('./notification.service');
const { createValidationError } = require('../utils/validation');

class ClassSubjectService {
  /**
   * Helper to validate additional components structure
   */
  static validateAdditionalComponents(components = []) {
    if (!Array.isArray(components) || components.length === 0) {
      throw createValidationError('At least one additional component is required when additional components are enabled.', null, 400);
    }

    const seenNames = new Set();
    const cleaned = [];
    let totalMarks = 0;

    for (const comp of components) {
      const name = (comp.componentName || '').trim();
      const marks = Number(comp.maximumMarks);

      if (!name) {
        throw createValidationError('Component name cannot be empty.', null, 400);
      }

      const nameLower = name.toLowerCase();
      if (seenNames.has(nameLower)) {
        throw createValidationError(`Duplicate component name '${name}' found in the same subject allocation.`, null, 400);
      }
      seenNames.add(nameLower);

      if (isNaN(marks) || marks <= 0) {
        throw createValidationError(`Maximum marks for '${name}' must be a valid positive number greater than 0.`, null, 400);
      }

      totalMarks += marks;
      cleaned.push({
        componentName: name,
        maximumMarks: marks
      });
    }

    return { cleaned, totalMarks };
  }

  /**
   * List allocated subjects for a specific class and academic year
   */
  static async listAllocations({
    schoolId,
    academicYearRef,
    classRef,
    search = '',
    type = '',
    status = '',
    page = 1,
    limit = 10
  }) {
    if (!academicYearRef || !classRef) {
      return {
        allocations: [],
        pagination: {
          totalRecords: 0,
          currentPage: 1,
          totalPages: 1,
          limit: Number(limit) || 10
        }
      };
    }

    if (!mongoose.Types.ObjectId.isValid(academicYearRef) || !mongoose.Types.ObjectId.isValid(classRef)) {
      throw createValidationError('Invalid Academic Year or Class ID.', null, 400);
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, parseInt(limit, 10) || 10);
    const skip = (pageNum - 1) * limitNum;

    const query = {
      schoolId,
      academicYearRef: new mongoose.Types.ObjectId(academicYearRef),
      classRef: new mongoose.Types.ObjectId(classRef)
    };

    if (type && type !== 'ALL') {
      query.subjectType = type.toUpperCase();
    }
    if (status && status !== 'ALL') {
      query.status = status.toUpperCase();
    }

    const records = await ClassSubjectInfo.find(query)
      .populate('subjectRef')
      .sort({ subjectName: 1 });

    // Check which allocations already have recorded student marks
    const subjIds = records.map((r) => r.subjectRef?._id || r.subjectRef).filter(Boolean);
    const [marksEntrySubjIds, subSubjIds] =
      subjIds.length > 0
        ? await Promise.all([
            MarksEntryInfo.distinct('subjectRef', {
              schoolId,
              academicYearRef: new mongoose.Types.ObjectId(academicYearRef),
              classRef: new mongoose.Types.ObjectId(classRef),
              subjectRef: { $in: subjIds }
            }),
            MarksSubmissionInfo.distinct('subjectRef', {
              schoolId,
              academicYearRef: new mongoose.Types.ObjectId(academicYearRef),
              classRef: new mongoose.Types.ObjectId(classRef),
              subjectRef: { $in: subjIds },
              $or: [{ enteredCount: { $gt: 0 } }, { status: { $in: ['SUBMITTED', 'VERIFIED'] } }]
            })
          ])
        : [[], []];
    const marksSubjSet = new Set([...marksEntrySubjIds.map(String), ...subSubjIds.map(String)]);

    const formatted = records.map(r => {
      const sIdStr = String(r.subjectRef?._id || r.subjectRef || '');
      return {
        _id: r._id,
        schoolId: r.schoolId,
        academicYearRef: r.academicYearRef,
        classRef: r.classRef,
        subjectRef: r.subjectRef?._id || r.subjectRef,
        subjectCode: r.subjectCode,
        subjectName: r.subjectName,
        subjectType: r.subjectType,
        subjectTypeLabel: r.subjectType === 'ACADEMIC' ? 'Academic (Scholastic)' : 'Co-curricular (Co-Scholastic)',
        maximumMarks: r.maximumMarks ?? null,
        passingMarks: r.passingMarks ?? null,
        hasAdditionalComponents: r.hasAdditionalComponents,
        additionalComponents: r.additionalComponents || [],
        totalAdditionalMarks: r.totalAdditionalMarks || 0,
        hasRecordedMarks: marksSubjSet.has(sIdStr),
        status: r.status,
        createdAt: r.createdAt
      };
    });

    let filtered = formatted;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = formatted.filter(item =>
        item.subjectCode.toLowerCase().includes(q) || item.subjectName.toLowerCase().includes(q)
      );
    }

    const totalRecords = filtered.length;
    const paginated = filtered.slice(skip, skip + limitNum);

    return {
      allocations: paginated,
      pagination: {
        totalRecords,
        currentPage: pageNum,
        totalPages: Math.ceil(totalRecords / limitNum) || 1,
        limit: limitNum
      }
    };
  }

  /**
   * Get available subjects from school subject pool with allocation status for a class & year
   */
  static async getAvailableSubjectsForClass({ schoolId, academicYearRef, classRef }) {
    if (!academicYearRef || !classRef) {
      throw createValidationError('Academic Year and Class are required to fetch available subjects.', null, 400);
    }
    if (!mongoose.Types.ObjectId.isValid(academicYearRef) || !mongoose.Types.ObjectId.isValid(classRef)) {
      throw createValidationError('Invalid Academic Year or Class ID.', null, 400);
    }

    // 1. Fetch all active subjects in school
    const allSubjects = await SubjectInfo.find({
      schoolId,
      status: 'ACTIVE'
    }).sort({ subjectName: 1 });

    // 2. Fetch existing allocations for this class in this academic year
    const existingAllocations = await ClassSubjectInfo.find({
      schoolId,
      academicYearRef: new mongoose.Types.ObjectId(academicYearRef),
      classRef: new mongoose.Types.ObjectId(classRef)
    });

    const allocationMap = new Map();
    existingAllocations.forEach(alloc => {
      allocationMap.set(alloc.subjectRef.toString(), alloc);
    });

    // 3. Map subjects with allocation status
    return allSubjects.map(sub => {
      const existing = allocationMap.get(sub._id.toString());
      return {
        _id: sub._id,
        subjectCode: sub.subjectCode,
        subjectName: sub.subjectName,
        subjectType: sub.subjectType,
        subjectTypeLabel: sub.subjectType === 'ACADEMIC' ? 'Academic (Scholastic)' : 'Co-curricular (Co-Scholastic)',
        isAllocated: Boolean(existing && existing.status === 'ACTIVE'),
        allocationId: existing ? existing._id : null,
        allocationStatus: existing ? existing.status : null,
        hasAdditionalComponents: existing ? existing.hasAdditionalComponents : false,
        additionalComponents: existing ? existing.additionalComponents : [],
        totalAdditionalMarks: existing ? existing.totalAdditionalMarks : 0
      };
    });
  }

  /**
   * Allocate subjects to a class for a specific academic year
   */
  static async allocateSubjects({
    schoolId,
    schoolRef,
    academicYearRef,
    classRef,
    allocations = []
  }) {
    if (!academicYearRef || !classRef) {
      throw createValidationError('Academic Year and Class are mandatory.', null, 400);
    }
    if (!mongoose.Types.ObjectId.isValid(academicYearRef) || !mongoose.Types.ObjectId.isValid(classRef)) {
      throw createValidationError('Invalid Academic Year or Class ID.', null, 400);
    }

    if (!Array.isArray(allocations) || allocations.length === 0) {
      throw createValidationError('Please select at least one subject to allocate.', null, 400);
    }

    // Validate Academic Year
    const academicYear = await AcademicYearInfo.findOne({
      _id: academicYearRef,
      schoolId
    });
    if (!academicYear) {
      throw createValidationError('Academic Year not found or does not belong to your school.', null, 404);
    }

    // Validate Class
    const classDoc = await ClassInfo.findOne({
      _id: classRef,
      schoolId,
      status: 'ACTIVE'
    });
    if (!classDoc) {
      throw createValidationError('Selected class not found or is currently inactive.', null, 400);
    }

    // Validate unique subjectRefs in request payload
    const requestedSubjectIds = new Set();
    for (const alloc of allocations) {
      if (!alloc.subjectRef || !mongoose.Types.ObjectId.isValid(alloc.subjectRef)) {
        throw createValidationError('Valid Subject reference is required for each allocation.', null, 400);
      }
      const sId = alloc.subjectRef.toString();
      if (requestedSubjectIds.has(sId)) {
        throw createValidationError('Duplicate subject found in allocation list.', null, 400);
      }
      requestedSubjectIds.add(sId);
    }

    // Validate subjects existence in school and active status
    const subjectDocs = await SubjectInfo.find({
      _id: { $in: Array.from(requestedSubjectIds) },
      schoolId,
      status: 'ACTIVE'
    });

    if (subjectDocs.length !== requestedSubjectIds.size) {
      throw createValidationError('One or more selected subjects were not found or are currently inactive.', null, 400);
    }

    const subjectMap = new Map();
    subjectDocs.forEach(s => subjectMap.set(s._id.toString(), s));

    // Check for existing allocations in this academic year and class
    const existingAllocations = await ClassSubjectInfo.find({
      schoolId,
      academicYearRef: new mongoose.Types.ObjectId(academicYearRef),
      classRef: new mongoose.Types.ObjectId(classRef),
      subjectRef: { $in: Array.from(requestedSubjectIds) }
    });

    const existingMap = new Map();
    existingAllocations.forEach(ea => existingMap.set(ea.subjectRef.toString(), ea));

    const savedAllocations = [];

    for (const alloc of allocations) {
      const subject = subjectMap.get(alloc.subjectRef.toString());
      const existing = existingMap.get(alloc.subjectRef.toString());

      if (existing && existing.status === 'ACTIVE') {
        throw createValidationError(`Subject '${subject.subjectName}' (${subject.subjectCode}) is already allocated to ${classDoc.className} in academic year ${academicYear.yearName}.`, null, 409);
      }

      let hasAdditional = Boolean(alloc.hasAdditionalComponents);
      let cleanedComponents = [];
      let totalAdditionalMarks = 0;

      const rawMax = alloc.maximumMarks;
      const rawPass = alloc.passingMarks;
      const maxNum = rawMax !== '' && rawMax !== null && rawMax !== undefined ? Number(rawMax) : null;
      const passNum = rawPass !== '' && rawPass !== null && rawPass !== undefined ? Number(rawPass) : null;
      if (maxNum !== null && (isNaN(maxNum) || maxNum < 1)) {
        throw createValidationError(`Subject '${subject.subjectName}': Maximum marks must be at least 1.`);
      }
      if (passNum !== null && (isNaN(passNum) || passNum < 0)) {
        throw createValidationError(`Subject '${subject.subjectName}': Passing marks cannot be negative.`);
      }
      if (maxNum !== null && passNum !== null && passNum > maxNum) {
        throw createValidationError(`Subject '${subject.subjectName}': Passing marks (${passNum}) cannot exceed Maximum marks (${maxNum}).`);
      }

      if (hasAdditional) {
        const validated = ClassSubjectService.validateAdditionalComponents(alloc.additionalComponents);
        cleanedComponents = validated.cleaned;
        totalAdditionalMarks = validated.totalMarks;
      }

      if (existing) {
        // Reactivate and update existing record
        existing.subjectCode = subject.subjectCode;
        existing.subjectName = subject.subjectName;
        existing.subjectType = subject.subjectType;
        existing.maximumMarks = maxNum;
        existing.passingMarks = passNum;
        existing.hasAdditionalComponents = hasAdditional;
        existing.additionalComponents = cleanedComponents;
        existing.totalAdditionalMarks = totalAdditionalMarks;
        existing.status = 'ACTIVE';
        await existing.save();
        savedAllocations.push(existing);
      } else {
        const newAlloc = new ClassSubjectInfo({
          schoolRef,
          schoolId,
          academicYearRef,
          classRef,
          subjectRef: subject._id,
          subjectCode: subject.subjectCode,
          subjectName: subject.subjectName,
          subjectType: subject.subjectType,
          maximumMarks: maxNum,
          passingMarks: passNum,
          hasAdditionalComponents: hasAdditional,
          additionalComponents: cleanedComponents,
          totalAdditionalMarks,
          status: 'ACTIVE'
        });
        await newAlloc.save();
        savedAllocations.push(newAlloc);
      }
    }

    return savedAllocations;
  }

  /**
   * Update an existing allocation (maxMarks, passingMarks, additional components)
   * Blocks result-altering changes when student marks already exist and explains why.
   */
  static async updateAllocation({
    schoolId,
    allocationId,
    maximumMarks,
    passingMarks,
    hasAdditionalComponents,
    additionalComponents = []
  }) {
    const allocation = await ClassSubjectInfo.findOne({
      _id: allocationId,
      schoolId
    });

    if (!allocation) {
      throw createValidationError('Subject allocation record not found.', null, 404);
    }

    const nextMax =
      maximumMarks === undefined
        ? allocation.maximumMarks ?? null
        : maximumMarks !== '' && maximumMarks !== null
          ? Number(maximumMarks)
          : null;
    const nextPass =
      passingMarks === undefined
        ? allocation.passingMarks ?? null
        : passingMarks !== '' && passingMarks !== null
          ? Number(passingMarks)
          : null;

    if (nextMax !== null && (isNaN(nextMax) || nextMax < 1)) {
      throw createValidationError('Maximum marks must be a positive number (at least 1).');
    }
    if (nextPass !== null && (isNaN(nextPass) || nextPass < 0)) {
      throw createValidationError('Passing marks cannot be negative.');
    }
    if (nextMax !== null && nextPass !== null && nextPass > nextMax) {
      throw createValidationError(`Passing marks (${nextPass}) cannot exceed Maximum marks (${nextMax}).`);
    }

    const hasAdditional =
      hasAdditionalComponents === undefined
        ? Boolean(allocation.hasAdditionalComponents)
        : Boolean(hasAdditionalComponents);
    let cleanedComponents = [];
    let totalAdditionalMarks = 0;

    if (hasAdditional) {
      const validated = ClassSubjectService.validateAdditionalComponents(additionalComponents);
      cleanedComponents = validated.cleaned;
      totalAdditionalMarks = validated.totalMarks;
    }

    // Section 6.3: Block result-altering changes if marks already exist
    const [hasEntries, hasSubs] = await Promise.all([
      MarksEntryInfo.exists({
        schoolId,
        academicYearRef: allocation.academicYearRef,
        classRef: allocation.classRef,
        subjectRef: allocation.subjectRef
      }),
      MarksSubmissionInfo.exists({
        schoolId,
        academicYearRef: allocation.academicYearRef,
        classRef: allocation.classRef,
        subjectRef: allocation.subjectRef,
        $or: [{ enteredCount: { $gt: 0 } }, { status: { $in: ['SUBMITTED', 'VERIFIED'] } }]
      })
    ]);

    if (hasEntries || hasSubs) {
      const prevMax = allocation.maximumMarks ?? null;
      const prevPass = allocation.passingMarks ?? null;
      const prevAddFlag = Boolean(allocation.hasAdditionalComponents);
      const prevCompsNorm = JSON.stringify(
        (allocation.additionalComponents || []).map((c) => ({
          componentName: String(c.componentName || '').trim(),
          maximumMarks: Number(c.maximumMarks)
        }))
      );
      const nextCompsNorm = JSON.stringify(cleanedComponents);

      if (prevMax !== nextMax || prevPass !== nextPass || prevAddFlag !== hasAdditional || prevCompsNorm !== nextCompsNorm) {
        throw createValidationError(
          `Cannot modify Maximum Marks, Passing Marks, or Additional Components for '${allocation.subjectName}' in this class because student marks have already been recorded. Changing them would alter saved results.`
        );
      }
    }

    allocation.maximumMarks = nextMax;
    allocation.passingMarks = nextPass;
    allocation.hasAdditionalComponents = hasAdditional;
    allocation.additionalComponents = cleanedComponents;
    allocation.totalAdditionalMarks = totalAdditionalMarks;

    await allocation.save();

    return allocation;
  }

  /**
   * Toggle Allocation status (ACTIVE / INACTIVE)
   * Preserves historical marks, results, previous academic years, and unrelated teacher assignments.
   */
  static async toggleAllocationStatus({ schoolId, allocationId, status }) {
    if (!mongoose.Types.ObjectId.isValid(allocationId)) {
      throw createValidationError('Invalid subject allocation ID.', null, 400);
    }
    const allocation = await ClassSubjectInfo.findOne({
      _id: allocationId,
      schoolId
    });

    if (!allocation) {
      throw createValidationError('Subject allocation record not found.', null, 404);
    }

    const cleanStatus = String(status || '').toUpperCase();
    if (!['ACTIVE', 'INACTIVE'].includes(cleanStatus)) {
      throw createValidationError("Status must be either 'ACTIVE' or 'INACTIVE'.", null, 400);
    }

    allocation.status = cleanStatus;
    await allocation.save();

    return allocation;
  }

  /**
   * Build impact preview for single, multi-select, or Deallocate All without deleting anything.
   */
  static async getDeallocatePreview({ schoolId, academicYearRef, classRef, allocationIds = [] }) {
    const sId = schoolId.toUpperCase();
    const filter = { schoolId: sId, status: 'ACTIVE' };
    if (Array.isArray(allocationIds) && allocationIds.length > 0) {
      const validIds = allocationIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
      if (validIds.length === 0) {
        throw createValidationError('No valid subject allocation IDs provided.', null, 400);
      }
      filter._id = { $in: validIds };
    } else if (academicYearRef && classRef) {
      if (!mongoose.Types.ObjectId.isValid(academicYearRef) || !mongoose.Types.ObjectId.isValid(classRef)) {
        throw createValidationError('Invalid Academic Year or Class ID.', null, 400);
      }
      filter.academicYearRef = new mongoose.Types.ObjectId(academicYearRef);
      filter.classRef = new mongoose.Types.ObjectId(classRef);
    } else {
      throw createValidationError('Select one or more subject allocations or provide Class and Academic Year.', null, 400);
    }

    const targets = await ClassSubjectInfo.find(filter).sort({ subjectName: 1 }).lean();
    if (targets.length === 0) {
      return {
        subjects: [],
        activeTeacherAssignments: [],
        examConfigsCount: 0,
        enteredMarksCount: 0,
        submissionsCount: 0
      };
    }

    const ayIds = Array.from(new Set(targets.map((t) => String(t.academicYearRef)))).map((id) => new mongoose.Types.ObjectId(id));
    const classIds = Array.from(new Set(targets.map((t) => String(t.classRef)))).map((id) => new mongoose.Types.ObjectId(id));
    const subjectIds = Array.from(new Set(targets.map((t) => String(t.subjectRef)))).map((id) => new mongoose.Types.ObjectId(id));

    const [teacherAssignments, examConfigsCount, enteredMarksCount, submissionsCount] = await Promise.all([
      SubjectTeacherAssignmentInfo.find({
        schoolId: sId,
        academicYearRef: { $in: ayIds },
        classRef: { $in: classIds },
        subjectRef: { $in: subjectIds },
        status: 'ACTIVE'
      })
        .select('subjectName subjectCode sectionName teacherName teacherUserId')
        .sort({ subjectName: 1, sectionName: 1 })
        .lean(),
      ExaminationSubjectInfo.countDocuments({
        schoolId: sId,
        academicYearRef: { $in: ayIds },
        classRef: { $in: classIds },
        subjectRef: { $in: subjectIds },
        status: 'ACTIVE'
      }),
      MarksEntryInfo.countDocuments({
        schoolId: sId,
        academicYearRef: { $in: ayIds },
        classRef: { $in: classIds },
        subjectRef: { $in: subjectIds }
      }),
      MarksSubmissionInfo.countDocuments({
        schoolId: sId,
        academicYearRef: { $in: ayIds },
        classRef: { $in: classIds },
        subjectRef: { $in: subjectIds }
      })
    ]);

    return {
      subjects: targets.map((t) => ({
        allocationId: t._id,
        subjectRef: t.subjectRef,
        subjectCode: t.subjectCode,
        subjectName: t.subjectName,
        subjectType: t.subjectType
      })),
      activeTeacherAssignments: teacherAssignments.map((a) => ({
        _id: a._id,
        subjectName: a.subjectName,
        subjectCode: a.subjectCode,
        sectionName: a.sectionName,
        teacherName: a.teacherName,
        teacherUserId: a.teacherUserId
      })),
      examConfigsCount,
      enteredMarksCount,
      submissionsCount
    };
  }

  /**
   * Explicitly deallocate one or more allocated subjects from a class for a specific academic year.
   * Deactivates matching active teacher assignments (with Section 5 summary email per teacher),
   * NEVER deletes entered marks, submissions, or historical results!
   */
  static async deallocateBulk({ schoolId, academicYearRef, classRef, allocationIds = [], actorUser = null }) {
    const sId = schoolId.toUpperCase();
    const filter = { schoolId: sId, status: 'ACTIVE' };
    if (Array.isArray(allocationIds) && allocationIds.length > 0) {
      const validIds = allocationIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
      if (validIds.length === 0) {
        throw createValidationError('No valid subject allocation IDs provided.', null, 400);
      }
      filter._id = { $in: validIds };
    } else if (academicYearRef && classRef) {
      if (!mongoose.Types.ObjectId.isValid(academicYearRef) || !mongoose.Types.ObjectId.isValid(classRef)) {
        throw createValidationError('Invalid Academic Year or Class ID.', null, 400);
      }
      filter.academicYearRef = new mongoose.Types.ObjectId(academicYearRef);
      filter.classRef = new mongoose.Types.ObjectId(classRef);
    } else {
      throw createValidationError('Select one or more subject allocations to deallocate.');
    }

    const targets = await ClassSubjectInfo.find(filter);
    if (targets.length === 0) {
      throw createValidationError('No active subject allocations found matching the selection.', null, 404);
    }

    const targetIds = targets.map((t) => t._id);
    await ClassSubjectInfo.updateMany({ _id: { $in: targetIds } }, { $set: { status: 'INACTIVE' } });

    // Deactivate matching active teacher assignments for these (year, class, subject) pairs safely without touching marks!
    const pairOr = targets.map((t) => ({
      schoolId: sId,
      academicYearRef: t.academicYearRef,
      classRef: t.classRef,
      subjectRef: t.subjectRef,
      status: 'ACTIVE'
    }));

    let deactivatedAssignments = [];
    let emailFailures = [];
    if (pairOr.length > 0) {
      deactivatedAssignments = await SubjectTeacherAssignmentInfo.find({ $or: pairOr });
      if (deactivatedAssignments.length > 0) {
        const assignIds = deactivatedAssignments.map((a) => a._id);
        await SubjectTeacherAssignmentInfo.updateMany(
          { _id: { $in: assignIds } },
          { $set: { status: 'INACTIVE' } }
        );

        const userIds = Array.from(new Set(deactivatedAssignments.map((a) => String(a.teacherUserRef)).filter(Boolean)));
        const teacherUsers = await UserInfo.find({ _id: { $in: userIds }, schoolId: sId, status: 'ACTIVE' })
          .populate('employeeRef', 'fullName')
          .lean();
        const userMap = new Map(teacherUsers.map((u) => [String(u._id), u]));

        const changes = deactivatedAssignments
          .map((a) => {
            const tu = userMap.get(String(a.teacherUserRef));
            if (!tu) return null;
            return {
              type: 'DEALLOCATED',
              label: `${a.subjectName} (${a.subjectCode}) in ${a.className} - ${a.sectionName}`,
              oldTeacherUser: tu,
              reason: 'Subject deallocated from class'
            };
          })
          .filter(Boolean);

        if (changes.length > 0) {
          emailFailures = await NotificationService.dispatchTeacherAllocationChanges({
            schoolRef: targets[0].schoolRef,
            schoolId: sId,
            changes,
            actorUser,
            eventType: 'CLASS_SUBJECT_DEALLOCATED'
          });
        }
      }
    }

    return {
      deallocatedCount: targets.length,
      deactivatedTeacherAssignmentsCount: deactivatedAssignments.length,
      deallocatedSubjects: targets.map((t) => ({
        _id: t._id,
        academicYearRef: t.academicYearRef,
        classRef: t.classRef,
        subjectRef: t.subjectRef,
        subjectCode: t.subjectCode,
        subjectName: t.subjectName
      })),
      emailFailures
    };
  }

  /**
   * Explicitly deallocate a single allocated subject from a class for a specific academic year.
   * Academic-year aware; preserves historical marks, results, and school subject pool.
   */
  static async deallocateAllocation({ schoolId, allocationId, actorUser = null }) {
    const allocation = await ClassSubjectInfo.findOne({
      _id: allocationId,
      schoolId
    });

    if (!allocation) {
      const err = new Error('Subject allocation record not found.');
      err.statusCode = 404;
      throw err;
    }

    if (allocation.status === 'INACTIVE') {
      const err = new Error(`Subject '${allocation.subjectName}' is already deallocated from this class for the selected academic year.`);
      err.statusCode = 400;
      throw err;
    }

    const res = await this.deallocateBulk({
      schoolId,
      allocationIds: [allocation._id],
      actorUser
    });

    allocation.status = 'INACTIVE';
    const out = allocation.toObject ? allocation.toObject() : allocation;
    out.emailFailures = res.emailFailures || [];
    out.deactivatedTeacherAssignmentsCount = res.deactivatedTeacherAssignmentsCount || 0;
    return out;
  }
}

module.exports = ClassSubjectService;
