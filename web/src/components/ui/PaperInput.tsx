import React, { useCallback, useId, useLayoutEffect, useEffect, useRef } from 'react';
import { useTranslation } from '../../i18n';

export interface PaperInputProps {
  id?: string;
  name?: string;
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onClear?: () => void;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  readOnly?: boolean;
  maxLength?: number;
  multiline?: boolean;
  maxHeight?: number;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
}

export const PaperInput: React.FC<PaperInputProps> = ({
  id,
  name,
  value,
  onChange,
  onPaste,
  onKeyDown,
  onClear,
  placeholder,
  disabled,
  autoFocus,
  readOnly,
  maxLength,
  multiline = false,
  maxHeight = 168,
  className = '',
  style,
  ...ariaProps
}) => {
  const { t } = useTranslation();
  const generatedId = useId();
  const resolvedId = id ?? `paper-input-${generatedId}`;
  const resolvedName = name ?? 'playlist-url';
  const hasValue = Boolean(value && String(value).length > 0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const syncTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const scrollHeight = el.scrollHeight;
    if (scrollHeight > 0) {
      const nextHeight = Math.min(scrollHeight, maxHeight);
      el.style.height = `${nextHeight}px`;
      el.style.overflowY = scrollHeight > maxHeight ? 'auto' : 'hidden';
    } else {
      el.style.height = '';
      el.style.overflowY = 'hidden';
    }
  }, [maxHeight]);

  useLayoutEffect(() => {
    if (!multiline) return;
    syncTextareaHeight();
  }, [multiline, value, syncTextareaHeight]);

  useEffect(() => {
    if (!multiline || typeof window === 'undefined') return;
    const handleResize = () => syncTextareaHeight();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [multiline, syncTextareaHeight]);

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const form = e.currentTarget.form ?? e.currentTarget.closest('form');
      if (form) {
        if (typeof form.requestSubmit === 'function') {
          form.requestSubmit();
        } else {
          form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
      }
    }
  };

  return (
    <div
      className={`paper-input-container ${multiline ? 'is-multiline' : ''} ${className}`.trim()}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        width: '100%',
        backgroundColor: 'var(--bg-surface)',
        border: '2px solid var(--line-ink)',
        borderRadius: '14px 225px 14px 255px / 255px 14px 225px 14px',
        boxShadow: 'inset 0 2px 4px color-mix(in srgb, var(--shadow-color) 20%, transparent), 2px 3px 0 var(--shadow-color)',
        padding: '0.2rem 0.65rem',
        transition: 'border-color 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease',
        ...style,
      }}
    >
      {multiline ? (
        <textarea
          ref={textareaRef}
          id={resolvedId}
          name={resolvedName}
          rows={1}
          data-clarity-mask="true"
          value={value}
          onChange={onChange}
          onPaste={onPaste}
          onKeyDown={handleTextareaKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          autoFocus={autoFocus}
          readOnly={readOnly}
          maxLength={maxLength}
          className="paper-input-field paper-input-textarea font-mono"
          style={{
            width: '100%',
            border: 'none',
            outline: 'none',
            backgroundColor: 'transparent',
            color: 'var(--text)',
            fontSize: '0.925rem',
            lineHeight: 1.45,
            padding: '0.56rem 0.5rem',
            margin: 0,
            resize: 'none',
            overflow: 'hidden',
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
            display: 'block',
          }}
          {...ariaProps}
        />
      ) : (
        <input
          id={resolvedId}
          name={resolvedName}
          type="text"
          data-clarity-mask="true"
          value={value}
          onChange={onChange}
          onPaste={onPaste}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          autoFocus={autoFocus}
          readOnly={readOnly}
          maxLength={maxLength}
          className="paper-input-field font-mono"
          style={{
            width: '100%',
            border: 'none',
            outline: 'none',
            backgroundColor: 'transparent',
            color: 'var(--text)',
            fontSize: '0.925rem',
            padding: '0.65rem 0.5rem',
          }}
          {...ariaProps}
        />
      )}
      {hasValue && onClear && (
        <button
          type="button"
          onClick={onClear}
          className="ui-hitbox btn-paper-clear font-mono"
          aria-label={t.search.clearInput}
          style={{ flexShrink: 0, marginLeft: '0.25rem' }}
        >
          <span className="ui-face btn-paper-clear-face">✕</span>
        </button>
      )}
    </div>
  );
};
