import { useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'shivti:theme';
const STYLE_ID = 'shivti-dark-mode-sheet';
const listeners = new Set<(mode: ThemeMode) => void>();

let currentMode: ThemeMode = 'light';
let initialized = false;
let observerStarted = false;

function readInitialMode(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {}
  return 'light';
}

// Exact rgb(...) equivalents of Shivti's light-mode palette mapped to deep navy dark mode.
const BG_MAP = new Map<string, string>([
  ['rgb(247, 248, 250)', '#0b1622'], // canvas #f7f8fa
  ['rgb(255, 255, 255)', '#122234'], // surface #ffffff
  ['rgb(248, 251, 251)', '#132638'], // #f8fbfb
  ['rgb(245, 248, 248)', '#0f1f2f'], // #f5f8f8
  ['rgb(241, 246, 247)', '#15293d'], // #f1f6f7
  ['rgb(233, 238, 243)', '#1a3147'], // subtle #e9eef3
  ['rgb(237, 245, 244)', '#15343c'], // tint #edf5f4
  ['rgb(217, 240, 231)', '#194243'], // mint #d9f0e7
  ['rgb(255, 246, 221)', '#3a2d12'], // draft note
  ['rgb(255, 243, 216)', '#3a2d12'],
]);

const COLOR_MAP = new Map<string, string>([
  ['rgb(23, 44, 68)', '#e6eef5'], // ink #172c44
  ['rgb(16, 43, 69)', '#e6eef5'], // navy ink
  ['rgb(24, 48, 67)', '#e6eef5'],
  ['rgb(99, 114, 134)', '#9bb2c5'], // muted #637286
  ['rgb(82, 100, 121)', '#9bb2c5'],
  ['rgb(8, 99, 104)', '#6fe2cf'], // accentInk #086368
  ['rgb(8, 127, 131)', '#5ed8c7'], // accent #087f83
  ['rgb(18, 71, 63)', '#7ce3d0'],
]);

const BORDER_MAP = new Map<string, string>([
  ['rgb(220, 228, 235)', '#253c52'], // border #dce4eb
  ['rgb(233, 238, 243)', '#203549'],
  ['rgb(186, 208, 208)', '#2e555e'],
  ['rgb(212, 226, 226)', '#26444e'],
]);

function collectDynamicDarkRules(): string {
  if (typeof document === 'undefined') return '';
  const rules: string[] = [];
  const seen = new Set<string>();

  const visit = (ruleList: CSSRuleList | undefined) => {
    if (!ruleList) return;
    for (let i = 0; i < ruleList.length; i++) {
      const rule = ruleList[i];
      if (typeof CSSStyleRule !== 'undefined' && rule instanceof CSSStyleRule) {
        const sel = rule.selectorText || '';
        // Only target React Native Web atomic class rules so we never disturb custom CSS heroes/modals.
        if (!sel.startsWith('.r-') && !sel.startsWith('.css-')) continue;
        if (sel.includes(':')) continue;
        const st = rule.style;
        const decls: string[] = [];
        const bg = BG_MAP.get(st.backgroundColor);
        if (bg) decls.push(`background-color:${bg}!important`);
        const fg = COLOR_MAP.get(st.color);
        if (fg) decls.push(`color:${fg}!important`);
        const bc = BORDER_MAP.get(st.borderTopColor || st.borderColor);
        if (bc) decls.push(`border-color:${bc}!important`);
        const btc = BORDER_MAP.get(st.borderTopColor);
        if (btc && !bc) decls.push(`border-top-color:${btc}!important`);
        const bbc = BORDER_MAP.get(st.borderBottomColor);
        if (bbc && !bc) decls.push(`border-bottom-color:${bbc}!important`);
        if (decls.length && !seen.has(sel)) {
          seen.add(sel);
          rules.push(`html[data-theme="dark"] ${sel}{${decls.join(';')}}`);
        }
      } else if (typeof CSSMediaRule !== 'undefined' && rule instanceof CSSMediaRule) {
        // Skip print media rules.
        if (!rule.conditionText?.includes('print')) visit(rule.cssRules);
      }
    }
  };

  for (let i = 0; i < document.styleSheets.length; i++) {
    const sheet = document.styleSheets[i];
    if ((sheet.ownerNode as HTMLElement | null)?.id === STYLE_ID) continue;
    try {
      visit(sheet.cssRules);
    } catch {
      // Cross-origin stylesheet — safely ignore.
    }
  }
  return rules.join('\n');
}

const BASE_DARK_CSS = `
html[data-theme="dark"]{color-scheme:dark;background:#0b1622;color:#e6eef5}
html[data-theme="dark"] body{background:#0b1622!important;color:#e6eef5!important}
html[data-theme="dark"] input,
html[data-theme="dark"] select,
html[data-theme="dark"] textarea{color:#e6eef5!important;background-color:#0f1f2f!important;border-color:#2a4259!important}
html[data-theme="dark"] input::placeholder,
html[data-theme="dark"] textarea::placeholder{color:#8fa6bb!important}
html[data-theme="dark"] .ct-scroll{background:#0b1622!important;color:#e6eef5!important}
html[data-theme="dark"] .ct-page,
html[data-theme="dark"] .ct-shell{color:#e6eef5!important}
html[data-theme="dark"] .ct-page h1,
html[data-theme="dark"] .ct-page h2,
html[data-theme="dark"] .ct-page h3,
html[data-theme="dark"] .ct-intro h1{color:#f0f6fb!important}
html[data-theme="dark"] .ct-page h1 span,
html[data-theme="dark"] .ct-intro small,
html[data-theme="dark"] .ct-line a,
html[data-theme="dark"] .ct-path a,
html[data-theme="dark"] .ct-page section>a{color:#6fe2cf!important}
html[data-theme="dark"] .ct-page section>p,
html[data-theme="dark"] .ct-page>p,
html[data-theme="dark"] .ct-intro p,
html[data-theme="dark"] .ct-path{color:#9bb2c5!important}
html[data-theme="dark"] .ct-week{background:#15343c!important;border:1px solid #28565d!important;color:#d6f5ef!important}
html[data-theme="dark"] .ct-week a{color:#7ce3d0!important;background:transparent!important;border:0!important}
html[data-theme="dark"] .ct-hero{background:linear-gradient(120deg,#0a1929,#103344)!important;border-color:#233b50!important;color:#f1f6fa!important}
html[data-theme="dark"] .ct-hero p,
html[data-theme="dark"] .ct-hero small{color:#b7d1e0!important}
html[data-theme="dark"] .ct-tools{background:#122234!important;border-color:#253c52!important}
html[data-theme="dark"] .ct-tools input,
html[data-theme="dark"] .ct-tools select{background:#0f1f2f!important;color:#e6eef5!important;border-color:#2a4259!important}
html[data-theme="dark"] .ct-links a,
html[data-theme="dark"] .ct-portions a,
html[data-theme="dark"] .ct-books button,
html[data-theme="dark"] .ct-topic-group{background:#122234!important;color:#e6eef5!important;border-color:#253c52!important}
html[data-theme="dark"] .ct-links a:hover,
html[data-theme="dark"] .ct-portions a:hover{background:#193449!important;border-color:#5ed8c7!important}
html[data-theme="dark"] .ct-links small,
html[data-theme="dark"] .ct-portions small{color:#9bb2c5!important}
html[data-theme="dark"] .ct-portions span[lang=he]{color:#6fe2cf!important}
html[data-theme="dark"] .ct-portions .ct-current{background:#15343c!important;border-color:#5ed8c7!important}
html[data-theme="dark"] .ct-books button[aria-pressed="true"]{background:#0d7a7f!important;border-color:#5ed8c7!important;color:#fff!important}
html[data-theme="dark"] .ct-tiles a,
html[data-theme="dark"] .ct-tile{background:#122234!important;border-color:#253c52!important;color:#e6eef5!important}
html[data-theme="dark"] .kd-speaker-item,
html[data-theme="dark"] .kd-series-item,
html[data-theme="dark"] .kd-rows{background:#122234!important;border-color:#253c52!important;color:#e6eef5!important}
html[data-theme="dark"] .kd-row{border-bottom-color:#203549!important}
html[data-theme="dark"] .kd-row:hover{background:#182d42!important}
html[data-theme="dark"] .kd-speaker-info strong,
html[data-theme="dark"] .kd-series-item strong,
html[data-theme="dark"] .kd-row-title{color:#e6eef5!important}
html[data-theme="dark"] .kd-speaker-info small,
html[data-theme="dark"] .kd-series-item span,
html[data-theme="dark"] .kd-row-sub,
html[data-theme="dark"] .kd-dur{color:#9bb2c5!important}
html[data-theme="dark"] .kd-num,
html[data-theme="dark"] .kd-back-link,
html[data-theme="dark"] .kd-avatar{background:#15343c!important;color:#7ce3d0!important}
html[data-theme="dark"] .ct-row,
html[data-theme="dark"] .ct-list li,
html[data-theme="dark"] .ct-panel{background:#122234!important;border-color:#253c52!important;color:#e6eef5!important}
html[data-theme="dark"] .ct-group-title{color:#6fe2cf!important}
html[data-theme="dark"] .ct-group-sub{color:#9bb2c5!important}
html[data-theme="dark"] .ct-crumb a{color:#7ce3d0!important}
html[data-theme="dark"] .sh-drawer[data-paper=day]{color-scheme:dark;--page:#101e2b;--soft:#192d3d;--line:#304757;--ink:#e3edf1;--muted:#afc2d2;--accent:#7ce3d0;--tint:#1c4047}
html[data-theme="dark"] [role="link"][style*="edf5f4"],
html[data-theme="dark"] a[style*="edf5f4"]{background:#15343c!important;border-color:#28565d!important}
`;

let refreshTimer: ReturnType<typeof setTimeout> | null = null;

function syncDarkStyleSheet() {
  if (typeof document === 'undefined') return;
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (currentMode !== 'dark') {
    if (el) el.textContent = '';
    return;
  }
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = BASE_DARK_CSS + '\n' + collectDynamicDarkRules();
}

function scheduleRefresh() {
  if (currentMode !== 'dark' || typeof document === 'undefined') return;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(syncDarkStyleSheet, 120);
}

function applyModeToDom(mode: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
  syncDarkStyleSheet();
  if (mode === 'dark' && !observerStarted) {
    observerStarted = true;
    const obs = new MutationObserver((mutations) => {
      if (mutations.some((m) => Array.from(m.addedNodes).some((n) => n.nodeName === 'STYLE'))) {
        scheduleRefresh();
      }
    });
    obs.observe(document.head, { childList: true, subtree: true });
    // Delayed refreshes after lazy routes finish injecting RNW styles.
    setTimeout(syncDarkStyleSheet, 250);
    setTimeout(syncDarkStyleSheet, 800);
    setTimeout(syncDarkStyleSheet, 1800);
  }
}

export function getThemeMode(): ThemeMode {
  if (!initialized && typeof window !== 'undefined') {
    initialized = true;
    currentMode = readInitialMode();
    applyModeToDom(currentMode);
  }
  return currentMode;
}

export function setThemeMode(mode: ThemeMode) {
  initialized = true;
  currentMode = mode;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, mode);
    }
  } catch {}
  applyModeToDom(mode);
  listeners.forEach((fn) => fn(mode));
}

export function toggleThemeMode(): ThemeMode {
  const next: ThemeMode = getThemeMode() === 'dark' ? 'light' : 'dark';
  setThemeMode(next);
  return next;
}

export function useThemeMode(): [ThemeMode, () => void] {
  const [mode, setMode] = useState<ThemeMode>('light');
  useEffect(() => {
    const initial = getThemeMode();
    setMode(initial);
    const onChange = (next: ThemeMode) => setMode(next);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);
  return [mode, () => { toggleThemeMode(); }];
}
