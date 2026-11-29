const wrap = (inner: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const TL_ICONS: Record<string, string> = {
  split: wrap('<path d="M12 3.500v17"/><path d="M5 7.500h4.500v9H5zM14.500 7.500H19v9h-4.500z"/>'),
  splitLeft: wrap('<path d="M13 3.500v17"/><path d="M4 7.500l3 4.500-3 4.500M7 12h3"/><path d="M16 7.500h4v9h-4z"/>'),
  splitRight: wrap('<path d="M11 3.500v17"/><path d="M20 7.500L17 12l3 4.500M17 12h-3"/><path d="M4 7.500h4v9H4z"/>'),
  trash: wrap('<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 12.500h9l1-12.500M10 10.500v6M14 10.500v6"/>'),
  duplicate: wrap('<rect x="8.500" y="8.500" width="11" height="11" rx="2"/><path d="M15.500 8.500V6a1.500 1.500 0 0 0-1.500-1.500H6A1.500 1.500 0 0 0 4.500 6v8A1.500 1.500 0 0 0 6 15.500h2.500"/>'),
  ripple: wrap('<path d="M4 8h5M4 12h5M4 16h5"/><path d="M13 6.500h7v3h-7zM13 14.500h7v3h-7z"/><path d="M11 9l-2 3 2 3"/>'),
  magnet: wrap('<path d="M6 4.500v8a6 6 0 0 0 12 0v-8"/><path d="M6 8.500h4v-4H6zM14 8.500h4v-4h-4z"/>'),
  bookmark: wrap('<path d="M7 4.500h10v15l-5-3.500-5 3.500z"/>'),
  graph: wrap('<path d="M4.500 19.500V4.500"/><path d="M4.500 19.500h15"/><path d="M6.500 17.500c4 0 3-11 11-11"/>'),
  zoomIn: wrap('<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4 4M11 8.500v5M8.500 11h5"/>'),
  zoomOut: wrap('<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4 4M8.500 11h5"/>'),
  fit: wrap('<path d="M4.500 9V5.500a1 1 0 0 1 1-1H9M15 4.500h3.500a1 1 0 0 1 1 1V9M19.500 15v3.500a1 1 0 0 1-1 1H15M9 19.500H5.500a1 1 0 0 1-1-1V15"/><path d="M8.500 12h7M13 9.500l2.500 2.500-2.500 2.500M11 9.500L8.500 12l2.500 2.500"/>'),
  eye: wrap('<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.800"/>'),
  eyeOff: wrap('<path d="M4 4l16 16"/><path d="M9.500 6.200A9 9 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a15 15 0 0 1-3 3.700M6.200 8.200A15 15 0 0 0 2.500 12S6 18.500 12 18.500a8.600 8.600 0 0 0 3.300-.700"/><path d="M10 10.200a2.800 2.800 0 0 0 3.800 3.800"/>'),
  volume: wrap('<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4z"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>'),
  mute: wrap('<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4z"/><path d="M16 9.500l4.500 5M20.500 9.500l-4.500 5"/>'),
  chevron: wrap('<path d="M9 6l6 6-6 6"/>'),
  video: wrap('<rect x="3.500" y="6" width="12" height="12" rx="2"/><path d="M15.500 10.500l5-2.500v8l-5-2.500"/>'),
  image: wrap('<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.600"/><path d="M4.500 17l5-4.500 3.500 3 2.500-2 4 3.500"/>'),
  audio: wrap('<path d="M5 10v4M9 7v10M13 4.500v15M17 8v8M21 10.500v3"/>'),
  text: wrap('<path d="M5 6.500V5h14v1.500M12 5v14M9 19h6"/>'),
  sticker: wrap('<path d="M5 5h14v9l-5 5H5z"/><path d="M14 19v-5h5"/>'),
  graphic: wrap('<rect x="4" y="4" width="9" height="9" rx="1.500"/><circle cx="15.500" cy="15.500" r="4.500"/>'),
  effect: wrap('<path d="M12 4l1.800 4.800L19 10.500l-4.200 3 1.400 5L12 15.800 7.800 18.500l1.400-5L5 10.500l5.200-1.700z"/>'),
  speed: wrap('<path d="M4.500 17a8 8 0 1 1 15 0"/><path d="M12 13l4-4.500"/><circle cx="12" cy="13" r="1.200"/>'),
  close: wrap('<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>'),
  plus: wrap('<path d="M12 5v14M5 12h14"/>'),
  dissolve: wrap('<path d="M3.500 6.500h8l5 11h4"/><path d="M3.500 17.500h8l5-11h4"/>'),
  freeze: wrap('<rect x="4.500" y="5.500" width="15" height="13" rx="2"/><path d="M10 9.500v5M14 9.500v5"/>'),
  reverse: wrap('<path d="M9 7.500L4.500 12 9 16.500"/><path d="M4.500 12h11a4 4 0 0 0 0-8H13"/>'),
  lock: wrap('<rect x="5.500" y="10.500" width="13" height="9" rx="2"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>'),
  unlock: wrap('<rect x="5.500" y="10.500" width="13" height="9" rx="2"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 6.800-1.200"/>'),
  solo: wrap('<path d="M15.500 7.500a3.500 3 0 0 0-7 0c0 3.500 7 2 7 6a3.500 3 0 0 1-7 .500"/>'),
  loop: wrap('<path d="M5 11V9.500A2.500 2.500 0 0 1 7.500 7H18M15.500 4.500L18 7l-2.500 2.500"/><path d="M19 13v1.500a2.500 2.500 0 0 1-2.500 2.500H6M8.500 19.500L6 17l2.500-2.500"/>'),
};

export function tlIcon(name: string, size = 16): string {
  return `<span class="icon" style="width:${size}px;height:${size}px" aria-hidden="true">${TL_ICONS[name] ?? TL_ICONS.close}</span>`;
}
