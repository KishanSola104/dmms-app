const SectionInfo = require('../models/sectionInfo.model');
const UserInfo = require('../models/userInfo.model');
const ExaminationResultInfo = require('../models/examinationResultInfo.model');
const FinalAcademicResultInfo = require('../models/finalAcademicResultInfo.model');
const TeacherService = require('./teacher.service');
const TeacherMarksService = require('./teacherMarks.service');
const HeadTeacherResultService = require('./headTeacherResult.service');
const ConfirmationCodeService = require('./confirmationCode.service');
const {
  getWorkflowStatusLabel,
  buildWorkflowEvent,
  getEffectiveWorkflowHistory
} = require('../utils/marksheetWorkflow');

class AdminResultService {
  static getModelByType(type) {
    return (type || 'FINAL').toUpperCase() === 'EXAMINATION'
      ? ExaminationResultInfo
      : FinalAcademicResultInfo;
  }

  static async listResultBatches(params) {
    return HeadTeacherResultService.listClassResultBatches(params);
  }

  static async getResultBatchDetails(params) {
    return HeadTeacherResultService.getClassResultDetails(params);
  }

  /**
   * Step 5 (ADMIN ONLY): Publish marksheet batch submitted by Head Teacher
   */
  static async publishResults({ user, type = 'FINAL', academicYearId, examinationId, classId, sectionId }) {
    if (user.roleCode !== 'ADMIN') {
      const err = new Error('Access denied. Only the School Administrator can publish results (Step 5).');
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

    const normType = (type || 'FINAL').toUpperCase() === 'EXAMINATION' ? 'EXAMINATION' : 'FINAL';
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
      const err = new Error('No marksheet records found for this class and section.');
      err.statusCode = 404;
      throw err;
    }

    if (existing.every(r => r.status === 'PUBLISHED')) {
      const err = new Error('These marksheets are already officially published.');
      err.statusCode = 400;
      throw err;
    }

    const readyRows = existing.filter(r => ['SUBMITTED_TO_ADMIN', 'APPROVED'].includes(r.status));
    if (readyRows.length === 0) {
      const curStatus = existing[0]?.status;
      const err = new Error(
        `Results cannot be published yet. They must first be verified and forwarded by the Head Teacher (current status: ${getWorkflowStatusLabel(curStatus)}).`
      );
      err.statusCode = 400;
      throw err;
    }

    const now = new Date();
    const pubEvent = buildWorkflowEvent({
      step: 5,
      action: 'PUBLISHED',
      fromStatus: readyRows[0].status,
      toStatus: 'PUBLISHED',
      user,
      assignmentRole: 'Admin',
      at: now
    });

    const upd = await Model.updateMany(
      {
        ...baseFilter,
        status: { $in: ['SUBMITTED_TO_ADMIN', 'APPROVED'] }
      },
      {
        $set: {
          status: 'PUBLISHED',
          publishedByUserRef: user._id,
          publishedAt: now,
          returnReason: ''
        },
        $push: {
          workflowHistory: pubEvent
        }
      }
    );

    const [sec, htUsers, ctUsers] = await Promise.all([
      SectionInfo.findById(sectionId).lean(),
      UserInfo.find({ schoolId, roleCode: 'HEAD_TEACHER', status: 'ACTIVE' }).lean(),
      TeacherMarksService.findClassTeacherUsers(schoolId, classId, sectionId)
    ]);

    const scopeLabel =
      normType === 'EXAMINATION'
        ? `${existing[0].examinationName} (${sec?.className || ''} - ${sec?.sectionName || ''})`
        : `Final Academic Marksheet (${sec?.className || ''} - ${sec?.sectionName || ''})`;

    // Step 6 Notification -> Office Staff (+ inform HT & Class Teacher)
    await HeadTeacherResultService.notifyOfficeStaffOnPublish({
      schoolRef,
      schoolId,
      title: `New ${normType === 'EXAMINATION' ? 'Examination' : 'Final'} Marksheet Published`,
      message: `${scopeLabel} (${upd.modifiedCount} students) is now officially published by School Administration and available (read-only) for viewing, download, and printing.`
    });

    for (const ht of htUsers) {
      await TeacherMarksService.notifyUser({
        schoolRef,
        schoolId,
        targetUser: ht,
        title: `${normType === 'EXAMINATION' ? 'Examination' : 'Final'} Marksheet Published`,
        message: `Admin officially published ${scopeLabel}. Office Staff can now view and print it.`,
        type: 'success'
      });
    }

    for (const ct of ctUsers) {
      await TeacherMarksService.notifyUser({
        schoolRef,
        schoolId,
        targetUser: ct,
        title: `${normType === 'EXAMINATION' ? 'Examination' : 'Final'} Marksheet Published`,
        message: `Admin officially published ${scopeLabel}.`,
        type: 'success'
      });
    }

    await TeacherMarksService.logAudit({
      schoolRef,
      schoolId,
      academicYearRef: selectedYear._id,
      examinationRef: normType === 'EXAMINATION' ? examinationId : null,
      classRef: classId,
      sectionRef: sectionId,
      action: normType === 'EXAMINATION' ? 'EXAM_RESULT_PUBLISHED' : 'FINAL_RESULT_PUBLISHED',
      details: `School Administrator published ${scopeLabel} (${upd.modifiedCount} students).`,
      user
    });

    return {
      success: true,
      publishedCount: upd.modifiedCount,
      status: 'PUBLISHED',
      message: `${scopeLabel} officially published and released to Office Staff.`
    };
  }

  /**
   * Step 5 (ADMIN ONLY): Send Back 1 Level to Head Teacher with mandatory reason
   */
  static async returnToHeadTeacher({
    user,
    type = 'FINAL',
    academicYearId,
    examinationId,
    classId,
    sectionId,
    reason
  }) {
    if (user.roleCode !== 'ADMIN') {
      const err = new Error('Access denied. Only the School Administrator can send marksheets back from Step 5.');
      err.statusCode = 403;
      throw err;
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason) {
      const err = new Error('A mandatory reason is required when sending marksheets back to the Head Teacher.');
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

    const normType = (type || 'FINAL').toUpperCase() === 'EXAMINATION' ? 'EXAMINATION' : 'FINAL';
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

    const returnable = existing.filter(r => ['SUBMITTED_TO_ADMIN', 'APPROVED'].includes(r.status));
    if (returnable.length === 0) {
      const err = new Error(
        'Only marksheets submitted to Admin (not yet published) can be sent back to the Head Teacher.'
      );
      err.statusCode = 400;
      throw err;
    }

    const now = new Date();
    const retEvent = buildWorkflowEvent({
      step: 5,
      action: 'RETURNED_TO_HEAD_TEACHER',
      fromStatus: returnable[0].status,
      toStatus: 'RETURNED_TO_HEAD_TEACHER',
      user,
      assignmentRole: 'Admin',
      reason: trimmedReason,
      at: now
    });

    const upd = await Model.updateMany(
      {
        ...baseFilter,
        status: { $in: ['SUBMITTED_TO_ADMIN', 'APPROVED'] }
      },
      {
        $set: {
          status: 'RETURNED_TO_HEAD_TEACHER',
          returnedByUserRef: user._id,
          returnedAt: now,
          returnReason: trimmedReason
        },
        $push: {
          workflowHistory: retEvent
        }
      }
    );

    const [sec, htUsers] = await Promise.all([
      SectionInfo.findById(sectionId).lean(),
      UserInfo.find({ schoolId, roleCode: 'HEAD_TEACHER', status: 'ACTIVE' }).lean()
    ]);

    const scopeLabel =
      normType === 'EXAMINATION'
        ? `${existing[0].examinationName} (${sec?.className || ''} - ${sec?.sectionName || ''})`
        : `Final Academic Marksheet (${sec?.className || ''} - ${sec?.sectionName || ''})`;

    for (const ht of htUsers) {
      await TeacherMarksService.notifyUser({
        schoolRef,
        schoolId,
        targetUser: ht,
        title: `${normType === 'EXAMINATION' ? 'Examination' : 'Final'} Marksheet Sent Back by Admin`,
        message: `Admin sent back ${scopeLabel} to Head Teacher. Reason: ${trimmedReason}`,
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
      action: normType === 'EXAMINATION' ? 'EXAM_RESULT_RETURNED_TO_HEAD_TEACHER' : 'FINAL_RESULT_RETURNED_TO_HEAD_TEACHER',
      details: `Admin sent back ${scopeLabel} to Head Teacher. Reason: ${trimmedReason}`,
      user
    });

    return {
      success: true,
      returnedCount: upd.modifiedCount,
      message: `${scopeLabel} sent back to Head Teacher.`
    };
  }

  /**
   * Step 5 (ADMIN ONLY): Reopen a Published Marksheet (requires 6-digit Confirmation Code + recorded reason)
   */
  static async reopenPublishedMarksheet({
    user,
    type = 'FINAL',
    academicYearId,
    examinationId,
    classId,
    sectionId,
    reason,
    confirmationCode
  }) {
    if (user.roleCode !== 'ADMIN') {
      const err = new Error('Access denied. Only the School Administrator can reopen a published marksheet.');
      err.statusCode = 403;
      throw err;
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason) {
      const err = new Error('A mandatory recorded reason is required to reopen a published marksheet.');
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

    const normType = (type || 'FINAL').toUpperCase() === 'EXAMINATION' ? 'EXAMINATION' : 'FINAL';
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

    const publishedRows = existing.filter(r => r.status === 'PUBLISHED');
    if (publishedRows.length === 0) {
      const err = new Error('Only currently published marksheets can be reopened.');
      err.statusCode = 400;
      throw err;
    }

    const batchKey = `${classId}_${sectionId}_${normType === 'EXAMINATION' ? String(examinationId) : 'FINAL'}`;

    // Verify single-use 6-digit confirmation code bound to (Admin, REOPEN_MARKSHEET, batchKey)
    await ConfirmationCodeService.verifyAndConsume({
      adminUserId: user.userId,
      schoolId,
      action: 'REOPEN_MARKSHEET',
      targetRecordId: batchKey,
      code: confirmationCode
    });

    const now = new Date();
    const reopenEvent = buildWorkflowEvent({
      step: 5,
      action: 'REOPENED_BY_ADMIN',
      fromStatus: 'PUBLISHED',
      toStatus: 'RETURNED_TO_HEAD_TEACHER',
      user,
      assignmentRole: 'Admin',
      reason: trimmedReason,
      at: now
    });

    const upd = await Model.updateMany(
      {
        ...baseFilter,
        status: 'PUBLISHED'
      },
      {
        $set: {
          status: 'RETURNED_TO_HEAD_TEACHER',
          reopenedByUserRef: user._id,
          reopenedAt: now,
          reopenReason: trimmedReason,
          returnReason: `Reopened by Admin: ${trimmedReason}`
        },
        $inc: {
          reopenCount: 1
        },
        $push: {
          workflowHistory: reopenEvent
        }
      }
    );

    const [sec, htUsers, officeUsers] = await Promise.all([
      SectionInfo.findById(sectionId).lean(),
      UserInfo.find({ schoolId, roleCode: 'HEAD_TEACHER', status: 'ACTIVE' }).lean(),
      UserInfo.find({ schoolId, roleCode: 'OFFICE_STAFF', status: 'ACTIVE' }).lean()
    ]);

    const scopeLabel =
      normType === 'EXAMINATION'
        ? `${existing[0].examinationName} (${sec?.className || ''} - ${sec?.sectionName || ''})`
        : `Final Academic Marksheet (${sec?.className || ''} - ${sec?.sectionName || ''})`;

    for (const ht of htUsers) {
      await TeacherMarksService.notifyUser({
        schoolRef,
        schoolId,
        targetUser: ht,
        title: `Published Marksheet Reopened by Admin`,
        message: `Admin reopened published ${scopeLabel} and sent it to Head Teacher for review/correction. Reason: ${trimmedReason}`,
        type: 'warning'
      });
    }

    for (const os of officeUsers) {
      await TeacherMarksService.notifyUser({
        schoolRef,
        schoolId,
        targetUser: os,
        title: `Published Marksheet Reopened (${sec?.className || ''} - ${sec?.sectionName || ''})`,
        message: `${scopeLabel} was reopened by Admin and temporarily withdrawn from Published Marksheets. Reason: ${trimmedReason}`,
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
      action: normType === 'EXAMINATION' ? 'EXAM_RESULT_REOPENED' : 'FINAL_RESULT_REOPENED',
      details: `Admin reopened published ${scopeLabel} (${upd.modifiedCount} students). Reason: ${trimmedReason}`,
      user
    });

    return {
      success: true,
      reopenedCount: upd.modifiedCount,
      status: 'RETURNED_TO_HEAD_TEACHER',
      message: `${scopeLabel} reopened and sent to Head Teacher. Office Staff access paused until republished.`
    };
  }
}

module.exports = AdminResultService;
