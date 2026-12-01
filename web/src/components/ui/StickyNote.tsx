import React from 'react';
import { Tape } from './Tape';

export interface StickyNoteProps extends React.HTMLAttributes<HTMLDivElement> {
  color?: 'yellow' | 'mint' | 'pink' | 'blue';
  rotateDeg?: number;
  showTapes?: boolean;
  interactive?: boolean;
}

export const StickyNote: React.FC<StickyNoteProps> = ({
  color = 'yellow',
  rotateDeg = 0.35,
  showTapes = true,
  interactive: _interactive = true,
  className = '',
  style,
  children,
  ...props
}) => {
  const bg =
    color === 'yellow'
      ? 'var(--tint-lemon-bg)'
      : color === 'mint'
      ? 'var(--tint-mint-bg)'
      : color === 'pink'
      ? 'var(--tint-strawberry-bg)'
      : 'var(--tint-sky-bg)';

  const { transform: inlineTransform, ...restStyle } = style || {};
  let rot = `${rotateDeg}deg`;
  if (inlineTransform && typeof inlineTransform === 'string') {
    const match = inlineTransform.match(/rotate\(([^)]+)\)/);
    if (match) {
      rot = match[1];
    }
  }

  const combinedStyle: React.CSSProperties = {
    backgroundColor: bg,
    '--rot': rot,
    position: 'relative',
    ...restStyle,
  };

  return (
    <div
      className={`sticky-note-card hand-drawn-border ${className}`.trim()}
      style={combinedStyle}
      {...props}
    >
      {showTapes && (
        <>
          <Tape
            color="pink"
            rotateDeg={-12}
            className="tape-top-left"
            style={{ position: 'absolute', top: '-1rem', left: '-1rem', zIndex: 20 }}
          />
          <Tape
            color="cyan"
            rotateDeg={6}
            className="tape-bottom-right"
            style={{ position: 'absolute', bottom: '-1rem', right: '-1.25rem', zIndex: 20 }}
          />
        </>
      )}
      {children}
    </div>
  );
};
