const mongoose = require('mongoose');
const SubjectTeacherAssignmentInfo = require('../models/subjectTeacherAssignmentInfo.model');
const ClassSubjectInfo = require('../models/classSubjectInfo.model');
const ClassInfo = require('../models/classInfo.model');
const SectionInfo = require('../models/sectionInfo.model');
const SubjectInfo = require('../models/subjectInfo.model');
const AcademicYearInfo = require('../models/academicYearInfo.model');
const UserInfo = require('../models/userInfo.model');
const EmployeeInfo = require('../models/employeeInfo.model');
const NotificationService = require('./notification.service');
const AuditLogService = require('./auditLog.service');
const { createValidationError } = require('../utils/validation');

class SubjectTeacherAssignmentService {
  /**
   * Section 5 compliant assignment notification dispatcher:
   * - Allocation: In-app + Email to THAT teacher only
   * - Reallocation: In-app + Email to OLD and NEW teacher
   * - Deallocation: In-app + Email to AFFECTED teacher only
   */
  static async sendAssignmentNotifications({
    isReassignment = false,
    isDeallocation = false,
    assignment,
    newTeacherUser = null,
    oldTeacherUser = null,
    reason = '',
    actorUser = null
  }) {
    const { schoolRef, schoolId, subjectName, subjectCode, className, sectionName } = assignment;
    const label = `${subjectName} (${subjectCode}) in ${className} - ${sectionName}`;

    if (isDeallocation) {
      return NotificationService.dispatchTeacherAllocationChanges({
        schoolRef,
        schoolId,
        changes: [{
          type: 'DEALLOCATED',
          label,
          oldTeacherUser,
          reason
        }],
        actorUser,
        eventType: 'SUBJECT_TEACHER_DEALLOCATED'
      });
    }

    if (isReassignment) {
      return NotificationService.dispatchTeacherAllocationChanges({
        schoolRef,
        schoolId,
        changes: [{
          type: 'REALLOCATED',
          label,
          oldTeacherUser,
          newTeacherUser
        }],
        actorUser,
        eventType: 'SUBJECT_TEACHER_REALLOCATED'
      });
    }

    return NotificationService.dispatchTeacherAllocationChanges({
      schoolRef,
      schoolId,
      changes: [{
        type: 'ALLOCATED',
        label,
        newTeacherUser
      }],
      actorUser,
      eventType: 'SUBJECT_TEACHER_ALLOCATED'
    });
  }

  /**
   * Fetch eligible sections, allocated subjects, and eligible teachers for assignment modal
   */
  static async getEligibleOptions({ schoolId, academicYearRef, classRef }) {
    if (!academicYearRef || !classRef) {
      throw createValidationError('Academic Year and Class are required.', null, 400);
    }
    if (!mongoose.Types.ObjectId.isValid(academicYearRef) || !mongoose.Types.ObjectId.isValid(classRef)) {
      throw createValidationError('Invalid Academic Year or Class ID.', null, 400);
    }

    // 1. Active sections for this class
    const sections = await SectionInfo.find({
      schoolId,
      classRef: new mongoose.Types.ObjectId(classRef),
      status: 'ACTIVE'
    }).sort({ sectionCode: 1 });

    // 2. Active subjects allocated to this class for this academic year
    const allocatedSubjects = await ClassSubjectInfo.find({
      schoolId,
      academicYearRef: new mongoose.Types.ObjectId(academicYearRef),
      classRef: new mongoose.Types.ObjectId(classRef),
      status: 'ACTIVE'
    }).sort({ subjectName: 1 });

    // 3. Eligible active Teachers and Head Teachers
    const eligibleUsers = await UserInfo.find({
      schoolId,
      roleCode: { $in: ['TEACHER', 'HEAD_TEACHER'] },
      status: 'ACTIVE'
    }).populate('employeeRef');

    const teachers = eligibleUsers.map(u => ({
      userId: u.userId,
      employeeId: u.employeeRef?._id,
      fullName: u.employeeRef?.fullName || u.userId,
      roleCode: u.roleCode,
      roleName: u.roleName,
      email: u.email
    }));

    return {
      sections: sections.map(s => ({
        _id: s._id,
        sectionCode: s.sectionCode,
        sectionName: s.sectionName,
        maxCapacity: s.maxCapacity
      })),
      allocatedSubjects: allocatedSubjects.map(sub => ({
        _id: sub._id,
        subjectRef: sub.subjectRef,
        subjectCode: sub.subjectCode,
        subjectName: sub.subjectName,
        subjectType: sub.subjectType,
        hasAdditionalComponents: sub.hasAdditionalComponents,
        totalAdditionalMarks: sub.totalAdditionalMarks
      })),
      teachers
    };
  }

  /**
   * List teacher assignments with search, filters, and pagination
   */
  static async listAssignments({
    schoolId,
    academicYearRef,
    classRef,
    sectionRef,
    subjectRef,
    teacherId,
    status = '',
    search = '',
    page = 1,
    limit = 10
  }) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, parseInt(limit, 10) || 10);
    const skip = (pageNum - 1) * limitNum;

    const query = { schoolId };

    if (academicYearRef) {
      if (!mongoose.Types.ObjectId.isValid(academicYearRef)) {
        throw createValidationError('Invalid Academic Year ID.', null, 400);
      }
      query.academicYearRef = new mongoose.Types.ObjectId(academicYearRef);
    }
    if (classRef) {
      if (!mongoose.Types.ObjectId.isValid(classRef)) {
        throw createValidationError('Invalid Class ID.', null, 400);
      }
      query.classRef = new mongoose.Types.ObjectId(classRef);
    }
    if (sectionRef) {
      if (!mongoose.Types.ObjectId.isValid(sectionRef)) {
        throw createValidationError('Invalid Section ID.', null, 400);
      }
      query.sectionRef = new mongoose.Types.ObjectId(sectionRef);
    }
    if (subjectRef) {
      if (!mongoose.Types.ObjectId.isValid(subjectRef)) {
        throw createValidationError('Invalid Subject ID.', null, 400);
      }
      query.subjectRef = new mongoose.Types.ObjectId(subjectRef);
    }
    if (teacherId) {
      if (!mongoose.Types.ObjectId.isValid(teacherId)) {
        throw createValidationError('Invalid Teacher ID.', null, 400);
      }
      query.teacherEmployeeRef = new mongoose.Types.ObjectId(teacherId);
    }
    if (status && status !== 'ALL') {
      query.status = status.toUpperCase();
    }

    const assignments = await SubjectTeacherAssignmentInfo.find(query)
      .populate('teacherUserRef', 'roleCode roleName')
      .sort({ className: 1, sectionCode: 1, subjectName: 1 });

    const formatted = assignments.map(a => ({
      _id: a._id,
      schoolId: a.schoolId,
      academicYearRef: a.academicYearRef,
      classRef: a.classRef,
      classCode: a.classCode,
      className: a.className,
      sectionRef: a.sectionRef,
      sectionCode: a.sectionCode,
      sectionName: a.sectionName,
      subjectRef: a.subjectRef,
      classSubjectRef: a.classSubjectRef,
      subjectCode: a.subjectCode,
      subjectName: a.subjectName,
      subjectType: a.subjectType,
      teacherEmployeeRef: a.teacherEmployeeRef,
      teacherUserRef: a.teacherUserRef?._id || a.teacherUserRef,
      teacherName: a.teacherName,
      teacherUserId: a.teacherUserId,
      teacherEmail: a.teacherEmail,
      teacherRoleCode: a.teacherUserRef?.roleCode || 'TEACHER',
      teacherRoleName: a.teacherUserRef?.roleName || 'Teacher',
      status: a.status,
      createdAt: a.createdAt
    }));

    let filtered = formatted;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = formatted.filter(a =>
        a.teacherName.toLowerCase().includes(q) ||
        a.subjectName.toLowerCase().includes(q) ||
        a.subjectCode.toLowerCase().includes(q) ||
        a.className.toLowerCase().includes(q) ||
        a.sectionName.toLowerCase().includes(q) ||
        a.teacherUserId.toLowerCase().includes(q)
      );
    }

    const totalRecords = filtered.length;
    const paginated = filtered.slice(skip, skip + limitNum);

    return {
      assignments: paginated,
      pagination: {
        totalRecords,
        currentPage: pageNum,
        totalPages: Math.ceil(totalRecords / limitNum) || 1,
        limit: limitNum
      }
    };
  }

  /**
   * Assign a teacher to a subject for a specific class section and academic year
   */
  static async assignTeacher({
    schoolId,
    schoolRef,
    academicYearRef,
    classRef,
    sectionRef,
    classSubjectRef,
    teacherEmployeeId,
    actorUser = null
  }) {
    if (!academicYearRef || !classRef || !sectionRef || !classSubjectRef || !teacherEmployeeId) {
      throw createValidationError('Academic Year, Class, Section, Subject, and Teacher are mandatory.', null, 400);
    }
    if (
      ![academicYearRef, classRef, sectionRef, classSubjectRef, teacherEmployeeId].every((id) =>
        mongoose.Types.ObjectId.isValid(id)
      )
    ) {
      throw createValidationError('One or more provided IDs are invalid.', null, 400);
    }

    // 1. Validate Academic Year
    const academicYear = await AcademicYearInfo.findOne({
      _id: academicYearRef,
      schoolId
    });
    if (!academicYear) {
      throw createValidationError('Academic Year not found or does not belong to your school.', null, 404);
    }

    // 2. Validate Class
    const classDoc = await ClassInfo.findOne({
      _id: classRef,
      schoolId,
      status: 'ACTIVE'
    });
    if (!classDoc) {
      throw createValidationError('Selected class not found or is currently inactive.', null, 400);
    }

    // 3. Validate Section belongs to Class and is active
    const sectionDoc = await SectionInfo.findOne({
      _id: sectionRef,
      classRef,
      schoolId,
      status: 'ACTIVE'
    });
    if (!sectionDoc) {
      throw createValidationError('Selected section not found or does not belong to the selected class.', null, 400);
    }

    // 4. Validate ClassSubject allocation is active for this class & academic year
    const classSubject = await ClassSubjectInfo.findOne({
      _id: classSubjectRef,
      classRef,
      academicYearRef,
      schoolId,
      status: 'ACTIVE'
    });
    if (!classSubject) {
      throw createValidationError('The selected subject has not been allocated to this class for the selected academic year.', null, 400);
    }

    // 5. Validate Teacher: must be active Teacher or Head Teacher in this school
    const teacherUser = await UserInfo.findOne({
      schoolId,
      employeeRef: teacherEmployeeId,
      status: 'ACTIVE',
      roleCode: { $in: ['TEACHER', 'HEAD_TEACHER'] }
    }).populate('employeeRef');

    if (!teacherUser || !teacherUser.employeeRef) {
      throw createValidationError('Selected teacher is not an active eligible Teacher or Head Teacher in this school.', null, 400);
    }

    // 6. Enforce ONLY ONE active teacher assignment for this (academicYear, class, section, subject)
    const existingActive = await SubjectTeacherAssignmentInfo.findOne({
      schoolId,
      academicYearRef: new mongoose.Types.ObjectId(academicYearRef),
      classRef: new mongoose.Types.ObjectId(classRef),
      sectionRef: new mongoose.Types.ObjectId(sectionRef),
      subjectRef: classSubject.subjectRef,
      status: 'ACTIVE'
    });

    if (existingActive) {
      throw createValidationError(
        `Teacher '${existingActive.teacherName}' is already actively assigned to teach ${classSubject.subjectName} in ${classDoc.className}, ${sectionDoc.sectionName} for this academic year.`,
        null,
        409
      );
    }

    // 7. Create assignment record
    const assignment = new SubjectTeacherAssignmentInfo({
      schoolRef,
      schoolId,
      academicYearRef,
      classSubjectRef: classSubject._id,
      classRef: classDoc._id,
      sectionRef: sectionDoc._id,
      subjectRef: classSubject.subjectRef,
      teacherEmployeeRef: teacherEmployeeId,
      teacherUserRef: teacherUser._id,
      classCode: classDoc.classCode,
      className: classDoc.className,
      sectionCode: sectionDoc.sectionCode,
      sectionName: sectionDoc.sectionName,
      subjectCode: classSubject.subjectCode,
      subjectName: classSubject.subjectName,
      subjectType: classSubject.subjectType,
      teacherName: teacherUser.employeeRef.fullName || teacherUser.userId,
      teacherUserId: teacherUser.userId,
      teacherEmail: teacherUser.email,
      status: 'ACTIVE'
    });

    await assignment.save();

    // 8. Dispatch Section 5 notifications (That teacher only, in-app + email)
    const emailFailures = await SubjectTeacherAssignmentService.sendAssignmentNotifications({
      isReassignment: false,
      assignment,
      newTeacherUser: teacherUser,
      actorUser
    });

    if (actorUser) {
      await AuditLogService.log({
        schoolRef,
        schoolId,
        academicYearRef,
        classRef: classDoc._id,
        sectionRef: sectionDoc._id,
        subjectRef: classSubject.subjectRef,
        module: 'TEACHER_ASSIGNMENT',
        entityType: 'SubjectTeacherAssignmentInfo',
        entityId: assignment._id.toString(),
        action: 'TEACHER_ASSIGNED',
        details: `Assigned ${assignment.teacherName} to ${assignment.subjectName} (${assignment.className} - ${assignment.sectionName})`,
        newValue: {
          teacherName: assignment.teacherName,
          teacherUserId: assignment.teacherUserId,
          subjectName: assignment.subjectName,
          className: assignment.className,
          sectionName: assignment.sectionName,
          status: 'ACTIVE'
        },
        user: actorUser
      });
    }

    const out = assignment.toObject ? assignment.toObject() : assignment;
    out.emailFailures = emailFailures || [];
    return out;
  }

  /**
   * Reassign a teacher to an existing assignment
   */
  static async reassignTeacher({ schoolId, assignmentId, newTeacherEmployeeId, actorUser = null }) {
    if (!assignmentId || !newTeacherEmployeeId) {
      throw createValidationError('Assignment ID and new Teacher are required.', null, 400);
    }
    if (!mongoose.Types.ObjectId.isValid(assignmentId) || !mongoose.Types.ObjectId.isValid(newTeacherEmployeeId)) {
      throw createValidationError('Invalid Assignment ID or Teacher ID.', null, 400);
    }

    const assignment = await SubjectTeacherAssignmentInfo.findOne({
      _id: assignmentId,
      schoolId
    });
    if (!assignment) {
      throw createValidationError('Teacher assignment record not found.', null, 404);
    }

    if (assignment.teacherEmployeeRef.toString() === newTeacherEmployeeId.toString()) {
      throw createValidationError('This teacher is already assigned to this subject assignment.', null, 400);
    }

    // Validate new Teacher
    const newTeacherUser = await UserInfo.findOne({
      schoolId,
      employeeRef: newTeacherEmployeeId,
      status: 'ACTIVE',
      roleCode: { $in: ['TEACHER', 'HEAD_TEACHER'] }
    }).populate('employeeRef');

    if (!newTeacherUser || !newTeacherUser.employeeRef) {
      throw createValidationError('Selected replacement teacher is not an active eligible Teacher or Head Teacher in this school.', null, 400);
    }

    // Fetch old teacher user
    const oldTeacherUser = await UserInfo.findOne({
      _id: assignment.teacherUserRef,
      schoolId
    }).populate('employeeRef');

    // Fetch related docs for notification text
    const classDoc = await ClassInfo.findById(assignment.classRef);
    const sectionDoc = await SectionInfo.findById(assignment.sectionRef);
    const academicYear = await AcademicYearInfo.findById(assignment.academicYearRef);

    // Update assignment
    const prevTeacherName = assignment.teacherName;
    const prevTeacherUserId = assignment.teacherUserId;
    assignment.teacherEmployeeRef = newTeacherEmployeeId;
    assignment.teacherUserRef = newTeacherUser._id;
    assignment.teacherName = newTeacherUser.employeeRef.fullName || newTeacherUser.userId;
    assignment.teacherUserId = newTeacherUser.userId;
    assignment.teacherEmail = newTeacherUser.email;
    assignment.status = 'ACTIVE';

    await assignment.save();

    // Dispatch Section 5 reassignment notifications (Old & New teacher, in-app + email)
    const emailFailures = await SubjectTeacherAssignmentService.sendAssignmentNotifications({
      isReassignment: true,
      assignment,
      newTeacherUser,
      oldTeacherUser,
      actorUser
    });

    if (actorUser) {
      await AuditLogService.log({
        schoolRef: assignment.schoolRef,
        schoolId,
        academicYearRef: assignment.academicYearRef,
        classRef: assignment.classRef,
        sectionRef: assignment.sectionRef,
        subjectRef: assignment.subjectRef,
        module: 'TEACHER_ASSIGNMENT',
        entityType: 'SubjectTeacherAssignmentInfo',
        entityId: assignment._id.toString(),
        action: 'TEACHER_REASSIGNED',
        details: `Reassigned ${assignment.subjectName} (${assignment.className} - ${assignment.sectionName}) from ${prevTeacherName} to ${assignment.teacherName}`,
        previousValue: { teacherName: prevTeacherName, teacherUserId: prevTeacherUserId },
        newValue: { teacherName: assignment.teacherName, teacherUserId: assignment.teacherUserId },
        user: actorUser
      });
    }

    const out = assignment.toObject ? assignment.toObject() : assignment;
    out.emailFailures = emailFailures || [];
    return out;
  }

  /**
   * Deallocate a subject assignment safely (preserves all historical marks & results)
   */
  static async deallocateAssignment({ schoolId, assignmentId, reason = '', actorUser = null }) {
    if (!mongoose.Types.ObjectId.isValid(assignmentId)) {
      throw createValidationError('Invalid Assignment ID.', null, 400);
    }
    const assignment = await SubjectTeacherAssignmentInfo.findOne({
      _id: assignmentId,
      schoolId
    });
    if (!assignment) {
      throw createValidationError('Teacher assignment record not found.', null, 404);
    }
    if (assignment.status === 'INACTIVE') {
      throw createValidationError('This subject assignment has already been deallocated.', null, 400);
    }

    assignment.status = 'INACTIVE';
    await assignment.save();

    let emailFailures = [];
    const teacherUser = await UserInfo.findOne({
      _id: assignment.teacherUserRef,
      schoolId,
      status: 'ACTIVE'
    })
      .populate('employeeRef', 'fullName')
      .lean();

    if (teacherUser) {
      emailFailures = await SubjectTeacherAssignmentService.sendAssignmentNotifications({
        isDeallocation: true,
        assignment,
        oldTeacherUser: teacherUser,
        reason,
        actorUser
      });
    }

    if (actorUser) {
      await AuditLogService.log({
        schoolRef: assignment.schoolRef,
        schoolId,
        academicYearRef: assignment.academicYearRef,
        classRef: assignment.classRef,
        sectionRef: assignment.sectionRef,
        subjectRef: assignment.subjectRef,
        module: 'TEACHER_ASSIGNMENT',
        entityType: 'SubjectTeacherAssignmentInfo',
        entityId: assignment._id.toString(),
        action: 'SUBJECT_DEALLOCATED',
        details: `Deallocated ${assignment.subjectName} (${assignment.className} - ${assignment.sectionName}) from ${assignment.teacherName}${reason ? `. Reason: ${reason.trim()}` : ''}`,
        previousValue: { status: 'ACTIVE', teacherName: assignment.teacherName, teacherUserId: assignment.teacherUserId },
        newValue: { status: 'INACTIVE' },
        user: actorUser
      });
    }

    const out = assignment.toObject ? assignment.toObject() : assignment;
    out.emailFailures = emailFailures || [];
    return out;
  }

  /**
   * Toggle status of an assignment (ACTIVE / INACTIVE)
   */
  static async toggleAssignmentStatus({ schoolId, assignmentId, status, actorUser = null }) {
    if (!mongoose.Types.ObjectId.isValid(assignmentId)) {
      throw createValidationError('Invalid Assignment ID.', null, 400);
    }
    const assignment = await SubjectTeacherAssignmentInfo.findOne({
      _id: assignmentId,
      schoolId
    });
    if (!assignment) {
      throw createValidationError('Teacher assignment record not found.', null, 404);
    }

    const cleanStatus = typeof status === 'string' ? status.toUpperCase() : '';
    if (!['ACTIVE', 'INACTIVE'].includes(cleanStatus)) {
      throw createValidationError("Status must be either 'ACTIVE' or 'INACTIVE'.", null, 400);
    }

    // If activating, verify no other active assignment exists for this exact combination
    if (cleanStatus === 'ACTIVE') {
      const conflicting = await SubjectTeacherAssignmentInfo.findOne({
        schoolId,
        academicYearRef: assignment.academicYearRef,
        classRef: assignment.classRef,
        sectionRef: assignment.sectionRef,
        subjectRef: assignment.subjectRef,
        status: 'ACTIVE',
        _id: { $ne: assignment._id }
      });

      if (conflicting) {
        throw createValidationError(
          `Cannot activate: Teacher '${conflicting.teacherName}' is already actively assigned to this subject and section.`,
          null,
          409
        );
      }
    }

    const prevStatus = assignment.status;
    assignment.status = cleanStatus;
    await assignment.save();

    let emailFailures = [];
    if (prevStatus !== cleanStatus) {
      const teacherUser = await UserInfo.findOne({
        _id: assignment.teacherUserRef,
        schoolId,
        status: 'ACTIVE'
      })
        .populate('employeeRef', 'fullName')
        .lean();

      if (teacherUser) {
        emailFailures = await SubjectTeacherAssignmentService.sendAssignmentNotifications({
          isDeallocation: cleanStatus === 'INACTIVE',
          isReassignment: false,
          assignment,
          newTeacherUser: cleanStatus === 'ACTIVE' ? teacherUser : null,
          oldTeacherUser: cleanStatus === 'INACTIVE' ? teacherUser : null,
          actorUser
        });
      }
    }

    if (actorUser) {
      await AuditLogService.log({
        schoolRef: assignment.schoolRef,
        schoolId,
        academicYearRef: assignment.academicYearRef,
        classRef: assignment.classRef,
        sectionRef: assignment.sectionRef,
        subjectRef: assignment.subjectRef,
        module: 'TEACHER_ASSIGNMENT',
        entityType: 'SubjectTeacherAssignmentInfo',
        entityId: assignment._id.toString(),
        action: cleanStatus === 'INACTIVE' ? 'SUBJECT_DEALLOCATED' : 'TEACHER_ASSIGNMENT_ACTIVATED',
        details: `${cleanStatus === 'INACTIVE' ? 'Deallocated' : 'Activated'} ${assignment.subjectName} (${assignment.className} - ${assignment.sectionName}) for ${assignment.teacherName}`,
        previousValue: { status: prevStatus },
        newValue: { status: cleanStatus },
        user: actorUser
      });
    }

    const out = assignment.toObject ? assignment.toObject() : assignment;
    out.emailFailures = emailFailures || [];
    return out;
  }

  /**
   * Section 6.5: Single Class Assignment Grid (rows: allocated subjects, cols: active sections)
   */
  static async getClassAssignmentGrid({ schoolId, academicYearRef, classRef }) {
    if (!academicYearRef || !classRef) {
      throw createValidationError('Academic Year and Class are required.');
    }
    if (!mongoose.Types.ObjectId.isValid(academicYearRef) || !mongoose.Types.ObjectId.isValid(classRef)) {
      throw createValidationError('Invalid Academic Year or Class ID.', null, 400);
    }

    const ayId = new mongoose.Types.ObjectId(academicYearRef);
    const clsId = new mongoose.Types.ObjectId(classRef);

    const [classDoc, academicYear, sections, allocatedSubjects, eligibleUsers, activeAssignments] = await Promise.all([
      ClassInfo.findOne({ _id: clsId, schoolId }).lean(),
      AcademicYearInfo.findOne({ _id: ayId, schoolId }).lean(),
      SectionInfo.find({ schoolId, classRef: clsId, status: 'ACTIVE' }).sort({ sectionCode: 1 }).lean(),
      ClassSubjectInfo.find({ schoolId, academicYearRef: ayId, classRef: clsId, status: 'ACTIVE' })
        .sort({ subjectName: 1 })
        .lean(),
      UserInfo.find({
        schoolId,
        roleCode: { $in: ['TEACHER', 'HEAD_TEACHER'] },
        status: 'ACTIVE'
      })
        .populate('employeeRef')
        .sort({ userId: 1 })
        .lean(),
      SubjectTeacherAssignmentInfo.find({
        schoolId,
        academicYearRef: ayId,
        classRef: clsId,
        status: 'ACTIVE'
      }).lean()
    ]);

    if (!classDoc) {
      throw createValidationError('Selected class was not found in this school.', null, 404);
    }
    if (!academicYear) {
      throw createValidationError('Selected academic year was not found in this school.', null, 404);
    }

    const teachers = eligibleUsers
      .filter((u) => u.employeeRef?._id)
      .map((u) => ({
        userId: u.userId,
        employeeId: u.employeeRef._id.toString(),
        fullName: u.employeeRef.fullName || u.userId,
        roleCode: u.roleCode,
        roleName: u.roleName,
        email: u.email
      }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    const cells = {};
    for (const a of activeAssignments) {
      const key = `${a.classSubjectRef.toString()}_${a.sectionRef.toString()}`;
      cells[key] = {
        assignmentId: a._id,
        classSubjectRef: a.classSubjectRef,
        sectionRef: a.sectionRef,
        subjectRef: a.subjectRef,
        teacherEmployeeId: a.teacherEmployeeRef ? a.teacherEmployeeRef.toString() : '',
        teacherName: a.teacherName,
        teacherUserId: a.teacherUserId
      };
    }

    return {
      academicYear: { _id: academicYear._id, yearCode: academicYear.yearCode, yearName: academicYear.yearName },
      selectedClass: { _id: classDoc._id, classCode: classDoc.classCode, className: classDoc.className },
      sections: sections.map((s) => ({
        _id: s._id,
        sectionCode: s.sectionCode,
        sectionName: s.sectionName,
        maxCapacity: s.maxCapacity
      })),
      subjects: allocatedSubjects.map((cs) => ({
        _id: cs._id,
        subjectRef: cs.subjectRef,
        subjectCode: cs.subjectCode,
        subjectName: cs.subjectName,
        subjectType: cs.subjectType,
        hasAdditionalComponents: Boolean(cs.hasAdditionalComponents),
        totalAdditionalMarks: cs.totalAdditionalMarks || 0
      })),
      teachers,
      cells
    };
  }

  /**
   * Section 6.5: Batch Save Class Assignment Grid (Save All)
   * Updates all added/changed/cleared cells for a class+year and dispatches ONE summary email per affected teacher.
   */
  static async saveClassAssignmentGrid({ schoolId, schoolRef, academicYearRef, classRef, updates = [], actorUser = null }) {
    if (!academicYearRef || !classRef) {
      throw createValidationError('Academic Year and Class are required.');
    }
    if (!mongoose.Types.ObjectId.isValid(academicYearRef) || !mongoose.Types.ObjectId.isValid(classRef)) {
      throw createValidationError('Invalid Academic Year or Class ID.', null, 400);
    }
    if (!Array.isArray(updates) || updates.length === 0) {
      throw createValidationError('No grid changes provided.');
    }

    const ayId = new mongoose.Types.ObjectId(academicYearRef);
    const clsId = new mongoose.Types.ObjectId(classRef);

    const [classDoc, academicYear, sections, classSubjects, eligibleUsers, existingActive] = await Promise.all([
      ClassInfo.findOne({ _id: clsId, schoolId }),
      AcademicYearInfo.findOne({ _id: ayId, schoolId }),
      SectionInfo.find({ schoolId, classRef: clsId, status: 'ACTIVE' }).lean(),
      ClassSubjectInfo.find({ schoolId, academicYearRef: ayId, classRef: clsId, status: 'ACTIVE' }).lean(),
      UserInfo.find({
        schoolId,
        roleCode: { $in: ['TEACHER', 'HEAD_TEACHER'] },
        status: 'ACTIVE'
      })
        .populate('employeeRef')
        .lean(),
      SubjectTeacherAssignmentInfo.find({
        schoolId,
        academicYearRef: ayId,
        classRef: clsId,
        status: 'ACTIVE'
      })
    ]);

    if (!classDoc || !academicYear) {
      throw createValidationError('Valid Academic Year and Class are required.', null, 404);
    }

    const secMap = new Map(sections.map((s) => [String(s._id), s]));
    const csMap = new Map(classSubjects.map((cs) => [String(cs._id), cs]));
    const teacherByEmp = new Map(
      eligibleUsers
        .filter((u) => u.employeeRef?._id)
        .map((u) => [String(u.employeeRef._id), u])
    );
    const activeByKey = new Map(
      existingActive.map((a) => [`${String(a.classSubjectRef)}_${String(a.sectionRef)}`, a])
    );

    const notificationChanges = [];
    let assignedCount = 0;
    let reassignedCount = 0;
    let deallocatedCount = 0;
    let unchangedCount = 0;

    for (const u of updates) {
      const csIdStr = String(u.classSubjectRef || '');
      const secIdStr = String(u.sectionRef || '');
      const csDoc = csMap.get(csIdStr);
      const secDoc = secMap.get(secIdStr);
      if (!csDoc || !secDoc) {
        throw createValidationError('One or more selected subject/section cells are invalid or inactive for this class.');
      }

      const nextEmpId = u.teacherEmployeeId ? String(u.teacherEmployeeId).trim() : '';
      let nextTeacherUser = null;
      if (nextEmpId) {
        nextTeacherUser = teacherByEmp.get(nextEmpId);
        if (!nextTeacherUser) {
          throw createValidationError('One or more selected teachers are inactive or do not belong to this school.');
        }
      }

      const key = `${csIdStr}_${secIdStr}`;
      const existing = activeByKey.get(key);
      const prevEmpId = existing?.teacherEmployeeRef ? String(existing.teacherEmployeeRef) : '';
      const label = `${csDoc.subjectName} (${csDoc.subjectCode}) in ${classDoc.className} - ${secDoc.sectionName}`;

      if (!existing && !nextEmpId) {
        unchangedCount += 1;
        continue;
      }
      if (existing && prevEmpId === nextEmpId) {
        unchangedCount += 1;
        continue;
      }

      if (!existing && nextEmpId) {
        await SubjectTeacherAssignmentInfo.create({
          schoolRef,
          schoolId,
          academicYearRef: ayId,
          classSubjectRef: csDoc._id,
          classRef: classDoc._id,
          sectionRef: secDoc._id,
          subjectRef: csDoc.subjectRef,
          teacherEmployeeRef: nextTeacherUser.employeeRef._id,
          teacherUserRef: nextTeacherUser._id,
          classCode: classDoc.classCode,
          className: classDoc.className,
          sectionCode: secDoc.sectionCode,
          sectionName: secDoc.sectionName,
          subjectCode: csDoc.subjectCode,
          subjectName: csDoc.subjectName,
          subjectType: csDoc.subjectType,
          teacherName: nextTeacherUser.employeeRef.fullName || nextTeacherUser.userId,
          teacherUserId: nextTeacherUser.userId,
          teacherEmail: nextTeacherUser.email,
          status: 'ACTIVE'
        });
        assignedCount += 1;
        notificationChanges.push({
          type: 'ALLOCATED',
          label,
          newTeacherUser: nextTeacherUser
        });
      } else if (existing && nextEmpId) {
        const oldTeacherUser =
          teacherByEmp.get(prevEmpId) ||
          (await UserInfo.findById(existing.teacherUserRef).populate('employeeRef', 'fullName').lean());
        existing.teacherEmployeeRef = nextTeacherUser.employeeRef._id;
        existing.teacherUserRef = nextTeacherUser._id;
        existing.teacherName = nextTeacherUser.employeeRef.fullName || nextTeacherUser.userId;
        existing.teacherUserId = nextTeacherUser.userId;
        existing.teacherEmail = nextTeacherUser.email;
        existing.status = 'ACTIVE';
        await existing.save();
        reassignedCount += 1;
        notificationChanges.push({
          type: 'REALLOCATED',
          label,
          oldTeacherUser,
          newTeacherUser: nextTeacherUser
        });
      } else if (existing && !nextEmpId) {
        const oldTeacherUser =
          teacherByEmp.get(prevEmpId) ||
          (await UserInfo.findById(existing.teacherUserRef).populate('employeeRef', 'fullName').lean());
        existing.status = 'INACTIVE';
        await existing.save();
        deallocatedCount += 1;
        notificationChanges.push({
          type: 'DEALLOCATED',
          label,
          oldTeacherUser,
          reason: 'Updated via Teacher Assignment Grid'
        });
      }
    }

    let emailFailures = [];
    if (notificationChanges.length > 0) {
      emailFailures = await NotificationService.dispatchTeacherAllocationChanges({
        schoolRef,
        schoolId,
        changes: notificationChanges,
        actorUser,
        eventType: 'TEACHER_GRID_BATCH_SAVED'
      });

      if (actorUser) {
        await AuditLogService.log({
          schoolRef,
          schoolId,
          academicYearRef: ayId,
          classRef: classDoc._id,
          module: 'TEACHER_ASSIGNMENT',
          entityType: 'SubjectTeacherAssignmentInfo',
          entityId: classDoc._id.toString(),
          action: 'TEACHER_GRID_SAVED',
          details: `Saved Teacher Assignment Grid for ${classDoc.className}: ${assignedCount} assigned, ${reassignedCount} reassigned, ${deallocatedCount} deallocated`,
          newValue: { assignedCount, reassignedCount, deallocatedCount },
          user: actorUser
        });
      }
    }

    return {
      summary: {
        assignedCount,
        reassignedCount,
        deallocatedCount,
        unchangedCount
      },
      emailFailures
    };
  }
}

module.exports = SubjectTeacherAssignmentService;
