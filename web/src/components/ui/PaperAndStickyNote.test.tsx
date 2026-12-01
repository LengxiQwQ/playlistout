import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Paper } from './Paper';
import { StickyNote } from './StickyNote';

describe('Paper & StickyNote without legacy mousemove tilt overhead (P2.9)', () => {
  it('does not call getBoundingClientRect or set tilt/glare CSS vars on mousemove', () => {
    render(
      <div>
        <Paper data-testid="paper" interactive>
          paper content
        </Paper>
        <StickyNote data-testid="sticky" interactive>
          sticky content
        </StickyNote>
      </div>,
    );

    const paper = screen.getByTestId('paper');
    const sticky = screen.getByTestId('sticky');

    const paperRectSpy = vi.spyOn(paper, 'getBoundingClientRect');
    const stickyRectSpy = vi.spyOn(sticky, 'getBoundingClientRect');

    fireEvent.mouseEnter(paper);
    fireEvent.mouseMove(paper, { clientX: 50, clientY: 50 });
    fireEvent.mouseLeave(paper);

    fireEvent.mouseEnter(sticky);
    fireEvent.mouseMove(sticky, { clientX: 50, clientY: 50 });
    fireEvent.mouseLeave(sticky);

    expect(paperRectSpy).not.toHaveBeenCalled();
    expect(stickyRectSpy).not.toHaveBeenCalled();
    expect(paper).not.toHaveClass('is-tracking');
    expect(sticky).not.toHaveClass('is-tracking');
    expect(paper.style.getPropertyValue('--tilt-x')).toBe('');
    expect(sticky.style.getPropertyValue('--tape-glare-pos')).toBe('');
  });
});
