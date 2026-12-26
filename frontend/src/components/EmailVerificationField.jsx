import React, { useState, useEffect } from 'react';
import { Mail, CheckCircle2, Loader2, RefreshCw, KeyRound } from 'lucide-react';
import api from '../services/api';
import { validateEmailFormat } from '../utils/validation';
import FieldError from './FieldError';

/**
 * Reusable email input with:
 * - Format validation & lowercase normalization
 * - Typo suggestions ("Did you mean gmail.com?") with one-click fix
 * - Live MX domain check on blur
 * - Optional 6-digit OTP verification flow (send code -> enter 6 digits -> verify -> returns verificationToken)
 */
const EmailVerificationField = ({
  id,
  label,
  value,
  onChange,
  required = true,
  disabled = false,
  requireVerification = false,
  sendEndpoint = '/school/register/send-code',
  verifyEndpoint = '/school/register/verify-code',
  purpose = 'SCHOOL_REG_SCHOOL',
  sessionKey = '',
  targetUserId = '',
  recipientName = 'User',
  verifiedEmail = '',
  verificationToken = '',
  onVerified,
  onClearVerification,
  externalError = '',
  externalErrorAction = null,
  validateDuplicateEmail = null,
  checkUniquenessType = '',
  placeholder = 'name@example.com',
  registrationErrorMode = false
}) => {
  const isOfflineError = (err) =>
    Boolean(err?.isBackendUnavailable || err?.isNetworkError || err?.isProxyOrGatewayError);

  const getSafeErrorMessage = (err, fallback) => {
    if (registrationErrorMode && isOfflineError(err)) {
      return "We couldn't connect. Check your internet connection and try again.";
    }
    const raw = String(err?.message || '').trim();
    if (!raw || (registrationErrorMode && (/request failed with status code/i.test(raw) || raw === 'Server Error'))) {
      return fallback;
    }
    return raw;
  };
  const [touched, setTouched] = useState(false);
  const [localError, setLocalError] = useState('');
  const [localErrorKind, setLocalErrorKind] = useState('');
  const [localErrorAction, setLocalErrorAction] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  const [checkingMx, setCheckingMx] = useState(false);

  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [otpError, setOtpError] = useState('');
  const [otpInfo, setOtpInfo] = useState('');
  const [countdown, setCountdown] = useState(0);

  const normalizedValue = String(value || '').trim().toLowerCase();
  const isVerified = Boolean(
    requireVerification &&
      verificationToken &&
      verifiedEmail &&
      normalizedValue &&
      verifiedEmail.toLowerCase() === normalizedValue
  );

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  useEffect(() => {
    if (!registrationErrorMode || !touched || localErrorKind !== 'duplicate' || !validateDuplicateEmail) return;
    const check = validateEmailFormat(normalizedValue, label || 'Email address');
    if (!check.valid) return;
    const dup = validateDuplicateEmail(check.value);
    if (!dup) {
      setLocalError('');
      setLocalErrorAction(null);
      setLocalErrorKind('');
    }
  }, [registrationErrorMode, touched, localErrorKind, normalizedValue, validateDuplicateEmail, label]);

  const applyDuplicateError = (dup) => {
    setLocalError(typeof dup === 'string' ? dup : dup.message);
    setLocalErrorAction(
      dup && typeof dup === 'object' && dup.actionLabel && dup.onAction
        ? { label: dup.actionLabel, onAction: dup.onAction }
        : null
    );
    setLocalErrorKind('duplicate');
  };

  const handleInputChange = (nextRaw) => {
    const lowered = nextRaw.toLowerCase();
    onChange(lowered);
    setOtpError('');
    setOtpInfo('');

    if (requireVerification && verifiedEmail && lowered.trim() !== verifiedEmail.toLowerCase()) {
      onClearVerification?.();
      setCodeSent(false);
      setCode('');
    }

    if (registrationErrorMode) {
      setLocalErrorAction(null);
    }

    if (touched) {
      const check = validateEmailFormat(lowered, label || 'Email address');
      if (check.valid) {
        if (registrationErrorMode && validateDuplicateEmail) {
          const dup = validateDuplicateEmail(check.value);
          if (dup) {
            applyDuplicateError(dup);
          } else {
            setLocalError('');
            setLocalErrorKind('');
          }
        } else {
          setLocalError('');
          setLocalErrorKind('');
        }
      } else if (registrationErrorMode) {
        setLocalError(
          !check.value
            ? `${label || 'Email address'} is required. Please enter it to continue.`
            : check.isTypo
              ? check.message
              : `Please enter a valid ${(label || 'email address').toLowerCase()} (for example, name@school.edu).`
        );
        setLocalErrorKind('format');
      } else {
        setLocalError(check.message);
        setLocalErrorKind('format');
      }
      setSuggestion(check.suggestion || null);
    } else {
      setSuggestion(null);
      setLocalError('');
      setLocalErrorKind('');
    }
  };

  const runBlurValidation = async (overrideEmail = null) => {
    setTouched(true);
    setLocalErrorAction(null);
    const target = (overrideEmail !== null ? overrideEmail : normalizedValue).trim().toLowerCase();
    if (!target) {
      if (required) {
        setLocalError(
          registrationErrorMode
            ? `${label || 'Email address'} is required. Please enter it to continue.`
            : `${label || 'Email address'} is required.`
        );
        setLocalErrorKind('format');
      } else {
        setLocalError('');
        setLocalErrorKind('');
      }
      setSuggestion(null);
      return false;
    }

    const fmt = validateEmailFormat(target, label || 'Email address');
    if (!fmt.valid) {
      setLocalError(
        registrationErrorMode && !fmt.isTypo
          ? `Please enter a valid ${(label || 'email address').toLowerCase()} (for example, name@school.edu).`
          : fmt.message
      );
      setLocalErrorKind('format');
      setSuggestion(fmt.suggestion || null);
      return false;
    }
    setSuggestion(null);
    setLocalError('');
    setLocalErrorKind('');

    if (registrationErrorMode && validateDuplicateEmail) {
      const dup = validateDuplicateEmail(fmt.value);
      if (dup) {
        applyDuplicateError(dup);
        return false;
      }
    }

    setCheckingMx(true);
    try {
      const res = await api.post('/school/validate-email', { email: fmt.value, checkMx: true });
      if (!res.valid) {
        return false;
      }

      if (registrationErrorMode && (checkUniquenessType === 'school' || checkUniquenessType === 'admin')) {
        const uniqRes = await api.post('/school/check-uniqueness', {
          email: fmt.value,
          type: checkUniquenessType
        });
        if (uniqRes && uniqRes.isAvailable === false) {
          setLocalError(
            checkUniquenessType === 'school'
              ? 'This email address is already registered to a school. Please use a different email address or sign in on the School Login page.'
              : 'This email address is already used by an existing user account. Please enter a different email address.'
          );
          setLocalErrorKind('api');
          return false;
        }
      }

      setLocalError('');
      setLocalErrorKind('');
      setSuggestion(null);
      return true;
    } catch (err) {
      setLocalError(getSafeErrorMessage(err, 'Please check the email spelling and try again.'));
      setLocalErrorKind('api');
      setSuggestion(err.suggestion || null);
      return false;
    } finally {
      setCheckingMx(false);
    }
  };

  const handleApplySuggestion = async (suggestedEmail) => {
    onChange(suggestedEmail);
    setSuggestion(null);
    setLocalError('');
    setLocalErrorKind('');
    setLocalErrorAction(null);
    setOtpError('');
    await runBlurValidation(suggestedEmail);
  };

  const handleSendCode = async () => {
    if (sendingCode) return;
    if (countdown > 0) {
      if (registrationErrorMode) {
        setOtpError(`Please wait ${countdown} second${countdown === 1 ? '' : 's'} before requesting another verification code.`);
      }
      return;
    }
    setOtpError('');
    setOtpInfo('');
    const fmt = validateEmailFormat(normalizedValue, label || 'Email address');
    if (!fmt.valid) {
      setTouched(true);
      setLocalErrorAction(null);
      setLocalError(
        registrationErrorMode && !fmt.isTypo
          ? !fmt.value
            ? `${label || 'Email address'} is required. Please enter it to continue.`
            : `Please enter a valid ${(label || 'email address').toLowerCase()} (for example, name@school.edu).`
          : fmt.message
      );
      setLocalErrorKind('format');
      setSuggestion(fmt.suggestion || null);
      return;
    }

    if (registrationErrorMode && validateDuplicateEmail) {
      const dup = validateDuplicateEmail(fmt.value);
      if (dup) {
        setTouched(true);
        applyDuplicateError(dup);
        setSuggestion(null);
        return;
      }
    }

    if (registrationErrorMode) {
      setLocalError('');
      setLocalErrorKind('');
      setLocalErrorAction(null);
      setSuggestion(null);
    }

    setSendingCode(true);
    try {
      const payload = {
        email: fmt.value,
        purpose,
        recipientName: recipientName || 'User'
      };
      if (sessionKey) payload.sessionKey = sessionKey;
      if (targetUserId) payload.targetUserId = targetUserId;

      const res = await api.post(sendEndpoint, payload);
      if (res.success) {
        setCodeSent(true);
        setOtpInfo(res.message || `Verification code sent to ${fmt.value}.`);
        setCountdown(res.resendAfterSeconds || 60);
        setLocalError('');
        setSuggestion(null);
      }
    } catch (err) {
      if (err.retryAfterSeconds) setCountdown(err.retryAfterSeconds);

      if (!registrationErrorMode) {
        setOtpError(err.message || "We couldn't send the code to this address. Check the spelling and try again.");
        return;
      }

      if (isOfflineError(err)) {
        if (codeSent) {
          setLocalError('');
          setOtpError("We couldn't connect. Check your internet connection and try again.");
        } else {
          setOtpError('');
          setLocalError("We couldn't connect. Check your internet connection and try again.");
        }
        return;
      }

      const emailFailureCodes = [
        'NO_MX_RECORDS',
        'DOMAIN_UNREACHABLE',
        'INVALID_EMAIL',
        'SCHOOL_EMAIL_ALREADY_REGISTERED',
        'ADMIN_EMAIL_ALREADY_REGISTERED',
        'EMAIL_NOT_CONFIGURED',
        'EMAIL_CONFIG_MISSING',
        'EMAIL_DAILY_LIMIT_EXCEEDED',
        'EMAIL_AUTH_FAILED',
        'EMAIL_TIMEOUT',
        'EMAIL_SERVER_UNAVAILABLE',
        'EMAIL_RECIPIENT_ERROR',
        'EMAIL_SEND_FAILED'
      ];
      const isEmailFieldIssue =
        err?.status === 409 ||
        Boolean(err?.fieldErrors?.email || err?.fieldErrors?.adminEmail || err?.isTypo || err?.suggestion) ||
        emailFailureCodes.includes(err?.code);

      if (isEmailFieldIssue) {
        setTouched(true);
        const fieldMsg = err?.fieldErrors?.email || err?.fieldErrors?.adminEmail;
        const safeEmailMsg =
          fieldMsg ||
          getSafeErrorMessage(err, "We couldn't send an email to this address. Please check it and try again.");
        setLocalError(safeEmailMsg);
        setSuggestion(err?.suggestion || null);
      } else {
        setLocalError('');
        setOtpError(
          getSafeErrorMessage(err, 'Something went wrong while sending your verification code. Please try again.')
        );
      }
    } finally {
      setSendingCode(false);
    }
  };

  const handleVerifyCode = async () => {
    if (verifyingCode) return;
    if (code.trim().length !== 6) {
      if (registrationErrorMode) {
        setOtpError('Please enter all 6 digits of the verification code sent to your email.');
      }
      return;
    }
    setOtpError('');
    setVerifyingCode(true);
    try {
      const payload = {
        email: normalizedValue,
        purpose,
        code: code.trim()
      };
      if (sessionKey) payload.sessionKey = sessionKey;
      if (targetUserId) payload.targetUserId = targetUserId;

      const res = await api.post(verifyEndpoint, payload);
      if (res.success && res.verificationToken) {
        setOtpInfo('');
        setCode('');
        setCodeSent(false);
        onVerified?.({ email: res.email || normalizedValue, verificationToken: res.verificationToken });
      }
    } catch (err) {
      if (!registrationErrorMode) {
        setOtpError(err.message || 'Incorrect verification code.');
        return;
      }

      if (isOfflineError(err)) {
        if (codeSent) {
          setLocalError('');
          setOtpError("We couldn't connect. Check your internet connection and try again.");
        } else {
          setOtpError('');
          setLocalError("We couldn't connect. Check your internet connection and try again.");
        }
        return;
      }

      setOtpError(getSafeErrorMessage(err, 'That code is incorrect. Please check and try again.'));
      if (err?.code === 'OTP_EXPIRED' || err?.code === 'OTP_ALREADY_USED' || err?.code === 'OTP_TOO_MANY_ATTEMPTS') {
        setCode('');
        setOtpInfo('');
      }
      if (err?.retryAfterSeconds) {
        setCountdown((prev) => Math.max(prev, Number(err.retryAfterSeconds) || 0));
      }
    } finally {
      setVerifyingCode(false);
    }
  };

  const displayError = externalError || localError;
  const activeAction = externalError ? externalErrorAction : displayError ? localErrorAction : null;
  const errorId = id ? `${id}-error` : undefined;

  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="flex items-center justify-between text-xs font-semibold text-slate-700">
          <span>
            {label} {required && <span className="text-rose-500">*</span>}
          </span>
          {isVerified && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
              <CheckCircle2 className="w-3 h-3" />
              Verified
            </span>
          )}
        </label>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id={id}
            type="email"
            autoComplete="email"
            value={value}
            onChange={(e) => handleInputChange(e.target.value)}
            onBlur={() => runBlurValidation()}
            disabled={disabled}
            placeholder={placeholder}
            aria-invalid={displayError ? 'true' : undefined}
            aria-describedby={displayError || suggestion ? errorId : undefined}
            className={`w-full pl-9 pr-8 py-2.5 text-sm rounded-lg border bg-white text-slate-900 placeholder-slate-400 focus:outline-hidden focus:ring-2 ${
              isVerified
                ? 'border-emerald-400 focus:ring-emerald-500/20 focus:border-emerald-500'
                : displayError
                  ? 'border-rose-400 focus:ring-rose-500/20 focus:border-rose-500'
                  : 'border-slate-300 focus:ring-blue-500/20 focus:border-blue-500'
            } disabled:bg-slate-50 disabled:text-slate-500`}
          />
          {checkingMx && (
            <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
          )}
        </div>

        {requireVerification && !isVerified && (
          <button
            type="button"
            onClick={handleSendCode}
            disabled={
              registrationErrorMode
                ? disabled || sendingCode
                : disabled || sendingCode || countdown > 0 || !normalizedValue
            }
            className="inline-flex items-center justify-center px-3 py-2 text-xs font-semibold rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
          >
            {sendingCode ? (
              <>
                <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                Sending...
              </>
            ) : countdown > 0 ? (
              `Resend (${countdown}s)`
            ) : codeSent ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 mr-1" />
                Resend Code
              </>
            ) : (
              'Send Code'
            )}
          </button>
        )}
      </div>

      <FieldError
        id={errorId}
        message={displayError}
        suggestion={suggestion}
        onApplySuggestion={handleApplySuggestion}
        actionLabel={activeAction?.label}
        onAction={activeAction?.onAction}
      />

      {requireVerification && !isVerified && codeSent && (
        <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-lg space-y-2">
          {otpInfo && <p className="text-[11px] text-blue-800">{otpInfo}</p>}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (registrationErrorMode && otpError) setOtpError('');
                }}
                placeholder="Enter 6-digit code"
                className="w-full pl-8 pr-3 py-1.5 text-sm font-mono tracking-widest bg-white border border-blue-300 rounded-md focus:outline-hidden focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <button
              type="button"
              onClick={handleVerifyCode}
              disabled={registrationErrorMode ? verifyingCode : verifyingCode || code.length !== 6}
              className="px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              {verifyingCode ? 'Verifying...' : 'Verify'}
            </button>
          </div>
        </div>
      )}

      {requireVerification && !isVerified && otpError && (
        <p role="alert" className="text-xs text-rose-600 font-medium">
          {otpError}
        </p>
      )}
    </div>
  );
};

export default EmailVerificationField;
