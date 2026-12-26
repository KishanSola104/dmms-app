import React, { useState, useEffect } from 'react';
import DashboardLayout from '../../components/DashboardLayout';
import AdminPageHeader from '../../components/admin/AdminPageHeader';
import AdminSearchBar from '../../components/admin/AdminSearchBar';
import AdminDataTable from '../../components/admin/AdminDataTable';
import AdminPagination from '../../components/admin/AdminPagination';
import AdminModal from '../../components/admin/AdminModal';
import StatusBadge from '../../components/admin/StatusBadge';
import ConfirmationCodeModal from '../../components/admin/ConfirmationCodeModal';
import FailedEmailRetryBanner from '../../components/FailedEmailRetryBanner';
import { useAcademicYear } from '../../context/AcademicYearContext';
import { useUserAuth } from '../../context/UserAuthContext';
import api from '../../services/api';
import {
  BookOpen,
  Plus,
  Edit2,
  Trash2,
  CheckCircle,
  XCircle,
  AlertCircle,
  Loader2,
  Layers,
  Calendar,
  CheckSquare,
  Square,
  HelpCircle,
  Lock,
  AlertTriangle
} from 'lucide-react';

const sanitizePositiveIntText = (val) => {
  if (val === '' || val === null || val === undefined) return '';
  const digits = String(val).replace(/[^0-9]/g, '');
  if (!digits) return '';
  return String(parseInt(digits, 10));
};

const SubjectAllocationPage = () => {
  const { academicYears, selectedYear } = useAcademicYear();
  const { user } = useUserAuth();
  const isAdmin = user?.roleCode === 'ADMIN';

  // Academic Year & Class Selection State
  const [targetAcademicYearId, setTargetAcademicYearId] = useState('');
  const [classes, setClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [loadingClasses, setLoadingClasses] = useState(false);

  const targetYear =
    academicYears.find((y) => y._id === targetAcademicYearId) || selectedYear || null;

  // Allocations Table State
  const [allocations, setAllocations] = useState([]);
  const [loadingAllocations, setLoadingAllocations] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [pagination, setPagination] = useState({
    currentPage: 1,
    totalPages: 1,
    totalRecords: 0,
    limit: 10
  });

  const [alert, setAlert] = useState({ type: '', message: '' });
  const [emailFailures, setEmailFailures] = useState([]);

  // Multi-select state for bulk deallocation
  const [selectedAllocationIds, setSelectedAllocationIds] = useState([]);

  // Allocate Modal State
  const [isAllocateModalOpen, setIsAllocateModalOpen] = useState(false);
  const [availableSubjects, setAvailableSubjects] = useState([]);
  const [loadingAvailable, setLoadingAvailable] = useState(false);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState([]);
  const [uncheckedAllocatedIds, setUncheckedAllocatedIds] = useState([]); // allocationIds to remove if unchecked
  const [subjectConfigs, setSubjectConfigs] = useState({}); // { [subjectId]: { maximumMarks, passingMarks, hasAdditional: boolean, components: [{ componentName, maximumMarks }] } }
  const [allocateSubmitting, setAllocateSubmitting] = useState(false);
  const [allocateError, setAllocateError] = useState('');

  // Edit Single Allocation + Subject Master Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingAllocation, setEditingAllocation] = useState(null);
  const [editMaxMarks, setEditMaxMarks] = useState('');
  const [editPassingMarks, setEditPassingMarks] = useState('');
  const [editHasAdditional, setEditHasAdditional] = useState(false);
  const [editComponents, setEditComponents] = useState([]);
  const [editSubjectCode, setEditSubjectCode] = useState('');
  const [editSubjectName, setEditSubjectName] = useState('');
  const [editSubjectType, setEditSubjectType] = useState('ACADEMIC');
  const [editOriginalSubject, setEditOriginalSubject] = useState(null);
  const [editClassMappings, setEditClassMappings] = useState([]);
  const [editSubjectHasAnyMarks, setEditSubjectHasAnyMarks] = useState(false);
  const [loadingEditContext, setLoadingEditContext] = useState(false);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState('');

  // Deallocate Preview / Confirmation Modal State (supports Single, Selected, All)
  const [deallocatePreviewModal, setDeallocatePreviewModal] = useState({
    isOpen: false,
    loading: false,
    submitting: false,
    error: '',
    mode: 'SINGLE',
    allocationIds: [],
    subjects: [],
    activeTeacherAssignments: [],
    examConfigsCount: 0,
    enteredMarksCount: 0,
    submissionsCount: 0
  });
  const [togglingId, setTogglingId] = useState(null);

  // Admin OTP Confirmation Modal State (for Subject-level edits)
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    action: 'EDIT_SUBJECT',
    targetRecordId: '',
    targetLabel: '',
    onConfirmWithCode: null
  });

  // Sync default target academic year from header context when available
  useEffect(() => {
    if (selectedYear?._id) {
      setTargetAcademicYearId(selectedYear._id);
    } else if (academicYears.length > 0 && !targetAcademicYearId) {
      const curr = academicYears.find((y) => y.isCurrent) || academicYears[0];
      setTargetAcademicYearId(curr._id);
    }
  }, [selectedYear?._id, academicYears]);

  // Load Classes when school session or year is active
  useEffect(() => {
    fetchActiveClasses();
  }, []);

  // When class or academic year changes, reset and fetch allocations
  useEffect(() => {
    setSelectedAllocationIds([]);
    if (selectedClassId && targetYear?._id) {
      fetchAllocations(1);
    } else {
      setAllocations([]);
      setPagination({ currentPage: 1, totalPages: 1, totalRecords: 0, limit: 10 });
    }
  }, [selectedClassId, targetYear?._id, search, typeFilter, statusFilter]);

  const fetchActiveClasses = async () => {
    setLoadingClasses(true);
    try {
      const res = await api.get('/admin/classes?status=ACTIVE&limit=100');
      if (res.success && res.classes) {
        setClasses(res.classes);
        if (res.classes.length > 0 && !selectedClassId) {
          setSelectedClassId(res.classes[0]._id);
        }
      }
    } catch (err) {
      setAlert({ type: 'error', message: 'Failed to load classes: ' + err.message });
    } finally {
      setLoadingClasses(false);
    }
  };

  const fetchAllocations = async (page = 1) => {
    if (!selectedClassId || !targetYear?._id) return;
    setLoadingAllocations(true);
    setSelectedAllocationIds([]);
    try {
      const params = new URLSearchParams({
        academicYearRef: targetYear._id,
        classRef: selectedClassId,
        page: page.toString(),
        limit: '10',
        search,
        type: typeFilter,
        status: statusFilter
      });

      const res = await api.get(`/admin/class-subjects?${params.toString()}`);
      if (res.success) {
        setAllocations(res.allocations || []);
        setPagination(res.pagination || { currentPage: 1, totalPages: 1, totalRecords: 0, limit: 10 });
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setLoadingAllocations(false);
    }
  };

  // Open Allocate Modal & load available subjects
  const handleOpenAllocateModal = async () => {
    if (!selectedClassId) {
      setAlert({ type: 'error', message: 'Please select a class first.' });
      return;
    }
    if (!targetYear?._id) {
      setAlert({ type: 'error', message: 'Please select an academic year first.' });
      return;
    }

    setAllocateError('');
    setSelectedSubjectIds([]);
    setUncheckedAllocatedIds([]);
    setSubjectConfigs({});
    setIsAllocateModalOpen(true);
    setLoadingAvailable(true);

    try {
      const res = await api.get(
        `/admin/class-subjects/available?academicYearRef=${targetYear._id}&classRef=${selectedClassId}`
      );
      if (res.success && res.subjects) {
        setAvailableSubjects(res.subjects);
      }
    } catch (err) {
      setAllocateError('Failed to load available subjects: ' + err.message);
    } finally {
      setLoadingAvailable(false);
    }
  };

  // Toggle subject selection in allocate modal (supports unchecking already-allocated items for removal)
  const handleToggleSubject = (subject) => {
    const subjectId = subject._id;
    if (subject.isAllocated && subject.allocationId) {
      setUncheckedAllocatedIds((prev) =>
        prev.includes(subject.allocationId)
          ? prev.filter((id) => id !== subject.allocationId)
          : [...prev, subject.allocationId]
      );
      return;
    }

    setSelectedSubjectIds((prev) => {
      const exists = prev.includes(subjectId);
      if (exists) {
        const next = prev.filter((id) => id !== subjectId);
        setSubjectConfigs((c) => {
          const updated = { ...c };
          delete updated[subjectId];
          return updated;
        });
        return next;
      } else {
        setSubjectConfigs((c) => ({
          ...c,
          [subjectId]: {
            maximumMarks: '',
            passingMarks: '',
            hasAdditional: false,
            components: [{ componentName: 'Project Work', maximumMarks: 10 }]
          }
        }));
        return [...prev, subjectId];
      }
    });
  };

  const handleSelectAllAvailable = () => {
    const unallocated = availableSubjects.filter((s) => !s.isAllocated);
    if (selectedSubjectIds.length === unallocated.length) {
      setSelectedSubjectIds([]);
      setSubjectConfigs({});
    } else {
      const allIds = unallocated.map((s) => s._id);
      setSelectedSubjectIds(allIds);
      const newConfigs = {};
      allIds.forEach((id) => {
        newConfigs[id] = {
          maximumMarks: '',
          passingMarks: '',
          hasAdditional: false,
          components: [{ componentName: 'Project Work', maximumMarks: 10 }]
        };
      });
      setSubjectConfigs(newConfigs);
    }
  };

  const handleConfigChange = (subjectId, field, value) => {
    setSubjectConfigs((prev) => ({
      ...prev,
      [subjectId]: {
        ...prev[subjectId],
        [field]: value
      }
    }));
  };

  const handleAddComponent = (subjectId) => {
    setSubjectConfigs((prev) => {
      const current = prev[subjectId] || { hasAdditional: true, components: [] };
      return {
        ...prev,
        [subjectId]: {
          ...current,
          components: [...current.components, { componentName: '', maximumMarks: 10 }]
        }
      };
    });
  };

  const handleRemoveComponent = (subjectId, index) => {
    setSubjectConfigs((prev) => {
      const current = prev[subjectId];
      if (!current) return prev;
      const updated = current.components.filter((_, i) => i !== index);
      return {
        ...prev,
        [subjectId]: {
          ...current,
          components: updated
        }
      };
    });
  };

  const handleComponentFieldChange = (subjectId, index, field, value) => {
    setSubjectConfigs((prev) => {
      const current = prev[subjectId];
      if (!current) return prev;
      const updated = [...current.components];
      updated[index] = {
        ...updated[index],
        [field]: value
      };
      return {
        ...prev,
        [subjectId]: {
          ...current,
          components: updated
        }
      };
    });
  };

  // Submit allocation (and trigger Deallocate Preview if user unchecked already-allocated subjects)
  const handleSaveAllocations = async (e) => {
    e.preventDefault();
    setAllocateError('');

    if (selectedSubjectIds.length === 0 && uncheckedAllocatedIds.length === 0) {
      setAllocateError('Please select at least one subject to allocate, or uncheck an allocated subject to remove it.');
      return;
    }

    const payloadAllocations = [];
    for (const subId of selectedSubjectIds) {
      const config = subjectConfigs[subId] || { hasAdditional: false, components: [] };
      const subInfo = availableSubjects.find((s) => s._id === subId);

      const maxNum = config.maximumMarks !== '' && config.maximumMarks !== undefined ? Number(config.maximumMarks) : null;
      const passNum = config.passingMarks !== '' && config.passingMarks !== undefined ? Number(config.passingMarks) : null;

      if (maxNum !== null && (isNaN(maxNum) || maxNum < 1)) {
        setAllocateError(`Maximum marks for "${subInfo?.subjectName}" must be at least 1.`);
        return;
      }
      if (passNum !== null && (isNaN(passNum) || passNum < 0)) {
        setAllocateError(`Passing marks for "${subInfo?.subjectName}" must be 0 or greater.`);
        return;
      }
      if (maxNum !== null && passNum !== null && passNum > maxNum) {
        setAllocateError(`Passing marks (${passNum}) cannot exceed maximum marks (${maxNum}) for "${subInfo?.subjectName}".`);
        return;
      }

      if (config.hasAdditional) {
        if (!config.components || config.components.length === 0) {
          setAllocateError(`Please add at least one component for subject "${subInfo?.subjectName}".`);
          return;
        }

        const names = new Set();
        for (const comp of config.components) {
          const name = (comp.componentName || '').trim();
          const marks = Number(comp.maximumMarks);
          if (!name) {
            setAllocateError(`Component name is required for "${subInfo?.subjectName}".`);
            return;
          }
          if (names.has(name.toLowerCase())) {
            setAllocateError(`Duplicate component name "${name}" in "${subInfo?.subjectName}".`);
            return;
          }
          names.add(name.toLowerCase());
          if (isNaN(marks) || marks <= 0) {
            setAllocateError(`Marks for "${name}" in "${subInfo?.subjectName}" must be a positive number.`);
            return;
          }
        }
      }

      payloadAllocations.push({
        subjectRef: subId,
        maximumMarks: maxNum,
        passingMarks: passNum,
        hasAdditionalComponents: config.hasAdditional,
        additionalComponents: config.hasAdditional ? config.components : []
      });
    }

    setAllocateSubmitting(true);
    try {
      if (payloadAllocations.length > 0) {
        const res = await api.post('/admin/class-subjects', {
          academicYearRef: targetYear._id,
          classRef: selectedClassId,
          allocations: payloadAllocations
        });
        if (res.success && uncheckedAllocatedIds.length === 0) {
          setAlert({
            type: 'success',
            message: res.message || 'Subjects successfully allocated to class.'
          });
          setIsAllocateModalOpen(false);
          fetchAllocations(pagination.currentPage);
          return;
        }
      }

      if (uncheckedAllocatedIds.length > 0) {
        setIsAllocateModalOpen(false);
        await openBulkDeallocatePreview({
          mode: 'SELECTED',
          allocationIds: uncheckedAllocatedIds
        });
      }
    } catch (err) {
      setAllocateError(err.message);
    } finally {
      setAllocateSubmitting(false);
    }
  };

  // Edit single allocation + subject details
  const handleOpenEditModal = async (allocation) => {
    setEditingAllocation(allocation);
    setEditMaxMarks(
      allocation.maximumMarks !== null && allocation.maximumMarks !== undefined
        ? String(allocation.maximumMarks)
        : ''
    );
    setEditPassingMarks(
      allocation.passingMarks !== null && allocation.passingMarks !== undefined
        ? String(allocation.passingMarks)
        : ''
    );
    setEditHasAdditional(Boolean(allocation.hasAdditionalComponents));
    setEditComponents(
      allocation.additionalComponents && allocation.additionalComponents.length > 0
        ? allocation.additionalComponents.map((c) => ({
            componentName: c.componentName,
            maximumMarks: c.maximumMarks
          }))
        : [{ componentName: 'Project Work', maximumMarks: 10 }]
    );
    setEditSubjectCode(allocation.subjectCode || '');
    setEditSubjectName(allocation.subjectName || '');
    setEditSubjectType(allocation.subjectType || 'ACADEMIC');
    setEditOriginalSubject({
      subjectCode: allocation.subjectCode || '',
      subjectName: allocation.subjectName || '',
      subjectType: allocation.subjectType || 'ACADEMIC'
    });
    setEditClassMappings([]);
    setEditSubjectHasAnyMarks(Boolean(allocation.hasRecordedMarks));
    setEditError('');
    setIsEditModalOpen(true);

    if (isAdmin && allocation.subjectRef) {
      setLoadingEditContext(true);
      try {
        const q = targetYear?._id ? `?academicYearRef=${targetYear._id}` : '';
        const res = await api.get(`/admin/subjects/${allocation.subjectRef}/edit-context${q}`);
        if (res.success) {
          setEditSubjectHasAnyMarks(Boolean(res.hasAnyMarks || allocation.hasRecordedMarks));
          setEditClassMappings(
            (res.classMappings || []).map((m) => ({
              ...m,
              maximumMarks: m.maximumMarks ?? '',
              passingMarks: m.passingMarks ?? '',
              additionalComponents: m.additionalComponents || [],
              originallyMapped: Boolean(m.isMapped)
            }))
          );
          if (res.subject) {
            setEditSubjectCode(res.subject.subjectCode || allocation.subjectCode);
            setEditSubjectName(res.subject.subjectName || allocation.subjectName);
            setEditSubjectType(res.subject.subjectType || allocation.subjectType);
            setEditOriginalSubject({
              subjectCode: res.subject.subjectCode || allocation.subjectCode,
              subjectName: res.subject.subjectName || allocation.subjectName,
              subjectType: res.subject.subjectType || allocation.subjectType
            });
          }
        }
      } catch (err) {
        setEditError(err.message);
      } finally {
        setLoadingEditContext(false);
      }
    }
  };

  const handleEditAddComponent = () => {
    setEditComponents((prev) => [...prev, { componentName: '', maximumMarks: 10 }]);
  };

  const handleEditRemoveComponent = (index) => {
    setEditComponents((prev) => prev.filter((_, i) => i !== index));
  };

  const handleEditComponentFieldChange = (index, field, value) => {
    setEditComponents((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const handleToggleOtherClassMapping = (classRef) => {
    setEditClassMappings((prev) =>
      prev.map((m) => {
        if (String(m.classRef) !== String(classRef)) return m;
        if (m.hasRecordedMarks && m.isMapped) return m;
        return { ...m, isMapped: !m.isMapped };
      })
    );
  };

  const executeSubjectMasterEdit = async (confirmationCode = '') => {
    const mergedMappings = editClassMappings.map((m) => {
      if (String(m.classRef) === String(selectedClassId)) {
        return {
          ...m,
          isMapped: true,
          maximumMarks: editMaxMarks !== '' ? Number(editMaxMarks) : null,
          passingMarks: editPassingMarks !== '' ? Number(editPassingMarks) : null,
          hasAdditionalComponents: editHasAdditional,
          additionalComponents: editHasAdditional ? editComponents : []
        };
      }
      return {
        ...m,
        maximumMarks:
          m.maximumMarks !== '' && m.maximumMarks !== null && m.maximumMarks !== undefined
            ? Number(m.maximumMarks)
            : null,
        passingMarks:
          m.passingMarks !== '' && m.passingMarks !== null && m.passingMarks !== undefined
            ? Number(m.passingMarks)
            : null
      };
    });

    const res = await api.put(`/admin/subjects/${editingAllocation.subjectRef}`, {
      subjectCode: editSubjectCode.trim().toUpperCase(),
      subjectName: editSubjectName.trim(),
      subjectType: editSubjectType,
      academicYearRef: targetYear?._id,
      classMappings: mergedMappings,
      confirmationCode: confirmationCode || undefined
    });

    if (res.success) {
      setAlert({
        type: 'success',
        message: `Subject '${res.subject?.subjectName || editSubjectName}' and allocation settings updated successfully.`
      });
      setIsEditModalOpen(false);
      fetchAllocations(pagination.currentPage);
    }
  };

  const handleSaveEditAllocation = async (e) => {
    e.preventDefault();
    setEditError('');

    const maxNum = editMaxMarks !== '' ? Number(editMaxMarks) : null;
    const passNum = editPassingMarks !== '' ? Number(editPassingMarks) : null;

    if (maxNum !== null && (isNaN(maxNum) || maxNum < 1)) {
      setEditError('Maximum marks must be at least 1.');
      return;
    }
    if (passNum !== null && (isNaN(passNum) || passNum < 0)) {
      setEditError('Passing marks must be 0 or greater.');
      return;
    }
    if (maxNum !== null && passNum !== null && passNum > maxNum) {
      setEditError(`Passing marks (${passNum}) cannot exceed maximum marks (${maxNum}).`);
      return;
    }

    if (editHasAdditional) {
      if (!editComponents || editComponents.length === 0) {
        setEditError('Please add at least one component.');
        return;
      }
      const names = new Set();
      for (const comp of editComponents) {
        const name = (comp.componentName || '').trim();
        const marks = Number(comp.maximumMarks);
        if (!name) {
          setEditError('Component name cannot be empty.');
          return;
        }
        if (names.has(name.toLowerCase())) {
          setEditError(`Duplicate component name "${name}".`);
          return;
        }
        names.add(name.toLowerCase());
        if (isNaN(marks) || marks <= 0) {
          setEditError(`Marks for "${name}" must be a positive number greater than 0.`);
          return;
        }
      }
    }

    const codeChanged =
      editOriginalSubject && editSubjectCode.trim().toUpperCase() !== (editOriginalSubject.subjectCode || '').toUpperCase();
    const nameChanged =
      editOriginalSubject && editSubjectName.trim() !== (editOriginalSubject.subjectName || '').trim();
    const typeChanged =
      editOriginalSubject && editSubjectType !== editOriginalSubject.subjectType;
    const mappingsChanged = editClassMappings.some((m) => Boolean(m.isMapped) !== Boolean(m.originallyMapped));

    const needsSubjectMasterSave = isAdmin && (codeChanged || nameChanged || typeChanged || mappingsChanged);

    if (needsSubjectMasterSave) {
      if (!editSubjectCode.trim() || !editSubjectName.trim()) {
        setEditError('Subject code and name are required.');
        return;
      }
      setConfirmModal({
        isOpen: true,
        action: 'EDIT_SUBJECT',
        targetRecordId: editingAllocation.subjectRef,
        targetLabel: `${editSubjectName.trim()} (${editSubjectCode.trim().toUpperCase()})`,
        onConfirmWithCode: async (code) => {
          await executeSubjectMasterEdit(code);
        }
      });
      return;
    }

    setEditSubmitting(true);
    try {
      const res = await api.put(`/admin/class-subjects/${editingAllocation._id}`, {
        maximumMarks: maxNum,
        passingMarks: passNum,
        hasAdditionalComponents: editHasAdditional,
        additionalComponents: editHasAdditional ? editComponents : []
      });

      if (res.success) {
        setAlert({
          type: 'success',
          message: 'Subject allocation updated successfully.'
        });
        setIsEditModalOpen(false);
        fetchAllocations(pagination.currentPage);
      }
    } catch (err) {
      setEditError(err.message);
    } finally {
      setEditSubmitting(false);
    }
  };

  // Open Affected-Items Deallocation Preview Modal (Single, Selected, or All)
  const openBulkDeallocatePreview = async ({ mode, allocationIds = [] }) => {
    setDeallocatePreviewModal({
      isOpen: true,
      loading: true,
      submitting: false,
      error: '',
      mode,
      allocationIds,
      subjects: [],
      activeTeacherAssignments: [],
      examConfigsCount: 0,
      enteredMarksCount: 0,
      submissionsCount: 0
    });

    try {
      const res = await api.post('/admin/class-subjects/deallocate-preview', {
        academicYearRef: targetYear?._id,
        classRef: selectedClassId,
        allocationIds
      });
      if (res.success) {
        setDeallocatePreviewModal((prev) => ({
          ...prev,
          loading: false,
          subjects: res.subjects || [],
          activeTeacherAssignments: res.activeTeacherAssignments || [],
          examConfigsCount: res.examConfigsCount || 0,
          enteredMarksCount: res.enteredMarksCount || 0,
          submissionsCount: res.submissionsCount || 0
        }));
      }
    } catch (err) {
      setDeallocatePreviewModal((prev) => ({
        ...prev,
        loading: false,
        error: err.message || 'Failed to load deallocation preview.'
      }));
    }
  };

  const handleOpenDeallocateModal = (allocation) => {
    openBulkDeallocatePreview({ mode: 'SINGLE', allocationIds: [allocation._id] });
  };

  const handleConfirmDeallocate = async () => {
    setDeallocatePreviewModal((prev) => ({ ...prev, submitting: true, error: '' }));
    try {
      const res = await api.post('/admin/class-subjects/deallocate-bulk', {
        academicYearRef: targetYear?._id,
        classRef: selectedClassId,
        allocationIds: deallocatePreviewModal.allocationIds
      });
      if (res.success) {
        setAlert({
          type: 'success',
          message:
            res.message ||
            `Successfully deallocated ${res.deallocatedCount} subject(s) without removing historical marks.`
        });
        if (Array.isArray(res.emailFailures) && res.emailFailures.length > 0) {
          setEmailFailures((prev) => [...res.emailFailures, ...prev]);
        }
        setDeallocatePreviewModal((prev) => ({ ...prev, isOpen: false, submitting: false }));
        setSelectedAllocationIds([]);
        fetchAllocations(pagination.currentPage);
      }
    } catch (err) {
      setDeallocatePreviewModal((prev) => ({
        ...prev,
        submitting: false,
        error: err.message || 'Deallocation failed.'
      }));
    }
  };

  // Re-allocate an inactive subject allocation
  const handleReactivateAllocation = async (allocation) => {
    setTogglingId(allocation._id);
    try {
      const res = await api.patch(`/admin/class-subjects/${allocation._id}/status`, {
        status: 'ACTIVE'
      });
      if (res.success) {
        setAlert({
          type: 'success',
          message: res.message || `Subject '${allocation.subjectName}' re-allocated to this class.`
        });
        fetchAllocations(pagination.currentPage);
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setTogglingId(null);
    }
  };

  const activeVisibleAllocations = allocations.filter((a) => a.status === 'ACTIVE');
  const allVisibleSelected =
    activeVisibleAllocations.length > 0 &&
    activeVisibleAllocations.every((a) => selectedAllocationIds.includes(a._id));

  const toggleRowSelection = (id) => {
    setSelectedAllocationIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(activeVisibleAllocations.map((a) => a._id));
      setSelectedAllocationIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const next = new Set(selectedAllocationIds);
      activeVisibleAllocations.forEach((a) => next.add(a._id));
      setSelectedAllocationIds(Array.from(next));
    }
  };

  // Table Columns
  const columns = [
    {
      header: (
        <input
          type="checkbox"
          checked={allVisibleSelected}
          onChange={toggleSelectAllVisible}
          disabled={activeVisibleAllocations.length === 0}
          title="Select all active subjects on this page"
          className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer disabled:opacity-40"
        />
      ),
      accessor: 'select',
      render: (item) =>
        item.status === 'ACTIVE' ? (
          <input
            type="checkbox"
            checked={selectedAllocationIds.includes(item._id)}
            onChange={() => toggleRowSelection(item._id)}
            title={`Select ${item.subjectName}`}
            className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
          />
        ) : (
          <span className="text-slate-300 text-xs">—</span>
        )
    },
    {
      header: 'Subject Code',
      accessor: 'subjectCode',
      render: (item) => (
        <span className="font-mono font-bold text-slate-800 text-xs px-2 py-0.5 bg-slate-100 rounded border border-slate-200">
          {item.subjectCode}
        </span>
      )
    },
    {
      header: 'Subject Name',
      accessor: 'subjectName',
      render: (item) => (
        <div className="flex items-center space-x-1.5">
          <span className="font-semibold text-slate-900">{item.subjectName}</span>
          {item.hasRecordedMarks && (
            <span
              className="inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded"
              title="Marks already entered for this subject in this class & year"
            >
              <Lock className="w-2.5 h-2.5 mr-0.5" /> Marks Entered
            </span>
          )}
        </div>
      )
    },
    {
      header: 'Subject Type',
      accessor: 'subjectType',
      render: (item) => (
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
            item.subjectType === 'ACADEMIC'
              ? 'bg-blue-50 text-blue-700 border border-blue-200'
              : 'bg-purple-50 text-purple-700 border border-purple-200'
          }`}
        >
          {item.subjectTypeLabel}
        </span>
      )
    },
    {
      header: 'Max / Passing',
      accessor: 'maximumMarks',
      render: (item) => {
        if (item.maximumMarks === null || item.maximumMarks === undefined) {
          return <span className="text-xs text-slate-400 italic">Exam default</span>;
        }
        return (
          <span className="text-xs font-semibold text-slate-700">
            Max: <strong>{item.maximumMarks}</strong>
            {item.passingMarks !== null && item.passingMarks !== undefined ? ` / Pass: ${item.passingMarks}` : ''}
          </span>
        );
      }
    },
    {
      header: 'Additional / Project Work',
      accessor: 'additionalComponents',
      render: (item) => {
        if (!item.hasAdditionalComponents || !item.additionalComponents || item.additionalComponents.length === 0) {
          return <span className="text-slate-400 text-xs italic">No additional components</span>;
        }
        return (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              {item.additionalComponents.map((c, i) => (
                <span
                  key={i}
                  className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded"
                >
                  {c.componentName}: <strong className="ml-1">{c.maximumMarks}M</strong>
                </span>
              ))}
            </div>
            <div className="text-[11px] font-semibold text-slate-600">
              Total Additional: <span className="text-amber-700 font-bold">{item.totalAdditionalMarks} Marks</span>
            </div>
          </div>
        );
      }
    },
    {
      header: 'Status',
      accessor: 'status',
      render: (item) => <StatusBadge status={item.status} />
    },
    {
      header: 'Actions',
      align: 'right',
      render: (item) => (
        <div className="flex items-center justify-end space-x-2">
          <button
            type="button"
            onClick={() => handleOpenEditModal(item)}
            className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
            title="Edit Subject & Allocation Details"
          >
            <Edit2 className="w-4 h-4" />
          </button>
          {item.status === 'ACTIVE' ? (
            <button
              type="button"
              onClick={() => handleOpenDeallocateModal(item)}
              disabled={togglingId === item._id}
              className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
              title="Remove subject allocation from this class for the selected academic year"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Remove</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleReactivateAllocation(item)}
              disabled={togglingId === item._id}
              className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors cursor-pointer"
              title="Re-allocate subject to this class"
            >
              {togglingId === item._id ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle className="w-3.5 h-3.5" />
              )}
              <span>Re-allocate</span>
            </button>
          )}
        </div>
      )
    }
  ];

  const currentClassDoc = classes.find((c) => c._id === selectedClassId);
  const editLockedFields = Boolean(editingAllocation?.hasRecordedMarks);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Top Header */}
        <AdminPageHeader
          title="Subject Allocation to Classes"
          description="Allocate subjects from the school pool to individual classes for the selected academic year, configure maximum/passing marks and project components, or safely deallocate subjects."
          actionLabel="+ Allocate Subjects"
          onAction={handleOpenAllocateModal}
          actionIcon={Plus}
        />

        {/* Academic Year & Class Selection Bar */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            {/* Academic Year Selector Dropdown */}
            <div className="flex items-center space-x-3">
              <div className="p-2 bg-blue-600 text-white rounded-md shrink-0">
                <Calendar className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <label htmlFor="ay-select" className="block text-[11px] font-bold text-blue-900 uppercase tracking-wider mb-1">
                  Select Academic Year
                </label>
                <select
                  id="ay-select"
                  value={targetYear?._id || ''}
                  onChange={(e) => setTargetAcademicYearId(e.target.value)}
                  disabled={academicYears.length === 0}
                  className="w-full px-3.5 py-2 bg-blue-50/50 border border-blue-200 rounded-lg text-sm font-semibold text-blue-950 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                >
                  {academicYears.length === 0 ? (
                    <option value="">No Academic Years Found</option>
                  ) : (
                    academicYears.map((ay) => (
                      <option key={ay._id} value={ay._id}>
                        {ay.yearName} {ay.isCurrent ? '(Active)' : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {/* Class Selector Dropdown */}
            <div className="flex items-center space-x-3">
              <label htmlFor="class-select" className="text-xs font-bold uppercase tracking-wider text-slate-700 shrink-0">
                Select Class:
              </label>
              <div className="relative flex-1">
                <select
                  id="class-select"
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  disabled={loadingClasses || classes.length === 0}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm font-semibold text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                >
                  {classes.length === 0 ? (
                    <option value="">No Active Classes Found</option>
                  ) : (
                    classes.map((cls) => (
                      <option key={cls._id} value={cls._id}>
                        {cls.className} ({cls.classCode}) — {cls.numberOfSections} Section(s)
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>
          </div>

          {currentClassDoc && (
            <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex flex-wrap gap-4">
                <span>
                  Class: <strong className="text-slate-900">{currentClassDoc.className}</strong>
                </span>
                <span>•</span>
                <span>
                  Class Code: <strong className="font-mono text-slate-900">{currentClassDoc.classCode}</strong>
                </span>
                <span>•</span>
                <span>
                  Class Teacher:{' '}
                  <strong className="text-slate-900">{currentClassDoc.classTeacherName || 'Not Assigned'}</strong>
                </span>
                <span>•</span>
                <span>
                  Allocated Subjects: <strong className="text-blue-600 font-bold">{pagination.totalRecords}</strong>
                </span>
              </div>

              <div className="flex items-center gap-2">
                {selectedAllocationIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      openBulkDeallocatePreview({
                        mode: 'SELECTED',
                        allocationIds: selectedAllocationIds
                      })
                    }
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Deallocate Selected ({selectedAllocationIds.length})</span>
                  </button>
                )}

                {activeVisibleAllocations.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      openBulkDeallocatePreview({
                        mode: 'ALL',
                        allocationIds: []
                      })
                    }
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-xs transition-colors"
                    title="Deallocate all active subjects from this class for the selected academic year"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Deallocate All</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Global Alert Notification */}
        {alert.message && (
          <div
            className={`p-4 rounded-xl flex items-start space-x-3 text-sm animate-in fade-in duration-200 ${
              alert.type === 'success'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border border-rose-200 text-rose-800'
            }`}
          >
            {alert.type === 'success' ? (
              <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            )}
            <div className="flex-1 font-medium">{alert.message}</div>
            <button
              onClick={() => setAlert({ type: '', message: '' })}
              className="text-slate-400 hover:text-slate-600"
            >
              &times;
            </button>
          </div>
        )}

        <FailedEmailRetryBanner
          failures={emailFailures}
          onResolved={(id) => setEmailFailures((prev) => prev.filter((f) => (f.failureId || f._id) !== id))}
        />

        {/* Search & Filter Bar */}
        <AdminSearchBar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPagination((p) => ({ ...p, currentPage: 1 }));
          }}
          searchPlaceholder="Search allocated subjects by name or code..."
          filterValue={typeFilter}
          onFilterChange={(val) => {
            setTypeFilter(val);
            setPagination((p) => ({ ...p, currentPage: 1 }));
          }}
          filterOptions={[
            { label: 'All Subject Types', value: 'ALL' },
            { label: 'Academic (Scholastic)', value: 'ACADEMIC' },
            { label: 'Co-curricular (Co-Scholastic)', value: 'CO_CURRICULAR' }
          ]}
          statusValue={statusFilter}
          onStatusChange={(val) => {
            setStatusFilter(val);
            setPagination((p) => ({ ...p, currentPage: 1 }));
          }}
          statusOptions={[
            { label: 'All Statuses', value: 'ALL' },
            { label: 'Active', value: 'ACTIVE' },
            { label: 'Inactive', value: 'INACTIVE' }
          ]}
        />

        {/* Data Table */}
        <AdminDataTable
          columns={columns}
          data={allocations}
          loading={loadingAllocations}
          emptyMessage={
            selectedClassId
              ? `No subjects have been allocated to ${currentClassDoc?.className || 'this class'} for ${targetYear?.yearName || 'the selected academic year'}. Click "+ Allocate Subjects" to get started.`
              : 'Please select a class to view its subject allocations.'
          }
        />

        {/* Pagination */}
        <AdminPagination
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          totalRecords={pagination.totalRecords}
          onPageChange={(page) => fetchAllocations(page)}
          limit={pagination.limit}
        />

        {/* ======================================================== */}
        {/* MODAL 1: ALLOCATE / MANAGE SUBJECTS IN CLASS             */}
        {/* ======================================================== */}
        <AdminModal
          isOpen={isAllocateModalOpen}
          onClose={() => !allocateSubmitting && setIsAllocateModalOpen(false)}
          title={`Manage Subject Allocations — ${currentClassDoc?.className || 'Class'}`}
          maxWidth="max-w-3xl"
        >
          <form onSubmit={handleSaveAllocations} className="space-y-6">
            {allocateError && (
              <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-lg flex items-center space-x-2 text-rose-800 text-sm">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{allocateError}</span>
              </div>
            )}

            <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                Academic Year: <strong className="text-slate-800">{targetYear?.yearName}</strong> | Class:{' '}
                <strong className="text-slate-800">{currentClassDoc?.className}</strong>
                {uncheckedAllocatedIds.length > 0 && (
                  <span className="ml-2 text-rose-700 font-semibold">
                    ({uncheckedAllocatedIds.length} marked for deallocation)
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleSelectAllAvailable}
                className="text-blue-600 hover:text-blue-800 font-semibold underline"
              >
                {selectedSubjectIds.length === availableSubjects.filter((s) => !s.isAllocated).length &&
                availableSubjects.filter((s) => !s.isAllocated).length > 0
                  ? 'Deselect All New'
                  : 'Select All Unallocated'}
              </button>
            </div>

            {loadingAvailable ? (
              <div className="py-12 text-center text-slate-500">
                <Loader2 className="w-7 h-7 text-blue-600 animate-spin mx-auto mb-2" />
                <p className="text-sm">Loading available subjects pool...</p>
              </div>
            ) : availableSubjects.length === 0 ? (
              <div className="py-8 text-center text-slate-500 text-sm">
                No active subjects found in the school pool. Please create subjects in Subject Management first.
              </div>
            ) : (
              <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
                {availableSubjects.map((subject) => {
                  const isAlreadyAllocated = subject.isAllocated;
                  const isMarkedForRemoval =
                    isAlreadyAllocated && subject.allocationId && uncheckedAllocatedIds.includes(subject.allocationId);
                  const isSelected = selectedSubjectIds.includes(subject._id);
                  const isChecked = isAlreadyAllocated ? !isMarkedForRemoval : isSelected;
                  const config = subjectConfigs[subject._id] || {
                    maximumMarks: '',
                    passingMarks: '',
                    hasAdditional: false,
                    components: []
                  };
                  const totalCompMarks = (config.components || []).reduce(
                    (sum, c) => sum + (Number(c.maximumMarks) || 0),
                    0
                  );

                  return (
                    <div
                      key={subject._id}
                      className={`border rounded-xl transition-all ${
                        isMarkedForRemoval
                          ? 'bg-rose-50/70 border-rose-300'
                          : isAlreadyAllocated
                          ? 'bg-emerald-50/30 border-emerald-200'
                          : isSelected
                          ? 'bg-blue-50/30 border-blue-300 ring-1 ring-blue-300'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {/* Subject Selection Row */}
                      <div className="p-3.5 flex items-center justify-between gap-3">
                        <label className="flex items-center space-x-3 cursor-pointer select-none flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleSubject(subject)}
                            className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                                {subject.subjectCode}
                              </span>
                              <span className="text-sm font-semibold text-slate-900 truncate">
                                {subject.subjectName}
                              </span>
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                  subject.subjectType === 'ACADEMIC'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-purple-100 text-purple-800'
                                }`}
                              >
                                {subject.subjectTypeLabel}
                              </span>
                            </div>
                          </div>
                        </label>

                        {isMarkedForRemoval ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold bg-rose-100 text-rose-800 rounded">
                            <AlertTriangle className="w-3 h-3 mr-1" /> Will Remove (Confirms Affected Items)
                          </span>
                        ) : isAlreadyAllocated ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold bg-emerald-100 text-emerald-800 rounded">
                            <CheckCircle className="w-3 h-3 mr-1" /> Allocated (Uncheck to Remove)
                          </span>
                        ) : null}
                      </div>

                      {/* Expandable Configuration for Newly Selected Subjects */}
                      {isSelected && !isAlreadyAllocated && (
                        <div className="p-4 border-t border-blue-100 bg-white rounded-b-xl space-y-3">
                          <div className="grid grid-cols-2 gap-3 pb-2 border-b border-slate-100">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Default Max Marks (Optional)
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                placeholder="Exam default"
                                value={config.maximumMarks || ''}
                                onChange={(e) =>
                                  handleConfigChange(subject._id, 'maximumMarks', sanitizePositiveIntText(e.target.value))
                                }
                                className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Passing Marks (Optional)
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                placeholder="Policy default"
                                value={config.passingMarks || ''}
                                onChange={(e) =>
                                  handleConfigChange(subject._id, 'passingMarks', sanitizePositiveIntText(e.target.value))
                                }
                                className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <span className="text-xs font-medium text-slate-700">
                              Does this subject have any additional components or project work whose marks will contribute
                              to final result?
                            </span>
                            <div className="flex items-center space-x-4">
                              <label className="inline-flex items-center space-x-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                                <input
                                  type="radio"
                                  name={`hasAdditional_${subject._id}`}
                                  checked={!config.hasAdditional}
                                  onChange={() => handleConfigChange(subject._id, 'hasAdditional', false)}
                                  className="text-blue-600 focus:ring-blue-500"
                                />
                                <span>No</span>
                              </label>
                              <label className="inline-flex items-center space-x-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                                <input
                                  type="radio"
                                  name={`hasAdditional_${subject._id}`}
                                  checked={config.hasAdditional}
                                  onChange={() => handleConfigChange(subject._id, 'hasAdditional', true)}
                                  className="text-blue-600 focus:ring-blue-500"
                                />
                                <span>Yes</span>
                              </label>
                            </div>
                          </div>

                          {/* Components Builder if Yes */}
                          {config.hasAdditional && (
                            <div className="mt-3 p-3 bg-amber-50/50 border border-amber-200 rounded-lg space-y-3">
                              <div className="flex items-center justify-between">
                                <p className="text-xs font-bold text-amber-900 uppercase tracking-wider">
                                  Additional / Project Components
                                </p>
                                <span className="text-xs font-bold text-amber-800">
                                  Total: {totalCompMarks} Maximum Marks
                                </span>
                              </div>

                              <div className="space-y-2">
                                {(config.components || []).map((comp, idx) => (
                                  <div key={idx} className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      placeholder="Component Name (e.g. Project Work, Oral)"
                                      value={comp.componentName}
                                      onChange={(e) =>
                                        handleComponentFieldChange(subject._id, idx, 'componentName', e.target.value)
                                      }
                                      className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                                    />
                                    <div className="flex items-center space-x-1">
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        placeholder="Max Marks"
                                        value={comp.maximumMarks}
                                        onChange={(e) =>
                                          handleComponentFieldChange(
                                            subject._id,
                                            idx,
                                            'maximumMarks',
                                            sanitizePositiveIntText(e.target.value)
                                          )
                                        }
                                        className="w-24 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-bold text-slate-800"
                                      />
                                      <span className="text-xs text-slate-500 font-medium">Marks</span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveComponent(subject._id, idx)}
                                      disabled={config.components.length === 1}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors disabled:opacity-40"
                                      title="Remove component"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}
                              </div>

                              <button
                                type="button"
                                onClick={() => handleAddComponent(subject._id)}
                                className="inline-flex items-center text-xs font-semibold text-blue-600 hover:text-blue-800"
                              >
                                <Plus className="w-3.5 h-3.5 mr-1" /> Add Component
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Modal Actions */}
            <div className="flex items-center justify-end space-x-3 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsAllocateModalOpen(false)}
                disabled={allocateSubmitting}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={allocateSubmitting || (selectedSubjectIds.length === 0 && uncheckedAllocatedIds.length === 0)}
                className="inline-flex items-center justify-center px-5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs hover:shadow transition-all disabled:opacity-50"
              >
                {allocateSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Applying Changes...
                  </>
                ) : selectedSubjectIds.length > 0 && uncheckedAllocatedIds.length > 0 ? (
                  `Allocate (${selectedSubjectIds.length}) & Review Removal (${uncheckedAllocatedIds.length})`
                ) : uncheckedAllocatedIds.length > 0 ? (
                  `Review Deallocation (${uncheckedAllocatedIds.length})`
                ) : (
                  `Allocate Selected Subjects (${selectedSubjectIds.length})`
                )}
              </button>
            </div>
          </form>
        </AdminModal>

        {/* ======================================================== */}
        {/* MODAL 2: EDIT SUBJECT & CLASS ALLOCATION                 */}
        {/* ======================================================== */}
        <AdminModal
          isOpen={isEditModalOpen}
          onClose={() => !editSubmitting && setIsEditModalOpen(false)}
          title={`Edit Subject & Allocation — ${editingAllocation?.subjectName || ''}`}
          maxWidth="max-w-2xl"
        >
          <form onSubmit={handleSaveEditAllocation} className="space-y-5 max-h-[75vh] overflow-y-auto pr-1">
            {editError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center space-x-2 text-rose-800 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{editError}</span>
              </div>
            )}

            {editLockedFields && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start space-x-2.5 text-xs text-amber-900">
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Existing Marks Entered for {currentClassDoc?.className}</p>
                  <p className="mt-0.5">
                    To prevent breaking existing student marks and results, Maximum Marks, Passing Marks, Additional
                    Components, and Subject Type cannot be altered for this class &amp; year.
                    {isAdmin ? ' You may still safely update Subject Name or Subject Code.' : ''}
                  </p>
                </div>
              </div>
            )}

            {/* Admin Subject Master Identity Fields */}
            {isAdmin ? (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Subject Master Details
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Changing code, name, type, or class mappings requires Admin confirmation code
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Subject Code</label>
                    <input
                      type="text"
                      value={editSubjectCode}
                      onChange={(e) => setEditSubjectCode(e.target.value.toUpperCase())}
                      className="w-full px-3 py-1.5 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Subject Name</label>
                    <input
                      type="text"
                      value={editSubjectName}
                      onChange={(e) => setEditSubjectName(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Subject Type {editSubjectHasAnyMarks && <Lock className="inline w-3 h-3 text-amber-600 ml-1" />}
                    </label>
                    <select
                      value={editSubjectType}
                      disabled={editSubjectHasAnyMarks}
                      onChange={(e) => setEditSubjectType(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-500"
                    >
                      <option value="ACADEMIC">Academic (Scholastic)</option>
                      <option value="CO_CURRICULAR">Co-curricular</option>
                    </select>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs text-slate-600 space-y-1">
                <div>
                  Class: <strong className="text-slate-800">{currentClassDoc?.className}</strong> ({targetYear?.yearName})
                </div>
                <div>
                  Subject:{' '}
                  <strong className="text-slate-800">
                    {editingAllocation?.subjectName} ({editingAllocation?.subjectCode})
                  </strong>
                </div>
              </div>
            )}

            {/* Maximum Marks & Passing Marks for Selected Class */}
            <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Class Allocation Settings ({currentClassDoc?.className} — {targetYear?.yearName})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Maximum Marks (Optional) {editLockedFields && <Lock className="inline w-3 h-3 text-amber-600 ml-1" />}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    disabled={editLockedFields}
                    placeholder="Leave blank to use exam default"
                    value={editMaxMarks}
                    onChange={(e) => setEditMaxMarks(sanitizePositiveIntText(e.target.value))}
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-blue-500 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Passing Marks (Optional) {editLockedFields && <Lock className="inline w-3 h-3 text-amber-600 ml-1" />}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    disabled={editLockedFields}
                    placeholder="Leave blank to use school policy"
                    value={editPassingMarks}
                    onChange={(e) => setEditPassingMarks(sanitizePositiveIntText(e.target.value))}
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-blue-500 disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="pt-2">
                <label className="block text-xs font-medium text-slate-700 mb-2">
                  Does this subject have additional components / project work contributing to the final result?
                  {editLockedFields && <Lock className="inline w-3 h-3 text-amber-600 ml-1" />}
                </label>
                <div className="flex items-center space-x-6">
                  <label className="inline-flex items-center space-x-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="radio"
                      name="editHasAdditional"
                      disabled={editLockedFields}
                      checked={!editHasAdditional}
                      onChange={() => setEditHasAdditional(false)}
                      className="text-blue-600 focus:ring-blue-500"
                    />
                    <span>No</span>
                  </label>
                  <label className="inline-flex items-center space-x-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="radio"
                      name="editHasAdditional"
                      disabled={editLockedFields}
                      checked={editHasAdditional}
                      onChange={() => setEditHasAdditional(true)}
                      className="text-blue-600 focus:ring-blue-500"
                    />
                    <span>Yes</span>
                  </label>
                </div>
              </div>

              {editHasAdditional && (
                <div className="p-3.5 bg-amber-50/50 border border-amber-200 rounded-lg space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-900 uppercase tracking-wider">Components List</span>
                    <span className="text-xs font-bold text-amber-800">
                      Total: {editComponents.reduce((sum, c) => sum + (Number(c.maximumMarks) || 0), 0)} Marks
                    </span>
                  </div>

                  <div className="space-y-2">
                    {editComponents.map((comp, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          disabled={editLockedFields}
                          placeholder="Component Name"
                          value={comp.componentName}
                          onChange={(e) => handleEditComponentFieldChange(idx, 'componentName', e.target.value)}
                          className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:ring-1 focus:ring-blue-500 disabled:bg-slate-100"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          disabled={editLockedFields}
                          placeholder="Marks"
                          value={comp.maximumMarks}
                          onChange={(e) =>
                            handleEditComponentFieldChange(idx, 'maximumMarks', sanitizePositiveIntText(e.target.value))
                          }
                          className="w-20 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:ring-1 focus:ring-blue-500 font-bold disabled:bg-slate-100"
                        />
                        {!editLockedFields && (
                          <button
                            type="button"
                            onClick={() => handleEditRemoveComponent(idx)}
                            disabled={editComponents.length === 1}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded disabled:opacity-30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {!editLockedFields && (
                    <button
                      type="button"
                      onClick={handleEditAddComponent}
                      className="inline-flex items-center text-xs font-semibold text-blue-600 hover:text-blue-800"
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" /> Add Component
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Admin Multi-Class Mappings */}
            {isAdmin && editClassMappings.length > 0 && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Class Mappings in {targetYear?.yearName}
                </div>
                {loadingEditContext ? (
                  <div className="text-xs text-slate-500 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading class mappings...
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {editClassMappings.map((m) => {
                      const isCurrentClass = String(m.classRef) === String(selectedClassId);
                      const disabled = isCurrentClass || (m.hasRecordedMarks && m.isMapped);
                      return (
                        <label
                          key={m.classRef}
                          className={`flex items-center space-x-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                            m.isMapped
                              ? 'bg-blue-50 border-blue-200 text-blue-900 font-semibold'
                              : 'bg-white border-slate-200 text-slate-600'
                          } ${disabled ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(m.isMapped)}
                            disabled={disabled}
                            onChange={() => handleToggleOtherClassMapping(m.classRef)}
                            className="w-3.5 h-3.5 text-blue-600 rounded border-slate-300"
                          />
                          <span className="truncate">{m.className}</span>
                          {m.hasRecordedMarks && <Lock className="w-3 h-3 text-amber-600 shrink-0" />}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end space-x-3 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                disabled={editSubmitting}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSubmitting}
                className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs"
              >
                {editSubmitting ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
                Save Changes
              </button>
            </div>
          </form>
        </AdminModal>

        {/* ======================================================== */}
        {/* MODAL 3: CONFIRM DEALLOCATION WITH AFFECTED ITEMS        */}
        {/* ======================================================== */}
        <AdminModal
          isOpen={deallocatePreviewModal.isOpen}
          onClose={() =>
            !deallocatePreviewModal.submitting &&
            setDeallocatePreviewModal((prev) => ({ ...prev, isOpen: false }))
          }
          title={
            deallocatePreviewModal.mode === 'ALL'
              ? `Confirm Deallocate All Subjects — ${currentClassDoc?.className || ''}`
              : 'Confirm Subject Deallocation'
          }
          maxWidth="max-w-lg"
        >
          <div className="space-y-4">
            {deallocatePreviewModal.error && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 font-medium">
                {deallocatePreviewModal.error}
              </div>
            )}

            {deallocatePreviewModal.loading ? (
              <div className="py-8 text-center text-slate-500 text-xs">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600 mx-auto mb-2" />
                Checking affected teacher assignments, exam configs, and marks records...
              </div>
            ) : (
              <>
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl space-y-2 text-xs text-rose-900">
                  <div className="flex items-start space-x-2.5">
                    <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">
                        {deallocatePreviewModal.subjects.length} Subject(s) will be removed from{' '}
                        {currentClassDoc?.className} ({targetYear?.yearName}):
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {deallocatePreviewModal.subjects.map((sub) => (
                          <span
                            key={sub.allocationId}
                            className="inline-flex items-center px-2 py-0.5 rounded bg-white border border-rose-200 font-semibold text-rose-900"
                          >
                            {sub.subjectName} ({sub.subjectCode})
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Affected Items Summary */}
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-2.5">
                  <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                    Impact Summary
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-slate-700">
                    <div className="bg-white p-2 rounded border border-slate-200">
                      Active Teacher Assignments:{' '}
                      <strong className="text-slate-900">
                        {deallocatePreviewModal.activeTeacherAssignments.length}
                      </strong>{' '}
                      <span className="text-[11px] text-slate-500">(will be deactivated &amp; notified)</span>
                    </div>
                    <div className="bg-white p-2 rounded border border-slate-200">
                      Exam Configurations:{' '}
                      <strong className="text-slate-900">{deallocatePreviewModal.examConfigsCount}</strong>
                    </div>
                    <div className="bg-white p-2 rounded border border-slate-200">
                      Entered Marks Entries:{' '}
                      <strong className="text-emerald-700">{deallocatePreviewModal.enteredMarksCount}</strong>{' '}
                      <span className="text-[11px] text-emerald-700 font-semibold">(Preserved)</span>
                    </div>
                    <div className="bg-white p-2 rounded border border-slate-200">
                      Submitted Marksheet Records:{' '}
                      <strong className="text-emerald-700">{deallocatePreviewModal.submissionsCount}</strong>{' '}
                      <span className="text-[11px] text-emerald-700 font-semibold">(Preserved)</span>
                    </div>
                  </div>

                  {deallocatePreviewModal.activeTeacherAssignments.length > 0 && (
                    <div className="pt-1">
                      <p className="font-semibold text-slate-700 mb-1">
                        Affected Teacher Assignments (each teacher receives one consolidated email):
                      </p>
                      <ul className="max-h-28 overflow-y-auto space-y-1 bg-white p-2 rounded border border-slate-200">
                        {deallocatePreviewModal.activeTeacherAssignments.map((a) => (
                          <li key={a._id} className="text-[11px] text-slate-700">
                            • <strong>{a.subjectName}</strong> ({a.sectionName}) — {a.teacherName}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <p className="text-[11px] text-emerald-800 font-semibold bg-emerald-50 border border-emerald-200 p-2 rounded-lg">
                    Entered student marks, exam records, and historical marksheets will NOT be deleted.
                  </p>
                </div>
              </>
            )}

            <div className="flex items-center justify-end space-x-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setDeallocatePreviewModal((prev) => ({ ...prev, isOpen: false }))}
                disabled={deallocatePreviewModal.submitting}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeallocate}
                disabled={
                  deallocatePreviewModal.loading ||
                  deallocatePreviewModal.submitting ||
                  deallocatePreviewModal.subjects.length === 0
                }
                className="inline-flex items-center space-x-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-xs disabled:opacity-60 cursor-pointer"
              >
                {deallocatePreviewModal.submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Deallocating...</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Confirm Deallocate ({deallocatePreviewModal.subjects.length})</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </AdminModal>

        {/* Admin OTP Confirmation Modal for Subject Master Edits */}
        <ConfirmationCodeModal
          isOpen={confirmModal.isOpen}
          onClose={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
          action={confirmModal.action}
          recordType="SUBJECT"
          targetRecordId={confirmModal.targetRecordId}
          targetLabel={confirmModal.targetLabel}
          onVerify={(code) => confirmModal.onConfirmWithCode?.(code)}
        />
      </div>
    </DashboardLayout>
  );
};

export default SubjectAllocationPage;
