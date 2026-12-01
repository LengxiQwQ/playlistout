import React from 'react';

export interface PaperProps extends React.HTMLAttributes<HTMLDivElement> {
  color?: 'white' | 'yellow' | 'mint' | 'blue' | 'error' | 'pink' | 'peach' | 'taro';
  borderVariant?: 'default' | 'alt' | 'subtle' | 'none';
  shadow?: 'paper' | 'paper-sm' | 'cutout' | 'cutout-sm' | 'none';
  rotateDeg?: number;
  ruled?: boolean;
  interactive?: boolean;
  tiltFactor?: number;
  as?: 'div' | 'section' | 'article';
}

const colorMap = {
  white: 'var(--bg-surface)',
  yellow: 'var(--tint-lemon-bg)',
  mint: 'var(--tint-mint-bg)',
  blue: 'var(--tint-sky-bg)',
  pink: 'var(--tint-strawberry-bg)',
  peach: 'var(--tint-peach-bg)',
  taro: 'var(--tint-taro-bg)',
  error: 'var(--tint-error-bg)',
};

const borderClassMap = {
  default: 'hand-drawn-border',
  alt: 'hand-drawn-border-alt',
  subtle: 'hand-drawn-border-subtle',
  none: '',
};

const shadowClassMap = {
  paper: 'paper-shadow',
  'paper-sm': 'paper-shadow-sm',
  cutout: 'shadow-cutout',
  'cutout-sm': 'shadow-cutout-sm',
  none: '',
};

export const Paper: React.FC<PaperProps> = ({
  color = 'white',
  borderVariant = 'default',
  shadow = 'paper',
  rotateDeg = 0,
  ruled = false,
  interactive = true,
  tiltFactor: _tiltFactor = 1,
  as: Component = 'div',
  className = '',
  style,
  children,
  ...props
}) => {
  const borderClass = borderClassMap[borderVariant];
  const shadowClass = shadowClassMap[shadow];
  const ruledClass = ruled ? 'ruled' : '';
  const interactiveClass = interactive ? 'is-interactive' : '';

  const { transform: inlineTransform, ...restStyle } = style || {};
  let rot = `${rotateDeg}deg`;
  if (inlineTransform && typeof inlineTransform === 'string') {
    const match = inlineTransform.match(/rotate\(([^)]+)\)/);
    if (match) {
      rot = match[1];
    }
  }

  const combinedStyle: React.CSSProperties = {
    backgroundColor: colorMap[color],
    '--rot': rot,
    position: 'relative',
    ...restStyle,
  };

  return (
    <Component
      className={`journal-paper ${borderClass} ${shadowClass} ${ruledClass} ${interactiveClass} ${className}`.trim()}
      style={combinedStyle}
      {...props}
    >
      {children}
    </Component>
  );
};
