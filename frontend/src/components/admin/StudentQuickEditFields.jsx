import React from 'react';
import { Plus } from 'lucide-react';
import FieldError from '../FieldError';
import {
  validatePersonName,
  validateMobileNumber,
  validateEmailFormat
} from '../../utils/validation';
import api from '../../services/api';

/**
 * Shared personal, contact, and guardian form fields for editing an existing student.
 */
const StudentQuickEditFields = ({
  editForm,
  setEditForm,
  fieldErrors,
  setFieldErrors,
  emailSuggestions,
  setEmailSuggestions,
  onAddGuardian,
  onRemoveGuardian,
  onGuardianChange,
  radioName = 'primaryGuardianEdit'
}) => {
  const checkOptionalEmailMx = async (key, rawEmail) => {
    const cleaned = String(rawEmail || '').trim().toLowerCase();
    if (!cleaned) {
      setFieldErrors((p) => ({ ...p, [key]: '' }));
      setEmailSuggestions((p) => ({ ...p, [key]: null }));
      return;
    }
    const fmt = validateEmailFormat(cleaned, 'Email');
    if (!fmt.valid) {
      setFieldErrors((p) => ({ ...p, [key]: fmt.message }));
      setEmailSuggestions((p) => ({ ...p, [key]: fmt.suggestion || null }));
      return;
    }
    setEmailSuggestions((p) => ({ ...p, [key]: null }));
    try {
      await api.post('/school/validate-email', { email: fmt.value, checkMx: true });
      setFieldErrors((p) => ({ ...p, [key]: '' }));
    } catch (err) {
      setFieldErrors((p) => ({ ...p, [key]: err.message || 'Invalid email domain.' }));
    }
  };

  const handleTextFieldChange = (field, value, validatorFn, label, optional = false) => {
    setEditForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      const r = optional && !value.trim() ? { valid: true, message: '' } : validatorFn(value, label);
      setFieldErrors((p) => ({ ...p, [field]: r.valid ? '' : r.message }));
    }
  };

  const handleTextFieldBlur = (field, value, validatorFn, label, optional = false) => {
    const r = optional && !value.trim() ? { valid: true, message: '' } : validatorFn(value, label);
    setFieldErrors((p) => ({ ...p, [field]: r.valid ? '' : r.message }));
  };

  const handleDobValidation = (value) => {
    if (!value) {
      setFieldErrors((p) => ({ ...p, dateOfBirth: 'Date of birth is required.' }));
      return;
    }
    const dob = new Date(value);
    const valid = !isNaN(dob.getTime()) && dob < new Date();
    setFieldErrors((p) => ({
      ...p,
      dateOfBirth: valid ? '' : 'Please enter a valid past date of birth.'
    }));
  };

  const borderClass = (key) =>
    `w-full px-3 py-2 text-xs border rounded-lg mt-1 focus:ring-2 focus:ring-blue-500 focus:outline-none ${
      fieldErrors[key] ? 'border-rose-500' : 'border-slate-300'
    }`;

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="text-xs font-semibold text-slate-700">
            First Name <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            value={editForm.firstName}
            onChange={(e) => handleTextFieldChange('firstName', e.target.value, validatePersonName, 'First name')}
            onBlur={(e) => handleTextFieldBlur('firstName', e.target.value, validatePersonName, 'First name')}
            className={borderClass('firstName')}
          />
          <FieldError message={fieldErrors.firstName} />
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-700">Middle Name</label>
          <input
            type="text"
            value={editForm.middleName}
            onChange={(e) => handleTextFieldChange('middleName', e.target.value, validatePersonName, 'Middle name', true)}
            onBlur={(e) => handleTextFieldBlur('middleName', e.target.value, validatePersonName, 'Middle name', true)}
            className={borderClass('middleName')}
          />
          <FieldError message={fieldErrors.middleName} />
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-700">
            Last Name <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            value={editForm.lastName}
            onChange={(e) => handleTextFieldChange('lastName', e.target.value, validatePersonName, 'Last name')}
            onBlur={(e) => handleTextFieldBlur('lastName', e.target.value, validatePersonName, 'Last name')}
            className={borderClass('lastName')}
          />
          <FieldError message={fieldErrors.lastName} />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-semibold text-slate-700">
            Date of Birth <span className="text-red-500">*</span>
          </label>
          <input
            type="date"
            required
            value={editForm.dateOfBirth}
            onChange={(e) => {
              const v = e.target.value;
              setEditForm((prev) => ({ ...prev, dateOfBirth: v }));
              if (fieldErrors.dateOfBirth) handleDobValidation(v);
            }}
            onBlur={(e) => handleDobValidation(e.target.value)}
            className={borderClass('dateOfBirth')}
          />
          <FieldError message={fieldErrors.dateOfBirth} />
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-700">
            Gender <span className="text-red-500">*</span>
          </label>
          <select
            value={editForm.gender}
            onChange={(e) => setEditForm((prev) => ({ ...prev, gender: e.target.value }))}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg mt-1 focus:ring-2 focus:ring-blue-500 focus:outline-none"
          >
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
            <option value="OTHER">Other</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-semibold text-slate-700">Student Phone</label>
          <input
            type="tel"
            value={editForm.phone}
            onChange={(e) => handleTextFieldChange('phone', e.target.value, validateMobileNumber, 'Student phone', true)}
            onBlur={(e) => handleTextFieldBlur('phone', e.target.value, validateMobileNumber, 'Student phone', true)}
            className={borderClass('phone')}
          />
          <FieldError message={fieldErrors.phone} />
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-700">Student Email</label>
          <input
            type="email"
            value={editForm.email}
            onChange={(e) => {
              const v = e.target.value;
              setEditForm((prev) => ({ ...prev, email: v }));
              if (fieldErrors.email || emailSuggestions.email) {
                const fmt = v.trim() ? validateEmailFormat(v, 'Student email') : { valid: true, message: '' };
                setFieldErrors((p) => ({ ...p, email: fmt.valid ? '' : fmt.message }));
                setEmailSuggestions((p) => ({ ...p, email: fmt.suggestion || null }));
              }
            }}
            onBlur={(e) => checkOptionalEmailMx('email', e.target.value)}
            className={borderClass('email')}
          />
          <FieldError
            message={fieldErrors.email}
            suggestion={emailSuggestions.email}
            onApplySuggestion={(sug) => {
              setEditForm((prev) => ({ ...prev, email: sug }));
              checkOptionalEmailMx('email', sug);
            }}
          />
        </div>
      </div>

      {/* Guardian Information */}
      <div className="space-y-3 pt-2 border-t border-slate-200">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase text-slate-500 tracking-wider">
            Guardian Information
          </h4>
          <button
            type="button"
            onClick={onAddGuardian}
            className="px-2.5 py-1 text-xs text-blue-600 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 font-semibold flex items-center space-x-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Guardian</span>
          </button>
        </div>

        {(editForm.guardianDetails || []).map((guardian, index) => {
          const fnKey = `guardian_${index}_fullName`;
          const mobKey = `guardian_${index}_mobileNumber`;
          const emKey = `guardian_${index}_email`;
          return (
            <div key={index} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">Guardian #{index + 1}</span>
                {editForm.guardianDetails.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onRemoveGuardian(index)}
                    className="text-xs text-red-500 hover:text-red-700"
                  >
                    Remove
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-medium text-slate-600">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={guardian.fullName}
                    onChange={(e) => {
                      const v = e.target.value;
                      onGuardianChange(index, 'fullName', v);
                      if (fieldErrors[fnKey]) {
                        const r = validatePersonName(v, `Guardian #${index + 1} full name`);
                        setFieldErrors((p) => ({ ...p, [fnKey]: r.valid ? '' : r.message }));
                      }
                    }}
                    onBlur={(e) => {
                      const r = validatePersonName(e.target.value, `Guardian #${index + 1} full name`);
                      setFieldErrors((p) => ({ ...p, [fnKey]: r.valid ? '' : r.message }));
                    }}
                    className={`w-full px-2.5 py-1.5 text-xs border rounded-lg mt-0.5 focus:outline-none focus:ring-1 focus:ring-blue-500 ${
                      fieldErrors[fnKey] ? 'border-rose-500' : 'border-slate-300'
                    }`}
                  />
                  <FieldError message={fieldErrors[fnKey]} />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-600">Relationship *</label>
                  <select
                    value={guardian.relationship}
                    onChange={(e) => onGuardianChange(index, 'relationship', e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg mt-0.5 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="FATHER">Father</option>
                    <option value="MOTHER">Mother</option>
                    <option value="GUARDIAN">Guardian</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-600">Mobile Number *</label>
                  <input
                    type="tel"
                    required
                    value={guardian.mobileNumber}
                    onChange={(e) => {
                      const v = e.target.value;
                      onGuardianChange(index, 'mobileNumber', v);
                      if (fieldErrors[mobKey]) {
                        const r = validateMobileNumber(v, `Guardian #${index + 1} mobile number`);
                        setFieldErrors((p) => ({ ...p, [mobKey]: r.valid ? '' : r.message }));
                      }
                    }}
                    onBlur={(e) => {
                      const r = validateMobileNumber(e.target.value, `Guardian #${index + 1} mobile number`);
                      setFieldErrors((p) => ({ ...p, [mobKey]: r.valid ? '' : r.message }));
                    }}
                    className={`w-full px-2.5 py-1.5 text-xs border rounded-lg mt-0.5 focus:outline-none focus:ring-1 focus:ring-blue-500 ${
                      fieldErrors[mobKey] ? 'border-rose-500' : 'border-slate-300'
                    }`}
                  />
                  <FieldError message={fieldErrors[mobKey]} />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pt-1">
                <div className="flex-1">
                  <label className="text-[11px] font-medium text-slate-600">Email (Optional)</label>
                  <input
                    type="email"
                    value={guardian.email || ''}
                    onChange={(e) => {
                      const v = e.target.value;
                      onGuardianChange(index, 'email', v);
                      if (fieldErrors[emKey] || emailSuggestions[emKey]) {
                        const fmt = v.trim()
                          ? validateEmailFormat(v, `Guardian #${index + 1} email`)
                          : { valid: true, message: '' };
                        setFieldErrors((p) => ({ ...p, [emKey]: fmt.valid ? '' : fmt.message }));
                        setEmailSuggestions((p) => ({ ...p, [emKey]: fmt.suggestion || null }));
                      }
                    }}
                    onBlur={(e) => checkOptionalEmailMx(emKey, e.target.value)}
                    className={`w-full px-2.5 py-1.5 text-xs border rounded-lg mt-0.5 focus:outline-none focus:ring-1 focus:ring-blue-500 ${
                      fieldErrors[emKey] ? 'border-rose-500' : 'border-slate-300'
                    }`}
                  />
                  <FieldError
                    message={fieldErrors[emKey]}
                    suggestion={emailSuggestions[emKey]}
                    onApplySuggestion={(sug) => {
                      onGuardianChange(index, 'email', sug);
                      checkOptionalEmailMx(emKey, sug);
                    }}
                  />
                </div>
                <label className="flex items-center space-x-1.5 cursor-pointer sm:mt-5">
                  <input
                    type="radio"
                    name={radioName}
                    checked={guardian.isPrimaryContact}
                    onChange={() => onGuardianChange(index, 'isPrimaryContact', true)}
                    className="text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                  />
                  <span className="text-xs font-semibold text-slate-700">Primary Contact</span>
                </label>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
};

export default StudentQuickEditFields;
