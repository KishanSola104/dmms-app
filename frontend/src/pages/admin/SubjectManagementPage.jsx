import React, { useState, useEffect } from 'react';
import DashboardLayout from '../../components/DashboardLayout';
import AdminPageHeader from '../../components/admin/AdminPageHeader';
import AdminSearchBar from '../../components/admin/AdminSearchBar';
import AdminDataTable from '../../components/admin/AdminDataTable';
import AdminPagination from '../../components/admin/AdminPagination';
import AdminModal from '../../components/admin/AdminModal';
import StatusBadge from '../../components/admin/StatusBadge';
import ConfirmationCodeModal from '../../components/admin/ConfirmationCodeModal';
import { useAcademicYear } from '../../context/AcademicYearContext';
import api from '../../services/api';
import {
  BookOpen,
  Plus,
  Edit2,
  CheckCircle,
  XCircle,
  AlertCircle,
  Loader2,
  Layers,
  Trash2,
  Lock
} from 'lucide-react';

const SubjectManagementPage = () => {
  const { selectedYear } = useAcademicYear();
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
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

  // Modal State
  const [modalMode, setModalMode] = useState(null); // 'create' | 'edit' | null
  const [selectedSubject, setSelectedSubject] = useState(null);
  const [formData, setFormData] = useState({
    subjectCode: '',
    subjectName: '',
    subjectType: 'ACADEMIC'
  });
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [editContextLoading, setEditContextLoading] = useState(false);
  const [hasAnyMarks, setHasAnyMarks] = useState(false);
  const [classMappings, setClassMappings] = useState([]);
  const [editYear, setEditYear] = useState(null);
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    action: '',
    targetRecordId: '',
    targetLabel: '',
    onConfirmWithCode: null
  });

  useEffect(() => {
    fetchSubjects(pagination.currentPage);
  }, [search, typeFilter, statusFilter]);

  const fetchSubjects = async (page = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: '10',
        search,
        type: typeFilter,
        status: statusFilter
      });
      const res = await api.get(`/admin/subjects?${params.toString()}`);
      if (res.success) {
        setSubjects(res.subjects);
        setPagination(res.pagination);
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setLoading(false);
    }
  };

  const handleOpenCreate = () => {
    setModalMode('create');
    setSelectedSubject(null);
    setHasAnyMarks(false);
    setClassMappings([]);
    setEditYear(null);
    setFormData({
      subjectCode: '',
      subjectName: '',
      subjectType: 'ACADEMIC'
    });
    setFormError('');
  };

  const handleOpenEdit = async (s) => {
    setModalMode('edit');
    setSelectedSubject(s);
    setFormData({
      subjectCode: s.subjectCode || '',
      subjectName: s.subjectName || '',
      subjectType: s.subjectType || 'ACADEMIC'
    });
    setHasAnyMarks(false);
    setClassMappings([]);
    setEditYear(null);
    setFormError('');
    setEditContextLoading(true);
    try {
      const q = selectedYear?._id ? `?academicYearRef=${selectedYear._id}` : '';
      const res = await api.get(`/admin/subjects/${s._id}/edit-context${q}`);
      if (res.success) {
        setHasAnyMarks(Boolean(res.hasAnyMarks));
        setEditYear(res.academicYear || null);
        setClassMappings(
          (res.classMappings || []).map((m) => ({
            ...m,
            maximumMarks: m.maximumMarks ?? '',
            passingMarks: m.passingMarks ?? '',
            additionalComponents: m.additionalComponents || []
          }))
        );
      }
    } catch (err) {
      setFormError(err.message || 'Unable to load subject class mappings.');
    } finally {
      setEditContextLoading(false);
    }
  };

  const updateClassMapping = (idx, patch) => {
    setClassMappings((prev) =>
      prev.map((m, i) => (i === idx ? { ...m, ...patch } : m))
    );
  };

  const executeEdit = async (confirmationCode = '') => {
    const res = await api.put(`/admin/subjects/${selectedSubject._id}`, {
      ...formData,
      academicYearRef: editYear?._id || selectedYear?._id || undefined,
      classMappings: editYear ? classMappings : undefined,
      confirmationCode: confirmationCode || undefined
    });
    if (res.success) {
      setAlert({
        type: 'success',
        message: `Subject '${res.subject.subjectName}' updated successfully.`
      });
      setModalMode(null);
      fetchSubjects(pagination.currentPage);
    }
  };

  const handleSubmitForm = async (e) => {
    e.preventDefault();
    if (formSubmitting) return;
    setFormError('');

    if (modalMode === 'edit' && selectedSubject) {
      const cleanCode = String(formData.subjectCode || '').trim().toUpperCase();
      const cleanName = String(formData.subjectName || '').trim();
      if (!cleanCode || !cleanName) {
        setFormError('Subject Code and Subject Name are required.');
        return;
      }
      setConfirmModal({
        isOpen: true,
        action: 'EDIT_SUBJECT',
        targetRecordId: selectedSubject._id,
        targetLabel: `${cleanName} (${cleanCode})`,
        onConfirmWithCode: executeEdit
      });
      return;
    }

    setFormSubmitting(true);
    try {
      if (modalMode === 'create') {
        const res = await api.post('/admin/subjects', formData);
        if (res.success) {
          setAlert({
            type: 'success',
            message: `Subject '${res.subject.subjectName}' created successfully.`
          });
          setModalMode(null);
          fetchSubjects(1);
        }
      }
    } catch (err) {
      setFormError(err.message);
    } finally {
      setFormSubmitting(false);
    }
  };

  const executeToggleStatus = async (s, newStatus, confirmationCode = '') => {
    const res = await api.patch(`/admin/subjects/${s._id}/status`, {
      status: newStatus,
      confirmationCode: confirmationCode || undefined
    });
    if (res.success) {
      setAlert({ type: 'success', message: res.message });
      fetchSubjects(pagination.currentPage);
    }
  };

  const handleToggleStatus = async (s) => {
    const newStatus = s.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    if (newStatus === 'INACTIVE') {
      setConfirmModal({
        isOpen: true,
        action: 'DEACTIVATE_SUBJECT',
        targetRecordId: s._id,
        targetLabel: `${s.subjectName} (${s.subjectCode})`,
        onConfirmWithCode: (code) => executeToggleStatus(s, newStatus, code)
      });
      return;
    }
    try {
      await executeToggleStatus(s, newStatus);
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    }
  };

  const columns = [
    {
      header: 'Subject Code',
      accessor: 'subjectCode',
      render: (s) => <span className="font-mono text-xs font-bold text-slate-800">{s.subjectCode}</span>
    },
    {
      header: 'Subject Name',
      accessor: 'subjectName',
      render: (s) => (
        <div className="flex items-center space-x-2">
          <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
          <span className="font-semibold text-slate-800">{s.subjectName}</span>
        </div>
      )
    },
    {
      header: 'Subject Type',
      accessor: 'subjectType',
      render: (s) => <StatusBadge status={s.subjectType} label={s.subjectTypeLabel} />
    },
    {
      header: 'Status',
      accessor: 'status',
      render: (s) => <StatusBadge status={s.status} />
    },
    {
      header: 'Actions',
      align: 'right',
      render: (s) => (
        <div className="flex items-center justify-end space-x-1">
          <button
            type="button"
            onClick={() => handleOpenEdit(s)}
            className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
            title="Edit Subject"
          >
            <Edit2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => handleToggleStatus(s)}
            className={`p-1.5 rounded-lg transition-colors ${
              s.status === 'ACTIVE'
                ? 'text-slate-500 hover:text-amber-600 hover:bg-amber-50'
                : 'text-slate-500 hover:text-emerald-600 hover:bg-emerald-50'
            }`}
            title={s.status === 'ACTIVE' ? 'Deactivate Subject' : 'Activate Subject'}
          >
            {s.status === 'ACTIVE' ? <XCircle className="w-4 h-4" /> : <CheckCircle className="w-4 h-4" />}
          </button>
        </div>
      )
    }
  ];

  return (
    <DashboardLayout>
      <div className="space-y-6 animate-in fade-in duration-150">
        <AdminPageHeader
          title="Subjects Management"
          description="Configure course subjects categorized into Scholastic (Academic) and Co-Scholastic (Co-curricular) domains."
          actionLabel="Create Subject"
          actionIcon={Plus}
          onAction={handleOpenCreate}
        />

        {alert.message && (
          <div
            className={`p-4 rounded-xl flex items-start space-x-3 text-sm ${
              alert.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-rose-50 text-rose-800 border border-rose-200'
            }`}
          >
            {alert.type === 'success' ? (
              <CheckCircle className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
            )}
            <div className="flex-1">
              <p className="font-medium">{alert.message}</p>
            </div>
            <button
              type="button"
              onClick={() => setAlert({ type: '', message: '' })}
              className="text-slate-400 hover:text-slate-600 text-xs font-semibold"
            >
              Dismiss
            </button>
          </div>
        )}

        <AdminSearchBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by Subject Code or Subject Name..."
          filters={[
            {
              name: 'type',
              label: 'Subject Type',
              value: typeFilter,
              onChange: setTypeFilter,
              options: [
                { value: 'ALL', label: 'All Types' },
                { value: 'ACADEMIC', label: 'Academic (Scholastic)' },
                { value: 'CO_CURRICULAR', label: 'Co-curricular (Co-Scholastic)' }
              ]
            },
            {
              name: 'status',
              label: 'Status',
              value: statusFilter,
              onChange: setStatusFilter,
              options: [
                { value: 'ALL', label: 'All Statuses' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'INACTIVE', label: 'Inactive' }
              ]
            }
          ]}
          onReset={() => {
            setSearch('');
            setTypeFilter('ALL');
            setStatusFilter('ALL');
          }}
        />

        <AdminDataTable
          columns={columns}
          data={subjects}
          loading={loading}
          emptyMessage="No subjects found matching your criteria."
        />

        <AdminPagination
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          totalRecords={pagination.totalRecords}
          limit={pagination.limit}
          onPageChange={(p) => fetchSubjects(p)}
        />

        {/* Create / Edit Subject Modal */}
        <AdminModal
          isOpen={modalMode !== null}
          onClose={() => setModalMode(null)}
          title={modalMode === 'create' ? 'Create New Subject' : 'Edit Subject, Marks & Class Mapping'}
          subtitle="Keep Academic and Co-curricular subjects distinguishable for assessment calculations."
          maxWidth={modalMode === 'edit' ? 'max-w-3xl' : 'max-w-md'}
        >
          <form onSubmit={handleSubmitForm} className="space-y-4">
            {formError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Subject Code <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={formData.subjectCode}
                  onChange={(e) => setFormData({ ...formData, subjectCode: e.target.value.toUpperCase() })}
                  placeholder="e.g. MATH-101"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono uppercase"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Subject Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={formData.subjectName}
                  onChange={(e) => setFormData({ ...formData, subjectName: e.target.value })}
                  placeholder="e.g. Mathematics"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Subject Type <span className="text-rose-500">*</span>
                </label>
                <select
                  value={formData.subjectType}
                  onChange={(e) => setFormData({ ...formData, subjectType: e.target.value })}
                  disabled={modalMode === 'edit' && hasAnyMarks}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  required
                >
                  <option value="ACADEMIC">Academic (Scholastic)</option>
                  <option value="CO_CURRICULAR">Co-curricular (Co-Scholastic)</option>
                </select>
                {modalMode === 'edit' && hasAnyMarks ? (
                  <p className="text-[11px] text-amber-700 mt-1 flex items-center gap-1">
                    <Lock className="w-3 h-3 shrink-0" /> Locked because student marks already exist.
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-400 mt-1">
                    Scholastic subjects participate in numerical academic marks calculations.
                  </p>
                )}
              </div>
            </div>

            {modalMode === 'edit' && (
              <div className="border-t border-slate-200 pt-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                      Class Mappings, Marks &amp; Additional Components ({editYear?.yearName || selectedYear?.yearName || 'Current Year'})
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Map classes, configure maximum/passing marks and additional components. Result-altering fields are locked where marks exist.
                    </p>
                  </div>
                </div>

                {editContextLoading ? (
                  <div className="py-6 text-center text-xs text-slate-500">
                    <Loader2 className="w-5 h-5 animate-spin text-blue-600 mx-auto mb-1" />
                    Loading class mappings...
                  </div>
                ) : classMappings.length === 0 ? (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-500">
                    No active classes or academic year found for mapping.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[42vh] overflow-y-auto pr-1">
                    {classMappings.map((m, idx) => (
                      <div
                        key={m.classRef}
                        className={`p-3 rounded-xl border text-xs space-y-2 ${
                          m.isMapped ? 'bg-blue-50/30 border-blue-200' : 'bg-slate-50/70 border-slate-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(m.isMapped)}
                              disabled={Boolean(m.hasRecordedMarks && m.isMapped)}
                              onChange={(e) => updateClassMapping(idx, { isMapped: e.target.checked })}
                              className="w-4 h-4 text-blue-600 rounded border-slate-300 disabled:opacity-50"
                            />
                            <span>{m.className}</span>
                            <span className="font-mono text-[10px] text-slate-500">({m.classCode})</span>
                          </label>

                          {m.hasRecordedMarks && (
                            <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200 rounded-full">
                              <Lock className="w-3 h-3 mr-1" /> Marks recorded ({m.recordedMarksCount}) — marks &amp; unmapping locked
                            </span>
                          )}
                        </div>

                        {m.isMapped && (
                          <div className="pl-6 space-y-2 pt-1">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Default Max Marks
                                </label>
                                <input
                                  type="number"
                                  min="1"
                                  disabled={m.hasRecordedMarks}
                                  value={m.maximumMarks}
                                  onChange={(e) => updateClassMapping(idx, { maximumMarks: e.target.value })}
                                  placeholder="Optional (e.g. 100)"
                                  className="w-full px-2.5 py-1 bg-white border border-slate-300 rounded text-xs disabled:bg-slate-100"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                                  Passing Marks
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  disabled={m.hasRecordedMarks}
                                  value={m.passingMarks}
                                  onChange={(e) => updateClassMapping(idx, { passingMarks: e.target.value })}
                                  placeholder="Optional (e.g. 33)"
                                  className="w-full px-2.5 py-1 bg-white border border-slate-300 rounded text-xs disabled:bg-slate-100"
                                />
                              </div>
                              <div className="flex items-end pb-1">
                                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    disabled={m.hasRecordedMarks}
                                    checked={Boolean(m.hasAdditionalComponents)}
                                    onChange={(e) =>
                                      updateClassMapping(idx, {
                                        hasAdditionalComponents: e.target.checked,
                                        additionalComponents:
                                          e.target.checked && (!m.additionalComponents || m.additionalComponents.length === 0)
                                            ? [{ componentName: 'Project Work', maximumMarks: 10 }]
                                            : m.additionalComponents
                                      })
                                    }
                                    className="rounded border-slate-300 text-blue-600"
                                  />
                                  <span>Has Additional Components</span>
                                </label>
                              </div>
                            </div>

                            {m.hasAdditionalComponents && (
                              <div className="p-2.5 bg-amber-50/50 border border-amber-200 rounded-lg space-y-1.5">
                                {(m.additionalComponents || []).map((comp, cIdx) => (
                                  <div key={cIdx} className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      disabled={m.hasRecordedMarks}
                                      placeholder="Component Name"
                                      value={comp.componentName}
                                      onChange={(e) => {
                                        const nextComps = [...(m.additionalComponents || [])];
                                        nextComps[cIdx] = { ...nextComps[cIdx], componentName: e.target.value };
                                        updateClassMapping(idx, { additionalComponents: nextComps });
                                      }}
                                      className="flex-1 px-2 py-1 bg-white border border-slate-300 rounded text-xs disabled:bg-slate-100"
                                    />
                                    <input
                                      type="number"
                                      min="1"
                                      disabled={m.hasRecordedMarks}
                                      placeholder="Marks"
                                      value={comp.maximumMarks}
                                      onChange={(e) => {
                                        const nextComps = [...(m.additionalComponents || [])];
                                        nextComps[cIdx] = { ...nextComps[cIdx], maximumMarks: e.target.value };
                                        updateClassMapping(idx, { additionalComponents: nextComps });
                                      }}
                                      className="w-20 px-2 py-1 bg-white border border-slate-300 rounded text-xs disabled:bg-slate-100"
                                    />
                                    {!m.hasRecordedMarks && (
                                      <button
                                        type="button"
                                        disabled={(m.additionalComponents || []).length === 1}
                                        onClick={() => {
                                          const nextComps = (m.additionalComponents || []).filter((_, j) => j !== cIdx);
                                          updateClassMapping(idx, { additionalComponents: nextComps });
                                        }}
                                        className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                ))}
                                {!m.hasRecordedMarks && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateClassMapping(idx, {
                                        additionalComponents: [
                                          ...(m.additionalComponents || []),
                                          { componentName: '', maximumMarks: 10 }
                                        ]
                                      })
                                    }
                                    className="inline-flex items-center text-[11px] font-semibold text-blue-600 hover:text-blue-800"
                                  >
                                    <Plus className="w-3 h-3 mr-1" /> Add Component
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="pt-4 border-t border-slate-100 flex items-center justify-end space-x-2.5">
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={formSubmitting}
                className="inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-lg transition-all focus:outline-hidden disabled:opacity-50"
              >
                {formSubmitting && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                <span>{modalMode === 'create' ? 'Create Subject' : 'Save Changes'}</span>
              </button>
            </div>
          </form>
        </AdminModal>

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

export default SubjectManagementPage;
