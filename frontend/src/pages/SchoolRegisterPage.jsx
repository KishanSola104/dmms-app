import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import Header from '../components/Header';
import Footer from '../components/Footer';
import EmailVerificationField from '../components/EmailVerificationField';
import FieldError from '../components/FieldError';
import { useBackendHealth } from '../context/BackendHealthContext';
import api from '../services/api';
import {
  ALLOWED_DESIGNATIONS,
  validateSchoolName,
  validatePersonName,
  validateMobileNumber,
  validateSchoolContactNumber,
  validateEmailFormat,
  validateDesignation
} from '../utils/validation';
import {
  Building2,
  Users,
  ShieldCheck,
  ClipboardCheck,
  Check,
  ArrowRight,
  ArrowLeft,
  Plus,
  Trash2,
  Phone,
  Calendar,
  Globe,
  MapPin,
  AlertCircle,
  Loader2,
  RefreshCw
} from 'lucide-react';

function generateSessionKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `reg_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

const EMPTY_CONTACT = () => ({
  fullName: '',
  email: '',
  mobileNumber: '',
  designation: '',
  specifyPosition: '',
  verifiedEmail: '',
  emailVerificationToken: ''
});

const SchoolRegisterPage = () => {
  const navigate = useNavigate();
  const { refreshApp } = useBackendHealth();
  const formAlertRef = useRef(null);
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [alertLinks, setAlertLinks] = useState([]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [successData, setSuccessData] = useState(null);
  const [sessionKey] = useState(() => generateSessionKey());

  const [formData, setFormData] = useState({
    schoolName: '',
    establishedYear: '',
    email: '',
    schoolVerifiedEmail: '',
    schoolEmailVerificationToken: '',
    mobileNumber: '',
    address: '',
    websiteUrl: '',
    contactPersons: [EMPTY_CONTACT(), EMPTY_CONTACT()],
    adminFullName: '',
    adminEmail: '',
    adminMobile: '',
    termsAccepted: false
  });

  const normEmail = (val) => (val || '').trim().toLowerCase();
  const normPhone = (val) => {
    const mob = validateMobileNumber(val);
    if (mob.valid) return mob.value;
    const sc = validateSchoolContactNumber(val);
    return sc.valid ? sc.value : String(val || '').replace(/\D/g, '');
  };
  const normName = (val) => (val || '').trim().toLowerCase().replace(/\s+/g, ' ');

  const setFieldError = (key, message) => {
    setFieldErrors((prev) => ({ ...prev, [key]: message }));
  };

  const scrollToField = (fieldKey) => {
    if (!fieldKey) return;
    setTimeout(() => {
      const container = document.querySelector(`[data-field-error="${fieldKey}"]`);
      if (!container) return;
      container.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const focusable = container.querySelector('input, select, textarea');
      if (focusable && !focusable.disabled) {
        try {
          focusable.focus({ preventScroll: true });
        } catch {
          focusable.focus();
        }
      }
    }, 60);
  };

  const scrollToAlert = () => {
    setTimeout(() => {
      formAlertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const getEmailConflict = (slotKey, rawEmail, state = formData) => {
    const candidate = normEmail(rawEmail);
    if (!candidate) return null;
    const entries = [
      {
        slot: 'school',
        stepNum: 1,
        fieldKey: 'email',
        fieldLabel: 'Official School Email',
        msg: 'This email is already used as the School email. Please enter a different email.',
        val: normEmail(state.email)
      },
      ...state.contactPersons.map((cp, idx) => ({
        slot: `cp_${idx}`,
        stepNum: 2,
        fieldKey: `cp_${idx}_email`,
        fieldLabel: `Contact Person #${idx + 1} Email Address`,
        msg: `This email is already used for Contact Person ${idx + 1}. Please enter a different email.`,
        val: normEmail(cp.email)
      })),
      {
        slot: 'admin',
        stepNum: 3,
        fieldKey: 'adminEmail',
        fieldLabel: 'Administrator Email Address',
        msg: 'This email is already used for the Administrator. Please enter a different email.',
        val: normEmail(state.adminEmail)
      }
    ];
    const match = entries.find((e) => e.slot !== slotKey && e.val && e.val === candidate);
    if (!match) return null;
    return {
      message: match.msg,
      conflictStep: match.stepNum,
      conflictFieldKey: match.fieldKey,
      conflictLabel: match.fieldLabel
    };
  };

  const getMobileConflict = (slotKey, rawMobile, state = formData) => {
    const candidate = normPhone(rawMobile);
    if (!candidate) return null;
    const entries = [
      {
        slot: 'school',
        msg: 'This mobile number is already used as the Official School Contact Number. Please enter a different number.',
        val: normPhone(state.mobileNumber)
      },
      ...state.contactPersons.map((cp, idx) => ({
        slot: `cp_${idx}`,
        msg: `This mobile number is already used for Contact Person ${idx + 1}. Please enter a different number.`,
        val: normPhone(cp.mobileNumber)
      })),
      {
        slot: 'admin',
        msg: 'This mobile number is already used for the Administrator. Please enter a different number.',
        val: normPhone(state.adminMobile)
      }
    ];
    const match = entries.find((e) => e.slot !== slotKey && e.val && e.val === candidate);
    return match ? match.msg : '';
  };

  const getNameConflict = (slotKey, rawName, state = formData) => {
    const candidate = normName(rawName);
    if (!candidate) return '';
    // Only contact persons and administrator share person-name uniqueness
    const entries = [
      ...state.contactPersons.map((cp, idx) => ({
        slot: `cp_${idx}`,
        msg: `This full name is already used for Contact Person ${idx + 1}. Please enter a different name.`,
        val: normName(cp.fullName)
      })),
      {
        slot: 'admin',
        msg: 'This full name is already used for the Administrator. Please enter a different name.',
        val: normName(state.adminFullName)
      }
    ];
    const match = entries.find((e) => e.slot !== slotKey && e.val && e.val === candidate);
    return match ? match.msg : '';
  };

  const describeFieldLocation = (key) => {
    const step1Labels = {
      schoolName: 'School Full Name',
      establishedYear: 'Established Year',
      mobileNumber: 'Official Contact Number',
      email: 'Official School Email',
      websiteUrl: 'Website URL',
      address: 'Complete Address'
    };
    if (step1Labels[key]) {
      return { stepNum: 1, stepTitle: 'School Details', fieldLabel: step1Labels[key] };
    }
    if (key === 'contactPersons' || key === '_form') {
      return { stepNum: 2, stepTitle: 'Contact Persons', fieldLabel: 'Contact Person Count (2 to 3)' };
    }
    const cpMatch = String(key || '').match(/^cp_(\d+)_(.+)$/);
    if (cpMatch) {
      const num = Number(cpMatch[1]) + 1;
      const subMap = {
        fullName: 'Full Name',
        designation: 'Designation',
        specifyPosition: 'Position',
        email: 'Email Address',
        mobileNumber: 'Mobile Number'
      };
      return {
        stepNum: 2,
        stepTitle: 'Contact Persons',
        fieldLabel: `Contact Person #${num} ${subMap[cpMatch[2]] || cpMatch[2]}`
      };
    }
    const step3Labels = {
      adminFullName: 'Administrator Full Name',
      adminEmail: 'Administrator Email Address',
      adminMobile: 'Administrator Mobile Number'
    };
    if (step3Labels[key]) {
      return { stepNum: 3, stepTitle: 'Administrator', fieldLabel: step3Labels[key] };
    }
    return { stepNum: 4, stepTitle: 'Review & Confirm', fieldLabel: 'Terms and Conditions' };
  };

  const goToStepAndField = (targetStep, targetFieldKey = '') => {
    setErrorMessage('');
    setAlertLinks([]);
    setStep(targetStep);
    if (targetFieldKey && targetFieldKey !== '_form' && targetFieldKey !== 'contactPersons') {
      scrollToField(targetFieldKey);
    }
  };

  const buildEmailActionForConflict = (conflict, currentStepNum) => {
    if (!conflict || conflict.conflictStep === currentStepNum) return null;
    return {
      actionLabel: `Go to Step ${conflict.conflictStep}: ${conflict.conflictLabel}`,
      onAction: () => goToStepAndField(conflict.conflictStep, conflict.conflictFieldKey)
    };
  };

  const validateEmailDuplicateForSlot = (slotKey, cleanEmail, currentStepNum) => {
    const conflict = getEmailConflict(slotKey, cleanEmail, formData);
    if (!conflict) return null;
    const action = buildEmailActionForConflict(conflict, currentStepNum);
    return {
      message: conflict.message,
      ...(action || {})
    };
  };

  const formatSchoolNameError = (rawVal) => {
    const res = validateSchoolName(rawVal, 'School full name');
    if (res.valid) return '';
    const cleaned = String(rawVal || '').trim();
    if (!cleaned) return 'School full name is required. Please enter your school name.';
    if (!/[A-Za-z]/.test(cleaned)) {
      return 'School full name must include letters (numbers alone cannot be used). Please enter a valid name.';
    }
    return 'School full name must be at least 2 characters long. Please enter the complete name.';
  };

  const formatPersonNameError = (rawVal, label) => {
    const res = validatePersonName(rawVal, label);
    if (res.valid) return '';
    const cleaned = String(rawVal || '').trim();
    if (!cleaned) return `${label} is required. Please enter their full name.`;
    if (/\d/.test(cleaned)) return `${label} cannot contain numbers. Please use letters only.`;
    return `${label} must contain letters and be at least 2 characters long. Please check it.`;
  };

  const formatMobileError = (rawVal, label) => {
    const res = validateMobileNumber(rawVal, label);
    if (res.valid) return '';
    const raw = String(rawVal || '').trim();
    if (!raw) return `${label} is required. Please enter a 10-digit mobile number.`;
    if (/[A-Za-z]/.test(raw)) return `${label} must contain only digits. Please remove any letters.`;
    return 'Please enter a valid 10-digit mobile number starting with 6–9 (leading +91 or 0 is allowed).';
  };

  const formatEmailFieldError = (emailCheck, label) => {
    if (emailCheck.valid) return '';
    if (!emailCheck.value) return `${label} is required. Please enter an email address.`;
    if (emailCheck.isTypo) return emailCheck.message;
    return `Please enter a valid ${label.toLowerCase()} (for example, name@school.edu).`;
  };

  const formatDesignationError = (desig, specifyPosition) => {
    const res = validateDesignation(desig, specifyPosition);
    if (res.valid) return '';
    if (String(desig || '').trim() === 'Other') {
      return 'Please specify the position using letters (for example, Principal or Trustee).';
    }
    return 'Please select a designation from the dropdown list.';
  };

  const mapBackendFieldErrors = (rawFieldErrors = {}, contacts = []) => {
    const mapped = {};
    let topAlert = '';

    for (const [key, msg] of Object.entries(rawFieldErrors)) {
      if (!msg) continue;
      if (key === 'contactPersons') {
        topAlert = msg;
        continue;
      }
      const cpMatch = key.match(/^contactPersons\.(\d+)\.(.+)$/);
      if (cpMatch) {
        const idx = Number(cpMatch[1]);
        const field = cpMatch[2];
        if (field === 'designation' && contacts[idx]?.designation === 'Other') {
          mapped[`cp_${idx}_specifyPosition`] = msg;
        } else {
          mapped[`cp_${idx}_${field}`] = msg;
        }
      } else {
        mapped[key] = msg;
      }
    }
    return { mapped, topAlert };
  };

  const getStepForFieldKey = (key) => {
    if (!key) return 4;
    if (key.startsWith('cp_')) return 2;
    if (key.startsWith('admin')) return 3;
    if (key === 'termsAccepted') return 4;
    return 1;
  };

  const pickFirstFieldKey = (errorsObj, targetStep) => {
    const orderedKeys =
      targetStep === 1
        ? ['schoolName', 'establishedYear', 'mobileNumber', 'email', 'websiteUrl', 'address']
        : targetStep === 2
          ? formData.contactPersons.flatMap((_, idx) => [
              `cp_${idx}_fullName`,
              `cp_${idx}_designation`,
              `cp_${idx}_specifyPosition`,
              `cp_${idx}_email`,
              `cp_${idx}_mobileNumber`
            ])
          : targetStep === 3
            ? ['adminFullName', 'adminEmail', 'adminMobile']
            : ['termsAccepted'];
    return (
      orderedKeys.find((k) => Boolean(errorsObj[k])) ||
      Object.keys(errorsObj).find((k) => getStepForFieldKey(k) === targetStep && errorsObj[k]) ||
      Object.keys(errorsObj)[0]
    );
  };

  // Validate individual Step 1 fields on blur
  const validateSingleStep1Field = (name, val) => {
    const currentYear = new Date().getFullYear();
    switch (name) {
      case 'schoolName': {
        const msg = formatSchoolNameError(val);
        setFieldError('schoolName', msg);
        return !msg;
      }
      case 'establishedYear': {
        const est = parseInt(val, 10);
        const msg = !val || isNaN(est) || est < 1800 || est > currentYear
          ? `Please enter a 4-digit established year between 1800 and ${currentYear}.`
          : '';
        setFieldError('establishedYear', msg);
        return !msg;
      }
      case 'mobileNumber': {
        const res = validateSchoolContactNumber(val, 'Official contact number');
        const msg = !res.valid
          ? !String(val || '').trim()
            ? 'Official contact number is required. Please enter a 10-digit mobile or 11-digit STD landline.'
            : /[A-Za-z]/.test(String(val || ''))
              ? 'Official contact number must contain only digits. Please remove any letters.'
              : res.message
          : getMobileConflict('school', res.value);
        setFieldError('mobileNumber', msg);
        return !msg;
      }
      case 'address': {
        const msg = !String(val || '').trim()
          ? 'Complete school address is required. Please enter the street, city, state, and PIN code.'
          : '';
        setFieldError('address', msg);
        return !msg;
      }
      case 'websiteUrl': {
        const trimmed = String(val || '').trim();
        if (!trimmed) {
          setFieldError('websiteUrl', '');
          return true;
        }
        const ok = /^(https?:\/\/)?([\w.-]+)\.([a-z]{2,})(:\d{1,5})?(\/.*)?$/i.test(trimmed);
        setFieldError('websiteUrl', ok ? '' : 'Please enter a valid website URL (for example, https://www.school.edu) or leave it blank.');
        return ok;
      }
      default:
        return true;
    }
  };

  const handleSchoolChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setErrorMessage('');
    setAlertLinks([]);
    if (fieldErrors[name]) validateSingleStep1Field(name, value);
  };

  // Step 2 contact persons handlers
  const handleContactChange = (index, field, value) => {
    setFormData((prev) => {
      const updated = [...prev.contactPersons];
      updated[index] = {
        ...updated[index],
        [field]: value,
        ...(field === 'designation' && value !== 'Other' ? { specifyPosition: '' } : {})
      };
      return { ...prev, contactPersons: updated };
    });
    setErrorMessage('');
    setAlertLinks([]);
    const errKey = `cp_${index}_${field}`;
    if (fieldErrors[errKey]) {
      validateSingleContactField(index, field, value);
    }
    if (field === 'designation' && value !== 'Other') {
      setFieldError(`cp_${index}_specifyPosition`, '');
    }
  };

  const validateSingleContactField = (index, field, rawVal, contactObj = null) => {
    const cp = contactObj || formData.contactPersons[index];
    const val = rawVal !== undefined ? rawVal : cp[field];
    if (field === 'fullName') {
      const fmtMsg = formatPersonNameError(val, `Contact person #${index + 1} full name`);
      const msg = fmtMsg || getNameConflict(`cp_${index}`, val);
      setFieldError(`cp_${index}_fullName`, msg);
      return !msg;
    }
    if (field === 'mobileNumber') {
      const fmtMsg = formatMobileError(val, `Contact person #${index + 1} mobile number`);
      const msg = fmtMsg || getMobileConflict(`cp_${index}`, val);
      setFieldError(`cp_${index}_mobileNumber`, msg);
      return !msg;
    }
    if (field === 'designation' || field === 'specifyPosition') {
      const desig = field === 'designation' ? val : cp.designation;
      const spec = field === 'specifyPosition' ? val : cp.specifyPosition;
      const msg = formatDesignationError(desig, spec);
      if (desig === 'Other') {
        setFieldError(`cp_${index}_designation`, '');
        setFieldError(`cp_${index}_specifyPosition`, msg);
      } else {
        setFieldError(`cp_${index}_designation`, msg);
        setFieldError(`cp_${index}_specifyPosition`, '');
      }
      return !msg;
    }
    return true;
  };

  const addContactPerson = () => {
    if (formData.contactPersons.length < 3) {
      setFormData((prev) => ({
        ...prev,
        contactPersons: [...prev.contactPersons, EMPTY_CONTACT()]
      }));
      setErrorMessage('');
      setAlertLinks([]);
    }
  };

  const removeContactPerson = (index) => {
    if (formData.contactPersons.length > 2) {
      setFormData((prev) => ({
        ...prev,
        contactPersons: prev.contactPersons.filter((_, i) => i !== index)
      }));
      setErrorMessage('');
      setAlertLinks([]);
      setFieldErrors({});
    }
  };

  // Step 3 admin handlers
  const validateSingleAdminField = (name, val) => {
    if (name === 'adminFullName') {
      const fmtMsg = formatPersonNameError(val, 'Administrator full name');
      const msg = fmtMsg || getNameConflict('admin', val);
      setFieldError('adminFullName', msg);
      return !msg;
    }
    if (name === 'adminMobile') {
      const fmtMsg = formatMobileError(val, 'Administrator mobile number');
      const msg = fmtMsg || getMobileConflict('admin', val);
      setFieldError('adminMobile', msg);
      return !msg;
    }
    return true;
  };

  const handleAdminChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setErrorMessage('');
    setAlertLinks([]);
    if (fieldErrors[name]) validateSingleAdminField(name, value);
  };

  // Pure validity checks (used for step validation)
  const step1Issues = useMemo(() => {
    const errors = {};
    const sNameMsg = formatSchoolNameError(formData.schoolName);
    if (sNameMsg) errors.schoolName = sNameMsg;

    const currentYear = new Date().getFullYear();
    const estYear = parseInt(formData.establishedYear, 10);
    if (!formData.establishedYear || isNaN(estYear) || estYear < 1800 || estYear > currentYear) {
      errors.establishedYear = `Please enter a 4-digit established year between 1800 and ${currentYear}.`;
    }

    const emailCheck = validateEmailFormat(formData.email, 'Official school email');
    if (!emailCheck.valid) {
      errors.email = formatEmailFieldError(emailCheck, 'Official school email');
    } else {
      const emailDup = getEmailConflict('school', emailCheck.value, formData);
      if (emailDup) {
        errors.email = emailDup.message;
      } else if (
        !formData.schoolEmailVerificationToken ||
        normEmail(formData.schoolVerifiedEmail) !== normEmail(formData.email)
      ) {
        errors.email = 'This email is not verified yet. Click "Send Code" and enter the 6-digit code sent to your inbox.';
      }
    }

    const phoneCheck = validateSchoolContactNumber(formData.mobileNumber, 'Official contact number');
    if (!phoneCheck.valid) {
      errors.mobileNumber = !String(formData.mobileNumber || '').trim()
        ? 'Official contact number is required. Please enter a 10-digit mobile or 11-digit STD landline.'
        : /[A-Za-z]/.test(String(formData.mobileNumber || ''))
          ? 'Official contact number must contain only digits. Please remove any letters.'
          : phoneCheck.message;
    } else {
      const phoneDup = getMobileConflict('school', phoneCheck.value, formData);
      if (phoneDup) errors.mobileNumber = phoneDup;
    }

    if (!String(formData.address || '').trim()) {
      errors.address = 'Complete school address is required. Please enter the street, city, state, and PIN code.';
    }

    if (formData.websiteUrl && formData.websiteUrl.trim()) {
      const urlPattern = /^(https?:\/\/)?([\w.-]+)\.([a-z]{2,})(:\d{1,5})?(\/.*)?$/i;
      if (!urlPattern.test(formData.websiteUrl.trim())) {
        errors.websiteUrl = 'Please enter a valid website URL (for example, https://www.school.edu) or leave it blank.';
      }
    }
    return errors;
  }, [formData]);

  const step2Issues = useMemo(() => {
    const errors = {};
    const { contactPersons, email: schoolEmail, mobileNumber: schoolMobile, adminEmail, adminMobile, adminFullName } = formData;
    if (contactPersons.length < 2 || contactPersons.length > 3) {
      errors._form = 'Please provide between 2 and 3 contact persons before continuing.';
      return errors;
    }

    const nSchoolEmail = normEmail(schoolEmail);
    const nSchoolMobile = normPhone(schoolMobile);
    const nAdminEmail = normEmail(adminEmail);
    const nAdminMobile = normPhone(adminMobile);
    const nAdminName = normName(adminFullName);

    for (let i = 0; i < contactPersons.length; i++) {
      const cp = contactPersons[i];
      const cpName = normName(cp.fullName);
      const nameMsg = formatPersonNameError(cp.fullName, `Contact person #${i + 1} full name`);
      if (nameMsg) errors[`cp_${i}_fullName`] = nameMsg;
      else if (nAdminName && cpName === nAdminName) {
        errors[`cp_${i}_fullName`] = 'This full name is already used for the Administrator. Please enter a different name.';
      }

      const desigMsg = formatDesignationError(cp.designation, cp.specifyPosition);
      if (desigMsg) {
        if (cp.designation === 'Other') errors[`cp_${i}_specifyPosition`] = desigMsg;
        else errors[`cp_${i}_designation`] = desigMsg;
      }

      const emailRes = validateEmailFormat(cp.email, `Contact person #${i + 1} email`);
      if (!emailRes.valid) {
        errors[`cp_${i}_email`] = formatEmailFieldError(emailRes, `Contact person #${i + 1} email`);
      } else if (nSchoolEmail && emailRes.value === nSchoolEmail) {
        errors[`cp_${i}_email`] = 'This email is already used as the School email. Please enter a different email.';
      } else if (nAdminEmail && emailRes.value === nAdminEmail) {
        errors[`cp_${i}_email`] = 'This email is already used for the Administrator. Please enter a different email.';
      } else if (!cp.emailVerificationToken || normEmail(cp.verifiedEmail) !== normEmail(cp.email)) {
        errors[`cp_${i}_email`] = `This email is not verified yet. Click "Send Code" and enter the 6-digit code sent to Contact Person #${i + 1}.`;
      }

      const mobRes = validateMobileNumber(cp.mobileNumber, `Contact person #${i + 1} mobile number`);
      if (!mobRes.valid) {
        errors[`cp_${i}_mobileNumber`] = formatMobileError(cp.mobileNumber, `Contact person #${i + 1} mobile number`);
      } else if (nSchoolMobile && mobRes.value === nSchoolMobile) {
        errors[`cp_${i}_mobileNumber`] = 'This mobile number is already used as the Official School Contact Number. Please enter a different number.';
      } else if (nAdminMobile && mobRes.value === nAdminMobile) {
        errors[`cp_${i}_mobileNumber`] = 'This mobile number is already used for the Administrator. Please enter a different number.';
      }
    }

    for (let i = 0; i < contactPersons.length; i++) {
      for (let j = i + 1; j < contactPersons.length; j++) {
        const a = contactPersons[i];
        const b = contactPersons[j];
        if (normEmail(a.email) && normEmail(a.email) === normEmail(b.email)) {
          errors[`cp_${j}_email`] = `This email is already used for Contact Person ${i + 1}. Please enter a different email.`;
        }
        if (normPhone(a.mobileNumber) && normPhone(a.mobileNumber) === normPhone(b.mobileNumber)) {
          errors[`cp_${j}_mobileNumber`] = `This mobile number is already used for Contact Person ${i + 1}. Please enter a different number.`;
        }
        if (normName(a.fullName) && normName(a.fullName) === normName(b.fullName)) {
          errors[`cp_${j}_fullName`] = `This full name is already used for Contact Person ${i + 1}. Please enter a different name.`;
        }
      }
    }
    return errors;
  }, [formData]);

  const step3Issues = useMemo(() => {
    const errors = {};
    const { adminFullName, adminEmail, adminMobile, email: schoolEmail, mobileNumber: schoolMobile, contactPersons } = formData;

    const aNameMsg = formatPersonNameError(adminFullName, 'Administrator full name');
    if (aNameMsg) errors.adminFullName = aNameMsg;

    const aEmail = validateEmailFormat(adminEmail, 'Administrator email');
    if (!aEmail.valid) errors.adminEmail = formatEmailFieldError(aEmail, 'Administrator email');

    const aMobile = validateMobileNumber(adminMobile, 'Administrator mobile number');
    if (!aMobile.valid) errors.adminMobile = formatMobileError(adminMobile, 'Administrator mobile number');

    const nSchoolEmail = normEmail(schoolEmail);
    const nSchoolMobile = normPhone(schoolMobile);
    const nAdminEmail = normEmail(adminEmail);
    const nAdminMobile = aMobile.valid ? aMobile.value : '';
    const nAdminName = normName(adminFullName);

    if (nAdminEmail && nAdminEmail === nSchoolEmail) {
      errors.adminEmail = 'This email is already used as the School email. Please enter a different email.';
    }
    if (nAdminMobile && nAdminMobile === nSchoolMobile) {
      errors.adminMobile = 'This mobile number is already used as the Official School Contact Number. Please enter a different number.';
    }

    for (let i = 0; i < contactPersons.length; i++) {
      const cp = contactPersons[i];
      if (nAdminEmail && nAdminEmail === normEmail(cp.email) && !errors.adminEmail) {
        errors.adminEmail = `This email is already used for Contact Person ${i + 1}. Please enter a different email.`;
      }
      if (nAdminMobile && nAdminMobile === normPhone(cp.mobileNumber) && !errors.adminMobile) {
        errors.adminMobile = `This mobile number is already used for Contact Person ${i + 1}. Please enter a different number.`;
      }
      if (nAdminName && nAdminName === normName(cp.fullName) && !errors.adminFullName) {
        errors.adminFullName = `This full name is already used for Contact Person ${i + 1}. Please enter a different name.`;
      }
    }
    return errors;
  }, [formData]);

  // Clear cross-step fieldErrors immediately once fixed from any step
  useEffect(() => {
    setFieldErrors((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      const currentIssues = { ...step1Issues, ...step2Issues, ...step3Issues };
      let changed = false;
      const next = { ...prev };
      for (const key of keys) {
        if (!prev[key]) continue;
        const prevMsg = prev[key];
        const currMsg = currentIssues[key] || '';
        const isDupPrev = /already used/i.test(prevMsg);
        const isDupCurr = /already used/i.test(currMsg);
        // Clear duplicate errors immediately once the duplicate is resolved (even if e.g. still unverified)
        if (isDupPrev && !isDupCurr) {
          delete next[key];
          changed = true;
          continue;
        }
        // Clear other client validation errors once resolved
        const looksClientErr = /cannot share|cannot match|is required|not verified|valid|between|specify|checkbox/i.test(
          prevMsg
        );
        if (looksClientErr && !currMsg) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [step1Issues, step2Issues, step3Issues]);

  const isCurrentStepValid =
    (step === 1 && Object.keys(step1Issues).length === 0) ||
    (step === 2 && Object.keys(step2Issues).length === 0) ||
    (step === 3 && Object.keys(step3Issues).length === 0) ||
    (step === 4 &&
      Object.keys(step1Issues).length === 0 &&
      Object.keys(step2Issues).length === 0 &&
      Object.keys(step3Issues).length === 0 &&
      formData.termsAccepted);

  const handleNext = () => {
    setErrorMessage('');
    setAlertLinks([]);
    const activeIssues = step === 1 ? step1Issues : step === 2 ? step2Issues : step3Issues;
    if (Object.keys(activeIssues).length > 0) {
      const { _form, ...fieldOnlyErrors } = activeIssues;
      setFieldErrors((prev) => ({ ...prev, ...fieldOnlyErrors }));
      if (_form) {
        setErrorMessage(`Step 2 — Contact Persons: ${_form}`);
        scrollToAlert();
      } else {
        scrollToField(pickFirstFieldKey(fieldOnlyErrors, step));
      }
      return;
    }
    setStep((s) => Math.min(4, s + 1));
  };

  const handleBack = () => {
    setErrorMessage('');
    setAlertLinks([]);
    if (step > 1) setStep((s) => s - 1);
  };

  const showEarlierStepAlert = (errorsByField) => {
    const links = [];
    const seen = new Set();
    for (const [key, msg] of Object.entries(errorsByField)) {
      if (!msg) continue;
      const loc = describeFieldLocation(key);
      if (loc.stepNum >= 4) continue;
      const dedupeKey = `${loc.stepNum}:${key}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      links.push({
        stepNum: loc.stepNum,
        fieldKey: key === 'contactPersons' || key === '_form' ? '' : key,
        stepTitle: loc.stepTitle,
        fieldLabel: loc.fieldLabel,
        message: msg
      });
    }
    if (links.length === 0) return;
    const first = links[0];
    setErrorMessage(`Step ${first.stepNum} (${first.fieldLabel}): ${first.message}`);
    setAlertLinks(links);
    scrollToAlert();
  };

  const handleSubmitRegistration = async () => {
    if (loading) return;
    setErrorMessage('');
    setAlertLinks([]);

    const earlierIssues = { ...step1Issues, ...step2Issues, ...step3Issues };
    const { _form: step2FormErr, ...earlierFieldIssues } = earlierIssues;
    const termsErr = !formData.termsAccepted
      ? 'Please tick the Terms and Conditions checkbox above before completing registration.'
      : '';

    if (Object.keys(earlierFieldIssues).length > 0 || step2FormErr || termsErr) {
      const nextErrors = {
        ...earlierFieldIssues,
        ...(termsErr ? { termsAccepted: termsErr } : {})
      };
      setFieldErrors((prev) => ({ ...prev, ...nextErrors }));

      const earlierAlertMap = {
        ...earlierFieldIssues,
        ...(step2FormErr ? { contactPersons: step2FormErr } : {})
      };
      if (Object.keys(earlierAlertMap).length > 0) {
        showEarlierStepAlert(earlierAlertMap);
      } else if (termsErr) {
        scrollToField('termsAccepted');
      }
      return;
    }

    setFieldErrors({});
    setLoading(true);
    try {
      const payload = {
        schoolName: validateSchoolName(formData.schoolName).value,
        establishedYear: formData.establishedYear,
        email: normEmail(formData.email),
        mobileNumber: validateSchoolContactNumber(formData.mobileNumber).value,
        address: formData.address.trim(),
        websiteUrl: formData.websiteUrl.trim(),
        schoolEmailVerificationToken: formData.schoolEmailVerificationToken,
        verificationSessionKey: sessionKey,
        contactPersons: formData.contactPersons.map((cp) => ({
          fullName: validatePersonName(cp.fullName).value,
          email: normEmail(cp.email),
          mobileNumber: validateMobileNumber(cp.mobileNumber).value,
          designation: cp.designation,
          specifyPosition: cp.designation === 'Other' ? cp.specifyPosition.trim() : '',
          emailVerificationToken: cp.emailVerificationToken
        })),
        adminFullName: validatePersonName(formData.adminFullName).value,
        adminEmail: normEmail(formData.adminEmail),
        adminMobile: validateMobileNumber(formData.adminMobile).value,
        termsAccepted: formData.termsAccepted
      };

      const res = await api.post('/school/register', payload);
      if (res.success) {
        setSuccessData(res.data);
      }
    } catch (err) {
      if (err?.isBackendUnavailable || err?.isNetworkError || err?.isProxyOrGatewayError) {
        setErrorMessage("We couldn't connect. Check your internet connection and try again.");
        scrollToAlert();
        return;
      }

      if (err?.fieldErrors && Object.keys(err.fieldErrors).length > 0) {
        const { mapped, topAlert } = mapBackendFieldErrors(err.fieldErrors, formData.contactPersons);
        if (err.code === 'VERIFICATION_TOKEN_INVALID') {
          setFormData((prev) => ({
            ...prev,
            ...(mapped.email ? { schoolVerifiedEmail: '', schoolEmailVerificationToken: '' } : {}),
            contactPersons: prev.contactPersons.map((cp, idx) =>
              mapped[`cp_${idx}_email`] ? { ...cp, verifiedEmail: '', emailVerificationToken: '' } : cp
            )
          }));
        }

        const mappedKeys = Object.keys(mapped);
        if (mappedKeys.length > 0) {
          setFieldErrors((prev) => ({ ...prev, ...mapped }));
          const hasEarlier = mappedKeys.some((k) => getStepForFieldKey(k) < 4);
          if (hasEarlier) {
            showEarlierStepAlert({
              ...mapped,
              ...(topAlert ? { contactPersons: topAlert } : {})
            });
          } else {
            scrollToField(pickFirstFieldKey(mapped, 4));
          }
          return;
        }
        if (topAlert) {
          showEarlierStepAlert({ contactPersons: topAlert });
          return;
        }
      }

      const raw = String(err?.message || '').trim();
      const safeMessage =
        !raw || /request failed with status code/i.test(raw) || raw === 'Server Error'
          ? 'Something went wrong while registering your school. Please try again.'
          : raw;
      setErrorMessage(safeMessage);
      scrollToAlert();
    } finally {
      setLoading(false);
    }
  };

  const stepTitles = [
    { num: 1, title: 'School Details', icon: Building2 },
    { num: 2, title: 'Contact Persons', icon: Users },
    { num: 3, title: 'Administrator', icon: ShieldCheck },
    { num: 4, title: 'Review & Confirm', icon: ClipboardCheck }
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Header />

      <main className="flex-1 py-10 px-4 sm:px-6 lg:px-8">
        <div className="max-w-4xl mx-auto">
          {successData ? (
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 p-8 text-center max-w-2xl mx-auto animate-in zoom-in-95 duration-200">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-5 ring-8 ring-emerald-50">
                <Check className="w-8 h-8" />
              </div>

              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                School Registered Successfully
              </h2>

              <p className="text-slate-600 mt-3 text-base leading-relaxed">
                Your school has been registered on the DMMS platform and login credentials have been delivered by email.
              </p>

              <div className="my-6 p-4 bg-blue-50/70 border border-blue-200 rounded-xl text-left space-y-2">
                <p className="text-xs uppercase font-bold text-blue-700 tracking-wider">
                  Generated Registration Identifiers:
                </p>
                <div className="flex flex-col sm:flex-row justify-between sm:items-center text-sm pt-1">
                  <span className="text-slate-600 font-medium">School ID:</span>
                  <span className="font-mono font-bold text-blue-900 bg-white px-2.5 py-1 rounded border border-blue-100">
                    {successData.schoolId}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row justify-between sm:items-center text-sm">
                  <span className="text-slate-600 font-medium">Initial Administrator ID:</span>
                  <span className="font-mono font-bold text-emerald-900 bg-white px-2.5 py-1 rounded border border-emerald-100">
                    {successData.adminId}
                  </span>
                </div>
              </div>

              <p className="text-sm text-slate-600 leading-relaxed bg-slate-50 p-4 rounded-xl border border-slate-200/80">
                School login credentials were sent to <strong>{normEmail(formData.email)}</strong>, and Administrator credentials were sent to <strong>{normEmail(formData.adminEmail)}</strong>.
              </p>

              <div className="mt-8">
                <button
                  onClick={() => navigate('/school-login')}
                  className="w-full sm:w-auto px-8 py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow-lg shadow-blue-500/25 transition-all inline-flex items-center justify-center space-x-2 cursor-pointer"
                >
                  <span>Go to School Login</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
              <div className="bg-slate-900 px-6 py-8 text-white">
                <div className="text-center max-w-xl mx-auto mb-8">
                  <span className="text-xs uppercase tracking-wider text-blue-400 font-semibold">
                    Step-by-Step Onboarding
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-1">
                    School Registration
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-400 mt-1">
                    Complete all 4 steps and verify email addresses to register your school
                  </p>
                  <div className="mt-3 flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => refreshApp({ reloadPage: true })}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Refresh App</span>
                    </button>
                    <Link
                      to="/refresh-app"
                      className="text-[11px] font-semibold text-blue-400 hover:text-blue-300 underline"
                    >
                      Connection Status
                    </Link>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 sm:gap-4 max-w-3xl mx-auto">
                  {stepTitles.map((s) => {
                    const IconComponent = s.icon;
                    const isActive = step === s.num;
                    const isCompleted = step > s.num;
                    return (
                      <div key={s.num} className="text-center">
                        <div
                          className={`w-9 h-9 sm:w-10 sm:h-10 mx-auto rounded-full flex items-center justify-center text-xs sm:text-sm font-bold transition-all ${
                            isCompleted
                              ? 'bg-emerald-500 text-white'
                              : isActive
                                ? 'bg-blue-600 text-white ring-4 ring-blue-500/30'
                                : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {isCompleted ? <Check className="w-5 h-5" /> : <IconComponent className="w-4 h-4 sm:w-5 sm:h-5" />}
                        </div>
                        <p className={`mt-2 text-[10px] sm:text-xs font-medium truncate ${isActive ? 'text-white font-bold' : 'text-slate-400'}`}>
                          {s.title}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="p-6 sm:p-8">
                {/* STEP 1 */}
                {step === 1 && (
                  <div className="space-y-5 animate-in fade-in duration-200">
                    <div className="border-b border-slate-100 pb-3">
                      <h2 className="text-lg font-bold text-slate-800 flex items-center space-x-2">
                        <Building2 className="w-5 h-5 text-blue-600" />
                        <span>Step 1: School Details</span>
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Enter school details and verify the official school email with a 6-digit code.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="sm:col-span-2" data-field-error="schoolName">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          School Full Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          name="schoolName"
                          value={formData.schoolName}
                          onChange={handleSchoolChange}
                          onBlur={(e) => validateSingleStep1Field('schoolName', e.target.value)}
                          placeholder="e.g. Kishore Bharti Primary School or School No. 12"
                          className={`w-full px-3.5 py-2.5 text-sm rounded-lg border ${
                            fieldErrors.schoolName ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-300'
                          } focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden transition-all`}
                        />
                        <FieldError message={fieldErrors.schoolName} />
                      </div>

                      <div data-field-error="establishedYear">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Established Year <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            name="establishedYear"
                            value={formData.establishedYear}
                            onChange={handleSchoolChange}
                            onBlur={(e) => validateSingleStep1Field('establishedYear', e.target.value)}
                            placeholder="e.g. 1995"
                            className={`w-full pl-9 pr-3.5 py-2.5 text-sm rounded-lg border ${
                              fieldErrors.establishedYear ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-300'
                            } focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden transition-all`}
                          />
                          <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        </div>
                        <FieldError message={fieldErrors.establishedYear} />
                      </div>

                      <div data-field-error="mobileNumber">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Official Contact Number <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type="tel"
                            name="mobileNumber"
                            value={formData.mobileNumber}
                            onChange={handleSchoolChange}
                            onBlur={(e) => validateSingleStep1Field('mobileNumber', e.target.value)}
                            placeholder="10-digit mobile or 11-digit STD landline (0...)"
                            className={`w-full pl-9 pr-3.5 py-2.5 text-sm rounded-lg border ${
                              fieldErrors.mobileNumber ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-300'
                            } focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden transition-all`}
                          />
                          <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        </div>
                        <FieldError message={fieldErrors.mobileNumber} />
                      </div>

                      <div className="sm:col-span-2" data-field-error="email">
                        <EmailVerificationField
                          id="reg-school-email"
                          label="Official School Email"
                          value={formData.email}
                          onChange={(val) => {
                            setFormData((prev) => ({ ...prev, email: val }));
                            setErrorMessage('');
                            setFieldError('email', '');
                          }}
                          requireVerification
                          registrationErrorMode
                          sendEndpoint="/school/register/send-code"
                          verifyEndpoint="/school/register/verify-code"
                          purpose="SCHOOL_REG_SCHOOL"
                          sessionKey={sessionKey}
                          recipientName={formData.schoolName || 'School Management'}
                          verifiedEmail={formData.schoolVerifiedEmail}
                          verificationToken={formData.schoolEmailVerificationToken}
                          onVerified={({ email, verificationToken }) => {
                            setFormData((prev) => ({
                              ...prev,
                              email,
                              schoolVerifiedEmail: email,
                              schoolEmailVerificationToken: verificationToken
                            }));
                            setFieldError('email', '');
                          }}
                          onClearVerification={() => {
                            setFormData((prev) => ({
                              ...prev,
                              schoolVerifiedEmail: '',
                              schoolEmailVerificationToken: ''
                            }));
                          }}
                          externalError={fieldErrors.email}
                          externalErrorAction={
                            fieldErrors.email
                              ? buildEmailActionForConflict(
                                  getEmailConflict('school', formData.email, formData),
                                  1
                                )
                              : null
                          }
                          validateDuplicateEmail={(clean) => validateEmailDuplicateForSlot('school', clean, 1)}
                          checkUniquenessType="school"
                          placeholder="school@domain.com"
                        />
                      </div>

                      <div data-field-error="websiteUrl">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Website URL <span className="text-slate-400 font-normal">(Optional)</span>
                        </label>
                        <div className="relative">
                          <input
                            type="url"
                            name="websiteUrl"
                            value={formData.websiteUrl}
                            onChange={handleSchoolChange}
                            onBlur={(e) => validateSingleStep1Field('websiteUrl', e.target.value)}
                            placeholder="https://www.school.edu"
                            className={`w-full pl-9 pr-3.5 py-2.5 text-sm rounded-lg border ${
                              fieldErrors.websiteUrl ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-300'
                            } focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden transition-all`}
                          />
                          <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        </div>
                        <FieldError message={fieldErrors.websiteUrl} />
                      </div>

                      <div className="sm:col-span-2" data-field-error="address">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Complete Address <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <textarea
                            name="address"
                            rows={3}
                            value={formData.address}
                            onChange={handleSchoolChange}
                            onBlur={(e) => validateSingleStep1Field('address', e.target.value)}
                            placeholder="Street, City, District, State, PIN Code"
                            className={`w-full pl-9 pr-3.5 py-2 text-sm rounded-lg border ${
                              fieldErrors.address ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-300'
                            } focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden transition-all`}
                          />
                          <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        </div>
                        <FieldError message={fieldErrors.address} />
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 2 */}
                {step === 2 && (
                  <div className="space-y-5 animate-in fade-in duration-200">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 pb-3 gap-2">
                      <div>
                        <h2 className="text-lg font-bold text-slate-800 flex items-center space-x-2">
                          <Users className="w-5 h-5 text-blue-600" />
                          <span>Step 2: Contact Person Details</span>
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Provide 2 or 3 representatives and verify each email address with a 6-digit code.
                        </p>
                      </div>

                      {formData.contactPersons.length < 3 && (
                        <button
                          type="button"
                          onClick={addContactPerson}
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-semibold border border-blue-200 transition-colors self-start sm:self-auto cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Contact ({formData.contactPersons.length}/3)</span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-4">
                      {formData.contactPersons.map((contact, idx) => (
                        <div key={idx} className="p-4 bg-slate-50 border border-slate-200 rounded-xl relative">
                          <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-3">
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                              Contact Person #{idx + 1}
                            </span>
                            {formData.contactPersons.length > 2 && (
                              <button
                                type="button"
                                onClick={() => removeContactPerson(idx)}
                                className="text-rose-500 hover:text-rose-700 text-xs font-semibold flex items-center space-x-1 p-1 hover:bg-rose-50 rounded cursor-pointer"
                                title="Remove this contact"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Remove</span>
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div data-field-error={`cp_${idx}_fullName`}>
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Full Name <span className="text-rose-500">*</span>
                              </label>
                              <input
                                type="text"
                                value={contact.fullName}
                                onChange={(e) => handleContactChange(idx, 'fullName', e.target.value)}
                                onBlur={(e) => validateSingleContactField(idx, 'fullName', e.target.value)}
                                placeholder="Contact Full Name"
                                className={`w-full px-3 py-2 text-xs rounded-lg border bg-white ${
                                  fieldErrors[`cp_${idx}_fullName`] ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-300'
                                } focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-hidden`}
                              />
                              <FieldError message={fieldErrors[`cp_${idx}_fullName`]} />
                            </div>

                            <div data-field-error={`cp_${idx}_designation`}>
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Designation <span className="text-rose-500">*</span>
                              </label>
                              <select
                                value={contact.designation}
                                onChange={(e) => handleContactChange(idx, 'designation', e.target.value)}
                                onBlur={(e) => validateSingleContactField(idx, 'designation', e.target.value)}
                                className={`w-full px-3 py-2 text-xs rounded-lg border bg-white ${
                                  fieldErrors[`cp_${idx}_designation`] ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-300'
                                } focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-hidden cursor-pointer`}
                              >
                                <option value="">Select Designation...</option>
                                {ALLOWED_DESIGNATIONS.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                              <FieldError message={fieldErrors[`cp_${idx}_designation`]} />

                              {contact.designation === 'Other' && (
                                <div className="mt-2" data-field-error={`cp_${idx}_specifyPosition`}>
                                  <input
                                    type="text"
                                    value={contact.specifyPosition}
                                    onChange={(e) => handleContactChange(idx, 'specifyPosition', e.target.value)}
                                    onBlur={(e) => validateSingleContactField(idx, 'specifyPosition', e.target.value)}
                                    placeholder="Specify position *"
                                    className={`w-full px-3 py-2 text-xs rounded-lg border bg-white ${
                                      fieldErrors[`cp_${idx}_specifyPosition`] ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-300'
                                    } focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-hidden`}
                                  />
                                  <FieldError message={fieldErrors[`cp_${idx}_specifyPosition`]} />
                                </div>
                              )}
                            </div>

                            <div className="sm:col-span-2" data-field-error={`cp_${idx}_email`}>
                              <EmailVerificationField
                                id={`reg-cp-email-${idx}`}
                                label="Email Address"
                                value={contact.email}
                                onChange={(val) => {
                                  handleContactChange(idx, 'email', val);
                                  setFieldError(`cp_${idx}_email`, '');
                                }}
                                requireVerification
                                registrationErrorMode
                                sendEndpoint="/school/register/send-code"
                                verifyEndpoint="/school/register/verify-code"
                                purpose="SCHOOL_REG_CONTACT"
                                sessionKey={sessionKey}
                                recipientName={contact.fullName || `Contact Person ${idx + 1}`}
                                verifiedEmail={contact.verifiedEmail}
                                verificationToken={contact.emailVerificationToken}
                                onVerified={({ email, verificationToken }) => {
                                  setFormData((prev) => {
                                    const updated = [...prev.contactPersons];
                                    updated[idx] = {
                                      ...updated[idx],
                                      email,
                                      verifiedEmail: email,
                                      emailVerificationToken: verificationToken
                                    };
                                    return { ...prev, contactPersons: updated };
                                  });
                                  setFieldError(`cp_${idx}_email`, '');
                                }}
                                onClearVerification={() => {
                                  setFormData((prev) => {
                                    const updated = [...prev.contactPersons];
                                    updated[idx] = {
                                      ...updated[idx],
                                      verifiedEmail: '',
                                      emailVerificationToken: ''
                                    };
                                    return { ...prev, contactPersons: updated };
                                  });
                                }}
                                externalError={fieldErrors[`cp_${idx}_email`]}
                                externalErrorAction={
                                  fieldErrors[`cp_${idx}_email`]
                                    ? buildEmailActionForConflict(
                                        getEmailConflict(`cp_${idx}`, contact.email, formData),
                                        2
                                      )
                                    : null
                                }
                                validateDuplicateEmail={(clean) =>
                                  validateEmailDuplicateForSlot(`cp_${idx}`, clean, 2)
                                }
                                placeholder="person@domain.com"
                              />
                            </div>

                            <div data-field-error={`cp_${idx}_mobileNumber`}>
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Mobile Number <span className="text-rose-500">*</span>
                              </label>
                              <input
                                type="tel"
                                value={contact.mobileNumber}
                                onChange={(e) => handleContactChange(idx, 'mobileNumber', e.target.value)}
                                onBlur={(e) => validateSingleContactField(idx, 'mobileNumber', e.target.value)}
                                placeholder="10-digit mobile (6-9...)"
                                className={`w-full px-3 py-2 text-xs rounded-lg border bg-white ${
                                  fieldErrors[`cp_${idx}_mobileNumber`] ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-300'
                                } focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-hidden`}
                              />
                              <FieldError message={fieldErrors[`cp_${idx}_mobileNumber`]} />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* STEP 3 */}
                {step === 3 && (
                  <div className="space-y-5 animate-in fade-in duration-200">
                    <div className="border-b border-slate-100 pb-3">
                      <h2 className="text-lg font-bold text-slate-800 flex items-center space-x-2">
                        <ShieldCheck className="w-5 h-5 text-blue-600" />
                        <span>Step 3: Initial Administrator Details</span>
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        This person will be designated as the primary School Administrator with full portal control.
                      </p>
                    </div>

                    <div className="p-4 bg-blue-50/60 border border-blue-200 rounded-xl text-xs text-blue-800 leading-relaxed">
                      <strong>Notice:</strong> Initial Administrator login credentials will be generated and emailed to the address below. If email delivery fails, registration will not be saved.
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="sm:col-span-2" data-field-error="adminFullName">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Administrator Full Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          name="adminFullName"
                          value={formData.adminFullName}
                          onChange={handleAdminChange}
                          onBlur={(e) => validateSingleAdminField('adminFullName', e.target.value)}
                          placeholder="e.g. Kishan Solanki"
                          className={`w-full px-3.5 py-2.5 text-sm rounded-lg border ${
                            fieldErrors.adminFullName ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-300'
                          } focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden`}
                        />
                        <FieldError message={fieldErrors.adminFullName} />
                      </div>

                      <div className="sm:col-span-2" data-field-error="adminEmail">
                        <EmailVerificationField
                          id="reg-admin-email"
                          label="Administrator Email Address"
                          value={formData.adminEmail}
                          onChange={(val) => {
                            setFormData((prev) => ({ ...prev, adminEmail: val }));
                            setErrorMessage('');
                            setFieldError('adminEmail', '');
                          }}
                          requireVerification={false}
                          registrationErrorMode
                          externalError={fieldErrors.adminEmail}
                          externalErrorAction={
                            fieldErrors.adminEmail
                              ? buildEmailActionForConflict(
                                  getEmailConflict('admin', formData.adminEmail, formData),
                                  3
                                )
                              : null
                          }
                          validateDuplicateEmail={(clean) => validateEmailDuplicateForSlot('admin', clean, 3)}
                          checkUniquenessType="admin"
                          placeholder="admin.personal@gmail.com"
                        />
                      </div>

                      <div className="sm:col-span-2" data-field-error="adminMobile">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Administrator Mobile Number <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type="tel"
                            name="adminMobile"
                            value={formData.adminMobile}
                            onChange={handleAdminChange}
                            onBlur={(e) => validateSingleAdminField('adminMobile', e.target.value)}
                            placeholder="10-digit mobile (starting 6–9)"
                            className={`w-full pl-9 pr-3.5 py-2.5 text-sm rounded-lg border ${
                              fieldErrors.adminMobile ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-300'
                            } focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden`}
                          />
                          <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        </div>
                        <FieldError message={fieldErrors.adminMobile} />
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 4 */}
                {step === 4 && (
                  <div className="space-y-6 animate-in fade-in duration-200">
                    <div className="border-b border-slate-100 pb-3">
                      <h2 className="text-lg font-bold text-slate-800 flex items-center space-x-2">
                        <ClipboardCheck className="w-5 h-5 text-blue-600" />
                        <span>Step 4: Review and Confirmation</span>
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Please review all submitted information carefully before final submission.
                      </p>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                          1. School Information
                        </span>
                        <button
                          type="button"
                          onClick={() => setStep(1)}
                          className="text-xs text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 mt-3 text-xs">
                        <div>
                          <dt className="text-slate-500 font-medium">School Name:</dt>
                          <dd className="text-slate-900 font-bold mt-0.5">{formData.schoolName.trim()}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 font-medium">Established Year:</dt>
                          <dd className="text-slate-900 font-semibold mt-0.5">{formData.establishedYear}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 font-medium">Official Email (Verified):</dt>
                          <dd className="text-slate-900 font-semibold mt-0.5">{normEmail(formData.email)}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 font-medium">Contact Number:</dt>
                          <dd className="text-slate-900 font-semibold mt-0.5">{validateSchoolContactNumber(formData.mobileNumber).value}</dd>
                        </div>
                        <div className="sm:col-span-2">
                          <dt className="text-slate-500 font-medium">Address:</dt>
                          <dd className="text-slate-900 mt-0.5">{formData.address.trim()}</dd>
                        </div>
                      </dl>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                          2. Contact Persons ({formData.contactPersons.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setStep(2)}
                          className="text-xs text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                        {formData.contactPersons.map((cp, i) => (
                          <div key={i} className="p-3 bg-white rounded-lg border border-slate-200 text-xs space-y-1">
                            <p className="font-bold text-slate-900">{cp.fullName.trim()}</p>
                            <p className="text-blue-600 font-medium">
                              {cp.designation === 'Other' ? cp.specifyPosition.trim() : cp.designation}
                            </p>
                            <p className="text-slate-600">{normEmail(cp.email)} (Verified)</p>
                            <p className="text-slate-600">{validateMobileNumber(cp.mobileNumber).value}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                          3. Initial Administrator
                        </span>
                        <button
                          type="button"
                          onClick={() => setStep(3)}
                          className="text-xs text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 mt-3 text-xs">
                        <div>
                          <dt className="text-slate-500 font-medium">Full Name:</dt>
                          <dd className="text-slate-900 font-bold mt-0.5">{formData.adminFullName.trim()}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 font-medium">Email Address:</dt>
                          <dd className="text-slate-900 font-semibold mt-0.5">{normEmail(formData.adminEmail)}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 font-medium">Mobile Number:</dt>
                          <dd className="text-slate-900 font-semibold mt-0.5">{validateMobileNumber(formData.adminMobile).value}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 font-medium">Initial Role:</dt>
                          <dd className="text-emerald-700 font-bold mt-0.5">School Administrator</dd>
                        </div>
                      </dl>
                    </div>

                    <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-xl" data-field-error="termsAccepted">
                      <label className="flex items-start space-x-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formData.termsAccepted}
                          onChange={(e) => {
                            setFormData((prev) => ({ ...prev, termsAccepted: e.target.checked }));
                            setErrorMessage('');
                            setFieldError('termsAccepted', '');
                          }}
                          className="mt-0.5 w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                        />
                        <span className="text-xs text-slate-700 leading-relaxed">
                          I declare that the information provided above is true and authentic. I accept the{' '}
                          <span className="font-semibold text-slate-900">DMMS Terms and Conditions</span> and privacy policy on behalf of the registered institution.
                        </span>
                      </label>
                      <FieldError message={fieldErrors.termsAccepted} />
                    </div>
                  </div>
                )}

                {errorMessage && (
                  <div
                    ref={formAlertRef}
                    role="alert"
                    className="mt-6 p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-start space-x-3 text-rose-700 text-sm"
                  >
                    <AlertCircle className="w-5 h-5 text-rose-600 mt-0.5 shrink-0" />
                    <div className="space-y-1.5">
                      <p className="font-semibold">Please fix the following</p>
                      <p className="text-xs mt-0.5">{errorMessage}</p>
                      {alertLinks.length > 0 && (
                        <div className="pt-1 flex flex-wrap gap-2">
                          {alertLinks.map((lnk) => (
                            <button
                              key={`${lnk.stepNum}:${lnk.fieldKey || 'step'}`}
                              type="button"
                              onClick={() => goToStepAndField(lnk.stepNum, lnk.fieldKey)}
                              className="text-xs font-semibold text-blue-700 hover:text-blue-900 underline underline-offset-2 cursor-pointer"
                            >
                              Go to Step {lnk.stepNum}: {lnk.fieldLabel}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="mt-8 pt-5 border-t border-slate-100 flex items-center justify-between">
                  {step > 1 ? (
                    <button
                      type="button"
                      onClick={handleBack}
                      disabled={loading}
                      className="px-5 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center space-x-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </button>
                  ) : (
                    <div>
                      <Link to="/" className="text-xs text-slate-500 hover:text-slate-800">
                        Cancel and return to Home
                      </Link>
                    </div>
                  )}

                  {step < 4 ? (
                    <button
                      type="button"
                      onClick={handleNext}
                      className="px-6 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm hover:shadow transition-all flex items-center space-x-1.5 cursor-pointer"
                    >
                      <span>Continue</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSubmitRegistration}
                      disabled={loading}
                      className={`px-7 py-2.5 text-xs sm:text-sm font-semibold text-white rounded-lg shadow-md transition-all flex items-center space-x-2 ${
                        !loading
                          ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/25 cursor-pointer'
                          : 'bg-slate-400 cursor-not-allowed opacity-60'
                      }`}
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Registering School...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4" />
                          <span>Register School</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default SchoolRegisterPage;
