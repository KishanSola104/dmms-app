import React from 'react';

const StatusBadge = ({ status, label }) => {
  const norm = (status || '').toUpperCase();
  let badgeClasses = 'bg-slate-100 text-slate-700 border-slate-200';
  let displayLabel = label || status;

  switch (norm) {
    case 'ACTIVE':
      badgeClasses = 'bg-emerald-50 text-emerald-700 border-emerald-200';
      displayLabel = displayLabel || 'Active';
      break;
    case 'INACTIVE':
    case 'DEACTIVATED':
      badgeClasses = 'bg-rose-50 text-rose-700 border-rose-200';
      displayLabel = displayLabel || 'Deactivated';
      break;
    case 'CURRENT':
      badgeClasses = 'bg-blue-50 text-blue-700 border-blue-200';
      displayLabel = displayLabel || 'Current';
      break;
    case 'UPCOMING':
      badgeClasses = 'bg-blue-50 text-blue-700 border-blue-200';
      displayLabel = displayLabel || 'Upcoming';
      break;
    case 'ONGOING':
      badgeClasses = 'bg-amber-50 text-amber-700 border-amber-200';
      displayLabel = displayLabel || 'Ongoing';
      break;
    case 'CANCELLED':
      badgeClasses = 'bg-rose-50 text-rose-700 border-rose-200';
      displayLabel = displayLabel || 'Cancelled';
      break;
    case 'FINISHED':
    case 'COMPLETED':
      badgeClasses = 'bg-emerald-50 text-emerald-700 border-emerald-200';
      displayLabel = displayLabel || 'Completed';
      break;
    case 'PENDING':
    case 'NOT_CONFIGURED':
    case 'PENDING_CONFIGURATION':
    case 'NOT_REQUESTED':
    case 'NOT_SUBMITTED':
      badgeClasses = 'bg-amber-50 text-amber-700 border-amber-200';
      displayLabel =
        displayLabel ||
        (norm === 'PENDING'
          ? 'Pending'
          : norm === 'NOT_REQUESTED'
          ? 'Not Requested'
          : norm === 'NOT_SUBMITTED'
          ? 'Not Submitted'
          : 'Not Configured');
      break;
    case 'IN_PROGRESS':
    case 'REQUESTED':
      badgeClasses = 'bg-blue-50 text-blue-700 border-blue-200';
      displayLabel = displayLabel || (norm === 'REQUESTED' ? 'Requested' : 'In Progress');
      break;
    case 'SUBMITTED':
      badgeClasses = 'bg-blue-50 text-blue-700 border-blue-200';
      displayLabel = displayLabel || 'Submitted to Section Teacher';
      break;
    case 'CONFIGURED':
    case 'VERIFIED':
    case 'APPROVED':
    case 'PUBLISHED':
    case 'PASS':
    case 'PROMOTED':
      badgeClasses = 'bg-emerald-50 text-emerald-700 border-emerald-200';
      displayLabel =
        displayLabel ||
        (norm === 'CONFIGURED'
          ? 'Configured'
          : norm === 'VERIFIED'
          ? 'Verified by Section Teacher'
          : norm === 'APPROVED'
          ? 'Submitted to Admin'
          : norm === 'PUBLISHED'
          ? 'Published'
          : norm === 'PROMOTED'
          ? 'Promoted'
          : 'Pass');
      break;
    case 'DRAFT':
    case 'GENERATED':
      badgeClasses = 'bg-indigo-50 text-indigo-700 border-indigo-200';
      displayLabel = displayLabel || (norm === 'DRAFT' ? 'Draft' : 'Section Draft');
      break;
    case 'NOT_GENERATED':
      badgeClasses = 'bg-slate-100 text-slate-700 border-slate-300';
      displayLabel = displayLabel || 'Not Generated';
      break;
    case 'RETURNED':
    case 'RETURNED_TO_SECTION_TEACHER':
    case 'RETURNED_TO_CLASS_TEACHER':
    case 'RETURNED_TO_HEAD_TEACHER':
      badgeClasses = 'bg-amber-50 text-amber-800 border-amber-300';
      displayLabel =
        displayLabel ||
        (norm === 'RETURNED_TO_SECTION_TEACHER'
          ? 'Sent Back to Section Teacher'
          : norm === 'RETURNED_TO_CLASS_TEACHER'
          ? 'Sent Back to Class Teacher'
          : norm === 'RETURNED_TO_HEAD_TEACHER'
          ? 'Sent Back to Head Teacher'
          : 'Sent Back to Subject Teacher');
      break;
    case 'FAIL':
    case 'NEEDS IMPROVEMENT':
    case 'RETAINED':
      badgeClasses = 'bg-rose-50 text-rose-700 border-rose-200';
      displayLabel =
        displayLabel ||
        (norm === 'RETAINED'
          ? 'Retained'
          : norm === 'FAIL'
          ? 'Fail'
          : 'Needs Improvement');
      break;
    case 'SUBMITTED_TO_CLASS_TEACHER':
      badgeClasses = 'bg-cyan-50 text-cyan-800 border-cyan-200';
      displayLabel = displayLabel || 'Submitted to Class Teacher';
      break;
    case 'SUBMITTED_TO_HEAD_TEACHER':
      badgeClasses = 'bg-blue-50 text-blue-700 border-blue-200';
      displayLabel = displayLabel || 'Submitted to Head Teacher';
      break;
    case 'UNDER_REVIEW':
      badgeClasses = 'bg-purple-50 text-purple-700 border-purple-200';
      displayLabel = displayLabel || 'Under Review';
      break;
    case 'SUBMITTED_TO_ADMIN':
      badgeClasses = 'bg-violet-50 text-violet-800 border-violet-200';
      displayLabel = displayLabel || 'Submitted to Admin';
      break;
    case 'TRANSFERRED':
      badgeClasses = 'bg-purple-50 text-purple-700 border-purple-200';
      displayLabel = displayLabel || 'Transferred';
      break;
    case 'WITHDRAWN':
      badgeClasses = 'bg-amber-50 text-amber-700 border-amber-200';
      displayLabel = displayLabel || 'Withdrawn';
      break;
    case 'ACADEMIC':
      badgeClasses = 'bg-indigo-50 text-indigo-700 border-indigo-200';
      displayLabel = displayLabel || 'Academic (Scholastic)';
      break;
    case 'CO_CURRICULAR':
      badgeClasses = 'bg-purple-50 text-purple-700 border-purple-200';
      displayLabel = displayLabel || 'Co-curricular (Co-Scholastic)';
      break;
    default:
      break;
  }

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${badgeClasses}`}>
      <span className="w-1.5 h-1.5 mr-1.5 rounded-full bg-current opacity-70"></span>
      {displayLabel}
    </span>
  );
};

export default StatusBadge;
