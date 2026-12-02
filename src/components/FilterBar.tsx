import React from 'react';
import { Search, X, MapPin, SlidersHorizontal, CheckCircle2, AlertCircle, Sparkles } from 'lucide-react';
import { CampusZone, AvailabilityStatus } from '../types';
import { getZoneDisplayLabel } from '../utils/marketplace';

interface FilterBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedZone: CampusZone;
  onZoneChange: (zone: CampusZone) => void;
  selectedAvailability: AvailabilityStatus | 'All';
  onAvailabilityChange: (status: AvailabilityStatus | 'All') => void;
  deliveryOnly: boolean;
  onDeliveryOnlyChange: (delivery: boolean) => void;
  topHustlersOnly: boolean;
  onTopHustlersOnlyChange: (top: boolean) => void;
  totalResults: number;
  onResetFilters: () => void;
  hasActiveFilters: boolean;
}

const ZONES: CampusZone[] = [
  'All Zones',
  'School Hostel',
  'Main Gate',
  'Off-Campus Lodges',
];

export const FilterBar: React.FC<FilterBarProps> = ({
  searchQuery,
  onSearchChange,
  selectedZone,
  onZoneChange,
  selectedAvailability,
  onAvailabilityChange,
  deliveryOnly,
  onDeliveryOnlyChange,
  topHustlersOnly,
  onTopHustlersOnlyChange,
  totalResults,
  onResetFilters,
  hasActiveFilters,
}) => {
  return (
    <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 py-3.5 px-4 sm:px-6 lg:px-8 transition-colors">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Search Input */}
        <div className="relative flex-1 max-w-2xl">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
            <Search className="h-4 w-4 text-slate-400" />
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search snacks, tailoring, books, hair styling, member seller..."
            className="w-full pl-10 pr-9 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-transparent text-slate-900 dark:text-slate-100 placeholder-slate-400 font-medium transition"
          />
          {searchQuery && (
            <button
              onClick={() => onSearchChange('')}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Filter Controls Row */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 md:pb-0">
          {/* Hostel / Zone Dropdown */}
          <div className="relative flex-shrink-0">
            <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-600 focus-within:ring-2 focus-within:ring-[#1D4ED8]">
              <MapPin className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400" />
              <label htmlFor="zone-select" className="sr-only">
                Church or Community Location
              </label>
              <select
                id="zone-select"
                value={selectedZone}
                onChange={(e) => onZoneChange(e.target.value as CampusZone)}
                className="bg-transparent text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold focus:outline-none cursor-pointer pr-2"
              >
                {ZONES.map((zone) => (
                  <option key={zone} value={zone} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {getZoneDisplayLabel(zone)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Availability Status Filter */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 flex-shrink-0 text-xs font-semibold">
            <button
              onClick={() => onAvailabilityChange('All')}
              className={`px-2.5 py-1 rounded-lg transition ${
                selectedAvailability === 'All'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All Status
            </button>
            <button
              onClick={() => onAvailabilityChange('Free Now')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg transition ${
                selectedAvailability === 'Free Now'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold shadow-xs border border-emerald-200 dark:border-emerald-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>Free Now</span>
            </button>
            <button
              onClick={() => onAvailabilityChange('In Lecture Hall')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg transition ${
                selectedAvailability === 'In Lecture Hall'
                  ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-bold shadow-xs border border-red-200 dark:border-red-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-[#DC2626]"></span>
              <span>In Service</span>
            </button>
          </div>

          {/* Featured Sellers Toggle */}
          <button
            onClick={() => onTopHustlersOnlyChange(!topHustlersOnly)}
            className={`flex-shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold border transition ${
              topHustlersOnly
                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700 font-bold'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
            title="Filter by Featured Wordspring Sellers"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span className="hidden sm:inline">Featured Sellers</span>
            <span className="sm:hidden">Featured</span>
          </button>

          {/* Clear Filters Button if any applied */}
          {hasActiveFilters && (
            <button
              onClick={onResetFilters}
              className="flex-shrink-0 text-xs font-semibold text-red-600 dark:text-red-400 hover:text-red-700 underline px-2 py-1"
            >
              Reset
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
