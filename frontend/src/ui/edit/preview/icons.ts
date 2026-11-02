const wrap = (inner: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const PV_ICONS: Record<string, string> = {
  play: wrap('<path d="M8 5.5v13l11-6.5z"/>'),
  pause: wrap('<rect x="6.5" y="5" width="3.8" height="14" rx="1"/><rect x="13.7" y="5" width="3.8" height="14" rx="1"/>'),
  stepBack: wrap('<path d="M6 5.5v13M18 5.5v13L9 12z"/>'),
  stepForward: wrap('<path d="M18 5.5v13M6 5.5v13l9-6.5z"/>'),
  volume: wrap('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  muted: wrap('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  camera: wrap('<path d="M4 8.5h3l1.5-2.5h7L17 8.5h3a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.2" r="3.4"/>'),
  expand: wrap('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  collapse: wrap('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  chevronUp: wrap('<path d="M6 15l6-6 6 6"/>'),
  mask: wrap('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="12" cy="12" r="4.2" stroke-dasharray="2.2 2.2"/>'),
  retry: wrap('<path d="M20 12a8 8 0 1 1-2.6-5.9M20 4.5v4.6h-4.6"/>'),
};

export const pvIcon = (name: string): string => PV_ICONS[name] ?? '';
