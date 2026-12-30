import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Clock, X, AlertCircle } from 'lucide-react';

interface ResearchNotesModalProps {
  activityTitle: string;
  elapsedSeconds: number;
  confirmLabel: string;
  onConfirm: (notes: string) => Promise<void> | void;
  onCancel: () => void;
}

function formatDurationBadge(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function ResearchNotesModal({
  activityTitle,
  elapsedSeconds,
  confirmLabel,
  onConfirm,
  onCancel,
}: ResearchNotesModalProps) {
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      textareaRef.current?.focus();
    }, 50);
    return () => clearTimeout(timer);
  }, []);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = notes.trim();
    if (!trimmed) {
      setError('Please enter what research you completed before continuing.');
      textareaRef.current?.focus();
      return;
    }
    setError('');
    setIsSubmitting(true);
    try {
      await onConfirm(trimmed);
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div data-custom-esc="true" className="fixed inset-0 z-[120] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
        onClick={() => {
          if (!isSubmitting) onCancel();
        }}
      />
      <form
        onSubmit={handleSubmit}
        className="relative bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-indigo-50/60">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-gray-900">Research Summary Required</h3>
              <p className="text-[11px] font-semibold text-indigo-700 flex items-center gap-1.5">
                <span>{activityTitle}</span>
                <span>•</span>
                <span className="inline-flex items-center gap-1 font-mono">
                  <Clock className="w-3 h-3" />
                  {formatDurationBadge(elapsedSeconds)}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-white rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
              What research did you make? <span className="text-rose-500">*</span>
            </label>
            <textarea
              ref={textareaRef}
              rows={4}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                if (error && e.target.value.trim()) setError('');
              }}
              placeholder="e.g., Explored packaging design trends for cosmetic boxes, shortlisted typography references and die-cut dimensions..."
              className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-800 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition-all resize-none"
            />
          </div>

          {error && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <p className="text-[11px] text-gray-500 leading-relaxed">
            Your research summary will be saved to your <strong>Work Logs</strong> and today&apos;s{' '}
            <strong>Daily Progress</strong> report.
          </p>
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 bg-gray-50 border-t border-gray-100">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-200/70 rounded-xl transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold rounded-xl shadow-md shadow-indigo-600/20 transition-all cursor-pointer"
          >
            {isSubmitting ? 'Saving...' : confirmLabel}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
