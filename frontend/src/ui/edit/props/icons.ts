const wrap = (inner: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const EP_ICONS: Record<string, string> = {
  diamond: wrap('<path d="M12 4.5l7 7.5-7 7.5-7-7.5z"/>'),
  eye: wrap('<path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12z"/><circle cx="12" cy="12" r="2.8"/>'),
  eyeOff: wrap('<path d="M3 3l18 18M10.2 6a8.600 8.600 0 0 1 1.800-.2c5.800 0 9.200 6.200 9.200 6.200a15 15 0 0 1-3 3.700M6.500 7.600A14.700 14.700 0 0 0 2.800 12S6.200 18.200 12 18.200c1.400 0 2.700-.4 3.800-.9"/>'),
  grip: wrap('<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="2.6"/>'),
  close: wrap('<path d="M6 6l12 12M18 6L6 18"/>'),
  plus: wrap('<path d="M12 5v14M5 12h14"/>'),
  italic: wrap('<path d="M10 5h7M7 19h7M14.500 5l-5 14"/>'),
  underline: wrap('<path d="M7 4.500v7a5 5 0 0 0 10 0v-7M5 20h14"/>'),
  strike: wrap('<path d="M5 12h14M16.500 7.500A4.500 4.500 0 0 0 12 5.500c-2.500 0-4 1.200-4 2.900 0 1.200.8 2 2 2.500M8 16.500c.5 1.200 2 2 4 2 2.600 0 4.200-1.200 4.200-3"/>'),
  alignLeft: wrap('<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>'),
  alignCenter: wrap('<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>'),
  alignRight: wrap('<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>'),
  eyedropper: wrap('<path d="M14.500 5.500l4 4M16 4l4 4-2 2-4-4zM13 8l-8 8-1 4 4-1 8-8"/>'),
  chevronDown: wrap('<path d="M6 9l6 6 6-6"/>'),
  search: wrap('<circle cx="10.500" cy="10.500" r="6.300"/><path d="M15.200 15.200l5.300 5.300"/>'),
  volume: wrap('<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4z"/><path d="M15.500 9a4 4 0 0 1 0 6"/>'),
  mute: wrap('<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4z"/><path d="M16 9.500l5 5M21 9.500l-5 5"/>'),
};

export const epIcon = (name: string, size = 14): string =>
  `<span class="fc-ep-ico" style="width:${size}px;height:${size}px" aria-hidden="true">${EP_ICONS[name] ?? ''}</span>`;
