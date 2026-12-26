const dns = require('dns').promises;

const ALLOWED_DESIGNATIONS = [
  'Trustee',
  'Principal',
  'Vice Principal',
  'Administrator',
  'Coordinator',
  'Other'
];

const EMAIL_TYPO_DOMAINS = {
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

function trimString(value) {
  return typeof value === 'string' ? value.trim() : String(value ?? '').trim();
}

/**
 * School name: trimmed, non-empty, must contain at least one letter (digits allowed, e.g., "School No. 12").
 * Rejects pure numbers like "1215".
 */
function validateSchoolName(value, label = 'School name') {
  const cleaned = trimString(value);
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
    return {
      valid: false,
      value: cleaned,
      message: `${label} must be at least 2 characters long.`
    };
  }
  return { valid: true, value: cleaned };
}

/**
 * Person name: trimmed, non-empty, must contain letters (and no standalone digits).
 * Rejects "1215" or numeric-only strings.
 */
function validatePersonName(value, label = 'Name') {
  const cleaned = trimString(value);
  if (!cleaned) {
    return { valid: false, value: '', message: `${label} is required.` };
  }
  if (!/[A-Za-z]/.test(cleaned)) {
    return {
      valid: false,
      value: cleaned,
      message: `${label} must contain letters.`
    };
  }
  if (/\d/.test(cleaned)) {
    return {
      valid: false,
      value: cleaned,
      message: `${label} cannot contain numbers.`
    };
  }
  if (cleaned.length < 2) {
    return {
      valid: false,
      value: cleaned,
      message: `${label} must be at least 2 characters long.`
    };
  }
  return { valid: true, value: cleaned };
}

/**
 * Mobile number: 10 digits starting 6-9.
 * Accepts optional leading +91 or 0 (and ignores spaces/hyphens/parentheses), stores the 10 digits.
 */
function validateMobileNumber(value, label = 'Mobile number') {
  const raw = trimString(value);
  if (!raw) {
    return { valid: false, value: '', message: `${label} is required.` };
  }
  if (/[A-Za-z]/.test(raw)) {
    return {
      valid: false,
      value: raw,
      message: `${label} must contain only digits.`
    };
  }

  let digits = raw.replace(/[\s\-()]/g, '');
  if (digits.startsWith('+91')) {
    digits = digits.slice(3);
  } else if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      valid: false,
      value: digits,
      message: `Enter a valid 10-digit mobile number starting with 6–9 (leading +91 or 0 is allowed).`
    };
  }

  return { valid: true, value: digits };
}

/**
 * School contact number: either a valid mobile (10 digits starting 6-9, accepting leading +91 or 0, stored as 10 digits)
 * OR a landline with STD code (11 digits starting with 0).
 */
function validateSchoolContactNumber(value, label = 'School contact number') {
  const raw = trimString(value);
  if (!raw) {
    return { valid: false, value: '', message: `${label} is required.` };
  }
  if (/[A-Za-z]/.test(raw)) {
    return {
      valid: false,
      value: raw,
      message: `${label} must contain only digits.`
    };
  }

  let stripped = raw.replace(/[\s\-()]/g, '');

  // Landline with STD code: exactly 11 digits starting with 0
  if (/^0\d{10}$/.test(stripped)) {
    // Wait: if someone types 0 followed by a valid 10-digit mobile (6-9), treat as mobile and store 10 digits
    const withoutZero = stripped.slice(1);
    if (/^[6-9]\d{9}$/.test(withoutZero)) {
      return { valid: true, value: withoutZero, type: 'mobile' };
    }
    return { valid: true, value: stripped, type: 'landline' };
  }

  // Try mobile validation (handles +91, 91xxxxxxxxxx, or 10 digits starting 6-9)
  const mobileCheck = validateMobileNumber(raw, label);
  if (mobileCheck.valid) {
    return { valid: true, value: mobileCheck.value, type: 'mobile' };
  }

  return {
    valid: false,
    value: stripped,
    message: 'Enter a valid 10-digit mobile number (starting 6–9) or an 11-digit landline with STD code starting with 0.'
  };
}

/**
 * Email format check + lowercase normalization + typo suggestion (e.g., gail.com -> gmail.com).
 */
function validateEmailFormat(value, label = 'Email address') {
  const cleaned = trimString(value).toLowerCase();
  if (!cleaned) {
    return { valid: false, value: '', suggestion: null, message: `${label} is required.` };
  }
  if (!EMAIL_FORMAT_REGEX.test(cleaned)) {
    return {
      valid: false,
      value: cleaned,
      suggestion: null,
      message: `Please enter a valid ${label.toLowerCase()}.`
    };
  }

  const parts = cleaned.split('@');
  const localPart = parts[0];
  const domain = parts[1];

  if (!localPart || !domain || domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) {
    return {
      valid: false,
      value: cleaned,
      suggestion: null,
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

  return { valid: true, value: cleaned, domain, suggestion: null };
}

/**
 * Verify email domain has mail servers (MX records) via DNS.
 */
async function checkEmailDomainMx(email, { timeoutMs = 5000 } = {}) {
  const fmt = validateEmailFormat(email);
  if (!fmt.valid) {
    return fmt;
  }

  const domain = fmt.domain;
  try {
    const records = await Promise.race([
      dns.resolveMx(domain),
      new Promise((_, reject) =>
        setTimeout(() => {
          const err = new Error('DNS lookup timed out');
          err.code = 'ETIMEOUT';
          reject(err);
        }, timeoutMs)
      )
    ]);

    if (!Array.isArray(records) || records.length === 0) {
      return {
        valid: false,
        value: fmt.value,
        code: 'NO_MX_RECORDS',
        message: `The email domain "${domain}" does not appear to receive emails. Check the spelling and try again.`
      };
    }

    // Reject null MX (RFC 7505: exchange === '')
    const validRecords = records.filter((r) => r && typeof r.exchange === 'string' && r.exchange.trim() && r.exchange.trim() !== '.');
    if (validRecords.length === 0) {
      return {
        valid: false,
        value: fmt.value,
        code: 'NO_MX_RECORDS',
        message: `The email domain "${domain}" cannot receive emails. Check the spelling and try again.`
      };
    }

    return { valid: true, value: fmt.value, domain, mxCount: validRecords.length };
  } catch (err) {
    const code = String(err?.code || '').toUpperCase();
    if (['ENOTFOUND', 'ENODATA', 'ESERVFAIL', 'EREFUSED', 'EBADNAME', 'ENOTIMP'].includes(code)) {
      return {
        valid: false,
        value: fmt.value,
        code: 'DOMAIN_UNREACHABLE',
        message: `The email domain "${domain}" cannot receive emails (no mail server found). Check the spelling and try again.`
      };
    }

    // On transient local DNS timeout/network error, reject safely only if clearly offline;
    // wait: spec says "Must reject invalid format or domain with no mail server"
    return {
      valid: false,
      value: fmt.value,
      code: 'MX_CHECK_FAILED',
      message: `We couldn't verify the email domain "${domain}" right now. Check the spelling and try again.`
    };
  }
}

/**
 * Contact person designation dropdown validation.
 * Allowed: Trustee, Principal, Vice Principal, Administrator, Coordinator, Other (requires specifyPosition).
 */
function validateDesignation(designation, specifyPosition = '') {
  const cleaned = trimString(designation);
  const specified = trimString(specifyPosition);

  if (!cleaned) {
    return { valid: false, value: '', message: 'Designation is required.' };
  }
  if (!ALLOWED_DESIGNATIONS.includes(cleaned)) {
    return {
      valid: false,
      value: cleaned,
      message: `Please select a valid designation (${ALLOWED_DESIGNATIONS.join(', ')}).`
    };
  }
  if (cleaned === 'Other') {
    if (!specified || !/[A-Za-z]/.test(specified)) {
      return {
        valid: false,
        value: '',
        message: 'Please specify the position (must contain letters) when selecting Other.'
      };
    }
    return { valid: true, value: specified, selectedOption: 'Other', specifyPosition: specified };
  }
  return { valid: true, value: cleaned, selectedOption: cleaned, specifyPosition: '' };
}

/**
 * Escape regex special chars to prevent ReDoS/injection when querying MongoDB with user text
 */
function escapeRegex(value) {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Helper to create an HTTP error with statusCode and optional fieldErrors
 */
function createValidationError(message, fieldErrors = null, statusCode = 400, extra = {}) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (fieldErrors) err.fieldErrors = fieldErrors;
  Object.assign(err, extra);
  return err;
}

module.exports = {
  ALLOWED_DESIGNATIONS,
  EMAIL_TYPO_DOMAINS,
  trimString,
  validateSchoolName,
  validatePersonName,
  validateMobileNumber,
  validateSchoolContactNumber,
  validateEmailFormat,
  checkEmailDomainMx,
  validateDesignation,
  escapeRegex,
  createValidationError
};
