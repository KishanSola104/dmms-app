import React, { useState } from 'react';
import { AlertTriangle, RefreshCw, CheckCircle2, Loader2 } from 'lucide-react';
import api from '../services/api';

/**
 * Displays failed informational/notification emails with a per-recipient Retry button (Sections 2.3 & 3.4).
 */
const FailedEmailRetryBanner = ({ failures = [], onResolved }) => {
  const [retryingId, setRetryingId] = useState(null);
  const [results, setResults] = useState({});

  if (!Array.isArray(failures) || failures.length === 0) return null;

  const handleRetry = async (failure) => {
    const id = failure.failureId || failure._id;
    if (!id || retryingId) return;
    setRetryingId(id);
    try {
      const res = await api.post(`/admin/failed-emails/${id}/retry`);
      setResults((prev) => ({
        ...prev,
        [id]: { success: true, message: res.message || `Email resent to ${failure.email || failure.recipientEmail}.` }
      }));
      onResolved?.(id);
    } catch (err) {
      setResults((prev) => ({
        ...prev,
        [id]: { success: false, message: err.message || 'Retry failed. Please check the email address and try again.' }
      }));
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-2.5 text-xs text-amber-900">
      <div className="flex items-center gap-2 font-bold">
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
        <span>Some email notifications could not be sent</span>
      </div>
      <div className="space-y-2">
        {failures.map((f) => {
          const id = f.failureId || f._id;
          const email = f.email || f.recipientEmail;
          const outcome = results[id];
          return (
            <div key={id} className="flex flex-wrap items-center justify-between gap-2 bg-white border border-amber-200/80 rounded-lg px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-800 truncate">
                  Saved, but the email to <strong>{email}</strong> could not be sent.
                </p>
                {outcome && (
                  <p className={`mt-0.5 font-medium ${outcome.success ? 'text-emerald-700' : 'text-rose-600'}`}>
                    {outcome.message}
                  </p>
                )}
              </div>
              {outcome?.success ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Sent
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => handleRetry(f)}
                  disabled={retryingId === id}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {retryingId === id ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3 h-3" />
                  )}
                  Retry
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default FailedEmailRetryBanner;
