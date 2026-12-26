export const ALLOWED_DESIGNATIONS = [
  'Trustee',
  'Principal',
  'Vice Principal',
  'Administrator',
  'Coordinator',
  'Other'
];

export const EMAIL_TYPO_DOMAINS = {
  'gail.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gmali.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmaio.com': 'gmail.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'yahho.com': 'yahoo.com',
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'hotmal.com': 'hotmail.com',
  'hotmial.com': 'hotmail.com',
  'hotamil.com': 'hotmail.com',
  'rediffmal.com': 'rediffmail.com',
  'redifmail.com': 'rediffmail.com',
  'iclod.com': 'icloud.com'
};

const EMAIL_FORMAT_REGEX = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

export function trimValue(val) {
  return typeof val === 'string' ? val.trim() : String(val ?? '').trim();
}

export function validateSchoolName(value, label = 'School name') {
  const cleaned = trimValue(value);
  if (!cleaned) {
    return { valid: false, value: '', message: `${label} is required.` };
  }
  if (!/[A-Za-z]/.test(cleaned)) {
    return {
      valid: false,
      value: cleaned,
      message: `${label} must contain letters (numbers alone like "1215" are not allowed).`
    };
  }
  if (cleaned.length < 2) {
    return { valid: false, value: cleaned, message: `${label} must be at least 2 characters long.` };
  }
  return { valid: true, value: cleaned, message: '' };
}

export function validatePersonName(value, label = 'Name') {
  const cleaned = trimValue(value);
  if (!cleaned) {
    return { valid: false, value: '', message: `${label} is required.` };
  }
  if (!/[A-Za-z]/.test(cleaned)) {
    return { valid: false, value: cleaned, message: `${label} must contain letters.` };
  }
  if (/\d/.test(cleaned)) {
    return { valid: false, value: cleaned, message: `${label} cannot contain numbers.` };
  }
  if (cleaned.length < 2) {
    return { valid: false, value: cleaned, message: `${label} must be at least 2 characters long.` };
  }
  return { valid: true, value: cleaned, message: '' };
}

export function validateMobileNumber(value, label = 'Mobile number') {
  const raw = trimValue(value);
  if (!raw) {
    return { valid: false, value: '', message: `${label} is required.` };
  }
  if (/[A-Za-z]/.test(raw)) {
    return { valid: false, value: raw, message: `${label} must contain only digits.` };
  }
  let digits = raw.replace(/[\s\-()]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      valid: false,
      value: digits,
      message: 'Enter a valid 10-digit mobile number starting with 6–9 (leading +91 or 0 is allowed).'
    };
  }
  return { valid: true, value: digits, message: '' };
}

export function validateSchoolContactNumber(value, label = 'School contact number') {
  const raw = trimValue(value);
  if (!raw) {
    return { valid: false, value: '', message: `${label} is required.` };
  }
  if (/[A-Za-z]/.test(raw)) {
    return { valid: false, value: raw, message: `${label} must contain only digits.` };
  }
  const stripped = raw.replace(/[\s\-()]/g, '');
  if (/^0\d{10}$/.test(stripped)) {
    const withoutZero = stripped.slice(1);
    if (/^[6-9]\d{9}$/.test(withoutZero)) {
      return { valid: true, value: withoutZero, type: 'mobile', message: '' };
    }
    return { valid: true, value: stripped, type: 'landline', message: '' };
  }
  const mob = validateMobileNumber(raw, label);
  if (mob.valid) return { valid: true, value: mob.value, type: 'mobile', message: '' };
  return {
    valid: false,
    value: stripped,
    message: 'Enter a valid 10-digit mobile number (starting 6–9) or an 11-digit landline with STD code starting with 0.'
  };
}

export function validateEmailFormat(value, label = 'Email address') {
  const cleaned = trimValue(value).toLowerCase();
  if (!cleaned) {
    return { valid: false, value: '', suggestion: null, suggestedDomain: null, message: `${label} is required.` };
  }
  if (!EMAIL_FORMAT_REGEX.test(cleaned)) {
    return {
      valid: false,
      value: cleaned,
      suggestion: null,
      suggestedDomain: null,
      message: `Please enter a valid ${label.toLowerCase()}.`
    };
  }
  const [localPart, domain] = cleaned.split('@');
  if (!localPart || !domain || domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) {
    return {
      valid: false,
      value: cleaned,
      suggestion: null,
      suggestedDomain: null,
      message: `Please enter a valid ${label.toLowerCase()}.`
    };
  }
  const suggestedDomain = EMAIL_TYPO_DOMAINS[domain] || null;
  if (suggestedDomain) {
    return {
      valid: false,
      value: cleaned,
      suggestion: `${localPart}@${suggestedDomain}`,
      suggestedDomain,
      isTypo: true,
      message: `Did you mean ${suggestedDomain}?`
    };
  }
  return { valid: true, value: cleaned, domain, suggestion: null, suggestedDomain: null, message: '' };
}

export function validateDesignation(designation, specifyPosition = '') {
  const cleaned = trimValue(designation);
  const specified = trimValue(specifyPosition);
  if (!cleaned) {
    return { valid: false, value: '', message: 'Please select a designation.' };
  }
  if (!ALLOWED_DESIGNATIONS.includes(cleaned)) {
    return { valid: false, value: '', message: 'Please select a valid designation from the list.' };
  }
  if (cleaned === 'Other') {
    if (!specified || !/[A-Za-z]/.test(specified)) {
      return { valid: false, value: '', message: 'Please specify the position (must contain letters).' };
    }
    return { valid: true, value: specified, message: '' };
  }
  return { valid: true, value: cleaned, message: '' };
}

/**
 * Strip leading zeros from numeric text input while preserving "0", decimals like "0.5", and empty "".
 */
export function sanitizeNumberInput(rawValue, { allowDecimal = false } = {}) {
  let str = String(rawValue ?? '');
  if (allowDecimal) {
    str = str.replace(/[^0-9.]/g, '');
    const firstDot = str.indexOf('.');
    if (firstDot !== -1) {
      str = str.slice(0, firstDot + 1) + str.slice(firstDot + 1).replace(/\./g, '');
    }
    // Strip leading zeros before integer part, keeping single 0 before decimal
    if (/^0\d/.test(str)) {
      str = str.replace(/^0+(?=\d)/, '');
    }
    return str;
  }
  str = str.replace(/\D/g, '');
  if (/^0\d/.test(str)) {
    str = str.replace(/^0+/, '') || '0';
  }
  return str;
}

/**
 * Validate grading scale bands (0-100, min <= max, no gaps, no overlaps).
 */
export function validateGradingScaleBands(bands = []) {
  if (!Array.isArray(bands) || bands.length === 0) {
    return 'At least one grade band is required.';
  }

  const parsed = [];
  const seenGrades = new Set();

  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    const grade = trimValue(b.grade).toUpperCase();
    if (!grade) return `Grade label is required for row #${i + 1}.`;
    if (seenGrades.has(grade)) return `Duplicate grade label "${grade}". Each grade band must be unique.`;
    seenGrades.add(grade);

    const minStr = String(b.minPercentage ?? '').trim();
    const maxStr = String(b.maxPercentage ?? '').trim();
    if (minStr === '' || maxStr === '') {
      return `Min % and Max % are required for grade "${grade}".`;
    }
    const min = Number(minStr);
    const max = Number(maxStr);
    if (isNaN(min) || isNaN(max)) return `Min % and Max % must be valid numbers for grade "${grade}".`;
    if (min < 0 || min > 100 || max < 0 || max > 100) {
      return `Percentages for grade "${grade}" must be between 0 and 100.`;
    }
    if (min > max) {
      return `For grade "${grade}", Minimum (${min}%) cannot be greater than Maximum (${max}%).`;
    }
    parsed.push({
      grade,
      min,
      max,
      minInclusive: b.minInclusive !== false,
      maxInclusive: Boolean(b.maxInclusive)
    });
  }

  const sorted = [...parsed].sort((a, b) => a.min - b.min || a.max - b.max);
  if (sorted[0].min > 0) {
    return `Grade ranges leave a gap below ${sorted[0].min}%. Coverage must start at 0%.`;
  }
  const highestMax = sorted[sorted.length - 1].max;
  if (highestMax < 100) {
    return `Grade ranges leave a gap above ${highestMax}%. Coverage must end at 100%.`;
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const cur = sorted[i];
    const next = sorted[i + 1];
    if (cur.max > next.min) {
      return `Grade ranges overlap between "${cur.grade}" (${cur.min}–${cur.max}%) and "${next.grade}" (${next.min}–${next.max}%).`;
    }
    if (cur.max < next.min) {
      return `Grade ranges leave a gap between "${cur.grade}" (ends at ${cur.max}%) and "${next.grade}" (starts at ${next.min}%).`;
    }
    if (cur.max === next.min && cur.maxInclusive && next.minInclusive) {
      return `Boundary ${cur.max}% is included in both "${cur.grade}" and "${next.grade}". Uncheck Max Incl. or Min Incl. to avoid overlap.`;
    }
    if (cur.max === next.min && !cur.maxInclusive && !next.minInclusive) {
      return `Boundary ${cur.max}% is excluded from both "${cur.grade}" and "${next.grade}". Check Max Incl. or Min Incl. to avoid a gap.`;
    }
  }

  return '';
}

/**
 * Split stored designation string into dropdown value + specifyPosition for editing.
 */
export function splitDesignationForForm(storedDesignation = '') {
  const val = trimValue(storedDesignation);
  if (!val) return { designation: '', specifyPosition: '' };
  if (ALLOWED_DESIGNATIONS.includes(val) && val !== 'Other') {
    return { designation: val, specifyPosition: '' };
  }
  return { designation: 'Other', specifyPosition: val };
}

/**
 * Shared validator for Student + Guardians form (used in StudentAdmissionPage, StudentProfilePage, StudentListPage).
 */
export function validateStudentFormFields({
  firstName,
  middleName = '',
  lastName,
  dateOfBirth,
  phone = '',
  email = '',
  guardianDetails = []
}) {
  const errors = {};
  const fn = validatePersonName(firstName, 'First name');
  if (!fn.valid) errors.firstName = fn.message;

  if (trimValue(middleName)) {
    const mn = validatePersonName(middleName, 'Middle name');
    if (!mn.valid) errors.middleName = mn.message;
  }

  const ln = validatePersonName(lastName, 'Last name');
  if (!ln.valid) errors.lastName = ln.message;

  if (!dateOfBirth) {
    errors.dateOfBirth = 'Date of birth is required.';
  } else {
    const dob = new Date(dateOfBirth);
    if (isNaN(dob.getTime()) || dob >= new Date()) {
      errors.dateOfBirth = 'Please enter a valid past date of birth.';
    }
  }

  if (trimValue(phone)) {
    const ph = validateMobileNumber(phone, 'Student phone');
    if (!ph.valid) errors.phone = ph.message;
  }

  if (trimValue(email)) {
    const em = validateEmailFormat(email, 'Student email');
    if (!em.valid) errors.email = em.message;
  }

  if (!Array.isArray(guardianDetails) || guardianDetails.length === 0) {
    errors.guardians = 'At least one guardian is required.';
  } else {
    guardianDetails.forEach((g, i) => {
      const gn = validatePersonName(g.fullName, `Guardian #${i + 1} full name`);
      if (!gn.valid) errors[`guardian_${i}_fullName`] = gn.message;

      const gm = validateMobileNumber(g.mobileNumber, `Guardian #${i + 1} mobile number`);
      if (!gm.valid) errors[`guardian_${i}_mobileNumber`] = gm.message;

      if (trimValue(g.email)) {
        const ge = validateEmailFormat(g.email, `Guardian #${i + 1} email`);
        if (!ge.valid) errors[`guardian_${i}_email`] = ge.message;
      }
    });
  }

  return errors;
}

/**
 * Normalize validated student edit fields for API submission.
 */
export function buildNormalizedStudentPayload(form) {
  return {
    firstName: validatePersonName(form.firstName).value,
    middleName: trimValue(form.middleName) ? validatePersonName(form.middleName).value : '',
    lastName: validatePersonName(form.lastName).value,
    dateOfBirth: form.dateOfBirth,
    gender: form.gender,
    profilePhotoUrl: form.profilePhotoUrl,
    contact: {
      phone: trimValue(form.phone) ? validateMobileNumber(form.phone).value : '',
      email: trimValue(form.email).toLowerCase()
    },
    guardianDetails: (form.guardianDetails || []).map((g) => ({
      ...g,
      fullName: validatePersonName(g.fullName).value,
      mobileNumber: validateMobileNumber(g.mobileNumber).value,
      email: trimValue(g.email).toLowerCase()
    }))
  };
}


