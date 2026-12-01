import React from 'react';
import { createPortal } from 'react-dom';

/**
 * Immediate modal shell fallback shown while a lazy-loaded modal chunk is fetching.
 * Preserves "interaction response first" by painting the backdrop and empty paper frame at once.
 */
export const ModalShellFallback: React.FC<{ maxWidth?: string }> = ({ maxWidth = '620px' }) => {
  const node = (
    <div
      className="modal-backdrop"
      data-testid="modal-loading-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'var(--bg-backdrop)',
        backdropFilter: 'blur(3px)',
        WebkitBackdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.25rem',
        zIndex: 1000,
      }}
    >
      <div
        className="modal-container hand-drawn-border paper-shadow"
        role="dialog"
        aria-modal="true"
        aria-busy="true"
        aria-label="加载中"
        data-testid="modal-loading-shell"
        style={{
          position: 'relative',
          backgroundColor: 'var(--bg-raised)',
          maxWidth,
          width: '100%',
          minHeight: '260px',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          className="modal-header"
          style={{
            padding: '1.25rem 1.75rem',
            borderBottom: '2px dashed var(--line)',
            minHeight: '3.75rem',
          }}
        />
        <div
          className="modal-content"
          style={{
            padding: '2rem 1.75rem',
            flex: 1,
          }}
        />
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
};
