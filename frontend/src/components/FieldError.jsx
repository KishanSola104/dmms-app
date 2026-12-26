import React from 'react';
import { AlertCircle } from 'lucide-react';

const FieldError = ({ id, message, suggestion, onApplySuggestion, actionLabel, onAction }) => {
  if (!message && !suggestion && !actionLabel) return null;

  return (
    <div id={id} role="alert" className="mt-1 text-xs space-y-1">
      {message && (
        <p className="text-rose-600 font-medium flex items-start gap-1">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{message}</span>
        </p>
      )}
      {suggestion && onApplySuggestion && (
        <button
          type="button"
          onClick={() => onApplySuggestion(suggestion)}
          className="text-blue-700 hover:text-blue-800 underline underline-offset-2 font-semibold cursor-pointer"
        >
          Use {suggestion}
        </button>
      )}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="block text-blue-700 hover:text-blue-800 underline underline-offset-2 font-semibold cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};

export default FieldError;
