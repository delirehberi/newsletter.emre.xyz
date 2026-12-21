import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const ESCAPE_KEY = 'Escape';
const TAB_KEY = 'Tab';
const CLOSE_LABEL = 'Close dialog';
const OVERLAY_CLASSES = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in';
const PANEL_BASE_CLASSES = 'w-full rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl';
const DEFAULT_SIZE_CLASS = 'max-w-md';

/**
 * Returns the index to focus when Tab should wrap inside the dialog, or null when the browser's
 * default Tab movement is already inside the dialog. -1 targets the panel when no controls are
 * enabled. `currentIndex` is -1 when focus is outside.
 */
export function resolveTrappedTabIndex(currentIndex: number, focusableCount: number, shiftKey: boolean): number | null {
  if (focusableCount === 0) return -1;
  if (currentIndex < 0) return shiftKey ? focusableCount - 1 : 0;
  if (shiftKey && currentIndex === 0) return focusableCount - 1;
  if (!shiftKey && currentIndex === focusableCount - 1) return 0;
  return null;
}

function getFocusableElements(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
}

interface ModalProps {
  title: string;
  description?: string;
  leading?: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  closeDisabled?: boolean;
  sizeClass?: string;
  children: ReactNode;
}

export function Modal({
  title,
  description,
  leading,
  actions,
  onClose,
  closeDisabled = false,
  sizeClass = DEFAULT_SIZE_CLASS,
  children,
}: ModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const elementToRestore = document.activeElement;
    const panel = panelRef.current;
    const [firstFocusable] = getFocusableElements(panel);
    if (firstFocusable) {
      firstFocusable.focus();
    } else {
      panel?.focus();
    }

    return () => {
      if (elementToRestore instanceof HTMLElement) {
        elementToRestore.focus();
      }
    };
  }, []);

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === ESCAPE_KEY) {
      event.stopPropagation();
      if (!closeDisabled) onClose();
      return;
    }
    if (event.key !== TAB_KEY) return;

    const focusables = getFocusableElements(panelRef.current);
    const currentIndex = focusables.findIndex((element) => element === document.activeElement);
    const nextIndex = resolveTrappedTabIndex(currentIndex, focusables.length, event.shiftKey);
    if (nextIndex === null) return;

    event.preventDefault();
    if (nextIndex < 0) {
      panelRef.current?.focus();
    } else {
      focusables[nextIndex]?.focus();
    }
  };

  return (
    <div className={OVERLAY_CLASSES}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handlePanelKeyDown}
        className={`${PANEL_BASE_CLASSES} ${sizeClass}`}
      >
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            {leading}
            <div>
              <h3 id={titleId} className="font-bold text-white text-base">
                {title}
              </h3>
              {description && <p className="text-xs text-slate-400">{description}</p>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <button
              type="button"
              onClick={onClose}
              disabled={closeDisabled}
              aria-label={CLOSE_LABEL}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
