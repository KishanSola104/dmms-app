import React, { useState, useEffect } from 'react';
import AdminModal from './AdminModal';
import api from '../../services/api';
import { ShieldAlert, KeyRound, Loader2, RefreshCw } from 'lucide-react';

const ACTION_COPY = {
  DELETE_USER: {
    title: 'Confirm Account Deletion',
    btn: 'Verify & Delete',
    tone: 'danger',
    desc: (label) => `You are about to permanently delete user account ${label}.`
  },
  DEACTIVATE_USER: {
    title: 'Confirm Account Deactivation',
    btn: 'Verify & Deactivate',
    tone: 'warning',
    desc: (label) => `You are about to deactivate user account ${label}. Deactivated users cannot log in.`
  },
  EDIT_USER: {
    title: 'Confirm User Account Update',
    btn: 'Verify & Save User',
    tone: 'primary',
    desc: (label) => `Enter the 6-digit confirmation code to save changes for ${label}.`
  },
  CLASS_TEACHER_ASSIGN: {
    title: 'Confirm Class Teacher Allocation',
    btn: 'Verify & Assign',
    tone: 'primary',
    desc: (label) => `Enter the confirmation code to assign a Class Teacher to ${label}.`
  },
  CLASS_TEACHER_CHANGE: {
    title: 'Confirm Class Teacher Change',
    btn: 'Verify & Update',
    tone: 'warning',
    desc: (label) => `Enter the confirmation code to change the Class Teacher for ${label}.`
  },
  CLASS_TEACHER_REMOVE: {
    title: 'Confirm Class Teacher Removal',
    btn: 'Verify & Remove',
    tone: 'warning',
    desc: (label) => `Enter the confirmation code to remove the Class Teacher from ${label}.`
  },
  DEACTIVATE_CLASS: {
    title: 'Confirm Class Deactivation',
    btn: 'Verify & Deactivate',
    tone: 'warning',
    desc: (label) => `Enter the confirmation code to deactivate class ${label}.`
  },
  SECTION_TEACHER_ASSIGN: {
    title: 'Confirm Section Teacher Allocation',
    btn: 'Verify & Assign',
    tone: 'primary',
    desc: (label) => `Enter the confirmation code to assign a Section Teacher to ${label}.`
  },
  SECTION_TEACHER_CHANGE: {
    title: 'Confirm Section Teacher Change',
    btn: 'Verify & Update',
    tone: 'warning',
    desc: (label) => `Enter the confirmation code to change the Section Teacher for ${label}.`
  },
  SECTION_TEACHER_REMOVE: {
    title: 'Confirm Section Teacher Removal',
    btn: 'Verify & Remove',
    tone: 'warning',
    desc: (label) => `Enter the confirmation code to remove the Section Teacher from ${label}.`
  },
  DEACTIVATE_SECTION: {
    title: 'Confirm Section Deactivation',
    btn: 'Verify & Deactivate',
    tone: 'warning',
    desc: (label) => `Enter the confirmation code to deactivate section ${label}.`
  },
  EDIT_SUBJECT: {
    title: 'Confirm Subject Update',
    btn: 'Verify & Save Subject',
    tone: 'primary',
    desc: (label) => `Enter the confirmation code to update subject ${label}.`
  },
  DEACTIVATE_SUBJECT: {
    title: 'Confirm Subject Deactivation',
    btn: 'Verify & Deactivate',
    tone: 'warning',
    desc: (label) => `Enter the confirmation code to deactivate subject ${label}.`
  },
  DELETE_GRADE: {
    title: 'Confirm Grade Deletion',
    btn: 'Verify & Delete Grade',
    tone: 'danger',
    desc: (label) => `Enter the confirmation code to delete grade ${label}.`
  },
  REOPEN_MARKSHEET: {
    title: 'Confirm Marksheet Reopen',
    btn: 'Verify & Reopen',
    tone: 'danger',
    desc: (label) => `Enter the confirmation code to reopen published marksheet ${label}.`
  }
};

/**
 * Reusable Admin Confirmation Code Modal.
 * Supports two modes:
 * 1) Legacy user actions (`targetUser`, `onSuccess`)
 * 2) Generic protected actions (`recordType`, `targetRecordId`, `targetLabel`, `onVerify(code)`)
 */
const ConfirmationCodeModal = ({
  isOpen,
  onClose,
  action,
  targetUser = null,
  recordType = 'USER',
  targetRecordId = '',
  targetLabel = '',
  onSuccess,
  onVerify
}) => {
  const [code, setCode] = useState('');
  const [requestingCode, setRequestingCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [infoMessage, setInfoMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [countdown, setCountdown] = useState(0);

  const resolvedRecordId = targetRecordId || targetUser?.userId || '';
  const resolvedLabel = targetLabel || (targetUser ? `${targetUser.fullName || targetUser.userId} (${targetUser.userId})` : resolvedRecordId);
  const copy = ACTION_COPY[action] || {
    title: 'Confirm Protected Action',
    btn: 'Verify & Proceed',
    tone: 'warning',
    desc: (lbl) => `Enter the 6-digit confirmation code for ${lbl}.`
  };

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  useEffect(() => {
    if (isOpen && resolvedRecordId && action) {
      setCode('');
      setErrorMessage('');
      setInfoMessage('');
      handleRequestCode();
    }
  }, [isOpen, resolvedRecordId, action]);

  const handleRequestCode = async () => {
    if (!resolvedRecordId || !action || requestingCode) return;
    setRequestingCode(true);
    setErrorMessage('');
    try {
      let res;
      if (targetUser && ['DEACTIVATE_USER', 'DELETE_USER'].includes(action)) {
        res = await api.post('/admin/users/request-confirmation-code', {
          action,
          targetUserId: targetUser.userId
        });
      } else {
        res = await api.post('/admin/confirmation-codes/request', {
          action,
          recordType: targetUser ? 'USER' : recordType,
          targetRecordId: resolvedRecordId,
          targetLabel: resolvedLabel
        });
      }
      if (res.success) {
        setInfoMessage(res.message || 'Confirmation code sent to your administrator email.');
        setCountdown(res.resendAfterSeconds || 60);
      }
    } catch (err) {
      setErrorMessage(err.message || "We couldn't send the confirmation code. Please try again.");
      if (err.retryAfterSeconds) setCountdown(err.retryAfterSeconds);
    } finally {
      setRequestingCode(false);
    }
  };

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!code || code.trim().length !== 6) {
      setErrorMessage('Please enter the 6-digit confirmation code.');
      return;
    }

    setSubmitting(true);
    setErrorMessage('');
    try {
      if (typeof onVerify === 'function') {
        const result = await onVerify(code.trim());
        if (result !== false) {
          onClose();
        }
      } else if (targetUser && ['DEACTIVATE_USER', 'DELETE_USER'].includes(action)) {
        const endpoint = action === 'DELETE_USER' ? '/admin/users/delete' : '/admin/users/deactivate';
        const res = await api.post(endpoint, {
          targetUserId: targetUser.userId,
          confirmationCode: code.trim()
        });
        if (res.success) {
          onSuccess?.(res.message, res);
          onClose();
        }
      }
    } catch (err) {
      setErrorMessage(err.message || 'Verification failed. Please check the code and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const bannerColors =
    copy.tone === 'danger'
      ? 'bg-rose-50 border-rose-200 text-rose-800'
      : copy.tone === 'primary'
        ? 'bg-blue-50 border-blue-200 text-blue-800'
        : 'bg-amber-50 border-amber-200 text-amber-800';

  const buttonColors =
    copy.tone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700'
      : copy.tone === 'primary'
        ? 'bg-blue-600 hover:bg-blue-700'
        : 'bg-amber-600 hover:bg-amber-700';

  return (
    <AdminModal
      isOpen={isOpen}
      onClose={onClose}
      title={copy.title}
      subtitle={`Security authorization required for ${resolvedLabel}`}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleConfirm} className="space-y-4">
        <div className={`p-3.5 rounded-xl border flex items-start space-x-3 ${bannerColors}`}>
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
          <p className="text-xs leading-relaxed">{copy.desc(resolvedLabel)}</p>
        </div>

        {infoMessage && (
          <div className="p-3 bg-blue-50 border border-blue-200 text-blue-700 text-xs rounded-lg">
            {infoMessage}
          </div>
        )}

        {errorMessage && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg">
            {errorMessage}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Enter 6-Digit Email Confirmation Code
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
              <KeyRound className="w-4 h-4" />
            </div>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="123456"
              className="w-full pl-9 pr-3 py-2.5 text-center text-lg font-mono tracking-widest bg-slate-50 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              autoFocus
              required
            />
          </div>
          <div className="flex items-center justify-between mt-2 text-xs">
            <span className="text-slate-400">Valid 10 minutes • Max 5 wrong attempts</span>
            <button
              type="button"
              onClick={handleRequestCode}
              disabled={requestingCode || countdown > 0}
              className="text-blue-600 hover:text-blue-700 font-medium disabled:opacity-50 disabled:cursor-not-allowed flex items-center cursor-pointer"
            >
              {requestingCode ? (
                <>
                  <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                  Sending...
                </>
              ) : countdown > 0 ? (
                `Resend in ${countdown}s`
              ) : (
                <>
                  <RefreshCw className="w-3 h-3 mr-1" />
                  Resend Code
                </>
              )}
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-end space-x-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || code.length !== 6}
            className={`inline-flex items-center px-4 py-2 text-xs font-semibold text-white rounded-lg transition-all focus:outline-hidden disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${buttonColors}`}
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
            <span>{copy.btn}</span>
          </button>
        </div>
      </form>
    </AdminModal>
  );
};

export default ConfirmationCodeModal;
