import React, { useState, useEffect, useMemo } from 'react';
import DashboardLayout from '../../components/DashboardLayout';
import AdminPageHeader from '../../components/admin/AdminPageHeader';
import AdminDataTable from '../../components/admin/AdminDataTable';
import AdminPagination from '../../components/admin/AdminPagination';
import AdminModal from '../../components/admin/AdminModal';
import StatusBadge from '../../components/admin/StatusBadge';
import FailedEmailRetryBanner from '../../components/FailedEmailRetryBanner';
import ConfirmActionModal from '../../components/ConfirmActionModal';
import SearchableTeacherSelect from '../../components/admin/SearchableTeacherSelect';
import { useAcademicYear } from '../../context/AcademicYearContext';
import api from '../../services/api';
import {
  Users,
  Plus,
  Edit2,
  CheckCircle,
  XCircle,
  AlertCircle,
  Loader2,
  Calendar,
  BookOpen,
  Search,
  Filter,
  UserMinus,
  Grid,
  List,
  Save,
  RotateCcw,
  CheckSquare,
  Layers
} from 'lucide-react';

const TeacherAssignmentPage = () => {
  const { selectedYear } = useAcademicYear();

  // View Mode: Primary Matrix Grid ('GRID') vs All Assignments List ('LIST')
  const [viewMode, setViewMode] = useState('GRID');

  // Shared Dropdowns
  const [classes, setClasses] = useState([]);
  const [allTeachers, setAllTeachers] = useState([]);
  const [alert, setAlert] = useState({ type: '', message: '' });
  const [emailFailures, setEmailFailures] = useState([]);

  // =====================================================
  // GRID VIEW STATE (Section 6.5)
  // =====================================================
  const [gridClassId, setGridClassId] = useState('');
  const [loadingGrid, setLoadingGrid] = useState(false);
  const [savingGrid, setSavingGrid] = useState(false);
  const [gridData, setGridData] = useState({
    academicYear: null,
    selectedClass: null,
    sections: [],
    subjects: [],
    teachers: [],
    cells: {}
  });
  const [originalMap, setOriginalMap] = useState({});
  const [draftMap, setDraftMap] = useState({});
  const [rowBulkTeacher, setRowBulkTeacher] = useState({}); // { [classSubjectId]: empId }

  // =====================================================
  // LIST VIEW & LEGACY MODAL STATES
  // =====================================================
  const [assignments, setAssignments] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [filterClassId, setFilterClassId] = useState('ALL');
  const [filterSectionId, setFilterSectionId] = useState('ALL');
  const [filterTeacherId, setFilterTeacherId] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [classSectionsList, setClassSectionsList] = useState([]);
  const [pagination, setPagination] = useState({
    currentPage: 1,
    totalPages: 1,
    totalRecords: 0,
    limit: 10
  });

  // Assign Single Modal
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [modalClassId, setModalClassId] = useState('');
  const [modalSectionId, setModalSectionId] = useState('');
  const [modalClassSubjectId, setModalClassSubjectId] = useState('');
  const [modalTeacherEmpId, setModalTeacherEmpId] = useState('');
  const [modalSections, setModalSections] = useState([]);
  const [modalAllocatedSubjects, setModalAllocatedSubjects] = useState([]);
  const [modalTeachers, setModalTeachers] = useState([]);
  const [loadingModalOptions, setLoadingModalOptions] = useState(false);
  const [assignSubmitting, setAssignSubmitting] = useState(false);
  const [assignError, setAssignError] = useState('');

  // Reassign Modal
  const [isReassignModalOpen, setIsReassignModalOpen] = useState(false);
  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [reassignTeacherEmpId, setReassignTeacherEmpId] = useState('');
  const [reassignSubmitting, setReassignSubmitting] = useState(false);
  const [reassignError, setReassignError] = useState('');

  // Deallocate Modal & Status Toggle
  const [deallocateTarget, setDeallocateTarget] = useState(null);
  const [deallocating, setDeallocating] = useState(false);
  const [togglingId, setTogglingId] = useState(null);
  const [confirmState, setConfirmState] = useState({
    isOpen: false,
    title: '',
    message: '',
    details: [],
    confirmLabel: 'Confirm',
    tone: 'amber',
    onConfirm: null
  });

  // Load initial classes and eligible teachers once
  useEffect(() => {
    fetchInitialDropdowns();
  }, []);

  // Load Grid when selectedYear or gridClassId changes
  useEffect(() => {
    if (viewMode === 'GRID' && selectedYear?._id && gridClassId) {
      fetchClassGrid(selectedYear._id, gridClassId);
    }
  }, [viewMode, selectedYear?._id, gridClassId]);

  // Load List View when active & filters change
  useEffect(() => {
    if (viewMode === 'LIST' && selectedYear?._id) {
      fetchAssignments(1);
    }
  }, [viewMode, selectedYear?._id, filterClassId, filterSectionId, filterTeacherId, filterStatus, search]);

  // Load sections for List View filter
  useEffect(() => {
    if (filterClassId && filterClassId !== 'ALL') {
      fetchSectionsForFilter(filterClassId);
    } else {
      setClassSectionsList([]);
      setFilterSectionId('ALL');
    }
  }, [filterClassId]);

  // Load modal options when modal class changes
  useEffect(() => {
    if (isAssignModalOpen && modalClassId && selectedYear?._id) {
      fetchModalOptions(modalClassId);
    }
  }, [modalClassId, isAssignModalOpen]);

  const fetchInitialDropdowns = async () => {
    try {
      const [classRes, teacherRes] = await Promise.all([
        api.get('/admin/classes?status=ACTIVE&limit=100'),
        api.get('/admin/teachers')
      ]);

      if (classRes.success && classRes.classes) {
        setClasses(classRes.classes);
        if (classRes.classes.length > 0 && !gridClassId) {
          setGridClassId(classRes.classes[0]._id);
        }
      }
      if (teacherRes.success && teacherRes.teachers) {
        const mapped = teacherRes.teachers.map((t) => ({
          ...t,
          employeeId: String(t.employeeId)
        }));
        setAllTeachers(mapped);
        setModalTeachers(mapped);
      }
    } catch (err) {
      setAlert({ type: 'error', message: 'Failed to load classes and teachers: ' + err.message });
    }
  };

  // =====================================================
  // GRID VIEW LOGIC
  // =====================================================
  const fetchClassGrid = async (yearId, clsId) => {
    setLoadingGrid(true);
    try {
      const res = await api.get(
        `/admin/teacher-assignments/grid?academicYearRef=${yearId}&classRef=${clsId}`
      );
      if (res.success) {
        const sections = res.sections || [];
        const subjects = res.subjects || [];
        const cells = res.cells || {};
        const teachers = (res.teachers || []).map((t) => ({
          ...t,
          employeeId: String(t.employeeId)
        }));

        const initialMap = {};
        subjects.forEach((sub) => {
          sections.forEach((sec) => {
            const key = `${sub._id}_${sec._id}`;
            initialMap[key] = cells[key]?.teacherEmployeeId ? String(cells[key].teacherEmployeeId) : '';
          });
        });

        setGridData({
          academicYear: res.academicYear || null,
          selectedClass: res.selectedClass || null,
          sections,
          subjects,
          teachers,
          cells
        });
        setOriginalMap(initialMap);
        setDraftMap({ ...initialMap });
        setRowBulkTeacher({});
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.message || 'Failed to load assignment grid.' });
    } finally {
      setLoadingGrid(false);
    }
  };

  const pendingUpdates = useMemo(() => {
    const updates = [];
    gridData.subjects.forEach((sub) => {
      gridData.sections.forEach((sec) => {
        const key = `${sub._id}_${sec._id}`;
        const orig = originalMap[key] || '';
        const draft = draftMap[key] || '';
        if (orig !== draft) {
          updates.push({
            key,
            classSubjectRef: sub._id,
            sectionRef: sec._id,
            teacherEmployeeId: draft,
            wasAssigned: Boolean(orig),
            willBeAssigned: Boolean(draft)
          });
        }
      });
    });
    return updates;
  }, [gridData.subjects, gridData.sections, originalMap, draftMap]);

  const gridStats = useMemo(() => {
    const total = gridData.subjects.length * gridData.sections.length;
    let assigned = 0;
    let unassigned = 0;
    gridData.subjects.forEach((sub) => {
      gridData.sections.forEach((sec) => {
        const val = draftMap[`${sub._id}_${sec._id}`] || '';
        if (val) assigned += 1;
        else unassigned += 1;
      });
    });

    let toAssign = 0;
    let toReassign = 0;
    let toClear = 0;
    pendingUpdates.forEach((u) => {
      if (!u.wasAssigned && u.willBeAssigned) toAssign += 1;
      else if (u.wasAssigned && u.willBeAssigned) toReassign += 1;
      else if (u.wasAssigned && !u.willBeAssigned) toClear += 1;
    });

    return { total, assigned, unassigned, toAssign, toReassign, toClear };
  }, [gridData.subjects, gridData.sections, draftMap, pendingUpdates]);

  const handleCellChange = (key, employeeId) => {
    setDraftMap((prev) => ({
      ...prev,
      [key]: employeeId ? String(employeeId) : ''
    }));
  };

  const handleApplyTeacherToRow = (subjectId) => {
    const selectedEmpId = rowBulkTeacher[subjectId];
    if (selectedEmpId === undefined) return;
    setDraftMap((prev) => {
      const next = { ...prev };
      gridData.sections.forEach((sec) => {
        next[`${subjectId}_${sec._id}`] = selectedEmpId ? String(selectedEmpId) : '';
      });
      return next;
    });
  };

  const handleResetGrid = () => {
    setDraftMap({ ...originalMap });
    setRowBulkTeacher({});
  };

  const handleClassSwitch = (nextClassId) => {
    if (nextClassId === gridClassId) return;
    if (pendingUpdates.length > 0) {
      setConfirmState({
        isOpen: true,
        title: 'Discard Unsaved Grid Changes?',
        message: `You have ${pendingUpdates.length} unsaved teacher assignment change(s) on this class grid.`,
        details: ['Switching classes now will discard your unsaved draft selections.'],
        confirmLabel: 'Discard & Switch Class',
        tone: 'amber',
        onConfirm: () => {
          setConfirmState((prev) => ({ ...prev, isOpen: false }));
          setGridClassId(nextClassId);
        }
      });
      return;
    }
    setGridClassId(nextClassId);
  };

  const handleModeSwitch = (nextMode) => {
    if (nextMode === viewMode) return;
    if (viewMode === 'GRID' && pendingUpdates.length > 0) {
      setConfirmState({
        isOpen: true,
        title: 'Discard Unsaved Grid Changes?',
        message: `You have ${pendingUpdates.length} unsaved grid change(s). Discard changes and switch view?`,
        details: ['Click Save All first if you want to keep your changes.'],
        confirmLabel: 'Discard & Switch View',
        tone: 'amber',
        onConfirm: () => {
          setConfirmState((prev) => ({ ...prev, isOpen: false }));
          setViewMode(nextMode);
        }
      });
      return;
    }
    setViewMode(nextMode);
  };

  const handleSaveGrid = async () => {
    if (!selectedYear?._id || !gridClassId || pendingUpdates.length === 0) return;
    setSavingGrid(true);
    setAlert({ type: '', message: '' });
    try {
      const res = await api.post('/admin/teacher-assignments/grid/save', {
        academicYearRef: selectedYear._id,
        classRef: gridClassId,
        updates: pendingUpdates.map(({ classSubjectRef, sectionRef, teacherEmployeeId }) => ({
          classSubjectRef,
          sectionRef,
          teacherEmployeeId
        }))
      });

      if (res.success) {
        setAlert({
          type: 'success',
          message:
            res.message ||
            'All teacher assignments saved! Each affected teacher was notified with a consolidated summary.'
        });
        if (Array.isArray(res.emailFailures) && res.emailFailures.length > 0) {
          setEmailFailures((prev) => [...res.emailFailures, ...prev]);
        }
        await fetchClassGrid(selectedYear._id, gridClassId);
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.message || 'Failed to save assignment grid.' });
    } finally {
      setSavingGrid(false);
    }
  };

  // =====================================================
  // LIST VIEW LOGIC
  // =====================================================
  const fetchSectionsForFilter = async (classId) => {
    try {
      const res = await api.get(`/admin/sections?classId=${classId}&status=ACTIVE&limit=100`);
      if (res.success && res.sections) {
        setClassSectionsList(res.sections);
      }
    } catch (err) {
      console.warn('[TeacherAssignment] Error fetching filter sections:', err.message);
    }
  };

  const fetchAssignments = async (page = 1) => {
    if (!selectedYear?._id) return;
    setLoadingList(true);
    try {
      const params = new URLSearchParams({
        academicYearRef: selectedYear._id,
        page: page.toString(),
        limit: '10'
      });

      if (filterClassId && filterClassId !== 'ALL') params.append('classRef', filterClassId);
      if (filterSectionId && filterSectionId !== 'ALL') params.append('sectionRef', filterSectionId);
      if (filterTeacherId && filterTeacherId !== 'ALL') params.append('teacherId', filterTeacherId);
      if (filterStatus && filterStatus !== 'ALL') params.append('status', filterStatus);
      if (search && search.trim()) params.append('search', search.trim());

      const res = await api.get(`/admin/teacher-assignments?${params.toString()}`);
      if (res.success) {
        setAssignments(res.assignments || []);
        setPagination(res.pagination || { currentPage: 1, totalPages: 1, totalRecords: 0, limit: 10 });
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setLoadingList(false);
    }
  };

  const fetchModalOptions = async (classId) => {
    setLoadingModalOptions(true);
    setAssignError('');
    try {
      const res = await api.get(
        `/admin/teacher-assignments/eligible-options?academicYearRef=${selectedYear._id}&classRef=${classId}`
      );
      if (res.success) {
        setModalSections(res.sections || []);
        setModalAllocatedSubjects(res.allocatedSubjects || []);
        if (res.teachers) {
          setModalTeachers(
            res.teachers.map((t) => ({ ...t, employeeId: String(t.employeeId) }))
          );
        }

        if (res.sections && res.sections.length > 0) {
          setModalSectionId(res.sections[0]._id);
        } else {
          setModalSectionId('');
        }

        if (res.allocatedSubjects && res.allocatedSubjects.length > 0) {
          setModalClassSubjectId(res.allocatedSubjects[0]._id);
        } else {
          setModalClassSubjectId('');
        }
      }
    } catch (err) {
      setAssignError('Failed to load class options: ' + err.message);
    } finally {
      setLoadingModalOptions(false);
    }
  };

  const handleOpenAssignModal = () => {
    if (!selectedYear?._id) {
      setAlert({ type: 'error', message: 'Please select an Academic Year from the header dropdown.' });
      return;
    }
    setAssignError('');
    const initialClassId = gridClassId || (classes.length > 0 ? classes[0]._id : '');
    setModalClassId(initialClassId);
    setModalSectionId('');
    setModalClassSubjectId('');
    setModalTeacherEmpId(modalTeachers.length > 0 ? String(modalTeachers[0].employeeId) : '');
    setIsAssignModalOpen(true);
  };

  const handleSaveAssignment = async (e) => {
    e.preventDefault();
    setAssignError('');

    if (!modalClassId) {
      setAssignError('Please select a class.');
      return;
    }
    if (!modalSectionId) {
      setAssignError('Please select a section.');
      return;
    }
    if (!modalClassSubjectId) {
      setAssignError('Please select an allocated subject.');
      return;
    }
    if (!modalTeacherEmpId) {
      setAssignError('Please select a teacher.');
      return;
    }

    setAssignSubmitting(true);
    try {
      const res = await api.post('/admin/teacher-assignments', {
        academicYearRef: selectedYear._id,
        classRef: modalClassId,
        sectionRef: modalSectionId,
        classSubjectRef: modalClassSubjectId,
        teacherEmployeeId: modalTeacherEmpId
      });

      if (res.success) {
        setAlert({
          type: 'success',
          message: res.message || 'Teacher assigned to subject successfully.'
        });
        if (Array.isArray(res.emailFailures) && res.emailFailures.length > 0) {
          setEmailFailures((prev) => [...res.emailFailures, ...prev]);
        }
        setIsAssignModalOpen(false);
        if (viewMode === 'GRID' && gridClassId) {
          fetchClassGrid(selectedYear._id, gridClassId);
        } else {
          fetchAssignments(pagination.currentPage);
        }
      }
    } catch (err) {
      setAssignError(err.message);
    } finally {
      setAssignSubmitting(false);
    }
  };

  const handleOpenReassignModal = (assignment) => {
    setSelectedAssignment(assignment);
    setReassignTeacherEmpId('');
    setReassignError('');
    setIsReassignModalOpen(true);
  };

  const handleSaveReassignment = async (e) => {
    e.preventDefault();
    setReassignError('');

    if (!reassignTeacherEmpId) {
      setReassignError('Please select the replacement teacher.');
      return;
    }

    setReassignSubmitting(true);
    try {
      const res = await api.put(`/admin/teacher-assignments/${selectedAssignment._id}`, {
        newTeacherEmployeeId: reassignTeacherEmpId
      });

      if (res.success) {
        setAlert({
          type: 'success',
          message: res.message || 'Teacher reassigned successfully. Both outgoing and incoming teachers were notified.'
        });
        if (Array.isArray(res.emailFailures) && res.emailFailures.length > 0) {
          setEmailFailures((prev) => [...res.emailFailures, ...prev]);
        }
        setIsReassignModalOpen(false);
        fetchAssignments(pagination.currentPage);
      }
    } catch (err) {
      setReassignError(err.message);
    } finally {
      setReassignSubmitting(false);
    }
  };

  const handleConfirmDeallocate = async () => {
    if (!deallocateTarget) return;
    setDeallocating(true);
    try {
      const res = await api.post(`/admin/teacher-assignments/${deallocateTarget._id}/deallocate`, {
        reason: 'Deallocated via Teacher Assignment Console'
      });
      if (res.success) {
        setAlert({
          type: 'success',
          message: res.message || 'Teacher assignment deallocated. Historical marks and results have been preserved.'
        });
        if (Array.isArray(res.emailFailures) && res.emailFailures.length > 0) {
          setEmailFailures((prev) => [...res.emailFailures, ...prev]);
        }
        setDeallocateTarget(null);
        fetchAssignments(pagination.currentPage);
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.message || 'Failed to deallocate teacher assignment.' });
    } finally {
      setDeallocating(false);
    }
  };

  const handleToggleStatus = (assignment) => {
    const nextStatus = assignment.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const confirmMsg =
      nextStatus === 'INACTIVE'
        ? `Deactivate ${assignment.teacherName}'s assignment to ${assignment.subjectName} in ${assignment.className} ${assignment.sectionName}?`
        : `Activate ${assignment.teacherName}'s assignment in ${assignment.className} ${assignment.sectionName}?`;

    setConfirmState({
      isOpen: true,
      title: nextStatus === 'INACTIVE' ? 'Deactivate Teacher Assignment' : 'Activate Teacher Assignment',
      message: confirmMsg,
      details:
        nextStatus === 'INACTIVE'
          ? ['Historical marks and results are never deleted.', 'You can re-activate this assignment later.']
          : ['The teacher will regain marks entry access for this class and subject.'],
      confirmLabel: nextStatus === 'INACTIVE' ? 'Deactivate' : 'Activate',
      tone: nextStatus === 'INACTIVE' ? 'danger' : 'primary',
      onConfirm: async () => {
        setTogglingId(assignment._id);
        try {
          const res = await api.patch(`/admin/teacher-assignments/${assignment._id}/status`, {
            status: nextStatus
          });
          if (res.success) {
            setAlert({
              type: 'success',
              message: `Assignment status changed to ${nextStatus}.`
            });
            setConfirmState((prev) => ({ ...prev, isOpen: false }));
            fetchAssignments(pagination.currentPage);
          }
        } finally {
          setTogglingId(null);
        }
      }
    });
  };

  const columns = [
    {
      header: 'Class & Section',
      accessor: 'className',
      render: (item) => (
        <div>
          <span className="font-semibold text-slate-900">{item.className}</span>
          <span className="ml-2 font-mono text-xs px-2 py-0.5 bg-blue-50 text-blue-800 rounded border border-blue-200 font-bold">
            Section {item.sectionCode}
          </span>
        </div>
      )
    },
    {
      header: 'Subject',
      accessor: 'subjectName',
      render: (item) => (
        <div>
          <div className="flex items-center space-x-2">
            <span className="font-mono text-xs font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
              {item.subjectCode}
            </span>
            <span className="font-semibold text-slate-900">{item.subjectName}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {item.subjectType === 'ACADEMIC' ? 'Academic' : 'Co-curricular'}
          </div>
        </div>
      )
    },
    {
      header: 'Assigned Teacher',
      accessor: 'teacherName',
      render: (item) => (
        <div>
          <div className="flex items-center space-x-2">
            <span className="font-semibold text-slate-900">{item.teacherName}</span>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-indigo-50 text-indigo-700 border-indigo-200">
              {item.teacherUserId}
            </span>
          </div>
        </div>
      )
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
            onClick={() => handleOpenReassignModal(item)}
            className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
            title="Reassign Teacher"
          >
            <Edit2 className="w-4 h-4" />
          </button>
          {item.status === 'ACTIVE' && (
            <button
              type="button"
              onClick={() => setDeallocateTarget(item)}
              className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
              title="Deallocate Teacher Assignment"
            >
              <UserMinus className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => handleToggleStatus(item)}
            disabled={togglingId === item._id}
            className={`inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
              item.status === 'ACTIVE'
                ? 'text-slate-600 bg-slate-50 hover:bg-slate-100 border-slate-200'
                : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
            }`}
          >
            {togglingId === item._id ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : item.status === 'ACTIVE' ? (
              <XCircle className="w-3.5 h-3.5" />
            ) : (
              <CheckCircle className="w-3.5 h-3.5" />
            )}
            <span>{item.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}</span>
          </button>
        </div>
      )
    }
  ];

  const activeGridClassDoc = classes.find((c) => c._id === gridClassId);

  return (
    <DashboardLayout>
      <div className="space-y-6 pb-20">
        {/* Page Header + View Switcher */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Teacher Assignment to Subjects
            </h1>
            <p className="mt-1 text-sm text-slate-500 max-w-2xl">
              Assign and manage subject teachers across all sections of a class in one grid. Affected teachers receive one consolidated summary email and in-app notification on save.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => handleModeSwitch('GRID')}
                className={`inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  viewMode === 'GRID'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
                <span>Class Assignment Grid</span>
              </button>
              <button
                type="button"
                onClick={() => handleModeSwitch('LIST')}
                className={`inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  viewMode === 'LIST'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>All Assignments List</span>
              </button>
            </div>

            {viewMode === 'LIST' && (
              <button
                type="button"
                onClick={handleOpenAssignModal}
                className="inline-flex items-center space-x-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>+ Assign Teacher</span>
              </button>
            )}
          </div>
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

        {/* ===================================================== */}
        {/* GRID VIEW (PRIMARY)                                   */}
        {/* ===================================================== */}
        {viewMode === 'GRID' && (
          <div className="space-y-5">
            {/* Top Controls & Summary Card */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                {/* Academic Year Info */}
                <div className="flex items-center space-x-3 bg-indigo-50/60 border border-indigo-100 rounded-xl p-3">
                  <div className="p-2 bg-indigo-600 text-white rounded-lg shrink-0">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-[11px] font-bold text-indigo-900 uppercase tracking-wider">
                      Selected Academic Year
                    </p>
                    <p className="text-sm font-bold text-slate-900">
                      {selectedYear?.yearName || (
                        <span className="text-amber-700 italic">No Academic Year Selected</span>
                      )}
                      {selectedYear?.isCurrent && (
                        <span className="ml-2 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          Active
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                {/* Class Selector */}
                <div className="flex items-center space-x-3">
                  <label
                    htmlFor="grid-class-select"
                    className="text-xs font-bold uppercase tracking-wider text-slate-700 shrink-0"
                  >
                    Select Class:
                  </label>
                  <select
                    id="grid-class-select"
                    value={gridClassId}
                    onChange={(e) => handleClassSwitch(e.target.value)}
                    disabled={classes.length === 0 || loadingGrid || savingGrid}
                    className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm font-semibold text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  >
                    {classes.length === 0 ? (
                      <option value="">No Active Classes Found</option>
                    ) : (
                      classes.map((cls) => (
                        <option key={cls._id} value={cls._id}>
                          {cls.className} ({cls.classCode}) — {cls.actualSectionsCount ?? cls.plannedSections ?? cls.numberOfSections ?? 0} Section(s)
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {/* Grid Status Chips */}
              {!loadingGrid && activeGridClassDoc && (
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                      <Layers className="w-3.5 h-3.5 mr-1.5 text-slate-500" />
                      Total Slots: <strong className="ml-1 text-slate-900">{gridStats.total}</strong>
                    </span>
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                      <CheckCircle className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
                      Assigned: <strong className="ml-1">{gridStats.assigned}</strong>
                    </span>
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-lg font-semibold ${
                        gridStats.unassigned > 0
                          ? 'bg-amber-50 border border-amber-300 text-amber-900'
                          : 'bg-slate-50 border border-slate-200 text-slate-600'
                      }`}
                    >
                      <AlertCircle className="w-3.5 h-3.5 mr-1.5 text-amber-600" />
                      Unassigned: <strong className="ml-1">{gridStats.unassigned}</strong>
                    </span>
                    {pendingUpdates.length > 0 && (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-300 text-blue-900 font-bold">
                        Pending Changes: {pendingUpdates.length}
                      </span>
                    )}
                  </div>

                  {/* Quick Legend */}
                  <div className="flex items-center gap-3 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-amber-100 border border-amber-400 inline-block" />
                      Unassigned
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-blue-100 border border-blue-500 inline-block" />
                      Unsaved Change
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Matrix Table */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
              {loadingGrid ? (
                <div className="py-16 text-center text-slate-500">
                  <Loader2 className="w-7 h-7 animate-spin text-blue-600 mx-auto mb-2" />
                  <p className="text-sm font-medium">Loading assignment grid for {activeGridClassDoc?.className || 'class'}...</p>
                </div>
              ) : gridData.sections.length === 0 ? (
                <div className="py-12 px-6 text-center text-slate-500 text-sm">
                  No active sections exist for <strong>{activeGridClassDoc?.className || 'this class'}</strong>. Create sections in <strong>Section Management</strong> first.
                </div>
              ) : gridData.subjects.length === 0 ? (
                <div className="py-12 px-6 text-center text-slate-500 text-sm">
                  No subjects have been allocated to <strong>{activeGridClassDoc?.className || 'this class'}</strong> for{' '}
                  <strong>{selectedYear?.yearName}</strong>. Allocate subjects in <strong>Subject Allocation</strong> first.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="sticky left-0 z-20 bg-slate-50 px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-700 border-r border-slate-200 min-w-[210px]">
                          Subject
                        </th>
                        <th className="px-3 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-700 border-r border-slate-200 min-w-[250px] bg-slate-100/70">
                          Apply to All Sections
                        </th>
                        {gridData.sections.map((sec) => (
                          <th
                            key={sec._id}
                            className="px-3 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-700 border-r border-slate-200 last:border-r-0 min-w-[210px]"
                          >
                            <div className="flex items-center justify-between">
                              <span>{sec.sectionName || `Section ${sec.sectionCode}`}</span>
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                {sec.sectionCode}
                              </span>
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {gridData.subjects.map((sub) => {
                        const rowTeacher = rowBulkTeacher[sub._id] ?? '';
                        return (
                          <tr key={sub._id} className="hover:bg-slate-50/40 transition-colors">
                            {/* Frozen Subject Column */}
                            <td className="sticky left-0 z-10 bg-white px-4 py-3 border-r border-slate-200 align-top">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 bg-slate-100 text-slate-800 border border-slate-200 rounded">
                                  {sub.subjectCode}
                                </span>
                                <span className="text-xs font-bold text-slate-900">{sub.subjectName}</span>
                              </div>
                              <div className="mt-1 flex items-center gap-1.5">
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                                    sub.subjectType === 'ACADEMIC'
                                      ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                      : 'bg-purple-50 text-purple-700 border border-purple-200'
                                  }`}
                                >
                                  {sub.subjectType === 'ACADEMIC' ? 'Academic' : 'Co-curricular'}
                                </span>
                                {sub.hasAdditionalComponents && (
                                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                    +{sub.totalAdditionalMarks}M
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Row Bulk "Apply to all sections" Column */}
                            <td className="px-3 py-3 border-r border-slate-200 bg-slate-50/60 align-middle">
                              <div className="flex items-center gap-1.5">
                                <div className="flex-1 min-w-0">
                                  <SearchableTeacherSelect
                                    compact
                                    teachers={gridData.teachers}
                                    value={rowTeacher}
                                    onChange={(val) =>
                                      setRowBulkTeacher((prev) => ({ ...prev, [sub._id]: val }))
                                    }
                                    placeholder="Pick for all..."
                                    disabled={savingGrid}
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleApplyTeacherToRow(sub._id)}
                                  disabled={savingGrid || rowBulkTeacher[sub._id] === undefined}
                                  className="px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors disabled:opacity-40 shrink-0 cursor-pointer"
                                  title="Apply this teacher to every section for this subject"
                                >
                                  Apply
                                </button>
                              </div>
                            </td>

                            {/* Section Teacher Cells */}
                            {gridData.sections.map((sec) => {
                              const key = `${sub._id}_${sec._id}`;
                              const origEmpId = originalMap[key] || '';
                              const draftEmpId = draftMap[key] || '';
                              const isModified = origEmpId !== draftEmpId;
                              const highlightState = isModified
                                ? 'modified'
                                : !draftEmpId
                                ? 'unassigned'
                                : 'assigned';

                              return (
                                <td key={sec._id} className="px-3 py-3 border-r border-slate-200 last:border-r-0 align-middle">
                                  <SearchableTeacherSelect
                                    compact
                                    teachers={gridData.teachers}
                                    value={draftEmpId}
                                    onChange={(val) => handleCellChange(key, val)}
                                    placeholder="Unassigned"
                                    disabled={savingGrid}
                                    highlightState={highlightState}
                                  />
                                  {isModified && (
                                    <p className="mt-1 text-[10px] font-semibold text-blue-700">
                                      {draftEmpId ? (origEmpId ? 'Will reassign' : 'Will assign') : 'Will unassign'}
                                    </p>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Sticky Save All Bar */}
            {gridData.sections.length > 0 && gridData.subjects.length > 0 && (
              <div
                className={`sticky bottom-4 z-30 rounded-xl border p-4 shadow-lg transition-all flex flex-wrap items-center justify-between gap-3 ${
                  pendingUpdates.length > 0
                    ? 'bg-slate-900 border-slate-700 text-white'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                <div className="flex items-center space-x-3 text-xs">
                  <CheckSquare className={`w-5 h-5 shrink-0 ${pendingUpdates.length > 0 ? 'text-blue-400' : 'text-emerald-600'}`} />
                  {pendingUpdates.length > 0 ? (
                    <div>
                      <p className="font-bold text-sm">
                        {pendingUpdates.length} Unsaved Change(s) Ready to Save
                      </p>
                      <p className="text-slate-300 text-[11px]">
                        {gridStats.toAssign} assign • {gridStats.toReassign} reassign • {gridStats.toClear} clear (each affected teacher gets one summary email)
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p className="font-semibold">All grid assignments are saved.</p>
                      <p className="text-slate-500 text-[11px]">
                        Change any dropdown or use &ldquo;Apply to All Sections&rdquo;, then click Save All.
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={handleResetGrid}
                    disabled={pendingUpdates.length === 0 || savingGrid}
                    className={`inline-flex items-center space-x-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors disabled:opacity-40 ${
                      pendingUpdates.length > 0
                        ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Changes</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveGrid}
                    disabled={pendingUpdates.length === 0 || savingGrid}
                    className="inline-flex items-center space-x-1.5 px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-lg shadow-sm transition-all disabled:opacity-40 cursor-pointer"
                  >
                    {savingGrid ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Saving All...</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>Save All ({pendingUpdates.length})</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ===================================================== */}
        {/* LIST VIEW (CROSS-CLASS SEARCH & INDIVIDUAL ACTIONS)   */}
        {/* ===================================================== */}
        {viewMode === 'LIST' && (
          <div className="space-y-5">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center space-x-3">
                <div className="p-2 bg-indigo-600 text-white rounded-lg">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-indigo-900 uppercase tracking-wider">
                    Academic Year
                  </p>
                  <p className="text-sm font-bold text-slate-900">
                    {selectedYear?.yearName || (
                      <span className="text-amber-700 italic">No Academic Year Selected</span>
                    )}
                  </p>
                </div>
              </div>
              <div className="text-xs text-slate-500">
                Total Matching Records:{' '}
                <strong className="text-indigo-600 font-bold">{pagination.totalRecords}</strong>
              </div>
            </div>

            {/* Filters Bar */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                <Filter className="w-3.5 h-3.5" />
                <span>Search &amp; Filters</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Search teacher, subject..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-800 focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                  />
                  <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
                </div>

                <select
                  value={filterClassId}
                  onChange={(e) => {
                    setFilterClassId(e.target.value);
                    setFilterSectionId('ALL');
                  }}
                  className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:bg-white focus:ring-1 focus:ring-blue-500"
                >
                  <option value="ALL">All Classes</option>
                  {classes.map((cls) => (
                    <option key={cls._id} value={cls._id}>
                      {cls.className} ({cls.classCode})
                    </option>
                  ))}
                </select>

                <select
                  value={filterSectionId}
                  onChange={(e) => setFilterSectionId(e.target.value)}
                  disabled={filterClassId === 'ALL' || classSectionsList.length === 0}
                  className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:bg-white focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
                >
                  <option value="ALL">All Sections</option>
                  {classSectionsList.map((sec) => (
                    <option key={sec._id} value={sec._id}>
                      Section {sec.sectionCode}
                    </option>
                  ))}
                </select>

                <select
                  value={filterTeacherId}
                  onChange={(e) => setFilterTeacherId(e.target.value)}
                  className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:bg-white focus:ring-1 focus:ring-blue-500"
                >
                  <option value="ALL">All Teachers</option>
                  {allTeachers.map((t) => (
                    <option key={t.employeeId} value={t.employeeId}>
                      {t.fullName} ({t.roleName})
                    </option>
                  ))}
                </select>

                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:bg-white focus:ring-1 focus:ring-blue-500"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </div>
            </div>

            <AdminDataTable
              columns={columns}
              data={assignments}
              loading={loadingList}
              emptyMessage="No subject teacher assignments match your current filter criteria."
            />

            <AdminPagination
              currentPage={pagination.currentPage}
              totalPages={pagination.totalPages}
              totalRecords={pagination.totalRecords}
              onPageChange={(page) => fetchAssignments(page)}
              limit={pagination.limit}
            />
          </div>
        )}

        {/* ===================================================== */}
        {/* LIST VIEW MODAL 1: ASSIGN SINGLE TEACHER              */}
        {/* ===================================================== */}
        <AdminModal
          isOpen={isAssignModalOpen}
          onClose={() => !assignSubmitting && setIsAssignModalOpen(false)}
          title="Assign Teacher to Subject"
          maxWidth="max-w-lg"
        >
          <form onSubmit={handleSaveAssignment} className="space-y-4">
            {assignError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center space-x-2 text-rose-800 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{assignError}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Select Class <span className="text-rose-500">*</span>
              </label>
              <select
                value={modalClassId}
                onChange={(e) => setModalClassId(e.target.value)}
                disabled={assignSubmitting}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:bg-white focus:ring-1 focus:ring-blue-500"
              >
                {classes.map((cls) => (
                  <option key={cls._id} value={cls._id}>
                    {cls.className} ({cls.classCode})
                  </option>
                ))}
              </select>
            </div>

            {loadingModalOptions ? (
              <div className="py-6 text-center text-slate-500 text-xs">
                <Loader2 className="w-5 h-5 animate-spin mx-auto mb-1 text-blue-600" />
                Loading sections and allocated subjects...
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Select Section <span className="text-rose-500">*</span>
                  </label>
                  {modalSections.length === 0 ? (
                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                      No active sections found for this class.
                    </div>
                  ) : (
                    <select
                      value={modalSectionId}
                      onChange={(e) => setModalSectionId(e.target.value)}
                      disabled={assignSubmitting}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:bg-white focus:ring-1 focus:ring-blue-500"
                    >
                      {modalSections.map((sec) => (
                        <option key={sec._id} value={sec._id}>
                          Section {sec.sectionCode} ({sec.sectionName})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Select Allocated Subject <span className="text-rose-500">*</span>
                  </label>
                  {modalAllocatedSubjects.length === 0 ? (
                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                      No subjects have been allocated to this class for {selectedYear?.yearName}.
                    </div>
                  ) : (
                    <select
                      value={modalClassSubjectId}
                      onChange={(e) => setModalClassSubjectId(e.target.value)}
                      disabled={assignSubmitting}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:bg-white focus:ring-1 focus:ring-blue-500"
                    >
                      {modalAllocatedSubjects.map((sub) => (
                        <option key={sub._id} value={sub._id}>
                          {sub.subjectName} ({sub.subjectCode}) — {sub.subjectType === 'ACADEMIC' ? 'Academic' : 'Co-curricular'}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Select Teacher <span className="text-rose-500">*</span>
                  </label>
                  <SearchableTeacherSelect
                    teachers={modalTeachers}
                    value={modalTeacherEmpId}
                    onChange={setModalTeacherEmpId}
                    placeholder="Search teacher by name or role..."
                    disabled={assignSubmitting}
                  />
                </div>

                <p className="text-[11px] text-slate-500 italic bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                  The assigned teacher will receive an email and in-app notification confirming this assignment.
                </p>
              </>
            )}

            <div className="flex items-center justify-end space-x-3 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(false)}
                disabled={assignSubmitting}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  assignSubmitting ||
                  modalSections.length === 0 ||
                  modalAllocatedSubjects.length === 0 ||
                  !modalTeacherEmpId
                }
                className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs transition-all disabled:opacity-50"
              >
                {assignSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Assigning...
                  </>
                ) : (
                  'Assign Teacher'
                )}
              </button>
            </div>
          </form>
        </AdminModal>

        {/* ===================================================== */}
        {/* LIST VIEW MODAL 2: REASSIGN TEACHER                   */}
        {/* ===================================================== */}
        <AdminModal
          isOpen={isReassignModalOpen}
          onClose={() => !reassignSubmitting && setIsReassignModalOpen(false)}
          title="Reassign Teacher to Subject"
          maxWidth="max-w-md"
        >
          <form onSubmit={handleSaveReassignment} className="space-y-4">
            {reassignError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center space-x-2 text-rose-800 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{reassignError}</span>
              </div>
            )}

            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs space-y-1.5">
              <div>
                Class &amp; Section:{' '}
                <strong className="text-slate-900">
                  {selectedAssignment?.className} — Section {selectedAssignment?.sectionCode}
                </strong>
              </div>
              <div>
                Subject:{' '}
                <strong className="text-slate-900">
                  {selectedAssignment?.subjectName} ({selectedAssignment?.subjectCode})
                </strong>
              </div>
              <div>
                Currently Assigned:{' '}
                <strong className="text-indigo-700">{selectedAssignment?.teacherName}</strong>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Select Replacement Teacher <span className="text-rose-500">*</span>
              </label>
              <SearchableTeacherSelect
                teachers={allTeachers.filter(
                  (t) => String(t.employeeId) !== String(selectedAssignment?.teacherEmployeeRef || '')
                )}
                value={reassignTeacherEmpId}
                onChange={setReassignTeacherEmpId}
                placeholder="Search replacement teacher..."
                disabled={reassignSubmitting}
              />
            </div>

            <p className="text-[11px] text-slate-500 italic">
              Both the outgoing teacher and the newly assigned teacher will receive update notifications.
            </p>

            <div className="flex items-center justify-end space-x-3 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsReassignModalOpen(false)}
                disabled={reassignSubmitting}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reassignSubmitting || !reassignTeacherEmpId}
                className="inline-flex items-center justify-center px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs disabled:opacity-50"
              >
                {reassignSubmitting ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
                Confirm Reassignment
              </button>
            </div>
          </form>
        </AdminModal>

        {/* Deallocate Assignment Confirmation Modal */}
        <AdminModal
          isOpen={!!deallocateTarget}
          onClose={() => !deallocating && setDeallocateTarget(null)}
          title="Confirm Teacher Deallocation"
        >
          {deallocateTarget && (
            <div className="space-y-4 text-xs">
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 space-y-1">
                <p className="font-bold">Remove Subject Assignment</p>
                <p>
                  You are about to deallocate <strong>{deallocateTarget.teacherName}</strong> from{' '}
                  <strong>{deallocateTarget.subjectName}</strong> in{' '}
                  <strong>{deallocateTarget.className} - Section {deallocateTarget.sectionCode}</strong>.
                </p>
                <p className="font-semibold text-emerald-800 pt-1">
                  All previously submitted marks and generated results will remain permanently intact.
                </p>
              </div>
              <div className="flex justify-end space-x-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={deallocating}
                  onClick={() => setDeallocateTarget(null)}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deallocating}
                  onClick={handleConfirmDeallocate}
                  className="inline-flex items-center px-4 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-50"
                >
                  {deallocating ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
                  Confirm Deallocate
                </button>
              </div>
            </div>
          )}
        </AdminModal>

        <ConfirmActionModal
          isOpen={confirmState.isOpen}
          onClose={() => setConfirmState((prev) => ({ ...prev, isOpen: false }))}
          onConfirm={confirmState.onConfirm}
          title={confirmState.title}
          message={confirmState.message}
          details={confirmState.details}
          confirmLabel={confirmState.confirmLabel}
          tone={confirmState.tone}
        />
      </div>
    </DashboardLayout>
  );
};

export default TeacherAssignmentPage;
