import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/**
 * Shared accessible PasswordInput with show/hide eye icon toggle.
 * Used on every password field across the application (Section 3.2).
 */
const PasswordInput = ({
  id,
  name,
  value,
  onChange,
  onBlur,
  placeholder = '••••••••',
  required = false,
  disabled = false,
  autoComplete = 'current-password',
  leftIcon = null,
  className = '',
  error = '',
  autoFocus = false
}) => {
  const [visible, setVisible] = useState(false);
  const errorId = error && id ? `${id}-error` : undefined;

  return (
    <div className="w-full">
      <div className="relative">
        {leftIcon && (
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            {leftIcon}
          </div>
        )}
        <input
          id={id}
          name={name}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={errorId}
          className={`w-full ${leftIcon ? 'pl-10' : 'pl-3.5'} pr-10 py-2.5 text-sm rounded-lg border bg-white text-slate-900 placeholder-slate-400 transition-colors focus:outline-hidden focus:ring-2 ${
            error
              ? 'border-rose-400 focus:ring-rose-500/20 focus:border-rose-500'
              : 'border-slate-300 focus:ring-blue-500/20 focus:border-blue-500'
          } disabled:bg-slate-50 disabled:text-slate-500 ${className}`}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          disabled={disabled}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          title={visible ? 'Hide password' : 'Show password'}
          className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 focus:outline-hidden focus-visible:text-blue-600 disabled:opacity-50 cursor-pointer"
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs text-rose-600 font-medium">
          {error}
        </p>
      )}
    </div>
  );
};

export default PasswordInput;
