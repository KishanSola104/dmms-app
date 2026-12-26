const ClassInfo = require('../models/classInfo.model');
const SectionInfo = require('../models/sectionInfo.model');
const UserInfo = require('../models/userInfo.model');
const EmployeeInfo = require('../models/employeeInfo.model');
const ConfirmationCodeService = require('./confirmationCode.service');
const NotificationService = require('./notification.service');
const { createValidationError } = require('../utils/validation');

class ClassSectionService {
  /**
   * Helper to recalculate and sync Class Total Capacity & actual sections
   */
  static async recalculateClassCapacity(classId) {
    const sections = await SectionInfo.find({ classRef: classId, status: 'ACTIVE' });
    const totalCap = sections.reduce((sum, s) => sum + (s.maxCapacity || 0), 0);

    await ClassInfo.findByIdAndUpdate(classId, {
      totalCapacity: totalCap
    });

    return totalCap;
  }

  /**
   * Get eligible teachers for Class Teacher & Section Teacher dropdowns
   * Includes active Teachers and active Head Teacher
   */
  static async getEligibleTeachers(schoolId) {
    const users = await UserInfo.find({
      schoolId,
      roleCode: { $in: ['TEACHER', 'HEAD_TEACHER'] },
      status: 'ACTIVE'
    }).populate('employeeRef');

    return users.map(u => ({
      userId: u.userId,
      employeeId: u.employeeRef?._id,
      fullName: u.employeeRef?.fullName || u.userId,
      roleCode: u.roleCode,
      roleName: u.roleName,
      email: u.email
    }));
  }

  // ==========================================
  // CLASS MANAGEMENT
  // ==========================================

  /**
   * List classes with search, status filter, and pagination
   */
  static async listClasses({ schoolId, search = '', status = '', page = 1, limit = 10 }) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, parseInt(limit, 10) || 10);
    const skip = (pageNum - 1) * limitNum;

    const query = { schoolId };
    if (status && status !== 'ALL') {
      query.status = status.toUpperCase();
    }

    const classes = await ClassInfo.find(query)
      .populate('classTeacherRef')
      .sort({ className: 1 });

    // Fetch actual section count and ensure up-to-date capacity for each class
    const enhanced = await Promise.all(
      classes.map(async (c) => {
        const actualSectionsCount = await SectionInfo.countDocuments({ classRef: c._id });
        const activeSections = await SectionInfo.find({ classRef: c._id, status: 'ACTIVE' });
        const calculatedCap = activeSections.reduce((sum, s) => sum + (s.maxCapacity || 0), 0);

        return {
          _id: c._id,
          classCode: c.classCode,
          className: c.className,
          classTeacherId: c.classTeacherRef?._id || null,
          classTeacherName: c.classTeacherRef?.fullName || c.classTeacherName || 'Not Assigned',
          plannedSections: c.numberOfSections,
          actualSectionsCount,
          totalCapacity: calculatedCap,
          status: c.status,
          createdAt: c.createdAt
        };
      })
    );

    let filtered = enhanced;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = enhanced.filter(c =>
        c.classCode.toLowerCase().includes(q) || c.className.toLowerCase().includes(q)
      );
    }

    const totalRecords = filtered.length;
    const paginated = filtered.slice(skip, skip + limitNum);

    return {
      classes: paginated,
      pagination: {
        totalRecords,
        currentPage: pageNum,
        totalPages: Math.ceil(totalRecords / limitNum) || 1,
        limit: limitNum
      }
    };
  }

  /**
   * Determine teacher assignment transition action and validate optional teacher employee.
   */
  static async _resolveTeacherTransition({
    schoolId,
    prevTeacherRef,
    incomingTeacherId,
    assignAction,
    changeAction,
    removeAction,
    roleLabel
  }) {
    const prevId = prevTeacherRef ? String(prevTeacherRef) : '';
    const nextId = incomingTeacherId !== undefined ? String(incomingTeacherId || '').trim() : prevId;

    let action = null;
    if (prevId !== nextId) {
      if (!prevId && nextId) action = assignAction;
      else if (prevId && nextId) action = changeAction;
      else if (prevId && !nextId) action = removeAction;
    }

    let teacherDoc = null;
    if (incomingTeacherId !== undefined && nextId) {
      teacherDoc = await EmployeeInfo.findOne({ _id: nextId, schoolId });
      if (!teacherDoc) {
        throw createValidationError(`Selected ${roleLabel} is invalid or does not belong to this school.`);
      }
    }

    return {
      changed: prevId !== nextId,
      action,
      prevId,
      nextId,
      teacherDoc
    };
  }

  /**
   * Create Class (First-time Class Teacher allocation requires Admin Confirmation Code: CLASS_TEACHER_ASSIGN)
   */
  static async createClass({ user, schoolId, schoolRef, classCode, className, classTeacherId, numberOfSections, confirmationCode }) {
    if (!classCode || !className) {
      throw createValidationError('Class Code and Class Name are mandatory.');
    }

    const cleanCode = classCode.trim().toUpperCase();
    const cleanName = className.trim();

    // Check unique classCode within school
    const existing = await ClassInfo.findOne({ schoolId, classCode: cleanCode });
    if (existing) {
      throw createValidationError(`Class Code '${cleanCode}' already exists in this school.`, { classCode: 'Duplicate class code.' }, 409);
    }

    let teacherRef = null;
    let teacherName = '';

    if (classTeacherId) {
      const teacher = await EmployeeInfo.findOne({ _id: classTeacherId, schoolId });
      if (!teacher) {
        throw createValidationError('Selected Class Teacher is invalid or does not belong to this school.');
      }
      teacherRef = teacher._id;
      teacherName = teacher.fullName;
    }

    const numSections = parseInt(numberOfSections, 10);
    if (isNaN(numSections) || numSections < 1) {
      throw createValidationError('Number of sections must be a valid positive integer.');
    }

    if (teacherRef) {
      await ConfirmationCodeService.verifyAndConsume({
        adminUserId: user?.userId,
        schoolId,
        action: 'CLASS_TEACHER_ASSIGN',
        targetRecordId: `CREATE_CLASS:${cleanCode}`,
        code: confirmationCode
      });
    }

    const newClass = new ClassInfo({
      schoolRef,
      schoolId,
      classCode: cleanCode,
      className: cleanName,
      classTeacherRef: teacherRef,
      classTeacherName: teacherName,
      numberOfSections: numSections,
      totalCapacity: 0,
      status: 'ACTIVE'
    });

    await newClass.save();

    // Section 5: Class created -> In-app to All staff (0 email to all staff)
    await NotificationService.notifyAllActiveStaffInApp({
      schoolRef,
      schoolId,
      title: 'New Class Created',
      message: `Class '${newClass.className}' (${newClass.classCode}) was created.`,
      type: 'info',
      actorUser: user
    });

    // Section 5: If a Class Teacher was allocated at creation -> In-app + Email to that teacher only
    let emailFailures = [];
    if (teacherRef) {
      const [teacherUser] = await NotificationService.findActiveUsersByEmployeeRefs(schoolId, [teacherRef]);
      if (teacherUser) {
        emailFailures = await NotificationService.dispatchTeacherAllocationChanges({
          schoolRef,
          schoolId,
          changes: [{
            type: 'ALLOCATED',
            label: `Class Teacher for ${newClass.className} (${newClass.classCode})`,
            newTeacherUser: teacherUser
          }],
          actorUser: user,
          eventType: 'CLASS_TEACHER_ALLOCATED'
        });
      }
    }

    return {
      _id: newClass._id,
      classCode: newClass.classCode,
      className: newClass.className,
      classTeacherName: newClass.classTeacherName,
      numberOfSections: newClass.numberOfSections,
      totalCapacity: 0,
      status: newClass.status,
      emailFailures
    };
  }

  /**
   * Edit Class (Class Teacher assign/change/remove requires Admin Confirmation Code)
   */
  static async editClass({ user, schoolId, classId, classCode, className, classTeacherId, numberOfSections, confirmationCode }) {
    const classDoc = await ClassInfo.findOne({ _id: classId, schoolId });
    if (!classDoc) {
      throw createValidationError('Class not found.', null, 404);
    }

    let nextCode = classDoc.classCode;
    if (classCode) {
      const cleanCode = classCode.trim().toUpperCase();
      if (cleanCode !== classDoc.classCode) {
        const existing = await ClassInfo.findOne({ schoolId, classCode: cleanCode, _id: { $ne: classId } });
        if (existing) {
          throw createValidationError(`Class Code '${cleanCode}' already exists in this school.`, { classCode: 'Duplicate class code.' }, 409);
        }
        nextCode = cleanCode;
      }
    }

    let nextNumSections = classDoc.numberOfSections;
    if (numberOfSections !== undefined) {
      const numSections = parseInt(numberOfSections, 10);
      if (isNaN(numSections) || numSections < 1) {
        throw createValidationError('Number of sections must be a valid positive integer.');
      }
      nextNumSections = numSections;
    }

    const transition = await this._resolveTeacherTransition({
      schoolId,
      prevTeacherRef: classDoc.classTeacherRef,
      incomingTeacherId: classTeacherId,
      assignAction: 'CLASS_TEACHER_ASSIGN',
      changeAction: 'CLASS_TEACHER_CHANGE',
      removeAction: 'CLASS_TEACHER_REMOVE',
      roleLabel: 'Class Teacher'
    });

    if (transition.changed) {
      await ConfirmationCodeService.verifyAndConsume({
        adminUserId: user?.userId,
        schoolId,
        action: transition.action,
        targetRecordId: classDoc._id.toString(),
        code: confirmationCode
      });
    }

    classDoc.classCode = nextCode;
    if (className) {
      classDoc.className = className.trim();
    }
    classDoc.numberOfSections = nextNumSections;

    if (classTeacherId !== undefined) {
      if (transition.teacherDoc) {
        classDoc.classTeacherRef = transition.teacherDoc._id;
        classDoc.classTeacherName = transition.teacherDoc.fullName;
      } else {
        classDoc.classTeacherRef = null;
        classDoc.classTeacherName = '';
      }
    }

    await classDoc.save();

    // Recalculate capacity
    const cap = await this.recalculateClassCapacity(classDoc._id);

    // Section 5: Teacher allocated / reallocated / deallocated on Class
    let emailFailures = [];
    if (transition.changed) {
      const empIdsToFetch = [transition.prevId, transition.nextId].filter(Boolean);
      const userList = await NotificationService.findActiveUsersByEmployeeRefs(schoolId, empIdsToFetch);
      const byEmp = new Map(userList.map((u) => [String(u.employeeRef?._id || u.employeeRef), u]));

      const label = `Class Teacher for ${classDoc.className} (${classDoc.classCode})`;
      const changeType = !transition.prevId && transition.nextId
        ? 'ALLOCATED'
        : transition.prevId && transition.nextId
          ? 'REALLOCATED'
          : 'DEALLOCATED';

      emailFailures = await NotificationService.dispatchTeacherAllocationChanges({
        schoolRef: classDoc.schoolRef,
        schoolId,
        changes: [{
          type: changeType,
          label,
          oldTeacherUser: transition.prevId ? byEmp.get(String(transition.prevId)) : null,
          newTeacherUser: transition.nextId ? byEmp.get(String(transition.nextId)) : null
        }],
        actorUser: user,
        eventType: `CLASS_TEACHER_${changeType}`
      });
    }

    return {
      _id: classDoc._id,
      classCode: classDoc.classCode,
      className: classDoc.className,
      classTeacherName: classDoc.classTeacherName,
      numberOfSections: classDoc.numberOfSections,
      totalCapacity: cap,
      status: classDoc.status,
      emailFailures
    };
  }

  /**
   * Toggle Class Status (Deactivation requires Admin Confirmation Code: DEACTIVATE_CLASS)
   */
  static async toggleClassStatus({ user, schoolId, classId, status, confirmationCode }) {
    const classDoc = await ClassInfo.findOne({ _id: classId, schoolId });
    if (!classDoc) {
      throw createValidationError('Class not found.', null, 404);
    }

    const nextStatus = String(status || '').trim().toUpperCase();
    if (!['ACTIVE', 'INACTIVE'].includes(nextStatus)) {
      throw createValidationError("Class status must be 'ACTIVE' or 'INACTIVE'.");
    }

    const wasActive = classDoc.status !== 'INACTIVE';
    if (nextStatus === 'INACTIVE' && wasActive) {
      await ConfirmationCodeService.verifyAndConsume({
        adminUserId: user?.userId,
        schoolId,
        action: 'DEACTIVATE_CLASS',
        targetRecordId: classDoc._id.toString(),
        code: confirmationCode
      });
    }

    classDoc.status = nextStatus;
    await classDoc.save();

    // Section 5: Class deactivated -> In-app to All staff, Email to Affected teacher only
    let emailFailures = [];
    if (nextStatus === 'INACTIVE' && wasActive) {
      await NotificationService.notifyAllActiveStaffInApp({
        schoolRef: classDoc.schoolRef,
        schoolId,
        title: 'Class Deactivated',
        message: `Class '${classDoc.className}' (${classDoc.classCode}) has been deactivated.`,
        type: 'warning',
        actorUser: user
      });

      if (classDoc.classTeacherRef) {
        const [affectedTeacher] = await NotificationService.findActiveUsersByEmployeeRefs(schoolId, [classDoc.classTeacherRef]);
        if (affectedTeacher && affectedTeacher.email) {
          const mailRes = await NotificationService.sendInfoEmailWithTracking({
            schoolRef: classDoc.schoolRef,
            schoolId,
            to: affectedTeacher.email,
            recipientName: affectedTeacher.employeeRef?.fullName || affectedTeacher.userId,
            recipientUserId: affectedTeacher.userId,
            subject: `[DMMS] Class Deactivated - ${classDoc.className}`,
            title: 'Class Deactivated',
            headerColor: '#ea580c',
            bodyHtml: `<p>Hello <strong>${affectedTeacher.employeeRef?.fullName || affectedTeacher.userId}</strong>,</p><p>Class <strong>${classDoc.className}</strong> (<code>${classDoc.classCode}</code>), for which you are assigned as Class Teacher, has been deactivated.</p>`,
            eventType: 'CLASS_DEACTIVATED',
            actorUser: user
          });
          if (!mailRes.success && !mailRes.skipped) emailFailures.push(mailRes);
        }
      }
    }

    return {
      _id: classDoc._id,
      className: classDoc.className,
      status: classDoc.status,
      emailFailures
    };
  }

  // ==========================================
  // SECTION MANAGEMENT
  // ==========================================

  /**
   * List sections with search, class filter, status filter, and pagination
   */
  static async listSections({ schoolId, search = '', classId = '', status = '', page = 1, limit = 10 }) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, parseInt(limit, 10) || 10);
    const skip = (pageNum - 1) * limitNum;

    const query = { schoolId };
    if (classId && classId !== 'ALL') {
      query.classRef = classId;
    }
    if (status && status !== 'ALL') {
      query.status = status.toUpperCase();
    }

    const sections = await SectionInfo.find(query)
      .populate('classRef')
      .populate('sectionTeacherRef')
      .sort({ className: 1, sectionCode: 1 });

    const formatted = sections.map(s => ({
      _id: s._id,
      sectionCode: s.sectionCode,
      sectionName: s.sectionName,
      classId: s.classRef?._id || s.classRef,
      classCode: s.classCode,
      className: s.className,
      sectionTeacherId: s.sectionTeacherRef?._id || null,
      sectionTeacherName: s.sectionTeacherRef?.fullName || s.sectionTeacherName || 'Not Assigned',
      maxCapacity: s.maxCapacity,
      status: s.status,
      createdAt: s.createdAt
    }));

    let filtered = formatted;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = formatted.filter(s =>
        s.sectionCode.toLowerCase().includes(q) ||
        s.sectionName.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q)
      );
    }

    const totalRecords = filtered.length;
    const paginated = filtered.slice(skip, skip + limitNum);

    return {
      sections: paginated,
      pagination: {
        totalRecords,
        currentPage: pageNum,
        totalPages: Math.ceil(totalRecords / limitNum) || 1,
        limit: limitNum
      }
    };
  }

  /**
   * Create Section (First-time Section Teacher allocation requires Admin Confirmation Code: SECTION_TEACHER_ASSIGN)
   */
  static async createSection({ user, schoolId, schoolRef, classId, sectionCode, sectionName, sectionTeacherId, maxCapacity, confirmationCode }) {
    if (!classId || !sectionCode || !sectionName || !maxCapacity) {
      throw createValidationError('Class, Section Code, Section Name, and Maximum Capacity are mandatory.');
    }

    const classDoc = await ClassInfo.findOne({ _id: classId, schoolId });
    if (!classDoc) {
      throw createValidationError('Selected class not found in this school.', null, 404);
    }

    const cleanCode = sectionCode.trim().toUpperCase();
    const cleanName = sectionName.trim();
    const capacityNum = parseInt(maxCapacity, 10);

    if (isNaN(capacityNum) || capacityNum < 1) {
      throw createValidationError('Maximum Capacity must be a positive integer.');
    }

    // Check unique sectionCode within this class in this school
    const existing = await SectionInfo.findOne({
      schoolId,
      classRef: classDoc._id,
      sectionCode: cleanCode
    });
    if (existing) {
      throw createValidationError(`Section Code '${cleanCode}' already exists for class '${classDoc.className}'.`, { sectionCode: 'Duplicate section code.' }, 409);
    }

    let teacherRef = null;
    let teacherName = '';

    if (sectionTeacherId) {
      const teacher = await EmployeeInfo.findOne({ _id: sectionTeacherId, schoolId });
      if (!teacher) {
        throw createValidationError('Selected Section Teacher is invalid or does not belong to this school.');
      }
      teacherRef = teacher._id;
      teacherName = teacher.fullName;

      await ConfirmationCodeService.verifyAndConsume({
        adminUserId: user?.userId,
        schoolId,
        action: 'SECTION_TEACHER_ASSIGN',
        targetRecordId: `CREATE_SECTION:${classId}:${cleanCode}`,
        code: confirmationCode
      });
    }

    const section = new SectionInfo({
      schoolRef,
      schoolId,
      classRef: classDoc._id,
      classCode: classDoc.classCode,
      className: classDoc.className,
      sectionCode: cleanCode,
      sectionName: cleanName,
      sectionTeacherRef: teacherRef,
      sectionTeacherName: teacherName,
      maxCapacity: capacityNum,
      status: 'ACTIVE'
    });

    await section.save();

    // Recalculate class capacity
    await this.recalculateClassCapacity(classDoc._id);

    // Section 5: Section created -> In-app to All staff (0 email to all staff)
    await NotificationService.notifyAllActiveStaffInApp({
      schoolRef,
      schoolId,
      title: 'New Section Created',
      message: `Section '${section.sectionName}' (${section.sectionCode}) was created under ${section.className}.`,
      type: 'info',
      actorUser: user
    });

    // Section 5: If a Section Teacher was allocated at creation -> In-app + Email to that teacher only
    let emailFailures = [];
    if (teacherRef) {
      const [teacherUser] = await NotificationService.findActiveUsersByEmployeeRefs(schoolId, [teacherRef]);
      if (teacherUser) {
        emailFailures = await NotificationService.dispatchTeacherAllocationChanges({
          schoolRef,
          schoolId,
          changes: [{
            type: 'ALLOCATED',
            label: `Section Teacher for ${section.className} - ${section.sectionName} (${section.sectionCode})`,
            newTeacherUser: teacherUser
          }],
          actorUser: user,
          eventType: 'SECTION_TEACHER_ALLOCATED'
        });
      }
    }

    return {
      _id: section._id,
      sectionCode: section.sectionCode,
      sectionName: section.sectionName,
      className: section.className,
      sectionTeacherName: section.sectionTeacherName,
      maxCapacity: section.maxCapacity,
      status: section.status,
      emailFailures
    };
  }

  /**
   * Edit Section
   */
  /**
   * Edit Section (Section Teacher assign/change/remove requires Admin Confirmation Code)
   */
  static async editSection({ user, schoolId, sectionId, classId, sectionCode, sectionName, sectionTeacherId, maxCapacity, confirmationCode }) {
    const section = await SectionInfo.findOne({ _id: sectionId, schoolId });
    if (!section) {
      throw createValidationError('Section not found.', null, 404);
    }

    const oldClassId = section.classRef;

    let nextClassRef = section.classRef;
    let nextClassCode = section.classCode;
    let nextClassName = section.className;

    if (classId && classId.toString() !== section.classRef.toString()) {
      const targetClass = await ClassInfo.findOne({ _id: classId, schoolId });
      if (!targetClass) {
        throw createValidationError('Target class not found.', null, 404);
      }
      nextClassRef = targetClass._id;
      nextClassCode = targetClass.classCode;
      nextClassName = targetClass.className;
    }

    let nextSectionCode = section.sectionCode;
    if (sectionCode) {
      const cleanCode = sectionCode.trim().toUpperCase();
      if (cleanCode !== section.sectionCode || nextClassRef.toString() !== oldClassId.toString()) {
        const existing = await SectionInfo.findOne({
          schoolId,
          classRef: nextClassRef,
          sectionCode: cleanCode,
          _id: { $ne: sectionId }
        });
        if (existing) {
          throw createValidationError(`Section Code '${cleanCode}' already exists for this class.`, { sectionCode: 'Duplicate section code.' }, 409);
        }
        nextSectionCode = cleanCode;
      }
    }

    let nextCapacity = section.maxCapacity;
    if (maxCapacity !== undefined) {
      const capacityNum = parseInt(maxCapacity, 10);
      if (isNaN(capacityNum) || capacityNum < 1) {
        throw createValidationError('Maximum Capacity must be a positive integer.');
      }
      nextCapacity = capacityNum;
    }

    const transition = await this._resolveTeacherTransition({
      schoolId,
      prevTeacherRef: section.sectionTeacherRef,
      incomingTeacherId: sectionTeacherId,
      assignAction: 'SECTION_TEACHER_ASSIGN',
      changeAction: 'SECTION_TEACHER_CHANGE',
      removeAction: 'SECTION_TEACHER_REMOVE',
      roleLabel: 'Section Teacher'
    });

    if (transition.changed) {
      await ConfirmationCodeService.verifyAndConsume({
        adminUserId: user?.userId,
        schoolId,
        action: transition.action,
        targetRecordId: section._id.toString(),
        code: confirmationCode
      });
    }

    section.classRef = nextClassRef;
    section.classCode = nextClassCode;
    section.className = nextClassName;
    section.sectionCode = nextSectionCode;

    if (sectionName) {
      section.sectionName = sectionName.trim();
    }
    section.maxCapacity = nextCapacity;

    if (sectionTeacherId !== undefined) {
      if (transition.teacherDoc) {
        section.sectionTeacherRef = transition.teacherDoc._id;
        section.sectionTeacherName = transition.teacherDoc.fullName;
      } else {
        section.sectionTeacherRef = null;
        section.sectionTeacherName = '';
      }
    }

    await section.save();

    // Recalculate capacity for both old and new class if class changed
    await this.recalculateClassCapacity(section.classRef);
    if (oldClassId.toString() !== section.classRef.toString()) {
      await this.recalculateClassCapacity(oldClassId);
    }

    // Section 5: Teacher allocated / reallocated / deallocated on Section
    let emailFailures = [];
    if (transition.changed) {
      const empIdsToFetch = [transition.prevId, transition.nextId].filter(Boolean);
      const userList = await NotificationService.findActiveUsersByEmployeeRefs(schoolId, empIdsToFetch);
      const byEmp = new Map(userList.map((u) => [String(u.employeeRef?._id || u.employeeRef), u]));

      const label = `Section Teacher for ${section.className} - ${section.sectionName} (${section.sectionCode})`;
      const changeType = !transition.prevId && transition.nextId
        ? 'ALLOCATED'
        : transition.prevId && transition.nextId
          ? 'REALLOCATED'
          : 'DEALLOCATED';

      emailFailures = await NotificationService.dispatchTeacherAllocationChanges({
        schoolRef: section.schoolRef,
        schoolId,
        changes: [{
          type: changeType,
          label,
          oldTeacherUser: transition.prevId ? byEmp.get(String(transition.prevId)) : null,
          newTeacherUser: transition.nextId ? byEmp.get(String(transition.nextId)) : null
        }],
        actorUser: user,
        eventType: `SECTION_TEACHER_${changeType}`
      });
    }

    return {
      _id: section._id,
      sectionCode: section.sectionCode,
      sectionName: section.sectionName,
      className: section.className,
      sectionTeacherName: section.sectionTeacherName,
      maxCapacity: section.maxCapacity,
      status: section.status,
      emailFailures
    };
  }

  /**
   * Toggle Section Status (Deactivation requires Admin Confirmation Code: DEACTIVATE_SECTION)
   */
  static async toggleSectionStatus({ user, schoolId, sectionId, status, confirmationCode }) {
    const section = await SectionInfo.findOne({ _id: sectionId, schoolId });
    if (!section) {
      throw createValidationError('Section not found.', null, 404);
    }

    const nextStatus = String(status || '').trim().toUpperCase();
    if (!['ACTIVE', 'INACTIVE'].includes(nextStatus)) {
      throw createValidationError("Section status must be 'ACTIVE' or 'INACTIVE'.");
    }

    const wasActive = section.status !== 'INACTIVE';
    if (nextStatus === 'INACTIVE' && wasActive) {
      await ConfirmationCodeService.verifyAndConsume({
        adminUserId: user?.userId,
        schoolId,
        action: 'DEACTIVATE_SECTION',
        targetRecordId: section._id.toString(),
        code: confirmationCode
      });
    }

    section.status = nextStatus;
    await section.save();

    // Recalculate class capacity
    await this.recalculateClassCapacity(section.classRef);

    // Section 5: Section deactivated -> In-app to All staff, Email to Affected teacher only
    let emailFailures = [];
    if (nextStatus === 'INACTIVE' && wasActive) {
      await NotificationService.notifyAllActiveStaffInApp({
        schoolRef: section.schoolRef,
        schoolId,
        title: 'Section Deactivated',
        message: `Section '${section.sectionName}' (${section.sectionCode}) in ${section.className} has been deactivated.`,
        type: 'warning',
        actorUser: user
      });

      if (section.sectionTeacherRef) {
        const [affectedTeacher] = await NotificationService.findActiveUsersByEmployeeRefs(schoolId, [section.sectionTeacherRef]);
        if (affectedTeacher && affectedTeacher.email) {
          const mailRes = await NotificationService.sendInfoEmailWithTracking({
            schoolRef: section.schoolRef,
            schoolId,
            to: affectedTeacher.email,
            recipientName: affectedTeacher.employeeRef?.fullName || affectedTeacher.userId,
            recipientUserId: affectedTeacher.userId,
            subject: `[DMMS] Section Deactivated - ${section.className} (${section.sectionName})`,
            title: 'Section Deactivated',
            headerColor: '#ea580c',
            bodyHtml: `<p>Hello <strong>${affectedTeacher.employeeRef?.fullName || affectedTeacher.userId}</strong>,</p><p>Section <strong>${section.sectionName}</strong> in <strong>${section.className}</strong>, for which you are assigned as Section Teacher, has been deactivated.</p>`,
            eventType: 'SECTION_DEACTIVATED',
            actorUser: user
          });
          if (!mailRes.success && !mailRes.skipped) emailFailures.push(mailRes);
        }
      }
    }

    return {
      _id: section._id,
      sectionName: section.sectionName,
      status: section.status,
      emailFailures
    };
  }
}

module.exports = ClassSectionService;
