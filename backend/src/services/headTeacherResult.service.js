const mongoose = require('mongoose');
const ClassInfo = require('../models/classInfo.model');
const SectionInfo = require('../models/sectionInfo.model');
const EmployeeInfo = require('../models/employeeInfo.model');
const UserInfo = require('../models/userInfo.model');
const ExaminationInfo = require('../models/examinationInfo.model');
const ExaminationResultInfo = require('../models/examinationResultInfo.model');
const FinalAcademicResultInfo = require('../models/finalAcademicResultInfo.model');
const TeacherService = require('./teacher.service');
const TeacherMarksService = require('./teacherMarks.service');
const {
  getWorkflowStatusLabel,
  buildWorkflowEvent,
  getEffectiveWorkflowHistory
} = require('../utils/marksheetWorkflow');

class HeadTeacherResultService {
  /**
   * Helper: Ensure target Head Teacher or Admin cannot accidentally publish/approve non-matching state
   */
  static getModelByType(type) {
    return (type || 'FINAL').toUpperCase() === 'EXAMINATION'
      ? ExaminationResultInfo
      : FinalAcademicResultInfo;
  }

  /**
   * Helper: Notify active OFFICE_STAFF users when results are officially published
   */
  static async notifyOfficeStaffOnPublish({ schoolRef, schoolId, title, message }) {
    const staffUsers = await UserInfo.find({
      schoolId: schoolId.toUpperCase(),
      roleCode: 'OFFICE_STAFF',
      status: 'ACTIVE'
    }).lean();

    for (const staff of staffUsers) {
      await TeacherMarksService.notifyUser({
        schoolRef,
        schoolId,
        targetUser: staff,
        title,
        message,
        type: 'success'
      });
    }
  }

  /**
   * 1. List class-section result batches for Head Teacher Review & Publishing
   */
  static async listClassResultBatches({
    schoolId,
    academicYearId,
    type = 'FINAL',
    examinationId,
    classId,
    status
  }) {
    const sId = schoolId.toUpperCase();
    const { selectedYear, academicYears } = await TeacherService.resolveAcademicYear(sId, academicYearId);

    const classes = await ClassInfo.find({ schoolId: sId, status: 'ACTIVE' })
      .sort({ classCode: 1 })
      .lean();

    const examinations = selectedYear
      ? await ExaminationInfo.find({
          schoolId: sId,
          academicYearRef: selectedYear._id,
          status: { $ne: 'CANCELLED' }
        })
          .sort({ startDate: 1, createdAt: 1 })
          .lean()
      : [];

    if (!selectedYear) {
      return {
        selectedAcademicYear: null,
        availableAcademicYears: academicYears,
        classes,
        examinations,
        batches: []
      };
    }

    const normType = (type || 'FINAL').toUpperCase();
    const Model = this.getModelByType(normType);

    const query = {
      schoolId: sId,
      academicYearRef: selectedYear._id
    };
    if (normType === 'EXAMINATION' && examinationId && mongoose.Types.ObjectId.isValid(examinationId)) {
      query.examinationRef = examinationId;
    }
    if (classId && classId !== 'ALL' && mongoose.Types.ObjectId.isValid(classId)) {
      query.classRef = classId;
    }
    if (status && status !== 'ALL') {
      if (status === 'SUBMITTED_TO_ADMIN') {
        query.status = { $in: ['SUBMITTED_TO_ADMIN', 'APPROVED'] };
      } else {
        query.status = status;
      }
    } else {
      query.status = {
        $in: [
          'GENERATED',
          'RETURNED_TO_SECTION_TEACHER',
          'SUBMITTED_TO_CLASS_TEACHER',
          'RETURNED_TO_CLASS_TEACHER',
          'SUBMITTED_TO_HEAD_TEACHER',
          'UNDER_REVIEW',
          'RETURNED_TO_HEAD_TEACHER',
          'SUBMITTED_TO_ADMIN',
          'RETURNED',
          'APPROVED',
          'PUBLISHED'
        ]
      };
    }

    const docs = await Model.find(query)
      .sort({ className: 1, sectionName: 1, rollNumber: 1 })
      .lean();

    // Resolve Class Teacher / Section Teacher names cleanly
    const sectionIds = Array.from(new Set(docs.map(d => d.sectionRef.toString())));
    const classIds = Array.from(new Set(docs.map(d => d.classRef.toString())));
    const [secDocs, clsDocs] = await Promise.all([
      SectionInfo.find({ _id: { $in: sectionIds }, schoolId: sId }).lean(),
      ClassInfo.find({ _id: { $in: classIds }, schoolId: sId }).lean()
    ]);

    const secMap = new Map(secDocs.map(s => [s._id.toString(), s]));
    const clsMap = new Map(clsDocs.map(c => [c._id.toString(), c]));
    const empIds = Array.from(
      new Set(
        [
          ...secDocs.map(s => s.sectionTeacherRef?.toString()),
          ...clsDocs.map(c => c.classTeacherRef?.toString())
        ].filter(Boolean)
      )
    );
    const empDocs = empIds.length
      ? await EmployeeInfo.find({ _id: { $in: empIds } }).select('fullName').lean()
      : [];
    const empMap = new Map(empDocs.map(e => [e._id.toString(), e.fullName]));

    const batchMap = new Map();
    for (const d of docs) {
      const exKey = normType === 'EXAMINATION' ? String(d.examinationRef || '') : 'FINAL';
      const key = `${d.classRef.toString()}_${d.sectionRef.toString()}_${exKey}`;

      if (!batchMap.has(key)) {
        const sec = secMap.get(d.sectionRef.toString());
        const cls = clsMap.get(d.classRef.toString());
        const secEmpId = sec?.sectionTeacherRef?.toString() || '';
        const clsEmpId = cls?.classTeacherRef?.toString() || '';
        const secTeacherName = empMap.get(secEmpId) || sec?.sectionTeacherName || empMap.get(clsEmpId) || 'Assigned Section Teacher';
        const clsTeacherName = empMap.get(clsEmpId) || cls?.classTeacherName || 'Assigned Class Teacher';

        batchMap.set(key, {
          batchKey: key,
          type: normType,
          academicYearId: selectedYear._id,
          academicYearName: selectedYear.yearName || selectedYear.yearCode,
          examinationId: normType === 'EXAMINATION' ? d.examinationRef : null,
          examinationName: normType === 'EXAMINATION' ? d.examinationName : 'Comprehensive Final Academic Result',
          examinationCode: normType === 'EXAMINATION' ? d.examinationCode : 'FINAL',
          classId: d.classRef,
          className: d.className,
          sectionId: d.sectionRef,
          sectionName: d.sectionName,
          sectionTeacherName: secTeacherName,
          classTeacherName: clsTeacherName,
          studentCount: 0,
          passCount: 0,
          pctSum: 0,
          statuses: new Set(),
          submittedAt: d.submittedAt || null,
          reviewedAt: d.reviewedAt || null,
          forwardedAt: d.forwardedAt || d.approvedAt || null,
          approvedAt: d.approvedAt || null,
          publishedAt: d.publishedAt || null,
          returnedAt: d.returnedAt || null,
          returnReason: d.returnReason || '',
          reopenReason: d.reopenReason || '',
          reopenCount: d.reopenCount || 0,
          workflowHistory: getEffectiveWorkflowHistory(d)
        });
      }

      const b = batchMap.get(key);
      b.studentCount += 1;
      if (d.resultStatus === 'PASS') b.passCount += 1;
      b.pctSum += Number(normType === 'EXAMINATION' ? d.percentage : d.finalPercentage) || 0;
      b.statuses.add(d.status);
      if (d.submittedAt && (!b.submittedAt || new Date(d.submittedAt) > new Date(b.submittedAt))) {
        b.submittedAt = d.submittedAt;
      }
      if ((d.forwardedAt || d.approvedAt) && (!b.forwardedAt || new Date(d.forwardedAt || d.approvedAt) > new Date(b.forwardedAt))) {
        b.forwardedAt = d.forwardedAt || d.approvedAt;
      }
      if (d.publishedAt && (!b.publishedAt || new Date(d.publishedAt) > new Date(b.publishedAt))) {
        b.publishedAt = d.publishedAt;
      }
      if (d.returnReason && !b.returnReason) {
        b.returnReason = d.returnReason;
      }
      if ((d.workflowHistory || []).length > (b.workflowHistory || []).length) {
        b.workflowHistory = d.workflowHistory;
      }
    }

    const priorityOrder = [
      'PUBLISHED',
      'SUBMITTED_TO_ADMIN',
      'APPROVED',
      'RETURNED_TO_HEAD_TEACHER',
      'UNDER_REVIEW',
      'SUBMITTED_TO_HEAD_TEACHER',
      'RETURNED_TO_CLASS_TEACHER',
      'SUBMITTED_TO_CLASS_TEACHER',
      'RETURNED_TO_SECTION_TEACHER',
      'RETURNED',
      'GENERATED'
    ];
    const getPendingWithLabel = (st, b) => {
      switch (st) {
        case 'GENERATED':
        case 'RETURNED_TO_SECTION_TEACHER':
        case 'RETURNED':
          return `Section Teacher: ${b.sectionTeacherName}`;
        case 'SUBMITTED_TO_CLASS_TEACHER':
        case 'RETURNED_TO_CLASS_TEACHER':
          return `Class Teacher: ${b.classTeacherName}`;
        case 'SUBMITTED_TO_HEAD_TEACHER':
        case 'UNDER_REVIEW':
        case 'RETURNED_TO_HEAD_TEACHER':
          return 'Head Teacher';
        case 'SUBMITTED_TO_ADMIN':
        case 'APPROVED':
          return 'School Administrator';
        case 'PUBLISHED':
          return 'Published (Office Staff read-only)';
        default:
          return '';
      }
    };

    const batches = Array.from(batchMap.values()).map(b => {
      const statusList = Array.from(b.statuses);
      const batchStatus =
        priorityOrder.find(s => statusList.includes(s)) || statusList[0] || 'GENERATED';
      return {
        ...b,
        statuses: statusList,
        batchStatus,
        statusLabel: getWorkflowStatusLabel(batchStatus),
        pendingWith: getPendingWithLabel(batchStatus, b),
        averagePercentage: b.studentCount > 0 ? Math.round((b.pctSum / b.studentCount) * 100) / 100 : 0
      };
    });

    return {
      selectedAcademicYear: selectedYear,
      availableAcademicYears: academicYears,
      classes,
      examinations,
      batches
    };
  }

  /**
   * 2. Get detailed student results for a Class-Section batch
   */
  static async getClassResultDetails({
    schoolId,
    academicYearId,
    type = 'FINAL',
    examinationId,
    classId,
    sectionId
  }) {
    const sId = schoolId.toUpperCase();
    const { selectedYear } = await TeacherService.resolveAcademicYear(sId, academicYearId);
    if (!selectedYear) {
      const err = new Error('Academic year not found.');
      err.statusCode = 404;
      throw err;
    }

    const normType = (type || 'FINAL').toUpperCase();
    const Model = this.getModelByType(normType);

    const query = {
      schoolId: sId,
      academicYearRef: selectedYear._id,
      classRef: classId,
      sectionRef: sectionId
    };
    if (normType === 'EXAMINATION') {
      if (!examinationId) {
        const err = new Error('examinationId is required for examination result details.');
        err.statusCode = 400;
        throw err;
      }
      query.examinationRef = examinationId;
    }

    const results = await Model.find(query)
      .sort({ rollNumber: 1, studentName: 1 })
      .lean();

    const workflowHistory = results.length > 0 ? getEffectiveWorkflowHistory(results[0]) : [];

    return {
      type: normType,
      academicYear: selectedYear,
      workflowHistory,
      results
    };
  }

  /**
   * 3. Mark Submitted Results as Under Review (HEAD_TEACHER ONLY)
   */
  static async markUnderReview({ user, type = 'FINAL', academicYearId, examinationId, classId, sectionId }) {
    if (user.roleCode !== 'HEAD_TEACHER') {
      const err = new Error('Access denied. Step 4 review actions can only be performed by the Head Teacher.');
      err.statusCode = 403;
      throw err;
    }

    const schoolId = user.schoolId.toUpperCase();
    const schoolRef = user.schoolRef;
    const { selectedYear } = await TeacherService.resolveAcademicYear(schoolId, academicYearId);
    if (!selectedYear) {
      const err = new Error('Academic year not found.');
      err.statusCode = 404;
      throw err;
    }

    const normType = (type || 'FINAL').toUpperCase();
    const Model = this.getModelByType(normType);

    const filter = {
      schoolId,
      academicYearRef: selectedYear._id,
      classRef: classId,
      sectionRef: sectionId,
      status: { $in: ['SUBMITTED_TO_HEAD_TEACHER', 'RETURNED_TO_HEAD_TEACHER'] }
    };
    if (normType === 'EXAMINATION') {
      filter.examinationRef = examinationId;
    }

    const now = new Date();
    const reviewEvent = buildWorkflowEvent({
      step: 4,
      action: 'UNDER_REVIEW',
      fromStatus: 'SUBMITTED_TO_HEAD_TEACHER',
      toStatus: 'UNDER_REVIEW',
      user,
      assignmentRole: 'Head Teacher',
      at: now
    });

    const updated = await Model.updateMany(filter, {
      $set: {
        status: 'UNDER_REVIEW',
        reviewedByUserRef: user._id,
        reviewedAt: now
      },
      $push: {
        workflowHistory: reviewEvent
      }
    });

    if (updated.modifiedCount === 0) {
      const err = new Error('No submitted results at Head Teacher stage found to mark as Under Review.');
      err.statusCode = 400;
      throw err;
    }

    await TeacherMarksService.logAudit({
      schoolRef,
      schoolId,
      academicYearRef: selectedYear._id,
      examinationRef: normType === 'EXAMINATION' ? examinationId : null,
      classRef: classId,
      sectionRef: sectionId,
      action: normType === 'EXAMINATION' ? 'EXAM_RESULT_UNDER_REVIEW' : 'FINAL_RESULT_UNDER_REVIEW',
      details: `Head Teacher opened ${normType} marksheet for review (${updated.modifiedCount} students).`,
      user
    });

    return {
      success: true,
      modifiedCount: updated.modifiedCount,
      message: `Marked ${updated.modifiedCount} marksheet record(s) as Under Review.`
    };
  }

  /**
   * 4. Verify & Forward Results to Admin (Step 4 -> Step 5, HEAD_TEACHER ONLY)
   */
  static async approveResults({ user, type = 'FINAL', academicYearId, examinationId, classId, sectionId }) {
    if (user.roleCode !== 'HEAD_TEACHER') {
      const err = new Error('Access denied. Only the Head Teacher can verify and forward results to Admin (Step 4).');
      err.statusCode = 403;
      throw err;
    }

    const schoolId = user.schoolId.toUpperCase();
    const schoolRef = user.schoolRef;
    const { selectedYear } = await TeacherService.resolveAcademicYear(schoolId, academicYearId);
    if (!selectedYear) {
      const err = new Error('Academic year not found.');
      err.statusCode = 404;
      throw err;
    }

    const normType = (type || 'FINAL').toUpperCase();
    const Model = this.getModelByType(normType);

    const baseFilter = {
      schoolId,
      academicYearRef: selectedYear._id,
      classRef: classId,
      sectionRef: sectionId
    };
    if (normType === 'EXAMINATION') baseFilter.examinationRef = examinationId;

    const existing = await Model.find(baseFilter).lean();
    if (existing.length === 0) {
      const err = new Error('No result records found for this class and section.');
      err.statusCode = 404;
      throw err;
    }

    if (existing.every(r => r.status === 'PUBLISHED')) {
      const err = new Error('These marksheets are already published.');
      err.statusCode = 400;
      throw err;
    }

    const reviewable = existing.filter(r =>
      ['SUBMITTED_TO_HEAD_TEACHER', 'UNDER_REVIEW', 'RETURNED_TO_HEAD_TEACHER'].includes(r.status)
    );
    if (reviewable.length === 0) {
      const err = new Error(
        `Results must be submitted by the Class Teacher before Head Teacher verification (current status: ${getWorkflowStatusLabel(existing[0]?.status)}).`
      );
      err.statusCode = 400;
      throw err;
    }

    const now = new Date();
    const forwardEvent = buildWorkflowEvent({
      step: 4,
      action: 'SUBMITTED_TO_ADMIN',
      fromStatus: reviewable[0].status,
      toStatus: 'SUBMITTED_TO_ADMIN',
      user,
      assignmentRole: 'Head Teacher',
      at: now
    });

    const upd = await Model.updateMany(
      {
        ...baseFilter,
        status: { $in: ['SUBMITTED_TO_HEAD_TEACHER', 'UNDER_REVIEW', 'RETURNED_TO_HEAD_TEACHER'] }
      },
      {
        $set: {
          status: 'SUBMITTED_TO_ADMIN',
          forwardedByUserRef: user._id,
          forwardedAt: now,
          approvedByUserRef: user._id,
          approvedAt: now,
          reviewedByUserRef: user._id,
          reviewedAt: now,
          returnReason: '',
          returnedByUserRef: null,
          returnedAt: null
        },
        $push: {
          workflowHistory: forwardEvent
        }
      }
    );

    const [sec, adminUsers] = await Promise.all([
      SectionInfo.findById(sectionId).lean(),
      UserInfo.find({ schoolId, roleCode: 'ADMIN', status: 'ACTIVE' }).lean()
    ]);

    const scopeLabel =
      normType === 'EXAMINATION'
        ? `${existing[0].examinationName} (${sec?.className || ''} - ${sec?.sectionName || ''})`
        : `Final Academic Marksheet (${sec?.className || ''} - ${sec?.sectionName || ''})`;

    const htName = user.employeeRef?.fullName || user.fullName || user.userId;

    for (const adm of adminUsers) {
      await TeacherMarksService.notifyUser({
        schoolRef,
        schoolId,
        targetUser: adm,
        title: `${normType === 'EXAMINATION' ? 'Examination' : 'Final'} Marksheet Submitted to Admin`,
        message: `${htName} (Head Teacher) verified and forwarded ${scopeLabel} (${upd.modifiedCount} students). Next step: Admin publishing.`,
        type: 'info'
      });
    }

    await TeacherMarksService.logAudit({
      schoolRef,
      schoolId,
      academicYearRef: selectedYear._id,
      examinationRef: normType === 'EXAMINATION' ? examinationId : null,
      classRef: classId,
      sectionRef: sectionId,
      action: normType === 'EXAMINATION' ? 'EXAM_RESULT_SUBMITTED_TO_ADMIN' : 'FINAL_RESULT_SUBMITTED_TO_ADMIN',
      details: `Head Teacher verified and forwarded ${scopeLabel} (${upd.modifiedCount} students) to Admin.`,
      user
    });

    return {
      success: true,
      forwardedCount: upd.modifiedCount,
      approvedCount: upd.modifiedCount,
      status: 'SUBMITTED_TO_ADMIN',
      message: `${scopeLabel} verified by Head Teacher and forwarded to School Administrator for publishing.`
    };
  }

  /**
   * 5. Send Back 1 Level to Class Teacher with Mandatory Reason (HEAD_TEACHER ONLY)
   */
  static async returnResults({
    user,
    type = 'FINAL',
    academicYearId,
    examinationId,
    classId,
    sectionId,
    reason
  }) {
    if (user.roleCode !== 'HEAD_TEACHER') {
      const err = new Error('Access denied. Only the Head Teacher can send results back from Step 4.');
      err.statusCode = 403;
      throw err;
    }

    if (!reason || typeof reason !== 'string' || !reason.trim()) {
      const err = new Error('A mandatory correction reason is required when sending marksheets back to the Class Teacher.');
      err.statusCode = 400;
      throw err;
    }

    const schoolId = user.schoolId.toUpperCase();
    const schoolRef = user.schoolRef;
    const { selectedYear } = await TeacherService.resolveAcademicYear(schoolId, academicYearId);
    if (!selectedYear) {
      const err = new Error('Academic year not found.');
      err.statusCode = 404;
      throw err;
    }

    const normType = (type || 'FINAL').toUpperCase();
    const Model = this.getModelByType(normType);

    const baseFilter = {
      schoolId,
      academicYearRef: selectedYear._id,
      classRef: classId,
      sectionRef: sectionId
    };
    if (normType === 'EXAMINATION') baseFilter.examinationRef = examinationId;

    const existing = await Model.find(baseFilter).lean();
    if (existing.length === 0) {
      const err = new Error('No result records found.');
      err.statusCode = 404;
      throw err;
    }

    if (existing.some(r => ['SUBMITTED_TO_ADMIN', 'APPROVED', 'PUBLISHED'].includes(r.status))) {
      const err = new Error('Marksheets already forwarded to Admin or published cannot be sent back by Head Teacher.');
      err.statusCode = 403;
      throw err;
    }

    const returnable = existing.filter(r =>
      ['SUBMITTED_TO_HEAD_TEACHER', 'UNDER_REVIEW', 'RETURNED_TO_HEAD_TEACHER'].includes(r.status)
    );
    if (returnable.length === 0) {
      const err = new Error('Only marksheets currently at Head Teacher level can be sent back to the Class Teacher.');
      err.statusCode = 400;
      throw err;
    }

    const trimmedReason = reason.trim();
    const now = new Date();
    const retEvent = buildWorkflowEvent({
      step: 4,
      action: 'RETURNED_TO_CLASS_TEACHER',
      fromStatus: returnable[0].status,
      toStatus: 'RETURNED_TO_CLASS_TEACHER',
      user,
      assignmentRole: 'Head Teacher',
      reason: trimmedReason,
      at: now
    });

    const upd = await Model.updateMany(
      {
        ...baseFilter,
        status: { $in: ['SUBMITTED_TO_HEAD_TEACHER', 'UNDER_REVIEW', 'RETURNED_TO_HEAD_TEACHER'] }
      },
      {
        $set: {
          status: 'RETURNED_TO_CLASS_TEACHER',
          returnedByUserRef: user._id,
          returnedAt: now,
          returnReason: trimmedReason
        },
        $push: {
          workflowHistory: retEvent
        }
      }
    );

    const [sec, ctUsers] = await Promise.all([
      SectionInfo.findById(sectionId).lean(),
      TeacherMarksService.findClassTeacherUsers(schoolId, classId, sectionId)
    ]);

    const scopeLabel =
      normType === 'EXAMINATION'
        ? `${existing[0].examinationName} (${sec?.className || ''} - ${sec?.sectionName || ''})`
        : `Final Academic Marksheet (${sec?.className || ''} - ${sec?.sectionName || ''})`;

    for (const ct of ctUsers) {
      await TeacherMarksService.notifyUser({
        schoolRef,
        schoolId,
        targetUser: ct,
        title: `${normType === 'EXAMINATION' ? 'Examination' : 'Final'} Marksheet Sent Back by Head Teacher`,
        message: `Head Teacher sent back ${scopeLabel} to Class Teacher. Reason: ${trimmedReason}`,
        type: 'warning'
      });
    }

    await TeacherMarksService.logAudit({
      schoolRef,
      schoolId,
      academicYearRef: selectedYear._id,
      examinationRef: normType === 'EXAMINATION' ? examinationId : null,
      classRef: classId,
      sectionRef: sectionId,
      action: normType === 'EXAMINATION' ? 'EXAM_RESULT_RETURNED_TO_CLASS_TEACHER' : 'FINAL_RESULT_RETURNED_TO_CLASS_TEACHER',
      details: `Head Teacher sent back ${scopeLabel} to Class Teacher. Reason: ${trimmedReason}`,
      user
    });

    return {
      success: true,
      returnedCount: upd.modifiedCount,
      message: `${scopeLabel} sent back to Class Teacher for correction.`
    };
  }

  /**
   * 6. Head Teacher Publish Disabled — Step 5 Publishing belongs exclusively to School Administrator
   */
  static async publishResults() {
    const err = new Error(
      'Only the School Administrator can publish results (Step 5). Please verify and forward the batch to Admin.'
    );
    err.statusCode = 403;
    throw err;
  }
}

module.exports = HeadTeacherResultService;
