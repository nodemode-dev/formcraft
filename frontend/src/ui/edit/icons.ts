const wrap = (inner: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const ED_ICONS: Record<string, string> = {
  export: wrap('<path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 14v4.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V14"/>'),
  menu: wrap('<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>'),
  exit: wrap('<path d="M14 5h4.5A1.5 1.5 0 0 1 20 6.5v11a1.5 1.5 0 0 1-1.5 1.5H14M10 8l-4 4 4 4M6 12h10"/>'),
  keys: wrap('<rect x="3" y="6.5" width="18" height="11" rx="2"/><path d="M7 10h.01M10.5 10h.01M14 10h.01M17.5 10h.01M8 14h8"/>'),
  copy: wrap('<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>'),
  retry: wrap('<path d="M20 12a8 8 0 1 1-2.6-5.9M20 4.5v4.6h-4.6"/>'),
  lock: wrap('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>'),
  film: wrap('<rect x="4" y="4.5" width="16" height="15" rx="2"/><path d="M8 4.5v15M16 4.5v15M4 9h4M4 15h4M16 9h4M16 15h4"/>'),
  vfx: wrap('<path d="M12 4l2.2 5.3L20 10l-4.3 3.8L17 19.5 12 16.5 7 19.5l1.3-5.7L4 10l5.8-.7z"/>'),
  check: wrap('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  warning: wrap('<path d="M12 4.5l8.5 15h-17z"/><path d="M12 10.5v4M12 17.3h.01"/>'),
  close: wrap('<path d="M6 6l12 12M18 6L6 18"/>'),
  chevron: wrap('<path d="M7 10l5 5 5-5"/>'),
  desktop: wrap('<rect x="3.5" y="5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16.5V20"/>'),
};

export const edIcon = (name: string, size = 16): string =>
  `<span class="icon" style="width:${size}px;height:${size}px" aria-hidden="true">${ED_ICONS[name] ?? ''}</span>`;
