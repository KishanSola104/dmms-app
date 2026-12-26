import React from 'react';
import { History, ArrowRight } from 'lucide-react';

const ACTION_LABELS = {
  MARKS_SUBMITTED: 'Marks Submitted to Section Teacher',
  MARKS_RESUBMITTED: 'Corrected Marks Resubmitted to Section Teacher',
  MARKS_VERIFIED: 'Subject Marks Verified by Section Teacher',
  RETURNED_TO_SUBJECT_TEACHER: 'Sent Back to Subject Teacher',
  SECTION_MARKSHEET_GENERATED: 'Section Marksheet Generated',
  SUBMITTED_TO_CLASS_TEACHER: 'Submitted to Class Teacher',
  RETURNED_TO_SECTION_TEACHER: 'Sent Back to Section Teacher',
  SUBMITTED_TO_HEAD_TEACHER: 'Class Submitted to Head Teacher',
  UNDER_REVIEW: 'Opened for Head Teacher Review',
  RETURNED_TO_CLASS_TEACHER: 'Sent Back to Class Teacher',
  SUBMITTED_TO_ADMIN: 'Forwarded to School Administrator',
  RETURNED_TO_HEAD_TEACHER: 'Sent Back to Head Teacher',
  PUBLISHED: 'Officially Published by Admin',
  REOPENED_BY_ADMIN: 'Published Marksheet Reopened by Admin'
};

/**
 * Reusable Step-by-Step Workflow Audit Timeline ("who did what, and when").
 */
const WorkflowHistoryTimeline = ({ history = [], title = 'Marksheet Workflow History' }) => {
  if (!Array.isArray(history) || history.length === 0) return null;

  const sorted = [...history].sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
      <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center">
        <History className="w-3.5 h-3.5 mr-1.5 text-indigo-600" />
        {title}
      </h4>
      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
        {sorted.map((ev, idx) => {
          const isReturn =
            String(ev.action || '').includes('RETURNED') || String(ev.action || '').includes('REOPENED');
          return (
            <div
              key={idx}
              className={`p-2.5 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 ${
                isReturn ? 'bg-amber-50/70 border-amber-200' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                  {ev.step ? (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-indigo-100 text-indigo-800">
                      Step {ev.step}
                    </span>
                  ) : null}
                  <span>{ACTION_LABELS[ev.action] || String(ev.action || '').replace(/_/g, ' ')}</span>
                  {ev.assignmentRole ? (
                    <span className="text-[11px] font-normal text-slate-500">
                      ({ev.assignmentRole}: <strong className="text-slate-700">{ev.actorName || 'System'}</strong>)
                    </span>
                  ) : ev.actorName ? (
                    <span className="text-[11px] font-normal text-slate-500">
                      by <strong className="text-slate-700">{ev.actorName}</strong>
                    </span>
                  ) : null}
                </div>
                {ev.reason && (
                  <p className="text-[11px] text-rose-700 font-medium flex items-center gap-1">
                    <ArrowRight className="w-3 h-3 shrink-0" />
                    Reason: {ev.reason}
                  </p>
                )}
              </div>
              <span className="text-[11px] text-slate-500 shrink-0 font-mono">
                {ev.at ? new Date(ev.at).toLocaleString('en-GB') : '—'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default WorkflowHistoryTimeline;
