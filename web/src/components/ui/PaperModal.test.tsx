import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, act } from '@testing-library/react';
import { PaperModal } from './PaperModal';
import { MODAL_EXIT_DURATION_MS } from '../../hooks/useModalPresence';

describe('PaperModal exit animation & presence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('plays closing animation before unmounting when isOpen transitions to false', () => {
    const { rerender } = render(
      <PaperModal isOpen={true} onClose={vi.fn()} title="Test Modal">
        <p>Body</p>
      </PaperModal>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(dialog.style.transform).toBe('');
    expect(dialog.style.willChange).toBe('');

    rerender(
      <PaperModal isOpen={false} onClose={vi.fn()} title="Test Modal">
        <p>Body</p>
      </PaperModal>,
    );

    // Still mounted in closing state during exit duration
    const closingDialog = screen.getByRole('dialog');
    expect(closingDialog).toHaveAttribute('data-closing', 'true');
    expect(closingDialog).toHaveClass('is-closing');
    expect(screen.getByTestId('paper-modal-backdrop')).toHaveClass('is-closing');

    act(() => {
      vi.advanceTimersByTime(MODAL_EXIT_DURATION_MS - 1);
    });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('unmounts immediately when prefers-reduced-motion is reduce', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );

    const { rerender } = render(
      <PaperModal isOpen={true} onClose={vi.fn()} title="Reduced Modal">
        <p>Body</p>
      </PaperModal>,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    rerender(
      <PaperModal isOpen={false} onClose={vi.fn()} title="Reduced Modal">
        <p>Body</p>
      </PaperModal>,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('cancels pending unmount if reopened during closing animation', () => {
    const { rerender } = render(
      <PaperModal isOpen={true} onClose={vi.fn()} title="Reopen Modal">
        <p>Body</p>
      </PaperModal>,
    );

    rerender(
      <PaperModal isOpen={false} onClose={vi.fn()} title="Reopen Modal">
        <p>Body</p>
      </PaperModal>,
    );
    expect(screen.getByRole('dialog')).toHaveAttribute('data-closing', 'true');

    act(() => {
      vi.advanceTimersByTime(80);
    });

    rerender(
      <PaperModal isOpen={true} onClose={vi.fn()} title="Reopen Modal">
        <p>Body</p>
      </PaperModal>,
    );

    act(() => {
      vi.advanceTimersByTime(200);
    });

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(dialog).not.toHaveAttribute('data-closing');
  });
});
