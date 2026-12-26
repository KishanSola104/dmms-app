import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Search, X, Check, UserX } from 'lucide-react';

const SearchableTeacherSelect = ({
  teachers = [],
  value = '',
  onChange,
  placeholder = 'Assign teacher...',
  disabled = false,
  highlightState = 'assigned', // 'assigned' | 'unassigned' | 'modified'
  compact = false
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, width: 240, openUpward: false });
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);

  const selectedTeacher = teachers.find((t) => String(t.employeeId) === String(value));

  const updateMenuPosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuHeight = 270;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < menuHeight && rect.top > menuHeight;
    const width = Math.max(rect.width, 250);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    setMenuPos({
      top: openUpward ? Math.max(8, rect.top - menuHeight - 4) : rect.bottom + 4,
      left: Math.min(rect.left, maxLeft),
      width,
      openUpward
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();
    const focusTimer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    const handleOutside = (e) => {
      if (
        triggerRef.current?.contains(e.target) ||
        menuRef.current?.contains(e.target)
      ) {
        return;
      }
      setIsOpen(false);
      setQuery('');
    };

    const handleScrollOrResize = () => updateMenuPosition();
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setQuery('');
      }
    };

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const filteredTeachers = teachers.filter((t) => {
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return (
      (t.fullName || '').toLowerCase().includes(q) ||
      (t.roleName || '').toLowerCase().includes(q) ||
      (t.email || '').toLowerCase().includes(q) ||
      (t.userId || '').toLowerCase().includes(q)
    );
  });

  const borderStyle =
    highlightState === 'modified'
      ? 'bg-blue-50 border-blue-400 text-blue-950 ring-1 ring-blue-300'
      : highlightState === 'unassigned'
      ? 'bg-amber-50/70 border-amber-300 text-amber-900'
      : 'bg-white border-slate-300 text-slate-800';

  const handleSelect = (empId) => {
    onChange(empId);
    setIsOpen(false);
    setQuery('');
  };

  return (
    <div className="relative w-full">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        className={`w-full flex items-center justify-between gap-1.5 rounded-lg border text-left transition-all ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs'
        } ${borderStyle} ${
          disabled ? 'opacity-60 cursor-not-allowed' : 'hover:border-blue-400 cursor-pointer'
        }`}
      >
        <div className="min-w-0 flex-1 truncate">
          {selectedTeacher ? (
            <span className="font-semibold truncate block">{selectedTeacher.fullName}</span>
          ) : (
            <span className="italic opacity-80 truncate block">{placeholder}</span>
          )}
        </div>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 opacity-60 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: `${menuPos.top}px`,
            left: `${menuPos.left}px`,
            width: `${menuPos.width}px`,
            zIndex: 70
          }}
          className="bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden animate-in fade-in duration-100"
        >
          <div className="p-2 border-b border-slate-100 bg-slate-50 flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search teacher by name or role..."
              className="w-full text-xs bg-transparent focus:outline-hidden text-slate-800 placeholder-slate-400"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-slate-400 hover:text-slate-600 p-0.5"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="max-h-52 overflow-y-auto py-1">
            {value && (
              <button
                type="button"
                onClick={() => handleSelect('')}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50 flex items-center gap-2 border-b border-slate-100"
              >
                <UserX className="w-3.5 h-3.5 shrink-0" />
                <span>Unassign / Clear Teacher</span>
              </button>
            )}

            {filteredTeachers.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500 italic">
                No matching teachers found.
              </div>
            ) : (
              filteredTeachers.map((t) => {
                const isSelected = String(t.employeeId) === String(value);
                return (
                  <button
                    key={t.employeeId}
                    type="button"
                    onClick={() => handleSelect(String(t.employeeId))}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                      isSelected ? 'bg-blue-50 text-blue-900 font-semibold' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{t.fullName}</div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {t.roleName} {t.email ? `• ${t.email}` : ''}
                      </div>
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default SearchableTeacherSelect;
