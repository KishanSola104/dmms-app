import React, { useState, useEffect } from 'react';
import AdminModal from './admin/AdminModal';
import { AlertTriangle, HelpCircle, CheckCircle, Loader2 } from 'lucide-react';

/**
 * Reusable in-app confirmation modal replacing browser window.confirm() popups.
 */
const ConfirmActionModal = ({
  isOpen,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  message = 'Are you sure you want to continue?',
  details = [],
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'amber', // 'primary' | 'amber' | 'danger'
  loading = false
}) => {
  const [internalLoading, setInternalLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setErrorMsg('');
      setInternalLoading(false);
    }
  }, [isOpen]);

  const isBusy = Boolean(loading || internalLoading);

  const handleConfirm = async () => {
    if (!onConfirm || isBusy) return;
    setErrorMsg('');
    setInternalLoading(true);
    try {
      await onConfirm();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to complete action.');
    } finally {
      setInternalLoading(false);
    }
  };

  const palette =
    tone === 'danger'
      ? {
          box: 'bg-rose-50 border-rose-200 text-rose-900',
          icon: <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />,
          btn: 'bg-rose-600 hover:bg-rose-700 text-white'
        }
      : tone === 'primary'
      ? {
          box: 'bg-blue-50 border-blue-200 text-blue-950',
          icon: <CheckCircle className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />,
          btn: 'bg-blue-600 hover:bg-blue-700 text-white'
        }
      : {
          box: 'bg-amber-50 border-amber-200 text-amber-950',
          icon: <HelpCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />,
          btn: 'bg-amber-600 hover:bg-amber-700 text-white'
        };

  return (
    <AdminModal
      isOpen={isOpen}
      onClose={() => !isBusy && onClose?.()}
      title={title}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 font-medium">
            {errorMsg}
          </div>
        )}

        <div className={`p-3.5 border rounded-xl flex items-start space-x-3 text-xs sm:text-sm ${palette.box}`}>
          {palette.icon}
          <div className="space-y-1.5 flex-1">
            <p className="font-semibold leading-relaxed">{message}</p>
            {Array.isArray(details) && details.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 text-xs opacity-90">
                {details.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end space-x-3 pt-2 border-t border-slate-200">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onClose?.()}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={handleConfirm}
            className={`inline-flex items-center space-x-1.5 px-4 py-2 text-xs font-semibold rounded-lg shadow-xs transition-all disabled:opacity-60 cursor-pointer ${palette.btn}`}
          >
            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            <span>{isBusy ? 'Please wait...' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </AdminModal>
  );
};

export default ConfirmActionModal;
