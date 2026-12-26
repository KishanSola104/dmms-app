import React, { useState, useEffect, useRef, useMemo } from 'react';
import DashboardLayout from '../../components/DashboardLayout';
import EmailVerificationField from '../../components/EmailVerificationField';
import FieldError from '../../components/FieldError';
import ConfirmationCodeModal from '../../components/admin/ConfirmationCodeModal';
import {
  ALLOWED_DESIGNATIONS,
  validateSchoolName,
  validatePersonName,
  validateMobileNumber,
  validateSchoolContactNumber,
  validateEmailFormat,
  validateDesignation,
  splitDesignationForForm
} from '../../utils/validation';
import { useSchoolAuth } from '../../context/SchoolAuthContext';
import api from '../../services/api';
import {
  Building,
  Mail,
  Phone,
  MapPin,
  Globe,
  Calendar,
  Lock,
  Upload,
  Trash2,
  Plus,
  Save,
  AlertCircle,
  CheckCircle2,
  Users,
  Shield,
  Loader2,
  ExternalLink,
  Info
} from 'lucide-react';

const SchoolProfilePage = () => {
  const { currentSchool, updateSchoolData } = useSchoolAuth();
  const fileInputRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  const [formData, setFormData] = useState({
    schoolId: '',
    schoolCode: '',
    email: '',
    schoolName: '',
    establishedYear: '',
    mobileNumber: '',
    address: '',
    websiteUrl: '',
    schoolLogoUrl: '',
    status: 'ACTIVE',
    contactPersons: []
  });

  // Result & Grading Configuration State
  const [resultConfig, setResultConfig] = useState(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [policyErrors, setPolicyErrors] = useState({});
  const [profileErrors, setProfileErrors] = useState({});
  const [gradeDeleteModal, setGradeDeleteModal] = useState({
    isOpen: false,
    category: 'SCHOLASTIC',
    targetRecordId: '',
    targetLabel: '',
    gradeId: '',
    gradeCode: ''
  });

  // Sanitize keyboard-typed numeric inputs (allow empty while typing, zero leading zeros like 03 / 040 / 0100)
  const sanitizeNumericText = (raw, { allowDecimal = false } = {}) => {
    const str = String(raw ?? '').trim();
    if (str === '') return '';
    if (!allowDecimal) {
      const digits = str.replace(/\D/g, '');
      if (digits === '') return '';
      return digits.replace(/^0+(?=\d)/, '');
    }
    let cleaned = str.replace(/[^0-9.]/g, '');
    const dotIdx = cleaned.indexOf('.');
    if (dotIdx !== -1) {
      const intPartRaw = cleaned.slice(0, dotIdx);
      const fracPart = cleaned.slice(dotIdx + 1).replace(/\./g, '');
      const intPart = intPartRaw === '' ? '0' : intPartRaw.replace(/^0+(?=\d)/, '');
      cleaned = `${intPart}.${fracPart}`;
    } else if (cleaned !== '') {
      cleaned = cleaned.replace(/^0+(?=\d)/, '');
    }
    return cleaned;
  };

  const validateResultPolicy = (cfg) => {
    const errs = {};
    if (!cfg) return errs;

    const divRaw = cfg.academicFinalRule?.termSumDivisor;
    const divNum = Number(divRaw);
    if (divRaw === '' || divRaw === null || divRaw === undefined || isNaN(divNum) || divNum < 1) {
      errs.termSumDivisor = 'Term Sum Divisor must be at least 1.';
    }

    const cntRaw = cfg.academicFinalRule?.expectedExamCount;
    const cntNum = Number(cntRaw);
    if (
      cntRaw === '' ||
      cntRaw === null ||
      cntRaw === undefined ||
      isNaN(cntNum) ||
      !Number.isInteger(cntNum) ||
      cntNum < 3
    ) {
      errs.expectedExamCount = 'Expected Terms Count must be a whole number of at least 3.';
    }

    const passRaw = cfg.passingRules?.passingPercentage;
    const passNum = Number(passRaw);
    if (passRaw === '' || passRaw === null || passRaw === undefined || isNaN(passNum) || passNum < 0 || passNum > 100) {
      errs.passingPercentage = 'Passing Percentage must be between 0 and 100.';
    }

    const bands = cfg.gradingScale || [];
    if (bands.length === 0) {
      errs.gradingScaleSummary = 'At least one scholastic grade band is required.';
    } else {
      const seenGrades = new Set();
      const parsedBands = [];

      bands.forEach((b, idx) => {
        const g = String(b.grade || '').trim().toUpperCase();
        if (!g) {
          errs[`band_${idx}_grade`] = 'Required';
        } else if (seenGrades.has(g)) {
          errs[`band_${idx}_grade`] = 'Duplicate grade';
        } else {
          seenGrades.add(g);
        }

        const minR = b.minPercentage;
        const maxR = b.maxPercentage;
        const minN = Number(minR);
        const maxN = Number(maxR);
        const minInvalid = minR === '' || minR === null || minR === undefined || isNaN(minN) || minN < 0 || minN > 100;
        const maxInvalid = maxR === '' || maxR === null || maxR === undefined || isNaN(maxN) || maxN < 0 || maxN > 100;

        if (minInvalid) errs[`band_${idx}_min`] = '0–100';
        if (maxInvalid) errs[`band_${idx}_max`] = '0–100';

        if (!minInvalid && !maxInvalid) {
          const minIncl = b.minInclusive !== false;
          const maxIncl = !!b.maxInclusive;
          if (minN > maxN || (minN === maxN && !(minIncl && maxIncl))) {
            errs[`band_${idx}_min`] = 'Min > Max';
            errs[`band_${idx}_max`] = 'Max < Min';
            if (!errs.gradingScaleSummary) {
              errs.gradingScaleSummary = `Grade '${g || `#${idx + 1}`}': Minimum (${minN}%) cannot be above Maximum (${maxN}%).`;
            }
          } else if (g) {
            parsedBands.push({ grade: g, minPercentage: minN, maxPercentage: maxN, minInclusive: minIncl, maxInclusive: maxIncl });
          }
        }
      });

      if (!errs.gradingScaleSummary && parsedBands.length === bands.length) {
        const sorted = [...parsedBands].sort(
          (a, b) => a.minPercentage - b.minPercentage || a.maxPercentage - b.maxPercentage
        );
        if (sorted[0].minPercentage !== 0 || !sorted[0].minInclusive) {
          errs.gradingScaleSummary = `Grade scale must start at 0% (inclusive) without gaps. Lowest band '${sorted[0].grade}' starts at ${sorted[0].minPercentage}%.`;
        } else {
          const highest = sorted[sorted.length - 1];
          if (highest.maxPercentage !== 100 || !highest.maxInclusive) {
            errs.gradingScaleSummary = `Grade scale must reach 100% (Max Incl. checked) without gaps. Highest band '${highest.grade}' ends at ${highest.maxPercentage}%.`;
          } else {
            for (let i = 0; i < sorted.length - 1; i++) {
              const prev = sorted[i];
              const curr = sorted[i + 1];
              if (prev.maxPercentage > curr.minPercentage) {
                errs.gradingScaleSummary = `Overlap between '${prev.grade}' (${prev.minPercentage}-${prev.maxPercentage}%) and '${curr.grade}' (${curr.minPercentage}-${curr.maxPercentage}%).`;
                break;
              }
              if (prev.maxPercentage < curr.minPercentage) {
                errs.gradingScaleSummary = `Gap between '${prev.grade}' (ends at ${prev.maxPercentage}%) and '${curr.grade}' (starts at ${curr.minPercentage}%).`;
                break;
              }
              if (prev.maxInclusive && curr.minInclusive) {
                errs.gradingScaleSummary = `Boundary ${curr.minPercentage}% is included in both '${prev.grade}' and '${curr.grade}'. Uncheck Max Incl. on '${prev.grade}' or Min Incl. on '${curr.grade}'.`;
                break;
              }
              if (!prev.maxInclusive && !curr.minInclusive) {
                errs.gradingScaleSummary = `Boundary ${curr.minPercentage}% is excluded from both '${prev.grade}' and '${curr.grade}'. Enable Max Incl. on '${prev.grade}' or Min Incl. on '${curr.grade}'.`;
                break;
              }
            }
          }
        }
      }
    }

    const coOpts = cfg.coCurricularConfig?.gradeOptions || [];
    const seenCo = new Set();
    coOpts.forEach((opt, idx) => {
      const g = String(opt.grade || '').trim().toUpperCase();
      if (!g) errs[`co_${idx}_grade`] = 'Required';
      else if (seenCo.has(g)) errs[`co_${idx}_grade`] = 'Duplicate';
      else seenCo.add(g);

      const pRaw = opt.points;
      const pNum = Number(pRaw);
      if (pRaw === '' || pRaw === null || pRaw === undefined || isNaN(pNum) || pNum < 0) {
        errs[`co_${idx}_points`] = '>= 0';
      }
    });

    return errs;
  };

  const tagSavedGradeKeys = (cfg) => {
    if (!cfg) return cfg;
    return {
      ...cfg,
      academicFinalRule: {
        ...cfg.academicFinalRule,
        termSumDivisor: cfg.academicFinalRule?.termSumDivisor !== undefined ? String(cfg.academicFinalRule.termSumDivisor) : '2',
        expectedExamCount: cfg.academicFinalRule?.expectedExamCount !== undefined ? String(cfg.academicFinalRule.expectedExamCount) : '3'
      },
      passingRules: {
        ...cfg.passingRules,
        passingPercentage: cfg.passingRules?.passingPercentage !== undefined ? String(cfg.passingRules.passingPercentage) : '40'
      },
      gradingScale: (cfg.gradingScale || []).map((b) => ({
        ...b,
        minPercentage: b.minPercentage !== undefined && b.minPercentage !== null ? String(b.minPercentage) : '',
        maxPercentage: b.maxPercentage !== undefined && b.maxPercentage !== null ? String(b.maxPercentage) : '',
        _savedKey: b._id ? String(b._id) : String(b.grade || '').trim().toUpperCase()
      })),
      coCurricularConfig: cfg.coCurricularConfig
        ? {
            ...cfg.coCurricularConfig,
            gradeOptions: (cfg.coCurricularConfig.gradeOptions || []).map((g) => ({
              ...g,
              points: g.points !== undefined && g.points !== null ? String(g.points) : '',
              _savedKey: g._id ? String(g._id) : String(g.grade || '').trim().toUpperCase()
            }))
          }
        : cfg.coCurricularConfig
    };
  };

  const handleRequestDeleteGrade = (category, item, idx) => {
    const list =
      category === 'SCHOLASTIC'
        ? resultConfig?.gradingScale || []
        : resultConfig?.coCurricularConfig?.gradeOptions || [];

    if (list.length <= 1) {
      setFeedback({ type: 'error', message: 'At least one grade entry must remain in the scale.' });
      return;
    }

    const savedKey = item?._savedKey || (item?._id ? String(item._id) : '');

    // Unsaved draft row has no persisted key yet -> remove from UI immediately
    if (!savedKey) {
      if (category === 'SCHOLASTIC') {
        setResultConfig((prev) => ({
          ...prev,
          gradingScale: (prev.gradingScale || []).filter((_, i) => i !== idx)
        }));
      } else {
        setResultConfig((prev) => ({
          ...prev,
          coCurricularConfig: {
            ...prev.coCurricularConfig,
            gradeOptions: (prev.coCurricularConfig?.gradeOptions || []).filter((_, i) => i !== idx)
          }
        }));
      }
      return;
    }

    setGradeDeleteModal({
      isOpen: true,
      category,
      targetRecordId: `${category}:${savedKey}`,
      targetLabel: `${category === 'SCHOLASTIC' ? 'Scholastic' : 'Co-Curricular'} Grade '${item.grade || savedKey}'`,
      gradeId: item._id || '',
      gradeCode: item._id ? (item.grade || '') : savedKey
    });
  };

  // Fetch School Profile
  const fetchProfile = async () => {
    setLoading(true);
    setFeedback({ type: '', message: '' });
    try {
      const [res, cfgRes] = await Promise.all([
        api.get('/admin/school-profile'),
        api.get('/admin/result-config')
      ]);
      if (cfgRes.success && cfgRes.config) {
        setResultConfig(tagSavedGradeKeys(cfgRes.config));
      }
      if (res.success && res.school) {
        const s = res.school;
        setFormData({
          schoolId: s.schoolId || '',
          schoolCode: s.schoolCode || '',
          email: s.email || '',
          schoolName: s.schoolName || '',
          establishedYear: s.establishedYear ? String(s.establishedYear) : '',
          mobileNumber: s.mobileNumber || '',
          address: s.address || '',
          websiteUrl: s.websiteUrl || '',
          schoolLogoUrl: s.schoolLogoUrl || '',
          status: s.status || 'ACTIVE',
          contactPersons: (s.contactPersons && s.contactPersons.length > 0)
            ? s.contactPersons.map((cp) => {
                const split = splitDesignationForForm(cp.designation || '');
                return {
                  ...cp,
                  designation: split.designation,
                  specifyPosition: split.specifyPosition
                };
              })
            : [
                { fullName: '', email: '', mobileNumber: '', designation: '', specifyPosition: '' },
                { fullName: '', email: '', mobileNumber: '', designation: '', specifyPosition: '' }
              ]
        });
      }
    } catch (err) {
      console.error('[SchoolProfile] Fetch error:', err);
      setFeedback({ type: 'error', message: err.message || 'Failed to load school profile.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
  }, []);

  // Field change handler
  const handleInputChange = (field, value) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
  };

  // Contact Person handlers
  const handleContactPersonChange = (index, field, value) => {
    setFormData(prev => {
      const updated = [...prev.contactPersons];
      updated[index] = {
        ...updated[index],
        [field]: value,
        ...(field === 'designation' && value !== 'Other' ? { specifyPosition: '' } : {})
      };
      return {
        ...prev,
        contactPersons: updated
      };
    });
    if (field === 'designation' && value !== 'Other') {
      setProfileErrors((prev) => ({ ...prev, [`cp_${index}_specifyPosition`]: '' }));
    }
  };

  const handleAddContactPerson = () => {
    if (formData.contactPersons.length >= 3) return;
    setFormData(prev => ({
      ...prev,
      contactPersons: [
        ...prev.contactPersons,
        { fullName: '', email: '', mobileNumber: '', designation: '', specifyPosition: '' }
      ]
    }));
  };

  const handleRemoveContactPerson = (index) => {
    if (formData.contactPersons.length <= 2) {
      setFeedback({ type: 'error', message: 'A school must maintain at least 2 contact persons.' });
      return;
    }
    setFormData(prev => ({
      ...prev,
      contactPersons: prev.contactPersons.filter((_, i) => i !== index)
    }));
  };

  // Logo file selection & upload
  const handleLogoFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate size (2MB)
    if (file.size > 2 * 1024 * 1024) {
      setFeedback({
        type: 'error',
        message: 'Logo file size exceeds 2MB limit. Please choose a smaller image.'
      });
      return;
    }

    // Validate format
    const validTypes = ['image/jpeg', 'image/png', 'image/jpg'];
    if (!validTypes.includes(file.type)) {
      setFeedback({
        type: 'error',
        message: 'Invalid image format. Only JPG, JPEG, and PNG files are supported.'
      });
      return;
    }

    setUploadingLogo(true);
    setFeedback({ type: '', message: '' });

    try {
      const uploadData = new FormData();
      uploadData.append('logo', file);

      const res = await api.post('/admin/school-profile/logo', uploadData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      if (res.success && res.schoolLogoUrl) {
        setFormData(prev => ({
          ...prev,
          schoolLogoUrl: res.schoolLogoUrl
        }));
        if (updateSchoolData) {
          updateSchoolData({ schoolLogoUrl: res.schoolLogoUrl });
        }
        setFeedback({
          type: 'success',
          message: 'School logo uploaded and updated successfully!'
        });
      }
    } catch (err) {
      console.error('[SchoolProfile] Logo upload error:', err);
      setFeedback({
        type: 'error',
        message: err.message || 'Failed to upload logo image.'
      });
    } finally {
      setUploadingLogo(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveLogo = () => {
    setFormData(prev => ({
      ...prev,
      schoolLogoUrl: ''
    }));
  };

  const profileIssues = useMemo(() => {
    const errs = {};
    const nameRes = validateSchoolName(formData.schoolName, 'School name');
    if (!nameRes.valid) errs.schoolName = nameRes.message;

    const estYear = parseInt(formData.establishedYear, 10);
    const currentYear = new Date().getFullYear();
    if (isNaN(estYear) || estYear < 1800 || estYear > currentYear) {
      errs.establishedYear = `Established year must be between 1800 and ${currentYear}.`;
    }

    const mobRes = validateSchoolContactNumber(formData.mobileNumber, 'School contact number');
    if (!mobRes.valid) errs.mobileNumber = mobRes.message;

    if (!formData.address.trim()) {
      errs.address = 'School address is required.';
    }

    if (formData.contactPersons.length < 2 || formData.contactPersons.length > 3) {
      errs.contactPersons = 'School must have between 2 and 3 contact persons.';
    } else {
      formData.contactPersons.forEach((cp, i) => {
        const cn = validatePersonName(cp.fullName, `Contact Person #${i + 1} full name`);
        if (!cn.valid) errs[`cp_${i}_fullName`] = cn.message;
        const ce = validateEmailFormat(cp.email, `Contact Person #${i + 1} email`);
        if (!ce.valid) errs[`cp_${i}_email`] = ce.message;
        const cm = validateMobileNumber(cp.mobileNumber, `Contact Person #${i + 1} mobile number`);
        if (!cm.valid) errs[`cp_${i}_mobileNumber`] = cm.message;
        const cd = validateDesignation(cp.designation, cp.specifyPosition);
        if (!cd.valid) {
          if (cp.designation === 'Other') errs[`cp_${i}_specifyPosition`] = cd.message;
          else errs[`cp_${i}_designation`] = cd.message;
        }
      });
    }
    return errs;
  }, [formData]);

  const isProfileFormValid = Object.keys(profileIssues).length === 0;

  // Form Submit
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setFeedback({ type: '', message: '' });

    if (!isProfileFormValid) {
      setProfileErrors(profileIssues);
      setFeedback({ type: 'error', message: Object.values(profileIssues)[0] });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        schoolName: validateSchoolName(formData.schoolName).value,
        establishedYear: parseInt(formData.establishedYear, 10),
        mobileNumber: validateSchoolContactNumber(formData.mobileNumber).value,
        address: formData.address.trim(),
        websiteUrl: formData.websiteUrl.trim(),
        schoolLogoUrl: formData.schoolLogoUrl,
        contactPersons: formData.contactPersons.map((cp) => ({
          _id: cp._id,
          fullName: validatePersonName(cp.fullName).value,
          email: validateEmailFormat(cp.email).value,
          mobileNumber: validateMobileNumber(cp.mobileNumber).value,
          designation: cp.designation,
          specifyPosition: cp.designation === 'Other' ? (cp.specifyPosition || '').trim() : ''
        }))
      };

      const res = await api.put('/admin/school-profile', payload);
      if (res.success && res.school) {
        if (updateSchoolData) {
          updateSchoolData(res.school);
        }
        setFeedback({
          type: 'success',
          message: 'School profile updated successfully.'
        });
      }
    } catch (err) {
      console.error('[SchoolProfile] Update error:', err);
      setFeedback({
        type: 'error',
        message: err.message || 'Failed to update school profile.'
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto space-y-6 pb-12">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <div className="flex items-center space-x-2">
              <Building className="w-6 h-6 text-blue-600" />
              <h1 className="text-2xl font-bold text-slate-900">School Profile Management</h1>
            </div>
            <p className="text-sm text-slate-500 mt-1">
              View and manage institution details, branding, contact persons, and administrative information.
            </p>
          </div>

          <div className="flex items-center space-x-2">
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
              <Shield className="w-3.5 h-3.5 mr-1" />
              Status: {formData.status}
            </span>
          </div>
        </div>

        {/* Feedback Alert */}
        {feedback.message && (
          <div
            className={`p-4 rounded-xl flex items-start space-x-3 text-sm ${
              feedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-rose-50 text-rose-800 border border-rose-200'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            )}
            <div className="flex-1 font-medium">{feedback.message}</div>
          </div>
        )}

        {loading ? (
          <div className="min-h-[300px] flex items-center justify-center bg-white rounded-xl border border-slate-200">
            <div className="flex flex-col items-center space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
              <p className="text-sm text-slate-500">Loading school profile details...</p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* SECTION 1: Brand & Logo Card */}
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs">
              <h2 className="text-base font-semibold text-slate-900 mb-1 flex items-center">
                <Building className="w-4 h-4 mr-2 text-blue-600" />
                School Logo &amp; Identity
              </h2>
              <p className="text-xs text-slate-500 mb-5">
                The school logo is displayed on report cards, generated marksheets, and dashboard navigation.
              </p>

              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
                {/* Logo Preview Box */}
                <div className="relative group w-32 h-32 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                  {formData.schoolLogoUrl ? (
                    <img
                      src={formData.schoolLogoUrl}
                      alt="School Logo"
                      className="w-full h-full object-contain p-2"
                      onError={(e) => {
                        e.target.onerror = null;
                        e.target.src = '/logo.png';
                      }}
                    />
                  ) : (
                    <div className="text-center p-3">
                      <Building className="w-10 h-10 mx-auto text-slate-400 mb-1" />
                      <span className="text-[10px] text-slate-400 font-medium">No Logo Uploaded</span>
                    </div>
                  )}

                  {uploadingLogo && (
                    <div className="absolute inset-0 bg-white/80 backdrop-blur-xs flex items-center justify-center">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                    </div>
                  )}
                </div>

                {/* Upload Controls */}
                <div className="flex-1 space-y-3 text-center sm:text-left">
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3">
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleLogoFileChange}
                      accept="image/png, image/jpeg, image/jpg"
                      className="hidden"
                    />

                    <button
                      type="button"
                      disabled={uploadingLogo}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 mr-2" />
                      <span>{formData.schoolLogoUrl ? 'Replace Logo' : 'Upload School Logo'}</span>
                    </button>

                    {formData.schoolLogoUrl && (
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        className="inline-flex items-center px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-medium rounded-lg border border-rose-200 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                        <span>Remove Logo</span>
                      </button>
                    )}
                  </div>

                  <p className="text-xs text-slate-500 leading-relaxed">
                    Supported formats: <strong className="text-slate-700">PNG, JPG, JPEG</strong>.
                    Maximum file size: <strong className="text-slate-700">2MB</strong>.
                    Recommended size: square aspect ratio (e.g., 200x200px) with transparent background.
                  </p>
                </div>
              </div>
            </div>

            {/* SECTION 2: General Information */}
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-6">
              <h2 className="text-base font-semibold text-slate-900 border-b border-slate-100 pb-3 flex items-center">
                <Building className="w-4 h-4 mr-2 text-blue-600" />
                General Institution Details
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* School ID (Read-Only) */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center justify-between">
                    <span>School ID (System Identifier)</span>
                    <span className="inline-flex items-center text-[10px] text-amber-700 font-medium">
                      <Lock className="w-3 h-3 mr-1 text-amber-600" /> Read-Only
                    </span>
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      disabled
                      value={formData.schoolId}
                      className="w-full pl-3 pr-10 py-2.5 bg-slate-100 border border-slate-300 text-slate-700 text-sm font-mono font-bold rounded-lg cursor-not-allowed select-all"
                    />
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">Unique immutable school identifier assigned upon registration.</p>
                </div>

                {/* School Email (Read-Only) */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center justify-between">
                    <span>Official School Email</span>
                    <span className="inline-flex items-center text-[10px] text-amber-700 font-medium">
                      <Lock className="w-3 h-3 mr-1 text-amber-600" /> Protected
                    </span>
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      disabled
                      value={formData.email}
                      className="w-full pl-9 pr-10 py-2.5 bg-slate-100 border border-slate-300 text-slate-700 text-sm rounded-lg cursor-not-allowed select-all"
                    />
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Official email address. Changes require secure OTP verification workflow.
                  </p>
                </div>

                {/* School Name */}
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    School / Institution Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.schoolName}
                    onChange={(e) => {
                      const v = e.target.value;
                      handleInputChange('schoolName', v);
                      if (profileErrors.schoolName) {
                        const r = validateSchoolName(v, 'School name');
                        setProfileErrors((p) => ({ ...p, schoolName: r.valid ? '' : r.message }));
                      }
                    }}
                    onBlur={(e) => {
                      const r = validateSchoolName(e.target.value, 'School name');
                      setProfileErrors((p) => ({ ...p, schoolName: r.valid ? '' : r.message }));
                    }}
                    placeholder="Enter complete legal school name"
                    className={`w-full px-3 py-2.5 border rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
                      profileErrors.schoolName ? 'border-rose-400' : 'border-slate-300'
                    }`}
                  />
                  <FieldError message={profileErrors.schoolName} />
                </div>

                {/* Established Year */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Established Year <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      required
                      min="1800"
                      max={new Date().getFullYear()}
                      value={formData.establishedYear}
                      onChange={(e) => handleInputChange('establishedYear', e.target.value)}
                      onBlur={(e) => {
                        const yr = parseInt(e.target.value, 10);
                        const cy = new Date().getFullYear();
                        setProfileErrors((p) => ({
                          ...p,
                          establishedYear: isNaN(yr) || yr < 1800 || yr > cy ? `Established year must be between 1800 and ${cy}.` : ''
                        }));
                      }}
                      placeholder="e.g. 1995"
                      className={`w-full pl-9 pr-3 py-2.5 border rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
                        profileErrors.establishedYear ? 'border-rose-400' : 'border-slate-300'
                      }`}
                    />
                    <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                  <FieldError message={profileErrors.establishedYear} />
                </div>

                {/* School Mobile Number */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    School Contact Number <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="tel"
                      required
                      value={formData.mobileNumber}
                      onChange={(e) => {
                        const v = e.target.value;
                        handleInputChange('mobileNumber', v);
                        if (profileErrors.mobileNumber) {
                          const r = validateSchoolContactNumber(v, 'School contact number');
                          setProfileErrors((p) => ({ ...p, mobileNumber: r.valid ? '' : r.message }));
                        }
                      }}
                      onBlur={(e) => {
                        const r = validateSchoolContactNumber(e.target.value, 'School contact number');
                        setProfileErrors((p) => ({ ...p, mobileNumber: r.valid ? '' : r.message }));
                      }}
                      placeholder="10-digit mobile or 11-digit STD landline (0...)"
                      className={`w-full pl-9 pr-3 py-2.5 border rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
                        profileErrors.mobileNumber ? 'border-rose-400' : 'border-slate-300'
                      }`}
                    />
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                  <FieldError message={profileErrors.mobileNumber} />
                </div>

                {/* Website URL */}
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center justify-between">
                    <span>Website URL</span>
                    {formData.websiteUrl && (
                      <a
                        href={formData.websiteUrl.startsWith('http') ? formData.websiteUrl : `https://${formData.websiteUrl}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center text-[11px] text-blue-600 hover:underline"
                      >
                        Visit Website <ExternalLink className="w-3 h-3 ml-1" />
                      </a>
                    )}
                  </label>
                  <div className="relative">
                    <input
                      type="url"
                      value={formData.websiteUrl}
                      onChange={(e) => handleInputChange('websiteUrl', e.target.value)}
                      placeholder="https://www.yourschool.edu"
                      className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                    <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                </div>

                {/* Physical Address */}
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Physical Campus Address <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <textarea
                      required
                      rows={3}
                      value={formData.address}
                      onChange={(e) => handleInputChange('address', e.target.value)}
                      placeholder="Enter complete postal address with PIN code"
                      className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                    <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                </div>
              </div>
            </div>

            {/* SECTION 3: Contact Persons Card */}
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 flex items-center">
                    <Users className="w-4 h-4 mr-2 text-blue-600" />
                    Authorized Contact Persons
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Maintain between 2 and 3 official school representatives for critical system alerts.
                  </p>
                </div>

                {formData.contactPersons.length < 3 && (
                  <button
                    type="button"
                    onClick={handleAddContactPerson}
                    className="inline-flex items-center px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-lg border border-blue-200 transition-colors self-start"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    <span>Add Contact Person</span>
                  </button>
                )}
              </div>

              <div className="space-y-4">
                {formData.contactPersons.map((person, idx) => (
                  <div
                    key={person._id || idx}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 relative space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center">
                        <span className="w-5 h-5 rounded-full bg-blue-600 text-white inline-flex items-center justify-center text-[10px] mr-2">
                          {idx + 1}
                        </span>
                        Contact Person {idx + 1}
                      </span>

                      {formData.contactPersons.length > 2 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveContactPerson(idx)}
                          className="inline-flex items-center px-2 py-1 text-xs font-medium text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-md transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Full Name */}
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Full Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={person.fullName}
                          onChange={(e) => {
                            const v = e.target.value;
                            handleContactPersonChange(idx, 'fullName', v);
                            if (profileErrors[`cp_${idx}_fullName`]) {
                              const r = validatePersonName(v, `Contact Person #${idx + 1} full name`);
                              setProfileErrors((p) => ({ ...p, [`cp_${idx}_fullName`]: r.valid ? '' : r.message }));
                            }
                          }}
                          onBlur={(e) => {
                            const r = validatePersonName(e.target.value, `Contact Person #${idx + 1} full name`);
                            setProfileErrors((p) => ({ ...p, [`cp_${idx}_fullName`]: r.valid ? '' : r.message }));
                          }}
                          placeholder="e.g. Dr. Rajesh Sharma"
                          className={`w-full px-3 py-2 border rounded-lg text-xs bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
                            profileErrors[`cp_${idx}_fullName`] ? 'border-rose-400' : 'border-slate-300'
                          }`}
                        />
                        <FieldError message={profileErrors[`cp_${idx}_fullName`]} />
                      </div>

                      {/* Designation Dropdown */}
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Designation <span className="text-rose-500">*</span>
                        </label>
                        <select
                          required
                          value={person.designation}
                          onChange={(e) => handleContactPersonChange(idx, 'designation', e.target.value)}
                          onBlur={(e) => {
                            const r = validateDesignation(e.target.value, person.specifyPosition);
                            setProfileErrors((p) => ({ ...p, [`cp_${idx}_designation`]: e.target.value === 'Other' || r.valid ? '' : r.message }));
                          }}
                          className={`w-full px-3 py-2 border rounded-lg text-xs bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 cursor-pointer ${
                            profileErrors[`cp_${idx}_designation`] ? 'border-rose-400' : 'border-slate-300'
                          }`}
                        >
                          <option value="">Select Designation...</option>
                          {ALLOWED_DESIGNATIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                        <FieldError message={profileErrors[`cp_${idx}_designation`]} />

                        {person.designation === 'Other' && (
                          <div className="mt-2">
                            <input
                              type="text"
                              required
                              value={person.specifyPosition || ''}
                              onChange={(e) => handleContactPersonChange(idx, 'specifyPosition', e.target.value)}
                              onBlur={(e) => {
                                const r = validateDesignation('Other', e.target.value);
                                setProfileErrors((p) => ({ ...p, [`cp_${idx}_specifyPosition`]: r.valid ? '' : r.message }));
                              }}
                              placeholder="Specify position *"
                              className={`w-full px-3 py-2 border rounded-lg text-xs bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
                                profileErrors[`cp_${idx}_specifyPosition`] ? 'border-rose-400' : 'border-slate-300'
                              }`}
                            />
                            <FieldError message={profileErrors[`cp_${idx}_specifyPosition`]} />
                          </div>
                        )}
                      </div>

                      {/* Email */}
                      <div>
                        <EmailVerificationField
                          id={`school-profile-cp-email-${idx}`}
                          label="Email Address"
                          value={person.email}
                          onChange={(val) => {
                            handleContactPersonChange(idx, 'email', val);
                            setProfileErrors((p) => ({ ...p, [`cp_${idx}_email`]: '' }));
                          }}
                          requireVerification={false}
                          externalError={profileErrors[`cp_${idx}_email`]}
                          placeholder="person@domain.com"
                        />
                      </div>

                      {/* Mobile */}
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Mobile Number <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="tel"
                          required
                          value={person.mobileNumber}
                          onChange={(e) => {
                            const v = e.target.value;
                            handleContactPersonChange(idx, 'mobileNumber', v);
                            if (profileErrors[`cp_${idx}_mobileNumber`]) {
                              const r = validateMobileNumber(v, `Contact Person #${idx + 1} mobile number`);
                              setProfileErrors((p) => ({ ...p, [`cp_${idx}_mobileNumber`]: r.valid ? '' : r.message }));
                            }
                          }}
                          onBlur={(e) => {
                            const r = validateMobileNumber(e.target.value, `Contact Person #${idx + 1} mobile number`);
                            setProfileErrors((p) => ({ ...p, [`cp_${idx}_mobileNumber`]: r.valid ? '' : r.message }));
                          }}
                          placeholder="10-digit mobile (6-9...)"
                          className={`w-full px-3 py-2 border rounded-lg text-xs bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
                            profileErrors[`cp_${idx}_mobileNumber`] ? 'border-rose-400' : 'border-slate-300'
                          }`}
                        />
                        <FieldError message={profileErrors[`cp_${idx}_mobileNumber`]} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Form Action Controls */}
            <div className="flex items-center justify-end space-x-3 pt-2">
              <button
                type="submit"
                disabled={saving || uploadingLogo || !isProfileFormValid}
                className="inline-flex items-center px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg shadow-sm transition-colors focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    <span>Saving Changes...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4 mr-2" />
                    <span>Save School Profile</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* School Result & Grading Configuration Section */}
        {!loading && resultConfig && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-5 mt-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4 gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Result Calculation &amp; Grading Policy
                </h2>
                <p className="text-xs text-slate-500">
                  Configure academic final marks formula, passing criteria, co-curricular final workflow, and e-signature rendering (Config v{resultConfig.version}).
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 self-start">
                Version {resultConfig.version}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Final Academic Formula</label>
                <select
                  value={resultConfig.academicFinalRule?.formulaType || 'SUM_DIVIDED_PLUS_ADDITIONAL'}
                  onChange={(e) =>
                    setResultConfig((prev) => ({
                      ...prev,
                      academicFinalRule: { ...prev.academicFinalRule, formulaType: e.target.value }
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="SUM_DIVIDED_PLUS_ADDITIONAL">Sum of Terms / Divisor + Project</option>
                  <option value="DIRECT_AVERAGE_PLUS_ADDITIONAL">Average of Terms + Project</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Term Sum Divisor</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={resultConfig.academicFinalRule?.termSumDivisor ?? ''}
                  onChange={(e) => {
                    const cleaned = sanitizeNumericText(e.target.value, { allowDecimal: true });
                    setResultConfig((prev) => {
                      const updated = {
                        ...prev,
                        academicFinalRule: { ...prev.academicFinalRule, termSumDivisor: cleaned }
                      };
                      if (policyErrors.termSumDivisor) {
                        setPolicyErrors(validateResultPolicy(updated));
                      }
                      return updated;
                    });
                  }}
                  onBlur={() => setPolicyErrors(validateResultPolicy(resultConfig))}
                  placeholder="e.g. 2"
                  className={`w-full px-3 py-2 border rounded-lg bg-white ${
                    policyErrors.termSumDivisor ? 'border-rose-400' : 'border-slate-300'
                  }`}
                />
                <FieldError message={policyErrors.termSumDivisor} />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Expected Terms Count</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={resultConfig.academicFinalRule?.expectedExamCount ?? ''}
                  onChange={(e) => {
                    const cleaned = sanitizeNumericText(e.target.value, { allowDecimal: false });
                    setResultConfig((prev) => {
                      const updated = {
                        ...prev,
                        academicFinalRule: { ...prev.academicFinalRule, expectedExamCount: cleaned }
                      };
                      if (policyErrors.expectedExamCount) {
                        setPolicyErrors(validateResultPolicy(updated));
                      }
                      return updated;
                    });
                  }}
                  onBlur={() => setPolicyErrors(validateResultPolicy(resultConfig))}
                  placeholder="Min 3 (e.g. 3)"
                  className={`w-full px-3 py-2 border rounded-lg bg-white ${
                    policyErrors.expectedExamCount ? 'border-rose-400' : 'border-slate-300'
                  }`}
                />
                <FieldError message={policyErrors.expectedExamCount} />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Passing Percentage (%)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={resultConfig.passingRules?.passingPercentage ?? ''}
                  onChange={(e) => {
                    const cleaned = sanitizeNumericText(e.target.value, { allowDecimal: true });
                    setResultConfig((prev) => {
                      const updated = {
                        ...prev,
                        passingRules: { ...prev.passingRules, passingPercentage: cleaned }
                      };
                      if (policyErrors.passingPercentage) {
                        setPolicyErrors(validateResultPolicy(updated));
                      }
                      return updated;
                    });
                  }}
                  onBlur={() => setPolicyErrors(validateResultPolicy(resultConfig))}
                  placeholder="0 - 100 (e.g. 40)"
                  className={`w-full px-3 py-2 border rounded-lg bg-white ${
                    policyErrors.passingPercentage ? 'border-rose-400' : 'border-slate-300'
                  }`}
                />
                <FieldError message={policyErrors.passingPercentage} />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Co-Curricular Final Workflow</label>
                <select
                  value={resultConfig.coCurricularConfig?.finalWorkflow || 'AUTO_AVERAGE'}
                  onChange={(e) =>
                    setResultConfig((prev) => ({
                      ...prev,
                      coCurricularConfig: { ...prev.coCurricularConfig, finalWorkflow: e.target.value }
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="AUTO_AVERAGE">Option A: System-Calculated Term Average</option>
                  <option value="SEPARATE_SUBMISSION">Option B: Separate Final Grade Submission</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Rounding Mode</label>
                <select
                  value={resultConfig.academicFinalRule?.roundingMode || 'ROUND_HALF_UP'}
                  onChange={(e) =>
                    setResultConfig((prev) => ({
                      ...prev,
                      academicFinalRule: { ...prev.academicFinalRule, roundingMode: e.target.value }
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="ROUND_HALF_UP">Round Nearest Integer</option>
                  <option value="FLOOR">Floor</option>
                  <option value="CEIL">Ceiling</option>
                  <option value="EXACT_TWO_DECIMALS">Exact (2 Decimals)</option>
                </select>
              </div>

              <div className="flex items-center space-x-2 pt-5">
                <input
                  id="includeAdditional"
                  type="checkbox"
                  checked={resultConfig.academicFinalRule?.includeAdditionalComponents !== false}
                  onChange={(e) =>
                    setResultConfig((prev) => ({
                      ...prev,
                      academicFinalRule: { ...prev.academicFinalRule, includeAdditionalComponents: e.target.checked }
                    }))
                  }
                  className="rounded border-slate-300 text-blue-600"
                />
                <label htmlFor="includeAdditional" className="font-semibold text-slate-700">
                  Include Project / Additional Marks
                </label>
              </div>

              <div className="flex items-center space-x-2 pt-5">
                <input
                  id="useESign"
                  type="checkbox"
                  checked={resultConfig.useESignaturesOnMarksheet !== false}
                  onChange={(e) =>
                    setResultConfig((prev) => ({
                      ...prev,
                      useESignaturesOnMarksheet: e.target.checked
                    }))
                  }
                  className="rounded border-slate-300 text-blue-600"
                />
                <label htmlFor="useESign" className="font-semibold text-slate-700">
                  Show E-Signatures on Marksheet
                </label>
              </div>
            </div>

            {/* Academic Grading Scale Table */}
            <div className="border-t border-slate-100 pt-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Academic Grading Scale
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Define percentage bands for overall &amp; subject grades. Changes apply on next save and increment Policy Version.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setResultConfig((prev) => ({
                      ...prev,
                      gradingScale: [
                        ...(prev.gradingScale || []),
                        {
                          grade: '',
                          minPercentage: '',
                          maxPercentage: '',
                          minInclusive: true,
                          maxInclusive: false,
                          isPassing: true,
                          description: ''
                        }
                      ]
                    }))
                  }
                  className="inline-flex items-center px-2.5 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg"
                >
                  <Plus className="w-3 h-3 mr-1" />
                  Add Grade Band
                </button>
              </div>

              {policyErrors.gradingScaleSummary && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{policyErrors.gradingScaleSummary}</span>
                </div>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                      <th className="py-2 px-2.5">Grade</th>
                      <th className="py-2 px-2.5">Min %</th>
                      <th className="py-2 px-2.5">Max %</th>
                      <th className="py-2 px-2.5 text-center">Min Incl.</th>
                      <th className="py-2 px-2.5 text-center">Max Incl.</th>
                      <th className="py-2 px-2.5 text-center">Passing</th>
                      <th className="py-2 px-2.5">Description</th>
                      <th className="py-2 px-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(resultConfig.gradingScale || []).map((band, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 px-2 align-top">
                          <input
                            type="text"
                            value={band.grade || ''}
                            onChange={(e) => {
                              const next = [...(resultConfig.gradingScale || [])];
                              next[idx] = { ...next[idx], grade: e.target.value.toUpperCase() };
                              setResultConfig((prev) => ({ ...prev, gradingScale: next }));
                            }}
                            onBlur={() => setPolicyErrors(validateResultPolicy(resultConfig))}
                            className={`w-16 px-2 py-1 border rounded font-bold uppercase ${
                              policyErrors[`band_${idx}_grade`] ? 'border-rose-400' : 'border-slate-300'
                            }`}
                          />
                          <FieldError message={policyErrors[`band_${idx}_grade`]} />
                        </td>
                        <td className="py-1.5 px-2 align-top">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={band.minPercentage ?? ''}
                            onChange={(e) => {
                              const cleaned = sanitizeNumericText(e.target.value, { allowDecimal: true });
                              const next = [...(resultConfig.gradingScale || [])];
                              next[idx] = { ...next[idx], minPercentage: cleaned };
                              setResultConfig((prev) => ({ ...prev, gradingScale: next }));
                            }}
                            onBlur={() => setPolicyErrors(validateResultPolicy(resultConfig))}
                            className={`w-16 px-2 py-1 border rounded ${
                              policyErrors[`band_${idx}_min`] ? 'border-rose-400' : 'border-slate-300'
                            }`}
                          />
                          <FieldError message={policyErrors[`band_${idx}_min`]} />
                        </td>
                        <td className="py-1.5 px-2 align-top">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={band.maxPercentage ?? ''}
                            onChange={(e) => {
                              const cleaned = sanitizeNumericText(e.target.value, { allowDecimal: true });
                              const next = [...(resultConfig.gradingScale || [])];
                              next[idx] = { ...next[idx], maxPercentage: cleaned };
                              setResultConfig((prev) => ({ ...prev, gradingScale: next }));
                            }}
                            onBlur={() => setPolicyErrors(validateResultPolicy(resultConfig))}
                            className={`w-16 px-2 py-1 border rounded ${
                              policyErrors[`band_${idx}_max`] ? 'border-rose-400' : 'border-slate-300'
                            }`}
                          />
                          <FieldError message={policyErrors[`band_${idx}_max`]} />
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <input
                            type="checkbox"
                            checked={band.minInclusive !== false}
                            onChange={(e) => {
                              const next = [...(resultConfig.gradingScale || [])];
                              next[idx] = { ...next[idx], minInclusive: e.target.checked };
                              const updated = { ...resultConfig, gradingScale: next };
                              setResultConfig(updated);
                              setPolicyErrors(validateResultPolicy(updated));
                            }}
                          />
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <input
                            type="checkbox"
                            checked={!!band.maxInclusive}
                            onChange={(e) => {
                              const next = [...(resultConfig.gradingScale || [])];
                              next[idx] = { ...next[idx], maxInclusive: e.target.checked };
                              const updated = { ...resultConfig, gradingScale: next };
                              setResultConfig(updated);
                              setPolicyErrors(validateResultPolicy(updated));
                            }}
                          />
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <input
                            type="checkbox"
                            checked={band.isPassing !== false}
                            onChange={(e) => {
                              const next = [...(resultConfig.gradingScale || [])];
                              next[idx] = { ...next[idx], isPassing: e.target.checked };
                              setResultConfig((prev) => ({ ...prev, gradingScale: next }));
                            }}
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={band.description || ''}
                            onChange={(e) => {
                              const next = [...(resultConfig.gradingScale || [])];
                              next[idx] = { ...next[idx], description: e.target.value };
                              setResultConfig((prev) => ({ ...prev, gradingScale: next }));
                            }}
                            className="w-full min-w-[120px] px-2 py-1 border border-slate-300 rounded"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleRequestDeleteGrade('SCHOLASTIC', band, idx)}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                            title="Delete grade band (requires confirmation code)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Co-Curricular Grade Options & Rounding Rule */}
            <div className="border-t border-slate-100 pt-4 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Co-Curricular Grade Mapping &amp; Rounding
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Configure valid co-curricular grades, point weights used for Option A term averaging, and point rounding rule.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={resultConfig.coCurricularConfig?.roundingRule || 'ROUND_HALF_UP'}
                    onChange={(e) =>
                      setResultConfig((prev) => ({
                        ...prev,
                        coCurricularConfig: { ...prev.coCurricularConfig, roundingRule: e.target.value }
                      }))
                    }
                    className="px-2.5 py-1 text-[11px] border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="ROUND_HALF_UP">Point Rounding: Nearest</option>
                    <option value="FLOOR">Point Rounding: Floor</option>
                    <option value="CEIL">Point Rounding: Ceiling</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setResultConfig((prev) => ({
                        ...prev,
                        coCurricularConfig: {
                          ...prev.coCurricularConfig,
                          gradeOptions: [
                            ...(prev.coCurricularConfig?.gradeOptions || []),
                            { grade: '', points: 0, label: '' }
                          ]
                        }
                      }))
                    }
                    className="inline-flex items-center px-2.5 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg"
                  >
                    <Plus className="w-3 h-3 mr-1" />
                    Add Co-Curricular Grade
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                      <th className="py-2 px-3">Grade Code</th>
                      <th className="py-2 px-3">Points</th>
                      <th className="py-2 px-3">Label / Descriptor</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(resultConfig.coCurricularConfig?.gradeOptions || []).map((opt, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 px-3 align-top">
                          <input
                            type="text"
                            value={opt.grade || ''}
                            onChange={(e) => {
                              const next = [...(resultConfig.coCurricularConfig?.gradeOptions || [])];
                              next[idx] = { ...next[idx], grade: e.target.value.toUpperCase() };
                              setResultConfig((prev) => ({
                                ...prev,
                                coCurricularConfig: { ...prev.coCurricularConfig, gradeOptions: next }
                              }));
                            }}
                            onBlur={() => setPolicyErrors(validateResultPolicy(resultConfig))}
                            className={`w-20 px-2 py-1 border rounded font-bold uppercase ${
                              policyErrors[`co_${idx}_grade`] ? 'border-rose-400' : 'border-slate-300'
                            }`}
                          />
                          <FieldError message={policyErrors[`co_${idx}_grade`]} />
                        </td>
                        <td className="py-1.5 px-3 align-top">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={opt.points ?? ''}
                            onChange={(e) => {
                              const cleaned = sanitizeNumericText(e.target.value, { allowDecimal: true });
                              const next = [...(resultConfig.coCurricularConfig?.gradeOptions || [])];
                              next[idx] = { ...next[idx], points: cleaned };
                              setResultConfig((prev) => ({
                                ...prev,
                                coCurricularConfig: { ...prev.coCurricularConfig, gradeOptions: next }
                              }));
                            }}
                            onBlur={() => setPolicyErrors(validateResultPolicy(resultConfig))}
                            className={`w-20 px-2 py-1 border rounded ${
                              policyErrors[`co_${idx}_points`] ? 'border-rose-400' : 'border-slate-300'
                            }`}
                          />
                          <FieldError message={policyErrors[`co_${idx}_points`]} />
                        </td>
                        <td className="py-1.5 px-3">
                          <input
                            type="text"
                            value={opt.label || ''}
                            onChange={(e) => {
                              const next = [...(resultConfig.coCurricularConfig?.gradeOptions || [])];
                              next[idx] = { ...next[idx], label: e.target.value };
                              setResultConfig((prev) => ({
                                ...prev,
                                coCurricularConfig: { ...prev.coCurricularConfig, gradeOptions: next }
                              }));
                            }}
                            className="w-full min-w-[140px] px-2 py-1 border border-slate-300 rounded"
                          />
                        </td>
                        <td className="py-1.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleRequestDeleteGrade('CO_CURRICULAR', opt, idx)}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                            title="Delete co-curricular grade (requires confirmation code)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={savingConfig || Object.keys(validateResultPolicy(resultConfig)).length > 0}
                onClick={async () => {
                  const errs = validateResultPolicy(resultConfig);
                  setPolicyErrors(errs);
                  if (Object.keys(errs).length > 0) {
                    setFeedback({
                      type: 'error',
                      message: errs.gradingScaleSummary || errs.termSumDivisor || errs.expectedExamCount || errs.passingPercentage || 'Please fix the highlighted policy errors before saving.'
                    });
                    return;
                  }
                  setSavingConfig(true);
                  setFeedback({ type: '', message: '' });
                  try {
                    const normalizedPayload = {
                      ...resultConfig,
                      academicFinalRule: {
                        ...resultConfig.academicFinalRule,
                        termSumDivisor: Number(resultConfig.academicFinalRule.termSumDivisor),
                        expectedExamCount: parseInt(resultConfig.academicFinalRule.expectedExamCount, 10)
                      },
                      passingRules: {
                        ...resultConfig.passingRules,
                        passingPercentage: Number(resultConfig.passingRules.passingPercentage)
                      },
                      gradingScale: (resultConfig.gradingScale || []).map((b) => ({
                        ...b,
                        minPercentage: Number(b.minPercentage),
                        maxPercentage: Number(b.maxPercentage)
                      })),
                      coCurricularConfig: {
                        ...resultConfig.coCurricularConfig,
                        gradeOptions: (resultConfig.coCurricularConfig?.gradeOptions || []).map((g) => ({
                          ...g,
                          points: Number(g.points)
                        }))
                      }
                    };
                    const res = await api.put('/admin/result-config', normalizedPayload);
                    if (res.success && res.config) {
                      setResultConfig(tagSavedGradeKeys(res.config));
                      setPolicyErrors({});
                      setFeedback({ type: 'success', message: res.message });
                    }
                  } catch (err) {
                    setFeedback({ type: 'error', message: err.message });
                  } finally {
                    setSavingConfig(false);
                  }
                }}
                className="inline-flex items-center px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg shadow-xs"
              >
                {savingConfig ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Save className="w-3.5 h-3.5 mr-1.5" />}
                Save Result Policy
              </button>
            </div>
          </div>
        )}

        <ConfirmationCodeModal
          isOpen={gradeDeleteModal.isOpen}
          onClose={() => setGradeDeleteModal((prev) => ({ ...prev, isOpen: false }))}
          action="DELETE_GRADE"
          recordType="GRADE"
          targetRecordId={gradeDeleteModal.targetRecordId}
          targetLabel={gradeDeleteModal.targetLabel}
          onVerify={async (code) => {
            const res = await api.post('/admin/result-config/grades/delete', {
              category: gradeDeleteModal.category,
              gradeId: gradeDeleteModal.gradeId,
              gradeCode: gradeDeleteModal.gradeCode,
              confirmationCode: code
            });
            if (res.success && res.config) {
              const tagged = tagSavedGradeKeys(res.config);
              setResultConfig((prev) => ({
                ...prev,
                version: tagged.version,
                gradingScale: tagged.gradingScale,
                coCurricularConfig: {
                  ...prev?.coCurricularConfig,
                  gradeOptions: tagged.coCurricularConfig?.gradeOptions || []
                }
              }));
              setFeedback({ type: 'success', message: res.message || 'Grade deleted.' });
            }
          }}
        />
      </div>
    </DashboardLayout>
  );
};

export default SchoolProfilePage;
