import React from 'react';
import { CampusCategory } from '../types';
import { getCategoryDisplayLabel } from '../utils/marketplace';
import {
  Sparkles,
  UtensilsCrossed,
  Scissors,
  BookOpen,
  Shirt,
  Bike,
} from 'lucide-react';

interface CategoryPillsProps {
  selectedCategory: CampusCategory;
  onSelectCategory: (category: CampusCategory) => void;
  categoryCounts: Record<CampusCategory, number>;
}

const CATEGORIES: { label: CampusCategory; icon: React.ElementType }[] = [
  { label: 'All', icon: Sparkles },
  { label: 'Food & Snacks', icon: UtensilsCrossed },
  { label: 'Hair & Beauty', icon: Scissors },
  { label: 'Academic & Tech', icon: BookOpen },
  { label: 'Fashion & Thrift', icon: Shirt },
  { label: 'Errands & Laundry', icon: Bike },
];

export const CategoryPills: React.FC<CategoryPillsProps> = ({
  selectedCategory,
  onSelectCategory,
  categoryCounts,
}) => {
  return (
    <div className="w-full bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 py-3 shadow-xs transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center space-x-2 overflow-x-auto no-scrollbar scroll-smooth py-0.5">
          {CATEGORIES.map(({ label, icon: Icon }) => {
            const isSelected = selectedCategory === label;
            const count = categoryCounts[label] ?? 0;

            return (
              <button
                key={label}
                onClick={() => onSelectCategory(label)}
                className={`flex-shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold transition cursor-pointer select-none border ${
                  isSelected
                    ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white border-slate-200 dark:border-slate-700'
                }`}
                role="tab"
                aria-selected={isSelected}
              >
                <Icon
                  className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${
                    isSelected ? 'text-white' : 'text-slate-500 dark:text-slate-400'
                  }`}
                />
                <span>{getCategoryDisplayLabel(label)}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    isSelected
                      ? 'bg-blue-800 text-white'
                      : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
