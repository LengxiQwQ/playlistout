import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Tape } from './Tape';

export interface PaperModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
}

export const PaperModal: React.FC<PaperModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  footer,
  testId = 'paper-modal',
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isOpen) {
      closeButtonRef.current?.focus({ preventScroll: true });

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          onClose();
        }
      };

      document.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';

      return () => {
        document.removeEventListener('keydown', handleKeyDown);
        document.body.style.overflow = '';
      };
    }
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const modalContent = (
    <div
      className="modal-backdrop"
      onClick={onClose}
      data-testid={`${testId}-backdrop`}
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
        overflowY: 'auto',
        animation: 'modalBackdropFadeIn 0.18s ease-out forwards',
      }}
    >
      <div
        className="modal-container hand-drawn-border paper-shadow"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="paper-modal-title"
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          backgroundColor: 'var(--bg-raised)',
          maxWidth: '640px',
          width: '100%',
          maxHeight: 'min(85dvh, calc(100dvh - 2rem))',
          display: 'flex',
          flexDirection: 'column',
          animation: 'paperModalIn 0.22s cubic-bezier(0.16, 1, 0.3, 1) forwards',
          transform: 'rotate(0.2deg)',
          transformOrigin: 'center center',
          willChange: 'transform, opacity',
        }}
      >
        <Tape
          color="pink"
          rotateDeg={4}
          style={{
            position: 'absolute',
            top: '-0.85rem',
            right: '2rem',
            zIndex: 10,
          }}
        />

        <div
          className="modal-header"
          style={{
            padding: '1.25rem 1.75rem',
            borderBottom: '2px dashed var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <h2 id="paper-modal-title" className="font-marker text-2xl" style={{ margin: 0 }}>
            {title}
          </h2>
          <button
            type="button"
            ref={closeButtonRef}
            className="ui-hitbox btn-modal-close font-mono sticker-hitbox"
            onClick={onClose}
            aria-label="关闭对话框"
            style={{
              width: '2rem',
              height: '2rem',
              cursor: 'pointer',
            }}
          >
            <span
              className="ui-face sticker sticker-face btn-modal-close-face"
              style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '50%',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              ✕
            </span>
          </button>
        </div>

        <div
          className="modal-content"
          style={{
            padding: '1.5rem 1.75rem',
            overflowY: 'auto',
            lineHeight: 1.65,
            color: 'var(--text)',
          }}
        >
          {children}
        </div>

        {footer && (
          <div
            className="modal-footer"
            style={{
              padding: '1rem 1.75rem',
              borderTop: '2px dashed var(--line)',
              display: 'flex',
              justifyContent: 'flex-end',
              backgroundColor: 'var(--bg-sunken)',
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
