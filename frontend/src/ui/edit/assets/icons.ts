const wrap = (inner: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const EA_ICONS: Record<string, string> = {
  media: wrap('<rect x="3.500" y="5" width="17" height="14" rx="2.500"/><path d="M3.800 16l5-4.500 3.500 3 2.500-2.200 5 4.200"/><circle cx="9" cy="9.500" r="1.500"/>'),
  sounds: wrap('<path d="M4 10v4M8 6.500v11M12 3.500v17M16 7.500v9M20 10v4"/>'),
  text: wrap('<path d="M5 6.500V5h14v1.500M12 5v14M9 19h6"/>'),
  stickers: wrap('<path d="M5 4h14a1 1 0 0 1 1 1v9l-6 6H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M14 20v-5a1 1 0 0 1 1-1h5"/><circle cx="9" cy="9.500" r="1.200"/>'),
  effects: wrap('<circle cx="9.500" cy="12" r="5.500"/><circle cx="15" cy="12" r="5.500"/>'),
  captions: wrap('<rect x="3" y="5" width="18" height="14" rx="2.500"/><path d="M7 11h4M13 11h4M7 15h2M11 15h6"/>'),
  settings: wrap('<path d="M5 7h9M18 7h1M5 17h1M10 17h9"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
  plus: wrap('<path d="M12 5v14M5 12h14"/>'),
  play: wrap('<path d="M8 5.500v13l11-6.500z"/>'),
  pause: wrap('<rect x="6.500" y="5" width="3.800" height="14" rx="1"/><rect x="13.700" y="5" width="3.800" height="14" rx="1"/>'),
  heart: wrap('<path d="M12 19.500S4 14.800 4 9.300A4.300 4.300 0 0 1 12 7.400a4.300 4.300 0 0 1 8 1.900c0 5.500-8 10.200-8 10.200z"/>'),
  search: wrap('<circle cx="10.500" cy="10.500" r="6.300"/><path d="M15.200 15.200l5.300 5.300"/>'),
  close: wrap('<path d="M6 6l12 12M18 6L6 18"/>'),
  trash: wrap('<path d="M4.500 6.500h15M9.500 6.500v-2h5v2M6.500 6.500l.8 12.500a1.500 1.500 0 0 0 1.500 1.400h6.400a1.500 1.500 0 0 0 1.500-1.400l.8-12.500"/>'),
  clock: wrap('<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>'),
};

export const eaIcon = (name: string, size = 14): string =>
  `<span class="fc-ea-ico" style="width:${size}px;height:${size}px" aria-hidden="true">${EA_ICONS[name] ?? ''}</span>`;
