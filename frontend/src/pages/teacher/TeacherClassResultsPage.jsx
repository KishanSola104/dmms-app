import React, { useState, useEffect, useRef } from 'react';
import DashboardLayout from '../../components/DashboardLayout';
import AdminDataTable from '../../components/admin/AdminDataTable';
import AdminModal from '../../components/admin/AdminModal';
import StatusBadge from '../../components/admin/StatusBadge';
import WorkflowHistoryTimeline from '../../components/WorkflowHistoryTimeline';
import ConfirmActionModal from '../../components/ConfirmActionModal';
import { useAcademicYear } from '../../context/AcademicYearContext';
import api from '../../services/api';
import axios from 'axios';
import {
  ClipboardCheck,
  Send,
  RotateCcw,
  Eye,
  Printer,
  Download,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  Loader2
} from 'lucide-react';

const TeacherClassResultsPage = () => {
  const { selectedYear } = useAcademicYear();

  const [academicYearId, setAcademicYearId] = useState(selectedYear?._id || '');
  const [availableYears, setAvailableYears] = useState([]);
  const [resultType, setResultType] = useState('FINAL');
  const [ctClasses, setCtClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [examinations, setExaminations] = useState([]);
  const [selectedExamId, setSelectedExamId] = useState('');

  const [sections, setSections] = useState([]);
  const [canSubmitToHT, setCanSubmitToHT] = useState(false);
  const [pendingItems, setPendingItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState({ type: '', message: '' });
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);

  // Section Inspect Modal
  const [inspectSection, setInspectSection] = useState(null);
  const [inspectModalOpen, setInspectModalOpen] = useState(false);

  // Send Back 1 Level to Section Teacher Modal
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnTargetSec, setReturnTargetSec] = useState(null);
  const [returnReason, setReturnReason] = useState('');

  // PDF Preview Modal
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState('');
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfRow, setPdfRow] = useState(null);
  const pdfIframeRef = useRef(null);

  useEffect(() => {
    if (selectedYear?._id) {
      setAcademicYearId(selectedYear._id);
    }
  }, [selectedYear?._id]);

  const fetchClassContext = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ type: resultType });
      if (academicYearId) params.append('academicYearId', academicYearId);
      if (selectedClassId) params.append('classId', selectedClassId);
      if (resultType === 'EXAMINATION' && selectedExamId) params.append('examinationId', selectedExamId);

      const res = await api.get(`/teacher/class-results?${params.toString()}`);
      if (res.success) {
        setAvailableYears(res.availableAcademicYears || []);
        setCtClasses(res.classTeacherClasses || []);
        if (res.selectedClass?._id && !selectedClassId) {
          setSelectedClassId(res.selectedClass._id);
        }
        setExaminations(res.examinations || []);
        if (res.selectedExamination?._id && !selectedExamId) {
          setSelectedExamId(res.selectedExamination._id);
        }
        setSections(res.sections || []);
        setCanSubmitToHT(Boolean(res.canSubmitToHeadTeacher));
        setPendingItems(res.pendingItems || []);
      }
    } catch (err) {
      setError(err.message || 'Unable to load class marksheet review context.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClassContext();
  }, [academicYearId, resultType, selectedClassId, selectedExamId]);

  const handleSubmitClassToHT = () => {
    if (!selectedClassId || !canSubmitToHT) return;
    setSubmitConfirmOpen(true);
  };

  const confirmSubmitClassToHT = async () => {
    if (!selectedClassId || !canSubmitToHT) return;
    setBusy(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await api.post('/teacher/class-results/submit', {
        academicYearId,
        type: resultType,
        examinationId: resultType === 'EXAMINATION' ? selectedExamId : null,
        classId: selectedClassId
      });
      if (res.success) {
        setFeedback({ type: 'success', message: res.message });
        setSubmitConfirmOpen(false);
        await fetchClassContext();
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to submit to Head Teacher.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSendBackToSectionTeacher = async (e) => {
    e.preventDefault();
    if (!returnTargetSec || !selectedClassId) return;
    if (!returnReason.trim()) {
      setFeedback({ type: 'error', message: 'Please enter a mandatory reason before sending back.' });
      return;
    }
    setBusy(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await api.post('/teacher/class-results/return', {
        academicYearId,
        type: resultType,
        examinationId: resultType === 'EXAMINATION' ? selectedExamId : null,
        classId: selectedClassId,
        sectionId: returnTargetSec.sectionId,
        reason: returnReason.trim()
      });
      if (res.success) {
        setFeedback({ type: 'success', message: res.message });
        setReturnModalOpen(false);
        setReturnTargetSec(null);
        setReturnReason('');
        await fetchClassContext();
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to send section back.' });
    } finally {
      setBusy(false);
    }
  };

  const fetchPdfBlob = async (row) => {
    const userToken = localStorage.getItem('dmms_user_token');
    const schoolToken = localStorage.getItem('dmms_school_token');
    const seg = resultType === 'EXAMINATION' ? 'examination-results' : 'final-results';
    const response = await axios.get(`/api/teacher/${seg}/${row._id}/pdf`, {
      responseType: 'blob',
      headers: {
        ...(userToken ? { Authorization: `Bearer ${userToken}` } : {}),
        ...(schoolToken ? { 'x-school-token': schoolToken } : {})
      }
    });
    return new Blob([response.data], { type: 'application/pdf' });
  };

  const handlePreviewPdf = async (row) => {
    try {
      const blob = await fetchPdfBlob(row);
      const url = URL.createObjectURL(blob);
      setPdfRow(row);
      setPdfPreviewUrl(url);
      setPdfModalOpen(true);
    } catch {
      setFeedback({ type: 'error', message: 'Failed to generate marksheet PDF preview.' });
    }
  };

  const handleDownloadPdf = async (row) => {
    try {
      const blob = await fetchPdfBlob(row);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Marksheet_${row.studentName.replace(/\s+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setFeedback({ type: 'error', message: 'Failed to download PDF.' });
    }
  };

  const sectionColumns = [
    {
      header: 'Section',
      accessor: 'sectionName',
      render: (s) => (
        <div>
          <p className="font-bold text-slate-900">Section {s.sectionName}</p>
          <p className="text-[11px] text-slate-500">Section Teacher: {s.sectionTeacherName}</p>
        </div>
      )
    },
    {
      header: 'Students',
      accessor: 'studentCount',
      align: 'center',
      render: (s) => (
        <span className="font-mono text-xs font-semibold text-slate-800">
          {s.studentCount} / {s.enrolledCount} ({s.passCount} Pass)
        </span>
      )
    },
    {
      header: 'Section Avg %',
      accessor: 'averagePercentage',
      align: 'center',
      render: (s) => <span className="font-mono text-xs font-bold text-indigo-700">{s.averagePercentage}%</span>
    },
    {
      header: 'Workflow Status',
      accessor: 'status',
      render: (s) => <StatusBadge status={s.status} />
    },
    {
      header: 'Pending With',
      accessor: 'pendingWith',
      render: (s) => <span className="text-xs font-medium text-slate-700">{s.pendingWith || '—'}</span>
    },
    {
      header: 'Actions',
      align: 'right',
      render: (s) => (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {s.results?.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setInspectSection(s);
                setInspectModalOpen(true);
              }}
              className="inline-flex items-center px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg"
            >
              <Eye className="w-3.5 h-3.5 mr-1" />
              Inspect
            </button>
          )}
          {s.isReadyAtClassTeacher && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setReturnTargetSec(s);
                setReturnReason('');
                setReturnModalOpen(true);
              }}
              className="inline-flex items-center px-2.5 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1" />
              Send Back
            </button>
          )}
        </div>
      )
    }
  ];

  const returnedFromHT = sections.find((s) => s.status === 'RETURNED_TO_CLASS_TEACHER');

  return (
    <DashboardLayout>
      <div className="space-y-6 animate-in fade-in duration-200">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-5 border-b border-slate-200 gap-4">
          <div>
            <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-cyan-100 text-cyan-800 rounded">
              Step 3 • Class Teacher
            </span>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
              Class Marksheet Check &amp; Submit
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Verify that all sections in your assigned class have been submitted by their Section Teachers, send back sections requiring fixes, or submit the class to the Head Teacher.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchClassContext}
            className="inline-flex items-center px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg self-start"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Refresh
          </button>
        </div>

        {error ? (
          <div className="p-6 rounded-2xl bg-rose-50 border border-rose-200 flex items-start space-x-3 text-rose-900">
            <ShieldAlert className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-sm">Access Restricted</h3>
              <p className="text-xs mt-1">{error}</p>
            </div>
          </div>
        ) : (
          <>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">Academic Year</label>
                <select
                  value={academicYearId}
                  onChange={(e) => setAcademicYearId(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg"
                >
                  {availableYears.map((y) => (
                    <option key={y._id} value={y._id}>
                      {y.yearName || y.yearCode} {y.isCurrent ? '(Active)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">Marksheet Scope</label>
                <select
                  value={resultType}
                  onChange={(e) => setResultType(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="FINAL">Final Academic Marksheet</option>
                  <option value="EXAMINATION">Term Examination Marksheet</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">Assigned Class</label>
                <select
                  value={selectedClassId}
                  onChange={(e) => {
                    setSelectedClassId(e.target.value);
                    setSelectedExamId('');
                  }}
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg"
                >
                  {ctClasses.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.className} ({c.classCode})
                    </option>
                  ))}
                </select>
              </div>

              {resultType === 'EXAMINATION' && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">Examination</label>
                  <select
                    value={selectedExamId}
                    onChange={(e) => setSelectedExamId(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    {examinations.length === 0 ? (
                      <option value="">No examinations</option>
                    ) : (
                      examinations.map((ex) => (
                        <option key={ex._id} value={ex._id}>
                          {ex.examinationName}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}
            </div>

            {feedback.message && (
              <div
                className={`p-3.5 rounded-xl border flex items-center space-x-2 text-xs ${
                  feedback.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                {feedback.type === 'error' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{feedback.message}</span>
              </div>
            )}

            {returnedFromHT && (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-start space-x-3 text-rose-900 text-xs">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Sent Back by Head Teacher (Section {returnedFromHT.sectionName})</p>
                  <p className="mt-0.5">Reason: {returnedFromHT.returnReason || 'Review and send back to Section Teacher or resubmit.'}</p>
                </div>
              </div>
            )}

            {!loading && (
              <div
                className={`p-4 rounded-xl border flex flex-col md:flex-row md:items-center md:justify-between gap-4 ${
                  canSubmitToHT
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <div className="space-y-1 text-xs">
                  <div className="flex items-center space-x-2 font-bold text-sm">
                    {canSubmitToHT ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                        <span>All Sections Submitted by Section Teachers — Ready for Head Teacher Submission</span>
                      </>
                    ) : pendingItems.length > 0 ? (
                      <>
                        <AlertTriangle className="w-5 h-5 text-amber-600" />
                        <span>Waiting for Section Teachers ({pendingItems.length} pending section(s))</span>
                      </>
                    ) : (
                      <>
                        <ClipboardCheck className="w-5 h-5 text-blue-600" />
                        <span>Class Sections Status Overview</span>
                      </>
                    )}
                  </div>
                  {pendingItems.length > 0 && (
                    <ul className="list-disc list-inside pl-1">
                      {pendingItems.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>

                {canSubmitToHT && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSubmitClassToHT}
                    className="inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg shadow-xs shrink-0"
                  >
                    <Send className="w-3.5 h-3.5 mr-1.5" />
                    Submit Class to Head Teacher
                  </button>
                )}
              </div>
            )}

            <AdminDataTable
              columns={sectionColumns}
              data={sections}
              loading={loading}
              emptyMessage="No active sections found for this class."
            />
          </>
        )}

        {/* Section Student Inspection + History Modal */}
        <AdminModal
          isOpen={inspectModalOpen}
          onClose={() => setInspectModalOpen(false)}
          title={inspectSection ? `Section ${inspectSection.sectionName} — Student Marksheets` : 'Section Marksheets'}
          subtitle={
            inspectSection
              ? `Section Teacher: ${inspectSection.sectionTeacherName} • Status: ${inspectSection.statusLabel}`
              : ''
          }
          maxWidth="max-w-5xl"
        >
          {inspectSection && (
            <div className="space-y-4">
              <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-80 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Roll</th>
                      <th className="py-2 px-3">Student</th>
                      <th className="py-2 px-3 text-center">Total</th>
                      <th className="py-2 px-3 text-center">%</th>
                      <th className="py-2 px-3 text-center">Grade</th>
                      <th className="py-2 px-3">Result</th>
                      <th className="py-2 px-3 text-right">PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(inspectSection.results || []).map((st) => (
                      <tr key={st._id}>
                        <td className="py-2 px-3 font-mono">{st.rollNumber || '—'}</td>
                        <td className="py-2 px-3 font-semibold text-slate-900">{st.studentName}</td>
                        <td className="py-2 px-3 text-center font-mono">
                          {st.overallTotalObtained ?? st.totalMarksObtained} / {st.overallMaxMarks ?? st.totalMaximumMarks}
                        </td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-indigo-700">
                          {st.finalPercentage ?? st.percentage}%
                        </td>
                        <td className="py-2 px-3 text-center font-bold">{st.overallGrade}</td>
                        <td className="py-2 px-3">
                          <StatusBadge status={st.resultStatus} />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handlePreviewPdf(st)}
                              className="p-1.5 text-slate-600 hover:text-indigo-700 bg-slate-50 hover:bg-indigo-50 border border-slate-200 rounded-lg"
                              title="Preview Marksheet PDF"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadPdf(st)}
                              className="p-1.5 text-slate-600 hover:text-emerald-700 bg-slate-50 hover:bg-emerald-50 border border-slate-200 rounded-lg"
                              title="Download PDF"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <WorkflowHistoryTimeline history={inspectSection.workflowHistory} />
            </div>
          )}
        </AdminModal>

        {/* Send Back to Section Teacher Modal */}
        <AdminModal
          isOpen={returnModalOpen}
          onClose={() => setReturnModalOpen(false)}
          title="Send Back to Section Teacher"
          subtitle={returnTargetSec ? `Section ${returnTargetSec.sectionName} (${returnTargetSec.sectionTeacherName})` : ''}
          maxWidth="max-w-lg"
        >
          <form onSubmit={handleSendBackToSectionTeacher} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mandatory Correction Reason <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Explain what the Section Teacher should verify or fix..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReturnModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-50"
              >
                Send Back to Section Teacher
              </button>
            </div>
          </form>
        </AdminModal>

        {/* PDF Preview Modal */}
        <AdminModal
          isOpen={pdfModalOpen}
          onClose={() => {
            setPdfModalOpen(false);
            if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
            setPdfPreviewUrl('');
            setPdfRow(null);
          }}
          title="Marksheet PDF Preview"
          maxWidth="max-w-4xl"
        >
          {pdfPreviewUrl ? (
            <div className="space-y-3">
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => pdfIframeRef.current?.contentWindow?.print()}
                  className="inline-flex items-center px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg"
                >
                  <Printer className="w-3.5 h-3.5 mr-1.5" />
                  Print
                </button>
                {pdfRow && (
                  <button
                    type="button"
                    onClick={() => handleDownloadPdf(pdfRow)}
                    className="inline-flex items-center px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5 mr-1.5" />
                    Download PDF
                  </button>
                )}
              </div>
              <iframe
                ref={pdfIframeRef}
                src={pdfPreviewUrl}
                title="Class Teacher Marksheet Preview"
                className="w-full h-[68vh] rounded-lg border border-slate-200"
              />
            </div>
          ) : (
            <div className="py-12 text-center">
              <Loader2 className="w-8 h-8 animate-spin text-blue-600 mx-auto" />
            </div>
          )}
        </AdminModal>

        <ConfirmActionModal
          isOpen={submitConfirmOpen}
          onClose={() => setSubmitConfirmOpen(false)}
          onConfirm={confirmSubmitClassToHT}
          title="Submit Class Marksheets to Head Teacher"
          message="Confirm you have reviewed all sections in this class and submit them to the Head Teacher for verification?"
          details={['The Head Teacher will be notified immediately.', 'You can no longer send sections back once forwarded unless returned by Head Teacher.']}
          confirmLabel="Submit to Head Teacher"
          tone="primary"
          loading={busy}
        />
      </div>
    </DashboardLayout>
  );
};

export default TeacherClassResultsPage;
