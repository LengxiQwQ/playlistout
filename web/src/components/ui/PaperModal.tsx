import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { Tape } from './Tape';
import { useModalPresence } from '../../hooks/useModalPresence';
import { useDialog } from '../../hooks/useDialog';

export interface PaperModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
  titleId?: string;
  closeLabel?: string;
  maxWidth?: string;
  surfaceColor?: string;
  footerBg?: string;
  contentStyle?: React.CSSProperties;
}

export const PaperModal: React.FC<PaperModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  footer,
  testId = 'paper-modal',
  titleId = 'paper-modal-title',
  closeLabel = '关闭对话框',
  maxWidth = '640px',
  surfaceColor = 'var(--bg-raised)',
  footerBg = 'var(--bg-sunken)',
  contentStyle,
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const { shouldRender, isClosing } = useModalPresence(isOpen);

  useDialog({
    isOpen: isOpen && shouldRender,
    onClose,
    dialogRef: modalRef,
    initialFocusRef: closeButtonRef,
  });

  if (!shouldRender) return null;

  const requestClose = () => {
    if (!isClosing) {
      onClose();
    }
  };

  const modalContent = (
    <div
      className={`modal-backdrop${isClosing ? ' is-closing' : ''}`}
      onClick={requestClose}
      data-testid={`${testId}-backdrop`}
      data-closing={isClosing ? 'true' : undefined}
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
      }}
    >
      <div
        className={`modal-container hand-drawn-border paper-shadow${isClosing ? ' is-closing' : ''}`}
        ref={modalRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={testId}
        data-closing={isClosing ? 'true' : undefined}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          backgroundColor: surfaceColor,
          maxWidth,
          width: '100%',
          maxHeight: 'min(85dvh, calc(100dvh - 2rem))',
          display: 'flex',
          flexDirection: 'column',
          transformOrigin: 'center center',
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
          <h2 id={titleId} className="font-marker text-2xl" style={{ margin: 0 }}>
            {title}
          </h2>
          <button
            type="button"
            ref={closeButtonRef}
            className="ui-hitbox btn-modal-close font-mono sticker-hitbox"
            onClick={requestClose}
            aria-label={closeLabel}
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
            ...contentStyle,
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
              backgroundColor: footerBg,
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
