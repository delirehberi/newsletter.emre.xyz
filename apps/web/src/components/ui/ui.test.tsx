import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { Alert } from './Alert';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal, resolveTrappedTabIndex } from './Modal';
import { formatDate } from './formatDate';

describe('resolveTrappedTabIndex', () => {
  it('wraps forward Tab from the last focusable element back to the first', () => {
    expect(resolveTrappedTabIndex(2, 3, false)).toBe(0);
  });

  it('wraps Shift+Tab from the first focusable element to the last', () => {
    expect(resolveTrappedTabIndex(0, 3, true)).toBe(2);
  });

  it('keeps the browser default Tab movement between inner elements', () => {
    expect(resolveTrappedTabIndex(1, 3, false)).toBeNull();
    expect(resolveTrappedTabIndex(1, 3, true)).toBeNull();
  });

  it('pulls focus back inside when it is outside the dialog', () => {
    expect(resolveTrappedTabIndex(-1, 3, false)).toBe(0);
    expect(resolveTrappedTabIndex(-1, 3, true)).toBe(2);
  });

  it('keeps focus on the panel when pending work disables every control', () => {
    expect(resolveTrappedTabIndex(-1, 0, false)).toBe(-1);
    expect(resolveTrappedTabIndex(-1, 0, true)).toBe(-1);
  });
});

describe('Modal', () => {
  it('disables the header close button during pending deletion', () => {
    const markup = renderToStaticMarkup(
      createElement(Modal, { title: 'Deleting draft', onClose: () => {}, closeDisabled: true, children: 'body' })
    );
    expect(markup).toContain('disabled=""');
  });

  it('renders an accessible dialog labelled by its title', () => {
    const markup = renderToStaticMarkup(
      createElement(Modal, { title: 'Add New Subscriber', onClose: () => {}, children: 'body' })
    );

    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-modal="true"');
    const labelledBy = markup.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(labelledBy).toBeTruthy();
    expect(markup).toContain(`<h3 id="${labelledBy}"`);
    expect(markup).toContain('Add New Subscriber');
  });
});

describe('ConfirmDialog', () => {
  it('renders the message with cancel and confirm actions', () => {
    const markup = renderToStaticMarkup(
      createElement(ConfirmDialog, {
        title: 'Delete subscriber',
        message: 'This cannot be undone.',
        confirmLabel: 'Delete',
        onConfirm: () => {},
        onCancel: () => {},
      })
    );

    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('This cannot be undone.');
    expect(markup).toContain('>Cancel<');
    expect(markup).toContain('>Delete<');
  });
});

describe('Alert', () => {
  it('announces success messages politely and error messages assertively', () => {
    const successMarkup = renderToStaticMarkup(createElement(Alert, { tone: 'success', children: 'Saved' }));
    const errorMarkup = renderToStaticMarkup(createElement(Alert, { tone: 'error', children: 'Failed' }));

    expect(successMarkup).toContain('role="status"');
    expect(successMarkup).toContain('text-success-300');
    expect(errorMarkup).toContain('role="alert"');
    expect(errorMarkup).toContain('text-error-300');
  });
});

describe('formatDate', () => {
  it('formats unix seconds in en-US with the default short date fields', () => {
    expect(formatDate(1767268800)).toBe('Jan 1, 2026');
  });

  it('honours custom date fields while keeping the en-US locale', () => {
    expect(formatDate(1767268800, { month: 'short', day: 'numeric' })).toBe('Jan 1');
  });
});
