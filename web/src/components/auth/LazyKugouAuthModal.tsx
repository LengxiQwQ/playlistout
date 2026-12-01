import React from 'react';

export const loadKugouAuthModal = () =>
  import('./KugouAuthModal').then((m) => ({ default: m.KugouAuthModal }));

export const LazyKugouAuthModal = React.lazy(loadKugouAuthModal);
