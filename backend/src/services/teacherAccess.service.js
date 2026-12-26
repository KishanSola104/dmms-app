const SubjectTeacherAssignmentInfo = require('../models/subjectTeacherAssignmentInfo.model');
const ClassInfo = require('../models/classInfo.model');
const SectionInfo = require('../models/sectionInfo.model');

class TeacherAccessService {
  /**
   * Compute actual teaching & class-teacher responsibilities for an authenticated user.
   * Supports both TEACHER role and HEAD_TEACHER role with teaching assignments.
   */
  static async getTeacherAccessContext(user) {
    if (!user) {
      return {
        hasTeachingAccess: false,
        isTeacherRole: false,
        isHeadTeacherWithDuties: false,
        hasSubjectAssignments: false,
        hasClassTeacherAssignments: false,
        classTeacherSectionIds: [],
        assignedSectionSubjectKeys: []
      };
    }

    const roleCode = (user.roleCode || '').toUpperCase();
    const schoolId = (user.schoolId || '').toUpperCase();
    const employeeRef = user.employeeRef?._id || user.employeeRef;
    const userRef = user._id;

    if (!['TEACHER', 'HEAD_TEACHER'].includes(roleCode)) {
      return {
        hasTeachingAccess: false,
        isTeacherRole: false,
        isHeadTeacherWithDuties: false,
        hasSubjectAssignments: false,
        hasSectionTeacherAssignments: false,
        hasTrueClassTeacherAssignments: false,
        hasClassTeacherAssignments: false,
        sectionTeacherSections: [],
        classTeacherClasses: [],
        classTeacherSectionIds: [],
        assignedSectionSubjectKeys: []
      };
    }

    const [subjectAssignments, assignedClasses, assignedSections] = await Promise.all([
      SubjectTeacherAssignmentInfo.find({
        schoolId,
        status: 'ACTIVE',
        $or: [
          { teacherUserRef: userRef },
          ...(employeeRef ? [{ teacherEmployeeRef: employeeRef }] : [])
        ]
      })
        .select('academicYearRef classRef sectionRef subjectRef subjectType')
        .lean(),
      employeeRef
        ? ClassInfo.find({ schoolId, classTeacherRef: employeeRef, status: 'ACTIVE' })
            .select('_id classCode className')
            .lean()
        : Promise.resolve([]),
      employeeRef
        ? SectionInfo.find({ schoolId, sectionTeacherRef: employeeRef, status: 'ACTIVE' })
            .select('_id classRef classCode className sectionCode sectionName')
            .lean()
        : Promise.resolve([])
    ]);

    // Step 2 Section Teacher scope: explicit sectionTeacherRef, OR classTeacherRef only where sectionTeacherRef is unset
    let allSectionsOfAssignedClasses = [];
    let fallbackSectionTeacherSections = [];
    if (assignedClasses.length > 0 && employeeRef) {
      const empStr = employeeRef.toString();
      allSectionsOfAssignedClasses = await SectionInfo.find({
        schoolId,
        classRef: { $in: assignedClasses.map(c => c._id) },
        status: 'ACTIVE'
      })
        .select('_id classRef classCode className sectionCode sectionName sectionTeacherRef sectionTeacherName')
        .lean();
      fallbackSectionTeacherSections = allSectionsOfAssignedClasses.filter(
        sec => !sec.sectionTeacherRef || sec.sectionTeacherRef.toString() === empStr
      );
    }

    const sectionTeacherMap = new Map();
    for (const sec of [...assignedSections, ...fallbackSectionTeacherSections]) {
      sectionTeacherMap.set(sec._id.toString(), sec);
    }

    // Union of Section Teacher scope (Step 2) + Class Teacher scope (Step 3) for read access & Teacher Panel switch
    const classTeacherSectionMap = new Map(sectionTeacherMap);
    for (const sec of allSectionsOfAssignedClasses) {
      classTeacherSectionMap.set(sec._id.toString(), sec);
    }

    const hasSubjectAssignments = subjectAssignments.length > 0;
    const hasSectionTeacherAssignments = sectionTeacherMap.size > 0;
    const hasTrueClassTeacherAssignments = assignedClasses.length > 0;
    const hasClassTeacherAssignments = classTeacherSectionMap.size > 0;
    const isTeacherRole = roleCode === 'TEACHER';
    const isHeadTeacherRole = roleCode === 'HEAD_TEACHER';
    const isHeadTeacherWithDuties =
      isHeadTeacherRole && (hasSubjectAssignments || hasClassTeacherAssignments || hasSectionTeacherAssignments || hasTrueClassTeacherAssignments);
    // Section 9: Head Teachers must always be able to access/switch to the Teacher Panel even with zero assignments
    const hasTeachingAccess = isTeacherRole || isHeadTeacherRole;

    return {
      hasTeachingAccess,
      isTeacherRole,
      isHeadTeacherWithDuties,
      hasSubjectAssignments,
      hasSectionTeacherAssignments,
      hasTrueClassTeacherAssignments,
      hasClassTeacherAssignments,
      sectionTeacherSections: Array.from(sectionTeacherMap.values()),
      classTeacherClasses: assignedClasses,
      classTeacherSectionIds: Array.from(classTeacherSectionMap.keys()),
      classTeacherSections: Array.from(classTeacherSectionMap.values()),
      assignedClassesCount: assignedClasses.length,
      subjectAssignmentsCount: subjectAssignments.length
    };
  }

  /**
   * Step 2 authorization: Is employee the assigned Section Teacher for (classId, sectionId)?
   * Explicit SectionInfo.sectionTeacherRef owns Step 2; ClassInfo.classTeacherRef only acts as fallback if sectionTeacherRef is null.
   */
  static async isSectionTeacherForSection({ schoolId, employeeRef, classId, sectionId }) {
    if (!employeeRef || !classId || !sectionId) return false;
    const sId = schoolId.toUpperCase();
    const empId = employeeRef.toString();

    const [cls, sec] = await Promise.all([
      ClassInfo.findOne({ _id: classId, schoolId: sId, status: 'ACTIVE' }).select('classTeacherRef').lean(),
      SectionInfo.findOne({ _id: sectionId, classRef: classId, schoolId: sId, status: 'ACTIVE' }).select('sectionTeacherRef').lean()
    ]);

    if (!cls || !sec) return false;
    if (sec.sectionTeacherRef) {
      return sec.sectionTeacherRef.toString() === empId;
    }
    if (cls.classTeacherRef) {
      return cls.classTeacherRef.toString() === empId;
    }
    return false;
  }

  /**
   * Step 3 authorization: Is employee the assigned Class Teacher on ClassInfo for classId?
   */
  static async isClassTeacherForClass({ schoolId, employeeRef, classId }) {
    if (!employeeRef || !classId) return false;
    const sId = schoolId.toUpperCase();
    const empId = employeeRef.toString();
    const cls = await ClassInfo.findOne({ _id: classId, schoolId: sId, status: 'ACTIVE' })
      .select('classTeacherRef')
      .lean();
    return Boolean(cls?.classTeacherRef && cls.classTeacherRef.toString() === empId);
  }

  /**
   * Read-only / analytics helper: true if user is EITHER the Section Teacher OR the Class Teacher of the class.
   */
  static async isClassTeacherForSection({ schoolId, employeeRef, classId, sectionId }) {
    const [isSec, isCls] = await Promise.all([
      this.isSectionTeacherForSection({ schoolId, employeeRef, classId, sectionId }),
      this.isClassTeacherForClass({ schoolId, employeeRef, classId })
    ]);
    return isSec || isCls;
  }

  /**
   * Verify whether the user is an authorized Subject Teacher for (academicYearId, classId, sectionId, subjectId)
   */
  static async isSubjectTeacherForAssignment({ schoolId, userRef, employeeRef, academicYearId, classId, sectionId, subjectId }) {
    const sId = schoolId.toUpperCase();
    const assign = await SubjectTeacherAssignmentInfo.findOne({
      schoolId: sId,
      academicYearRef: academicYearId,
      classRef: classId,
      sectionRef: sectionId,
      subjectRef: subjectId,
      status: 'ACTIVE',
      $or: [
        { teacherUserRef: userRef },
        ...(employeeRef ? [{ teacherEmployeeRef: employeeRef }] : [])
      ]
    }).lean();

    return assign || null;
  }
}

module.exports = TeacherAccessService;
