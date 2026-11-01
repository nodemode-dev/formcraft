const wrap = (inner: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

const dot = (x: number, y: number): string => `<path d="M${x} ${y}h.01" stroke-width="2.4"/>`;

export const ICONS: Record<string, string> = {
  settings: wrap(
    '<path d="M10 4.77L10.39 2.64L13.61 2.64L14 4.77A7.5 7.5 0 0 1 15.7 5.47L17.48 4.24L19.76 6.52L18.53 8.3A7.5 7.5 0 0 1 19.23 10L21.36 10.39L21.36 13.61L19.23 14A7.5 7.5 0 0 1 18.53 15.7L19.76 17.48L17.48 19.76L15.7 18.53A7.5 7.5 0 0 1 14 19.23L13.61 21.36L10.39 21.36L10 19.23A7.5 7.5 0 0 1 8.3 18.53L6.52 19.76L4.24 17.48L5.47 15.7A7.5 7.5 0 0 1 4.77 14L2.64 13.61L2.64 10.39L4.77 10A7.5 7.5 0 0 1 5.47 8.3L4.24 6.52L6.52 4.24L8.3 5.47A7.5 7.5 0 0 1 10 4.77z"/><circle cx="12" cy="12" r="3.1"/>',
  ),
  close: wrap('<path d="M6 6l12 12M18 6L6 18"/>'),
  check: wrap('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  chevronDown: wrap('<path d="M6 9l6 6 6-6"/>'),
  chevronUp: wrap('<path d="M6 15l6-6 6 6"/>'),
  chevronLeft: wrap('<path d="M15 6l-6 6 6 6"/>'),
  chevronRight: wrap('<path d="M9 6l6 6-6 6"/>'),
  search: wrap('<circle cx="10.5" cy="10.5" r="6.3"/><path d="M15.2 15.2l5.3 5.3"/>'),
  info: wrap(`<circle cx="12" cy="12" r="9"/><path d="M12 11.2v5.3"/>${dot(12, 7.8)}`),
  sun: wrap('<circle cx="12" cy="12" r="3.8"/><path d="M12 2.8v2.2M12 19v2.2M2.8 12H5M19 12h2.2M5.5 5.5l1.6 1.6M16.9 16.9l1.6 1.6M18.5 5.5l-1.6 1.6M7.1 16.9l-1.6 1.6"/>'),
  moon: wrap('<path d="M19.8 14.6A8.3 8.3 0 0 1 9.4 4.2a8.3 8.3 0 1 0 10.4 10.4z"/>'),
  lock: wrap('<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5M12 14.6v2.3"/>'),
  unlock: wrap('<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.3-1.5M12 14.6v2.3"/>'),
  undo: wrap('<path d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: wrap('<path d="M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  home: wrap('<path d="M3.5 11L12 3.5l8.5 7.5M5.5 9.5V20h13V9.5M10 20v-5.5h4V20"/>'),
  image: wrap('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M3.8 17l5.2-5 4 4 2.6-2.6 4.6 4.4"/>'),
  video: wrap('<rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="M16 10.5l5-3v9l-5-3"/>'),
  audio: wrap('<path d="M4 10v4M8 6.5v11M12 3.5v17M16 7.5v9M20 10v4"/>'),
  cube: wrap('<path d="M12 2.8l8 4.6v9.2L12 21.2l-8-4.6V7.4z"/><path d="M4.3 7.6L12 12l7.7-4.4M12 12v9"/>'),
  globe: wrap('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.4 3.9 5.4 3.9 9s-1.3 6.6-3.9 9c-2.6-2.4-3.9-5.4-3.9-9S9.4 5.4 12 3z"/>'),
  canvas: wrap('<rect x="4" y="3.5" width="16" height="12" rx="1.8"/><path d="M8.5 21l1.6-5.5M15.5 21l-1.6-5.5M12 15.5V18"/>'),
  scene: wrap('<path d="M12 3.5l4 2.2v4.4l-4 2.2-4-2.2V5.7z"/><path d="M8 5.9l4 2.3 4-2.3M12 8.2v4.1"/><path d="M3 15.2l9 5.3 9-5.3"/>'),
  board: wrap('<rect x="3.5" y="4" width="8" height="9" rx="1.6"/><rect x="14" y="4" width="6.5" height="5.5" rx="1.6"/><rect x="14" y="12.5" width="6.5" height="7.5" rx="1.6"/><rect x="3.5" y="16" width="8" height="4" rx="1.6"/>'),
  edit: wrap('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7.5 4v16M16.5 4v16M3 8.5h4.5M3 12h4.5M3 15.5h4.5M16.5 8.5H21M16.5 12H21M16.5 15.5H21"/>'),
  library: wrap('<path d="M4 4.5v15M9 4.5v15"/><path d="M13.2 5.3l4.2-1.1 3.4 14.6-4.2 1z"/>'),
  tools: wrap('<rect x="3.5" y="8.5" width="17" height="11" rx="2"/><path d="M9 8.5V6.5A1.5 1.5 0 0 1 10.5 5h3A1.5 1.5 0 0 1 15 6.5v2M3.5 13.5h17M10.8 13.5V16h2.4v-2.5"/>'),
  angles: wrap('<path d="M12 3.5l4 2.2v4.4l-4 2.2-4-2.2V5.7z"/><path d="M3.8 14.5c1.3 3.4 4.600 5.200 8.200 5.200s6.900-1.800 8.200-5.200M20.200 14.500l.3-3.200M20.200 14.500l-3.100-.7"/>'),
  removeBackground: wrap('<rect x="3.5" y="4" width="17" height="16" rx="2.5" stroke-dasharray="2.2 2.2"/><circle cx="12" cy="10" r="2.5"/><path d="M7.600 17.400c.5-2.400 2.300-3.800 4.400-3.800s3.900 1.400 4.400 3.800"/>'),
  removeRegion: wrap('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="12" cy="12" r="4.200" stroke-dasharray="2.2 2.2"/><path d="M10.500 10.500l3 3M13.500 10.500l-3 3"/>'),
  frames: wrap('<path d="M4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16"/><path d="M10.200 9.200v5.600l4.600-2.800z"/>'),
  backgroundChange: wrap('<rect x="3.5" y="4" width="17" height="16" rx="2.500"/><path d="M20.500 4L3.500 20" stroke-dasharray="2.200 2.200"/><circle cx="8.500" cy="9" r="1.700"/><path d="M14.500 18.500c.3-1.800 1.500-2.800 3-2.800"/>'),
  storyboard: wrap('<rect x="3.500" y="4" width="7.500" height="7.500" rx="1.500"/><rect x="13" y="4" width="7.500" height="7.500" rx="1.500"/><path d="M3.500 15.500H11M3.500 19h4.500M13 15.500h7.500M13 19h4.500"/>'),
  folder: wrap('<path d="M3.500 7.500a2 2 0 0 1 2-2h4l2 2.500h7a2 2 0 0 1 2 2v7.500a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>'),
  folderOpen: wrap('<path d="M3.500 17.500V7.500a2 2 0 0 1 2-2h3.800l2 2.300h6.200a2 2 0 0 1 2 2V10"/><path d="M2.800 18.500l2.600-7a1.800 1.800 0 0 1 1.700-1.200H21a.9.9 0 0 1 .85 1.200l-2.300 6.800a1.800 1.800 0 0 1-1.700 1.200H4a1.100 1.100 0 0 1-1.200-1z"/>'),
  newFile: wrap('<path d="M14 3.500H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.500z"/><path d="M14 3.500v5h5M12 12.500v5M9.500 15h5"/>'),
  download: wrap('<path d="M12 4v11M7.500 10.500L12 15l4.500-4.500M5 19.500h14"/>'),
  upload: wrap('<path d="M12 15V4M7.500 8.500L12 4l4.500 4.500M5 19.500h14"/>'),
  trash: wrap('<path d="M4.500 6.500h15M9.500 6.500v-2h5v2M6.500 6.500l.8 12.500a1.500 1.500 0 0 0 1.500 1.400h6.400a1.500 1.500 0 0 0 1.500-1.400l.8-12.500M10 10.500v6M14 10.500v6"/>'),
  play: wrap('<path d="M8 5.500v13l11-6.500z"/>'),
  pause: wrap('<rect x="6.500" y="5" width="3.800" height="14" rx="1"/><rect x="13.700" y="5" width="3.800" height="14" rx="1"/>'),
  stop: wrap('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  plus: wrap('<path d="M12 5v14M5 12h14"/>'),
  minus: wrap('<path d="M5 12h14"/>'),
  capMin: wrap('<path d="M6 12.500h12"/>'),
  capMax: wrap('<rect x="6" y="6" width="12" height="12" rx="1.500"/>'),
  capRestore: wrap('<rect x="5.500" y="8.500" width="10" height="10" rx="1.500"/><path d="M9 8.500V7a1.500 1.500 0 0 1 1.500-1.500H17A1.500 1.500 0 0 1 18.500 7v6.500A1.500 1.500 0 0 1 17 15h-1.500"/>'),
  keyboard: wrap(`<rect x="2.500" y="6" width="19" height="12" rx="2.500"/><path d="M8 15.200h8"/>${dot(6.500, 10)}${dot(10, 10)}${dot(14, 10)}${dot(17.500, 10)}`),
  bell: wrap('<path d="M6.500 16.500V11a5.500 5.500 0 0 1 11 0v5.500l1.500 2h-14z"/><path d="M10 20.500a2 2 0 0 0 4 0"/>'),
  volume: wrap('<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4z"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>'),
  key: wrap('<circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M15.500 12v2.500"/>'),
  plug: wrap('<path d="M9 3.500V8M15 3.500V8M6.500 8h11v3.500a5.500 5.500 0 0 1-11 0zM12 17v3.500"/>'),
  agent: wrap(`<rect x="4.500" y="8" width="15" height="11" rx="3.500"/><path d="M12 8V5"/>${dot(12, 3.800)}${dot(9.200, 13)}${dot(14.800, 13)}<path d="M2.500 12.500v2M21.500 12.500v2"/>`),
  terminal: wrap('<rect x="3" y="4.500" width="18" height="15" rx="2.500"/><path d="M7.500 9.500l3 2.500-3 2.500M13 15h4"/>'),
  history: wrap('<path d="M4.200 12a7.800 7.800 0 1 0 2.300-5.500L3.800 9.200M3.800 4.800v4.400h4.400"/><path d="M12 8v4.500l3 1.800"/>'),
  viewGrid: wrap('<rect x="4" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.500"/>'),
  viewList: wrap(`<path d="M9 7h11M9 12h11M9 17h11"/>${dot(4.500, 7)}${dot(4.500, 12)}${dot(4.500, 17)}`),
  warning: wrap(`<path d="M12 4L21 19.500H3z"/><path d="M12 10v4.500"/>${dot(12, 17)}`),
  error: wrap('<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>'),
  loading: wrap('<path d="M12 3.500a8.500 8.500 0 1 0 8.500 8.500"/>'),
  eye: wrap('<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: wrap('<path d="M2.500 12S6 5.500 12 5.500c1.300 0 2.500.3 3.600.8M21.500 12S18 18.500 12 18.500c-1.300 0-2.500-.3-3.600-.8"/><path d="M9.900 9.900a3 3 0 0 0 4.200 4.200M4 4l16 16"/>'),
  loop: wrap('<path d="M17 3.500l3 3-3 3M4 11V9.500a3 3 0 0 1 3-3h13M7 20.500l-3-3 3-3M20 13v1.500a3 3 0 0 1-3 3H4"/>'),
  fit: wrap('<path d="M4 9V5.500A1.500 1.500 0 0 1 5.500 4H9M15 4h3.500A1.500 1.500 0 0 1 20 5.500V9M20 15v3.500a1.500 1.500 0 0 1-1.500 1.500H15M9 20H5.500A1.500 1.500 0 0 1 4 18.500V15"/><rect x="8.500" y="8.500" width="7" height="7" rx="1"/>'),
  volumeOff: wrap('<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4z"/><path d="M16 9.500l5 5M21 9.500l-5 5"/>'),
  refresh: wrap('<path d="M20 11a8 8 0 0 0-14.200-4.500L4 9M4 4.500V9h4.500M4 13a8 8 0 0 0 14.200 4.500L20 15M20 19.500V15h-4.500"/>'),
  copy: wrap('<rect x="8.500" y="8.500" width="11" height="11" rx="2"/><path d="M15.500 8.500v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>'),
  external: wrap('<path d="M14 4.500h5.500V10M19.500 4.500L11 13M17.500 14v4a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 18V8A1.500 1.500 0 0 1 6 6.500h4"/>'),
  more: wrap(`${dot(5.500, 12)}${dot(12, 12)}${dot(18.500, 12)}`),
  create: wrap('<rect x="4" y="4" width="16" height="16" rx="4.500"/><path d="M12 8.500v7M8.500 12h7"/>'),
  brand: wrap('<rect x="4" y="4" width="16" height="16" rx="4.500"/><path d="M9.500 16.500V9.200A2.200 2.200 0 0 1 11.700 7H14M8 11.500h5.500"/>'),
  pbSend: wrap('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  pbFullscreen: wrap('<path d="M4 9V5.500A1.500 1.500 0 0 1 5.500 4H9M15 4h3.500A1.500 1.500 0 0 1 20 5.500V9M20 15v3.500a1.500 1.500 0 0 1-1.500 1.500H15M9 20H5.500A1.500 1.500 0 0 1 4 18.500V15"/>'),
  sliders: wrap('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  frameStart: wrap('<rect x="3.500" y="5.500" width="17" height="13" rx="2.500"/><path d="M8 9.500v5"/>'),
  frameEnd: wrap('<rect x="3.500" y="5.500" width="17" height="13" rx="2.500"/><path d="M16 9.500v5"/>'),
  layers: wrap('<path d="M12 4l8 4.200-8 4.200-8-4.200z"/><path d="M4 12.200l8 4.200 8-4.200M4 16.200l8 4.200 8-4.200"/>'),
  timer: wrap('<circle cx="12" cy="13" r="7.500"/><path d="M12 9v4.500l2.500 1.500M9.500 3.500h5"/>'),
  deckSwap: wrap('<path d="M16.500 4l3.500 3.500-3.500 3.500M20 7.500H8M7.500 20L4 16.500 7.500 13M4 16.500h12"/>'),
  libCover: wrap('<rect x="4" y="4" width="16" height="16" rx="2.500"/><path d="M4 15l4.500-4.500L13 15l3-3 4 4"/>'),
  libContain: wrap('<rect x="3.500" y="3.500" width="17" height="17" rx="2.500"/><rect x="7.500" y="8.500" width="9" height="7" rx="1.200"/>'),
  help: wrap(`<circle cx="12" cy="12" r="9"/><path d="M9.600 9.500a2.500 2.500 0 0 1 4.800.9c0 1.700-2.400 2-2.400 3.600"/>${dot(12, 17.200)}`),
};

export function icon(name: string, size = 16): string {
  const svg = ICONS[name] ?? ICONS.info;
  const cls = name === 'loading' ? 'icon spin' : 'icon';
  return `<span class="${cls}" style="width:${size}px;height:${size}px" aria-hidden="true">${svg}</span>`;
}

export function hasIcon(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(ICONS, name);
}

export function iconNames(): string[] {
  return Object.keys(ICONS);
}
