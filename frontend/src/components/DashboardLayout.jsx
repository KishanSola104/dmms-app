import React, { useState } from 'react';
import Header from './Header';
import Sidebar from './Sidebar';
import Footer from './Footer';
import { Menu, X, AlertTriangle } from 'lucide-react';
import { useSchoolAuth } from '../context/SchoolAuthContext';
import { useUserAuth } from '../context/UserAuthContext';
import { useAcademicYear } from '../context/AcademicYearContext';

const DashboardLayout = ({ children }) => {
  const { isSchoolAuthenticated } = useSchoolAuth();
  const { isUserAuthenticated } = useUserAuth();
  const { selectedYear, activeYear, isViewingNonActiveYear, switchAcademicYear } = useAcademicYear();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Authenticated dashboard layout must only render when both school and user authentication states are valid
  if (!isSchoolAuthenticated || !isUserAuthenticated) {
    return null;
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Shared Header */}
      <Header />

      {/* Mobile Sidebar Toggle Button */}
      <div className="md:hidden bg-slate-100 text-slate-800 px-4 py-2 flex items-center justify-between border-b border-slate-200">
        <button
          onClick={() => setMobileSidebarOpen(!mobileSidebarOpen)}
          className="flex items-center space-x-2 text-sm font-medium text-slate-700 hover:text-slate-900"
        >
          {mobileSidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          <span>{mobileSidebarOpen ? 'Close Menu' : 'Open Sidebar'}</span>
        </button>
      </div>

      {/* Main Body */}
      <div className="flex-1 flex flex-row">
        {/* Desktop Sidebar */}
        <div className="hidden md:block">
          <Sidebar />
        </div>

        {/* Mobile Slide-in Sidebar */}
        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setMobileSidebarOpen(false)} />
            <div className="relative w-64 bg-slate-100 z-10 flex flex-col h-full shadow-2xl overflow-y-auto">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 bg-slate-200/70">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Navigation</span>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  aria-label="Close sidebar"
                  className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <Sidebar />
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">
          <div className="max-w-7xl mx-auto">
            {isViewingNonActiveYear && selectedYear && activeYear && (
              <div className="mb-5 px-4 py-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm shadow-2xs">
                <div className="flex items-center space-x-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Viewing <strong>{selectedYear.yearName || selectedYear.yearCode}</strong>. The active year is{' '}
                    <strong>{activeYear.yearName || activeYear.yearCode}</strong>.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => switchAcademicYear(activeYear._id)}
                  className="px-3 py-1.5 text-xs font-semibold bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 rounded-lg transition-colors cursor-pointer"
                >
                  Switch to {activeYear.yearCode || 'Active Year'}
                </button>
              </div>
            )}
            {children}
          </div>
        </main>
      </div>

      {/* Shared Footer */}
      <Footer />
    </div>
  );
};

export default DashboardLayout;
