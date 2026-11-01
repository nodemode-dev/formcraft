import { ICONS } from '../icons';

const wrap = (inner: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

Object.assign(ICONS, {
  bdLink: wrap('<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1"/><path d="M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>'),
  bdNote: wrap('<path d="M5 4.500h14v10l-5 5H5z"/><path d="M14 19.500v-5h5M8.500 9h7M8.500 12.500h4"/>'),
  bdSwatch: wrap('<rect x="4.500" y="4.500" width="15" height="15" rx="3.500"/><path d="M4.500 12h15"/>'),
  bdPresent: wrap('<rect x="3.500" y="4.500" width="17" height="11.500" rx="2"/><path d="M12 16v3.500M8.500 19.500h7M10.500 8.500v4.500l4-2.250z"/>'),
  bdExpand: wrap('<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>'),
  bdShrink: wrap('<path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/>'),
  bdUse: wrap('<path d="M4 9.500V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><path d="M4 15h7m0 0l-3-3m3 3l-3 3"/>'),
  bdSection: wrap('<path d="M4 7h16M4 12h16M4 17h10"/>'),
  bdDense: wrap('<rect x="4" y="4" width="4.500" height="7" rx="1"/><rect x="9.800" y="4" width="4.500" height="10" rx="1"/><rect x="15.500" y="4" width="4.500" height="6" rx="1"/><rect x="4" y="12.500" width="4.500" height="7.500" rx="1"/><rect x="15.500" y="11.800" width="4.500" height="8.200" rx="1"/><rect x="9.800" y="15.500" width="4.500" height="4.500" rx="1"/>'),
  bdMid: wrap('<rect x="4" y="4" width="7" height="9" rx="1.500"/><rect x="13" y="4" width="7" height="6" rx="1.500"/><rect x="4" y="15" width="7" height="5" rx="1.500"/><rect x="13" y="12" width="7" height="8" rx="1.500"/>'),
  bdWide: wrap('<rect x="4" y="4" width="16" height="9" rx="2"/><rect x="4" y="15" width="16" height="5" rx="2"/>'),
  bdFilter: wrap('<path d="M4 6h16l-6 7.500V19l-4-2v-3.500z"/>'),
});
