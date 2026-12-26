const SchoolResultConfig = require('../models/schoolResultConfig.model');
const SchoolInfo = require('../models/schoolInfo.model');
const ConfirmationCodeService = require('./confirmationCode.service');
const { createValidationError } = require('../utils/validation');

class SchoolResultConfigService {
  /**
   * Retrieve or initialize default SchoolResultConfig for a school
   */
  static async getOrCreateConfig(schoolId) {
    const sId = schoolId.toUpperCase().trim();
    let config = await SchoolResultConfig.findOne({ schoolId: sId }).lean();
    if (!config) {
      const school = await SchoolInfo.findOne({ schoolId: sId });
      if (!school) {
        const err = new Error('School not found.');
        err.statusCode = 404;
        throw err;
      }
      const created = new SchoolResultConfig({
        schoolRef: school._id,
        schoolId: sId
      });
      await created.save();
      config = created.toObject();
    }
    return config;
  }

  /**
   * Admin update of result calculation & grading policy (increments version!)
   */
  static async updateConfig(schoolId, userOrId, payload = {}) {
    const adminUser = userOrId && userOrId.userId ? userOrId : null;
    const updatedByRef = userOrId?._id || userOrId || null;
    const sId = schoolId.toUpperCase().trim();
    let config = await SchoolResultConfig.findOne({ schoolId: sId });
    if (!config) {
      const school = await SchoolInfo.findOne({ schoolId: sId });
      if (!school) {
        const err = new Error('School not found.');
        err.statusCode = 404;
        throw err;
      }
      config = new SchoolResultConfig({ schoolRef: school._id, schoolId: sId });
    }

    if (payload.academicFinalRule) {
      const r = payload.academicFinalRule;
      if (r.formulaType && ['SUM_DIVIDED_PLUS_ADDITIONAL', 'WEIGHTED_SUM_PLUS_ADDITIONAL', 'DIRECT_AVERAGE_PLUS_ADDITIONAL'].includes(r.formulaType)) {
        config.academicFinalRule.formulaType = r.formulaType;
      }
      if (r.termSumDivisor !== undefined) {
        const d = Number(r.termSumDivisor);
        if (isNaN(d) || d < 1) {
          const err = new Error('Term sum divisor must be at least 1.');
          err.statusCode = 400;
          throw err;
        }
        config.academicFinalRule.termSumDivisor = d;
      }
      if (r.includeAdditionalComponents !== undefined) {
        config.academicFinalRule.includeAdditionalComponents = !!r.includeAdditionalComponents;
      }
      if (r.expectedExamCount !== undefined) {
        const c = parseInt(r.expectedExamCount, 10);
        if (isNaN(c) || c < 3) {
          const err = new Error('Expected exams count must be at least 3 so all term assessments can complete before the final marksheet.');
          err.statusCode = 400;
          throw err;
        }
        config.academicFinalRule.expectedExamCount = c;
      }
      if (r.roundingMode && ['ROUND_HALF_UP', 'FLOOR', 'CEIL', 'EXACT_TWO_DECIMALS'].includes(r.roundingMode)) {
        config.academicFinalRule.roundingMode = r.roundingMode;
      }
    }

    if (payload.passingRules) {
      const p = payload.passingRules;
      if (p.passingPercentage !== undefined) {
        const pct = Number(p.passingPercentage);
        if (isNaN(pct) || pct < 0 || pct > 100) {
          const err = new Error('Passing percentage must be between 0 and 100.');
          err.statusCode = 400;
          throw err;
        }
        config.passingRules.passingPercentage = pct;
      }
      if (p.requireAllAcademicSubjectsPass !== undefined) {
        config.passingRules.requireAllAcademicSubjectsPass = !!p.requireAllAcademicSubjectsPass;
      }
      if (p.absentCountsAsZero !== undefined) {
        config.passingRules.absentCountsAsZero = !!p.absentCountsAsZero;
      }
      if (p.absentFailsSubject !== undefined) {
        config.passingRules.absentFailsSubject = !!p.absentFailsSubject;
      }
      if (p.failResultLabel) {
        config.passingRules.failResultLabel = String(p.failResultLabel).trim().toUpperCase();
      }
      if (p.passResultLabel) {
        config.passingRules.passResultLabel = String(p.passResultLabel).trim().toUpperCase();
      }
      if (p.includeCoCurricularInAcademicTotal !== undefined) {
        config.passingRules.includeCoCurricularInAcademicTotal = !!p.includeCoCurricularInAcademicTotal;
      }
    }

    // Detect if any saved Scholastic or Co-Curricular grade entry is being deleted via PUT /result-config
    const removedGrades = [];
    if (Array.isArray(payload.gradingScale)) {
      const incomingIds = new Set(payload.gradingScale.filter((b) => b._id).map((b) => String(b._id)));
      const incomingCodes = new Set(payload.gradingScale.map((b) => String(b.grade || '').trim().toUpperCase()).filter(Boolean));
      for (const existingBand of config.gradingScale || []) {
        const hasId = existingBand._id && incomingIds.has(String(existingBand._id));
        const hasCode = existingBand.grade && incomingCodes.has(String(existingBand.grade).trim().toUpperCase());
        if (!hasId && !hasCode) {
          removedGrades.push({
            category: 'SCHOLASTIC',
            key: existingBand._id ? String(existingBand._id) : String(existingBand.grade).toUpperCase()
          });
        }
      }
      if (payload.gradingScale.length === 0 && (config.gradingScale || []).length > 0) {
        throw createValidationError('At least one scholastic grade band must remain.');
      }
    }

    if (payload.coCurricularConfig && Array.isArray(payload.coCurricularConfig.gradeOptions)) {
      const incomingOpts = payload.coCurricularConfig.gradeOptions;
      const incomingOptIds = new Set(incomingOpts.filter((g) => g._id).map((g) => String(g._id)));
      const incomingOptCodes = new Set(incomingOpts.map((g) => String(g.grade || '').trim().toUpperCase()).filter(Boolean));
      for (const existingOpt of config.coCurricularConfig?.gradeOptions || []) {
        const hasId = existingOpt._id && incomingOptIds.has(String(existingOpt._id));
        const hasCode = existingOpt.grade && incomingOptCodes.has(String(existingOpt.grade).trim().toUpperCase());
        if (!hasId && !hasCode) {
          removedGrades.push({
            category: 'CO_CURRICULAR',
            key: existingOpt._id ? String(existingOpt._id) : String(existingOpt.grade).toUpperCase()
          });
        }
      }
      if (incomingOpts.length === 0 && (config.coCurricularConfig?.gradeOptions || []).length > 0) {
        throw createValidationError('At least one co-curricular grade option must remain.');
      }
    }

    if (removedGrades.length > 0) {
      const targetRecordId =
        removedGrades.length === 1
          ? `${removedGrades[0].category}:${removedGrades[0].key}`
          : 'BULK_GRADE_DELETE';
      await ConfirmationCodeService.verifyAndConsume({
        adminUserId: adminUser?.userId,
        schoolId: sId,
        action: 'DELETE_GRADE',
        targetRecordId,
        code: payload.confirmationCode
      });
    }

    if (Array.isArray(payload.gradingScale)) {
      if (payload.gradingScale.length === 0) {
        throw createValidationError('At least one scholastic grade band is required.');
      }

      const seenGrades = new Set();
      const parsedBands = payload.gradingScale.map((b, idx) => {
        const grade = String(b.grade || '').trim().toUpperCase();
        if (!grade) {
          throw createValidationError(`Row #${idx + 1}: Grade label is required.`);
        }
        if (seenGrades.has(grade)) {
          throw createValidationError(`Duplicate scholastic grade '${grade}'. Each grade band must be unique.`);
        }
        seenGrades.add(grade);

        const minPct = Number(b.minPercentage);
        const maxPct = Number(b.maxPercentage);
        if (b.minPercentage === '' || b.minPercentage === null || b.minPercentage === undefined || isNaN(minPct)) {
          throw createValidationError(`Grade '${grade}': Minimum percentage is required.`);
        }
        if (b.maxPercentage === '' || b.maxPercentage === null || b.maxPercentage === undefined || isNaN(maxPct)) {
          throw createValidationError(`Grade '${grade}': Maximum percentage is required.`);
        }
        if (minPct < 0 || minPct > 100 || maxPct < 0 || maxPct > 100) {
          throw createValidationError(`Grade '${grade}': Percentages must be between 0 and 100.`);
        }
        const minIncl = b.minInclusive !== undefined ? !!b.minInclusive : true;
        const maxIncl = b.maxInclusive !== undefined ? !!b.maxInclusive : false;
        if (minPct > maxPct || (minPct === maxPct && !(minIncl && maxIncl))) {
          throw createValidationError(`Grade '${grade}': Minimum (${minPct}%) cannot be above Maximum (${maxPct}%).`);
        }

        return {
          ...(b._id ? { _id: b._id } : {}),
          grade,
          minPercentage: minPct,
          maxPercentage: maxPct,
          minInclusive: minIncl,
          maxInclusive: maxIncl,
          isPassing: b.isPassing !== undefined ? !!b.isPassing : true,
          description: b.description || ''
        };
      });

      const sortedBands = [...parsedBands].sort(
        (a, b) => a.minPercentage - b.minPercentage || a.maxPercentage - b.maxPercentage
      );
      if (sortedBands[0].minPercentage !== 0 || !sortedBands[0].minInclusive) {
        throw createValidationError(
          `Grading scale must start at 0% (inclusive) without gaps. Lowest band '${sortedBands[0].grade}' starts at ${sortedBands[0].minPercentage}%.`
        );
      }
      const lastBand = sortedBands[sortedBands.length - 1];
      if (lastBand.maxPercentage !== 100 || !lastBand.maxInclusive) {
        throw createValidationError(
          `Grading scale must reach 100% (Max Inclusive) without gaps. Highest band '${lastBand.grade}' ends at ${lastBand.maxPercentage}%.`
        );
      }
      for (let i = 0; i < sortedBands.length - 1; i++) {
        const prev = sortedBands[i];
        const curr = sortedBands[i + 1];
        if (prev.maxPercentage > curr.minPercentage) {
          throw createValidationError(
            `Grade bands '${prev.grade}' (${prev.minPercentage}-${prev.maxPercentage}%) and '${curr.grade}' (${curr.minPercentage}-${curr.maxPercentage}%) overlap.`
          );
        }
        if (prev.maxPercentage < curr.minPercentage) {
          throw createValidationError(
            `There is a gap between grade '${prev.grade}' (ends at ${prev.maxPercentage}%) and '${curr.grade}' (starts at ${curr.minPercentage}%).`
          );
        }
        if (Boolean(prev.maxInclusive) && Boolean(curr.minInclusive)) {
          throw createValidationError(
            `Boundary ${curr.minPercentage}% is included in both '${prev.grade}' and '${curr.grade}'. Uncheck Max Incl. on '${prev.grade}' or Min Incl. on '${curr.grade}'.`
          );
        }
        if (!prev.maxInclusive && !curr.minInclusive) {
          throw createValidationError(
            `Boundary ${curr.minPercentage}% is excluded from both '${prev.grade}' and '${curr.grade}'. Enable Max Incl. on '${prev.grade}' or Min Incl. on '${curr.grade}'.`
          );
        }
      }

      config.gradingScale = parsedBands;
    }

    if (payload.coCurricularConfig) {
      const cc = payload.coCurricularConfig;
      if (cc.finalWorkflow && ['AUTO_AVERAGE', 'SEPARATE_SUBMISSION'].includes(cc.finalWorkflow)) {
        config.coCurricularConfig.finalWorkflow = cc.finalWorkflow;
      }
      if (cc.roundingRule && ['ROUND_HALF_UP', 'FLOOR', 'CEIL'].includes(cc.roundingRule)) {
        config.coCurricularConfig.roundingRule = cc.roundingRule;
      }
      if (Array.isArray(cc.gradeOptions)) {
        if (cc.gradeOptions.length === 0) {
          throw createValidationError('At least one co-curricular grade option is required.');
        }
        const seenCo = new Set();
        config.coCurricularConfig.gradeOptions = cc.gradeOptions.map((g, idx) => {
          const grade = String(g.grade || '').trim().toUpperCase();
          if (!grade) {
            throw createValidationError(`Co-Curricular row #${idx + 1}: Grade code is required.`);
          }
          if (seenCo.has(grade)) {
            throw createValidationError(`Duplicate co-curricular grade '${grade}'.`);
          }
          seenCo.add(grade);
          const pts = Number(g.points);
          if (g.points === '' || g.points === null || g.points === undefined || isNaN(pts) || pts < 0) {
            throw createValidationError(`Co-Curricular grade '${grade}': Points must be 0 or greater.`);
          }
          return {
            ...(g._id ? { _id: g._id } : {}),
            grade,
            points: pts,
            label: g.label || ''
          };
        });
      }
    }

    if (payload.useESignaturesOnMarksheet !== undefined) {
      config.useESignaturesOnMarksheet = !!payload.useESignaturesOnMarksheet;
    }

    config.version = (config.version || 1) + 1;
    config.updatedByUserRef = updatedByRef;
    await config.save();
    return config.toObject();
  }

  /**
   * Delete a single Scholastic or Co-Curricular grade entry (Requires Admin Confirmation Code: DELETE_GRADE)
   */
  static async deleteGrade({ adminUser, schoolId, category, gradeId, gradeCode, confirmationCode }) {
    const sId = schoolId.toUpperCase().trim();
    const normCategory = String(category || '').trim().toUpperCase();
    if (!['SCHOLASTIC', 'CO_CURRICULAR'].includes(normCategory)) {
      throw createValidationError("Grade category must be 'SCHOLASTIC' or 'CO_CURRICULAR'.");
    }

    const config = await SchoolResultConfig.findOne({ schoolId: sId });
    if (!config) {
      throw createValidationError('Result configuration not found.', null, 404);
    }

    const list =
      normCategory === 'SCHOLASTIC'
        ? config.gradingScale || []
        : config.coCurricularConfig?.gradeOptions || [];

    const matchIndex = list.findIndex((item) => {
      if (gradeId && item._id && String(item._id) === String(gradeId)) return true;
      if (gradeCode && item.grade && String(item.grade).trim().toUpperCase() === String(gradeCode).trim().toUpperCase()) return true;
      return false;
    });

    if (matchIndex === -1) {
      throw createValidationError('Selected grade entry was not found.', null, 404);
    }
    if (list.length <= 1) {
      throw createValidationError('At least one grade entry must remain in the grading scale.');
    }

    const targetItem = list[matchIndex];
    const targetRecordId = `${normCategory}:${targetItem._id ? targetItem._id.toString() : String(targetItem.grade).toUpperCase()}`;

    await ConfirmationCodeService.verifyAndConsume({
      adminUserId: adminUser?.userId,
      schoolId: sId,
      action: 'DELETE_GRADE',
      targetRecordId,
      code: confirmationCode
    });

    const removedLabel = targetItem.grade || 'Grade Band';
    list.splice(matchIndex, 1);
    config.version = (config.version || 1) + 1;
    config.updatedByUserRef = adminUser?._id || null;
    await config.save();

    return {
      config: config.toObject(),
      message: `${normCategory === 'SCHOLASTIC' ? 'Scholastic' : 'Co-Curricular'} grade '${removedLabel}' deleted (Policy Version ${config.version}).`
    };
  }

  /**
   * Pure calculation helpers driven by configSnapshot
   */
  static roundNumber(value, mode = 'ROUND_HALF_UP') {
    const num = Number(value) || 0;
    switch (mode) {
      case 'FLOOR':
        return Math.floor(num);
      case 'CEIL':
        return Math.ceil(num);
      case 'EXACT_TWO_DECIMALS':
        return Math.round(num * 100) / 100;
      case 'ROUND_HALF_UP':
      default:
        return Math.round(num);
    }
  }

  static computeGradeFromPercentage(percentage, config) {
    const pct = Number(percentage) || 0;
    const bands = Array.isArray(config?.gradingScale) ? config.gradingScale : [];
    for (const band of bands) {
      const minOk = band.minInclusive !== false ? pct >= band.minPercentage : pct > band.minPercentage;
      const maxOk = band.maxInclusive ? pct <= band.maxPercentage : pct < band.maxPercentage;
      if (minOk && maxOk) {
        return { grade: band.grade, isPassing: band.isPassing !== false };
      }
    }
    if (pct >= 100 && bands.length > 0) {
      const top = [...bands].sort((a, b) => b.maxPercentage - a.maxPercentage)[0];
      return { grade: top.grade, isPassing: top.isPassing !== false };
    }
    return { grade: 'F', isPassing: false };
  }

  static computeFinalAcademicSubject({ termEntries = [], additionalObtained = 0, additionalMax = 0, config }) {
    const rule = config?.academicFinalRule || {};
    const divisor = Number(rule.termSumDivisor) || 2;
    const includeAdditional = rule.includeAdditionalComponents !== false;
    const roundingMode = rule.roundingMode || 'ROUND_HALF_UP';

    const termSumObtained = termEntries.reduce((s, t) => s + (Number(t.totalObtained) || 0), 0);
    const termSumMax = termEntries.reduce((s, t) => s + (Number(t.totalMaximum) || 0), 0);

    let termPortionObtained = 0;
    let termPortionMax = 0;

    if (rule.formulaType === 'DIRECT_AVERAGE_PLUS_ADDITIONAL') {
      const cnt = termEntries.length || 1;
      termPortionObtained = termSumObtained / cnt;
      termPortionMax = termSumMax / cnt;
    } else {
      // Default KBPS: (T1 + T2 + T3) / divisor
      termPortionObtained = termSumObtained / divisor;
      termPortionMax = termSumMax / divisor;
    }

    const addObt = includeAdditional ? (Number(additionalObtained) || 0) : 0;
    const addMax = includeAdditional ? (Number(additionalMax) || 0) : 0;

    const finalMarksObtained = this.roundNumber(termPortionObtained + addObt, roundingMode);
    const finalMaxMarks = this.roundNumber(termPortionMax + addMax, roundingMode);
    const percentage = finalMaxMarks > 0 ? Math.round((finalMarksObtained / finalMaxMarks) * 10000) / 100 : 0;
    const { grade, isPassing } = this.computeGradeFromPercentage(percentage, config);

    return {
      finalMarksObtained,
      finalMaxMarks,
      percentage,
      grade,
      isPassing: isPassing && percentage >= (config?.passingRules?.passingPercentage ?? 40)
    };
  }

  static computeCoCurricularFinalGrade(termGradeStrings = [], config) {
    const cc = config?.coCurricularConfig || {};
    const options = Array.isArray(cc.gradeOptions) ? cc.gradeOptions : [];
    const pointMap = new Map();
    for (const opt of options) {
      pointMap.set(String(opt.grade).toUpperCase(), Number(opt.points));
    }

    const validPoints = termGradeStrings
      .map(g => pointMap.get(String(g || '').toUpperCase()))
      .filter(p => p !== undefined && !isNaN(p));

    if (validPoints.length === 0 || options.length === 0) {
      return { finalGrade: '', finalGradePoint: null };
    }

    const avg = validPoints.reduce((s, p) => s + p, 0) / validPoints.length;
    let roundedPoint;
    if (cc.roundingRule === 'FLOOR') roundedPoint = Math.floor(avg);
    else if (cc.roundingRule === 'CEIL') roundedPoint = Math.ceil(avg);
    else roundedPoint = Math.round(avg);

    // Find closest matching grade option
    let best = options[0];
    let minDiff = Math.abs(options[0].points - roundedPoint);
    for (const opt of options) {
      const diff = Math.abs(opt.points - roundedPoint);
      if (diff < minDiff) {
        minDiff = diff;
        best = opt;
      }
    }

    return { finalGrade: best.grade, finalGradePoint: roundedPoint };
  }
}

module.exports = SchoolResultConfigService;
