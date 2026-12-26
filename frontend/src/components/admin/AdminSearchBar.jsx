import React from 'react';
import { Search, X, RotateCcw } from 'lucide-react';

const AdminSearchBar = ({
  search,
  searchValue,
  value,
  onSearchChange,
  onChange,
  searchPlaceholder,
  placeholder,
  filters = [],
  filterValue,
  onFilterChange,
  filterOptions,
  statusValue,
  onStatusChange,
  statusOptions,
  onReset
}) => {
  const effectiveSearch = search !== undefined ? search : searchValue !== undefined ? searchValue : (value ?? '');
  const handleSearch = onSearchChange || onChange || (() => {});
  const effectivePlaceholder = searchPlaceholder || placeholder || 'Search records...';

  // Normalize either filters[] prop or legacy (filterOptions + statusOptions) props
  const normalizedFilters = [...filters];
  if (Array.isArray(filterOptions) && filterOptions.length > 0 && onFilterChange) {
    normalizedFilters.push({
      name: 'filter',
      label: '',
      value: filterValue ?? 'ALL',
      onChange: onFilterChange,
      options: filterOptions
    });
  }
  if (Array.isArray(statusOptions) && statusOptions.length > 0 && onStatusChange) {
    normalizedFilters.push({
      name: 'status',
      label: 'Status',
      value: statusValue ?? 'ALL',
      onChange: onStatusChange,
      options: statusOptions
    });
  }

  return (
    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3 sm:space-y-0 sm:flex sm:items-center sm:gap-3">
      {/* Search Input */}
      <div className="relative flex-1">
        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
          <Search className="w-4 h-4" />
        </div>
        <input
          type="text"
          value={effectiveSearch}
          onChange={(e) => handleSearch(e.target.value)}
          placeholder={effectivePlaceholder}
          className="w-full pl-10 pr-9 py-2 text-sm bg-slate-50 hover:bg-slate-100/80 focus:bg-white text-slate-800 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
        />
        {effectiveSearch && (
          <button
            type="button"
            onClick={() => handleSearch('')}
            title="Clear search"
            className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Filter Dropdowns */}
      {(normalizedFilters.length > 0 || onReset) && (
        <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
          {normalizedFilters.map((filter) => (
            <div key={filter.name} className="flex items-center space-x-1.5">
              {filter.label && (
                <span className="text-xs font-medium text-slate-500 hidden md:inline">{filter.label}:</span>
              )}
              <select
                value={filter.value}
                onChange={(e) => filter.onChange(e.target.value)}
                className="px-3 py-2 text-sm bg-slate-50 hover:bg-slate-100/80 focus:bg-white text-slate-700 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors cursor-pointer"
              >
                {filter.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          ))}

          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              title="Reset Search and Filters"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminSearchBar;
