'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';

interface CursorPaginationBarProps {
  currentPage: number;
  pageSize: 10 | 25 | 50;
  hasMore: boolean;
  hasPrevious: boolean;
  totalCount: number;
  itemCountOnPage: number;
  loading: boolean;
  onPageSizeChange: (nextSize: 10 | 25 | 50) => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
}

export function CursorPaginationBar({
  currentPage,
  pageSize,
  hasMore,
  hasPrevious,
  totalCount,
  itemCountOnPage,
  loading,
  onPageSizeChange,
  onPreviousPage,
  onNextPage,
}: CursorPaginationBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 bg-slate-50/80 text-xs text-slate-600">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold text-slate-800">
          Page {currentPage}
        </span>
        <span className="text-slate-300">|</span>
        <span>
          Showing <strong>{itemCountOnPage}</strong> of{' '}
          <strong>{totalCount}</strong> total records
        </span>
        {loading && (
          <span className="inline-flex items-center gap-1 text-blue-600 font-semibold">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Fetching page...
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          <span>Rows:</span>
          <select
            aria-label="Records per page"
            value={pageSize}
            disabled={loading}
            onChange={(e) => onPageSizeChange(Number(e.target.value) as 10 | 25 | 50)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
          </select>
        </label>

        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            disabled={!hasPrevious || loading}
            onClick={onPreviousPage}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Previous
          </button>
          <button
            type="button"
            disabled={!hasMore || loading}
            onClick={onNextPage}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

