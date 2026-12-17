import { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type { ConfirmDialogState } from '../types';

interface ConfirmDialogProps {
  dialog: ConfirmDialogState;
  onClose: () => void;
}

export function ConfirmDialog({ dialog, onClose }: ConfirmDialogProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!dialog.isOpen) return null;

  const handleConfirm = async () => {
    setIsSubmitting(true);
    try {
      await dialog.onConfirm();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const isDanger = dialog.variant === 'danger';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111827] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                isDanger
                  ? 'border-red-500/30 bg-red-500/10 text-red-400'
                  : 'border-sky-500/30 bg-sky-500/10 text-sky-400'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h3
                id="confirm-dialog-title"
                className="font-display text-base font-semibold text-slate-100"
              >
                {dialog.title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
                {dialog.description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close confirmation dialog"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-800/80 pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="whitespace-nowrap shrink-0 rounded-lg border border-slate-700 bg-transparent px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isSubmitting}
            className={`whitespace-nowrap shrink-0 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
              isDanger
                ? 'bg-red-600 text-white hover:bg-red-500'
                : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
            }`}
          >
            {isSubmitting ? 'Processing...' : dialog.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
