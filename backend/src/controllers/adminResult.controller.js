const AdminResultService = require('../services/adminResult.service');
const TeacherResultService = require('../services/teacherResult.service');

class AdminResultController {
  static async listResultBatches(req, res, next) {
    try {
      const { academicYearId, type, examinationId, classId, status } = req.query;
      const data = await AdminResultService.listResultBatches({
        schoolId: req.user.schoolId,
        academicYearId,
        type: type || 'FINAL',
        examinationId,
        classId,
        status
      });
      return res.json({ success: true, ...data });
    } catch (error) {
      next(error);
    }
  }

  static async getResultBatchDetails(req, res, next) {
    try {
      const { academicYearId, type, examinationId, classId, sectionId } = req.query;
      const data = await AdminResultService.getResultBatchDetails({
        schoolId: req.user.schoolId,
        academicYearId,
        type: type || 'FINAL',
        examinationId,
        classId,
        sectionId
      });
      return res.json({ success: true, ...data });
    } catch (error) {
      next(error);
    }
  }

  static async publishResultBatch(req, res, next) {
    try {
      const { academicYearId, type, examinationId, classId, sectionId } = req.body;
      const data = await AdminResultService.publishResults({
        user: req.user,
        type: type || 'FINAL',
        academicYearId,
        examinationId,
        classId,
        sectionId
      });
      return res.json(data);
    } catch (error) {
      next(error);
    }
  }

  static async returnResultBatch(req, res, next) {
    try {
      const { academicYearId, type, examinationId, classId, sectionId, reason } = req.body;
      const data = await AdminResultService.returnToHeadTeacher({
        user: req.user,
        type: type || 'FINAL',
        academicYearId,
        examinationId,
        classId,
        sectionId,
        reason
      });
      return res.json(data);
    } catch (error) {
      next(error);
    }
  }

  static async reopenPublishedBatch(req, res, next) {
    try {
      const { academicYearId, type, examinationId, classId, sectionId, reason, confirmationCode } = req.body;
      const data = await AdminResultService.reopenPublishedMarksheet({
        user: req.user,
        type: type || 'FINAL',
        academicYearId,
        examinationId,
        classId,
        sectionId,
        reason,
        confirmationCode
      });
      return res.json(data);
    } catch (error) {
      next(error);
    }
  }

  static async downloadExaminationResultPdf(req, res, next) {
    try {
      const { buffer, fileName } = await TeacherResultService.generateTermResultPdf({
        user: req.user,
        resultId: req.params.resultId
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${fileName || 'exam-result.pdf'}"`);
      return res.send(buffer);
    } catch (error) {
      next(error);
    }
  }

  static async downloadFinalResultPdf(req, res, next) {
    try {
      const { buffer, fileName } = await TeacherResultService.generateFinalResultPdf({
        user: req.user,
        finalResultId: req.params.finalResultId
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${fileName || 'final-result.pdf'}"`);
      return res.send(buffer);
    } catch (error) {
      next(error);
    }
  }
}

module.exports = AdminResultController;
