import { ICONS } from '../../icons';

const wrap = (inner: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

Object.assign(ICONS, {
  cvSelect: wrap('<path d="M6.500 3.500l11.500 7.800-5.200 1.200 3 5.600-2.400 1.300-3-5.600-3.900 3.700z"/>'),
  cvRect: wrap('<rect x="4.500" y="6" width="15" height="12" rx="1.500"/>'),
  cvCircle: wrap('<circle cx="12" cy="12" r="7.500"/>'),
  cvTriangle: wrap('<path d="M12 5l8 14H4z"/>'),
  cvBrush: wrap('<path d="M18.500 4.500a2 2 0 0 1 1 3L12 15.500l-3.500-3.500 8-7.500a2 2 0 0 1 2 0z"/><path d="M8.500 12C6 12 5 14 5 16c0 1.200-.7 2.200-2 3 4.500 1 8.500-.5 8.500-4"/>'),
  cvBackground: wrap('<rect x="4" y="4" width="16" height="16" rx="2.500"/><path d="M4 12h16M12 4v16"/>'),
  cvFront: wrap('<rect x="8.500" y="3.500" width="12" height="12" rx="2"/><path d="M5.500 8.500h-.5a1.500 1.500 0 0 0-1.500 1.500v9A1.500 1.500 0 0 0 5 20.500h9a1.500 1.500 0 0 0 1.500-1.500v-.5"/>'),
  cvForward: wrap('<path d="M12 18V6M7 11l5-5 5 5"/>'),
  cvBackward: wrap('<path d="M12 6v12M7 13l5 5 5-5"/>'),
  cvBack: wrap('<rect x="3.500" y="8.500" width="12" height="12" rx="2"/><path d="M18.500 15.500h.5a1.500 1.500 0 0 0 1.500-1.500V5A1.500 1.500 0 0 0 19 3.500h-9A1.500 1.500 0 0 0 8.500 5v.5"/>'),
  cvReset: wrap('<path d="M5 12a7 7 0 1 0 2.200-5.100L4.500 9.500M4.500 4.500v5h5"/>'),
});
