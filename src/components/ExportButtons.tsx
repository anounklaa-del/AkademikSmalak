import React from 'react';
import { FileSpreadsheet, FileText, FileType2, Printer } from 'lucide-react';

interface ExportButtonsProps {
  onPrint?: () => void;
  onExcel?: () => void;
  onWord?: () => void;
  onPdf?: () => void;
  compact?: boolean;
}

export const ExportButtons: React.FC<ExportButtonsProps> = ({
  onPrint,
  onExcel,
  onWord,
  onPdf,
  compact = false,
}) => {
  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
      {onPrint && (
        <button
          type="button"
          onClick={onPrint}
          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
        >
          <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
          <span>Cetak</span>
        </button>
      )}
      {onExcel && (
        <button
          type="button"
          onClick={onExcel}
          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>{compact ? 'Excel' : 'Ekspor Excel'}</span>
        </button>
      )}
      {onWord && (
        <button
          type="button"
          onClick={onWord}
          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
        >
          <FileType2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
          <span>{compact ? 'Word' : 'Ekspor Word'}</span>
        </button>
      )}
      {onPdf && (
        <button
          type="button"
          onClick={onPdf}
          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
        >
          <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
          <span>{compact ? 'PDF' : 'Ekspor PDF'}</span>
        </button>
      )}
    </div>
  );
};
