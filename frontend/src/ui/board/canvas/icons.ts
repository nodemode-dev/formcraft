import { ICONS } from '../../icons';

const wrap = (inner: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

Object.assign(ICONS, {
  bcSelect: wrap('<path d="M6 3.500l12 7.500-5.200 1.300 3.200 5.700-2.500 1.400-3.200-5.700L6 17.500z"/>'),
  bcLasso: wrap('<path d="M12 4c4.700 0 8 2 8 5s-3.300 5-8 5-8-2-8-5 3.300-5 8-5z"/><path d="M8.500 13.500c-1 1.600-.4 3.200 1.300 3.700 1.400.4 2.200 1.300 1.700 2.800"/>'),
  bcText: wrap('<path d="M5 6.500V5h14v1.500M12 5v14M9 19h6"/>'),
  bcGroup: wrap('<rect x="3.500" y="3.500" width="9" height="9" rx="1.800"/><rect x="11.500" y="11.500" width="9" height="9" rx="1.800"/><path d="M3.500 16v1.500a3 3 0 0 0 3 3H8M16 3.500h1.500a3 3 0 0 1 3 3V8" stroke-dasharray="2 2.200"/>'),
  bcUngroup: wrap('<rect x="3.500" y="3.500" width="7.500" height="7.500" rx="1.600"/><rect x="13" y="13" width="7.500" height="7.500" rx="1.600"/><path d="M14 7.500h3.500M6.500 16.500H10"/>'),
  bcGrid: wrap('<path d="M4 4h16v16H4zM4 12h16M12 4v16"/><path d="M8 8h.01M16 8h.01M8 16h.01M16 16h.01" stroke-width="2.400"/>'),
  bcPack: wrap('<rect x="3.500" y="4" width="10" height="7" rx="1.400"/><rect x="15" y="4" width="5.500" height="7" rx="1.400"/><rect x="3.500" y="13" width="5.500" height="7" rx="1.400"/><rect x="10.500" y="13" width="10" height="7" rx="1.400"/>'),
  bcCluster: wrap('<circle cx="7" cy="8" r="2.600"/><circle cx="12.500" cy="6.500" r="1.800"/><circle cx="9" cy="13" r="1.800"/><circle cx="17.500" cy="16.500" r="2.800"/><circle cx="14" cy="19" r="1.500"/>'),
  bcMagnet: wrap('<path d="M5 3.500v8a7 7 0 0 0 14 0v-8h-4v8a3 3 0 0 1-6 0v-8z"/><path d="M5 8h4M15 8h4"/>'),
  bcAlign: wrap('<path d="M4 3.500v17"/><rect x="7" y="6" width="11" height="4.500" rx="1.200"/><rect x="7" y="13.500" width="7" height="4.500" rx="1.200"/>'),
  bcPlay:wrap('<path d="M8 5.500v13l11-6.500z"/>'),
});
