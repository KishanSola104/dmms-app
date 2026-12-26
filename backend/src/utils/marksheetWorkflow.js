const mongoose = require('mongoose');

/**
 * Canonical status labels for the 6-step marksheet workflow (Section 8).
 */
const WORKFLOW_STATUS_LABELS = {
  // Subject Marks Submission (Step 1 <-> Step 2)
  DRAFT: 'Draft (Subject Teacher)',
  SUBMITTED: 'Submitted to Section Teacher',
  RETURNED: 'Sent Back to Subject Teacher',
  VERIFIED: 'Verified by Section Teacher',

  // Section / Class / Head / Admin / Office Marksheet (Steps 2 -> 6)
  GENERATED: 'Section Marksheet Generated (Draft)',
  RETURNED_TO_SECTION_TEACHER: 'Sent Back to Section Teacher',
  SUBMITTED_TO_CLASS_TEACHER: 'Submitted to Class Teacher',
  RETURNED_TO_CLASS_TEACHER: 'Sent Back to Class Teacher',
  SUBMITTED_TO_HEAD_TEACHER: 'Submitted to Head Teacher',
  UNDER_REVIEW: 'Under Review (Head Teacher)',
  RETURNED_TO_HEAD_TEACHER: 'Sent Back to Head Teacher',
  SUBMITTED_TO_ADMIN: 'Submitted to Admin',
  APPROVED: 'Submitted to Admin',
  PUBLISHED: 'Published'
};

const LOCKED_SECTION_RESULT_STATUSES = [
  'SUBMITTED_TO_CLASS_TEACHER',
  'RETURNED_TO_CLASS_TEACHER',
  'SUBMITTED_TO_HEAD_TEACHER',
  'UNDER_REVIEW',
  'RETURNED_TO_HEAD_TEACHER',
  'SUBMITTED_TO_ADMIN',
  'APPROVED',
  'PUBLISHED'
];

function getWorkflowStatusLabel(status) {
  const key = String(status || '').toUpperCase();
  return WORKFLOW_STATUS_LABELS[key] || status || 'Unknown';
}

function buildWorkflowEvent({
  step = null,
  action,
  fromStatus = '',
  toStatus = '',
  user = null,
  assignmentRole = '',
  reason = '',
  at = new Date()
}) {
  return {
    step,
    action,
    fromStatus: String(fromStatus || ''),
    toStatus: String(toStatus || ''),
    actorUserRef: user?._id || null,
    actorUserId: user?.userId || '',
    actorName: user?.employeeRef?.fullName || user?.fullName || user?.userId || 'System',
    actorRole: user?.roleCode || '',
    assignmentRole: assignmentRole || '',
    reason: typeof reason === 'string' ? reason.trim() : '',
    at
  };
}

/**
 * Reusable subdocument schema for step-by-step audit history ("who did what, and when").
 */
function createWorkflowHistorySchema() {
  return new mongoose.Schema(
    {
      step: { type: Number, default: null },
      action: { type: String, required: true, trim: true },
      fromStatus: { type: String, trim: true, default: '' },
      toStatus: { type: String, trim: true, default: '' },
      actorUserRef: { type: mongoose.Schema.Types.ObjectId, ref: 'UserInfo', default: null },
      actorUserId: { type: String, trim: true, default: '' },
      actorName: { type: String, trim: true, default: '' },
      actorRole: { type: String, trim: true, default: '' },
      assignmentRole: { type: String, trim: true, default: '' },
      reason: { type: String, trim: true, default: '' },
      at: { type: Date, default: Date.now }
    },
    { _id: false }
  );
}

/**
 * Synthesize fallback history from legacy timestamp fields if an older document has workflowHistory: [].
 */
function getEffectiveWorkflowHistory(doc) {
  if (Array.isArray(doc?.workflowHistory) && doc.workflowHistory.length > 0) {
    return doc.workflowHistory;
  }
  const events = [];
  if (doc?.generatedAt) {
    events.push({
      step: 2,
      action: 'SECTION_MARKSHEET_GENERATED',
      fromStatus: '',
      toStatus: 'GENERATED',
      actorName: 'Section Teacher',
      assignmentRole: 'Section Teacher',
      reason: '',
      at: doc.generatedAt
    });
  }
  if (doc?.sectionSubmittedAt) {
    events.push({
      step: 2,
      action: 'SUBMITTED_TO_CLASS_TEACHER',
      fromStatus: 'GENERATED',
      toStatus: 'SUBMITTED_TO_CLASS_TEACHER',
      actorName: 'Section Teacher',
      assignmentRole: 'Section Teacher',
      reason: '',
      at: doc.sectionSubmittedAt
    });
  }
  if (doc?.submittedAt) {
    events.push({
      step: 3,
      action: 'SUBMITTED_TO_HEAD_TEACHER',
      fromStatus: 'SUBMITTED_TO_CLASS_TEACHER',
      toStatus: 'SUBMITTED_TO_HEAD_TEACHER',
      actorName: 'Class Teacher',
      assignmentRole: 'Class Teacher',
      reason: '',
      at: doc.submittedAt
    });
  }
  if (doc?.forwardedAt || doc?.approvedAt) {
    events.push({
      step: 4,
      action: 'SUBMITTED_TO_ADMIN',
      fromStatus: 'SUBMITTED_TO_HEAD_TEACHER',
      toStatus: 'SUBMITTED_TO_ADMIN',
      actorName: 'Head Teacher',
      assignmentRole: 'Head Teacher',
      reason: '',
      at: doc.forwardedAt || doc.approvedAt
    });
  }
  if (doc?.publishedAt) {
    events.push({
      step: 5,
      action: 'PUBLISHED',
      fromStatus: 'SUBMITTED_TO_ADMIN',
      toStatus: 'PUBLISHED',
      actorName: 'School Administrator',
      assignmentRole: 'Admin',
      reason: '',
      at: doc.publishedAt
    });
  }
  return events;
}

module.exports = {
  WORKFLOW_STATUS_LABELS,
  LOCKED_SECTION_RESULT_STATUSES,
  getWorkflowStatusLabel,
  buildWorkflowEvent,
  createWorkflowHistorySchema,
  getEffectiveWorkflowHistory
};
