import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import api from '../services/api';
import { useSchoolAuth } from './SchoolAuthContext';
import { useUserAuth } from './UserAuthContext';

const AcademicYearContext = createContext();

export const AcademicYearProvider = ({ children }) => {
  const { isSchoolAuthenticated } = useSchoolAuth();
  const { isUserAuthenticated } = useUserAuth();
  const [academicYears, setAcademicYears] = useState([]);
  const [selectedYear, setSelectedYear] = useState(() => {
    try {
      const saved = localStorage.getItem('dmms_active_academic_year');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(false);

  const resetAcademicYears = () => {
    setAcademicYears([]);
    setSelectedYear(null);
    localStorage.removeItem('dmms_active_academic_year');
  };

  useEffect(() => {
    const handleSchoolLogout = () => {
      resetAcademicYears();
    };

    window.addEventListener('dmms:school-logout', handleSchoolLogout);
    return () => window.removeEventListener('dmms:school-logout', handleSchoolLogout);
  }, []);

  const fetchAcademicYears = async () => {
    if (!isSchoolAuthenticated || !isUserAuthenticated) return;
    setLoading(true);
    try {
      const res = await api.get('/common/academic-years');
      if (res.success && res.academicYears) {
        const list = res.academicYears;
        setAcademicYears(list);

        // Refresh selectedYear object from server list so isCurrent/status stay accurate
        const matched = selectedYear
          ? list.find((y) => String(y._id) === String(selectedYear._id))
          : null;
        const resolved = matched || res.currentYear || list.find((y) => y.isCurrent) || list[0] || null;
        setSelectedYear(resolved);
        if (resolved) {
          localStorage.setItem('dmms_active_academic_year', JSON.stringify(resolved));
        } else {
          localStorage.removeItem('dmms_active_academic_year');
        }
      }
    } catch (err) {
      console.warn('[AcademicYear] Error loading years:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isSchoolAuthenticated && isUserAuthenticated) {
      fetchAcademicYears();
    } else {
      resetAcademicYears();
    }
  }, [isSchoolAuthenticated, isUserAuthenticated]);

  const activeYear = useMemo(
    () => academicYears.find((y) => y.isCurrent) || null,
    [academicYears]
  );

  const isViewingNonActiveYear = useMemo(
    () => Boolean(selectedYear && activeYear && String(selectedYear._id) !== String(activeYear._id)),
    [selectedYear, activeYear]
  );

  // Purely a viewing filter in client state; NEVER mutates database active year (isCurrent)
  const switchAcademicYear = async (yearId) => {
    const found = academicYears.find((y) => String(y._id) === String(yearId));
    if (!found) {
      return { success: false, error: 'Academic year not found.' };
    }
    setSelectedYear(found);
    localStorage.setItem('dmms_active_academic_year', JSON.stringify(found));
    return { success: true, selectedYear: found };
  };

  return (
    <AcademicYearContext.Provider
      value={{
        academicYears,
        activeYear,
        selectedYear,
        isViewingNonActiveYear,
        switchAcademicYear,
        fetchAcademicYears,
        resetAcademicYears,
        loading
      }}
    >
      {children}
    </AcademicYearContext.Provider>
  );
};

export const useAcademicYear = () => useContext(AcademicYearContext);
