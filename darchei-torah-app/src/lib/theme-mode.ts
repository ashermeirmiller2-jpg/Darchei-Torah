import { useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'shivti:theme';
const STYLE_ID = 'shivti-dark-mode-sheet';
const listeners = new Set<(mode: ThemeMode) => void>();

let currentMode: ThemeMode = 'light';
let initialized = false;
let observerStarted = false;
let insertRulePatched = false;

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

// Exact rgb(...) equivalents of Shivti's light-mode palettes mapped to deep navy dark mode.
const BG_MAP = new Map<string, string>([
  // publicDesign palette
  ['rgb(247, 248, 250)', '#0b1622'], // #f7f8fa canvas
  ['rgb(255, 255, 255)', '#122234'], // #ffffff surface
  ['rgb(248, 251, 251)', '#132638'], // #f8fbfb
  ['rgb(245, 248, 248)', '#0f1f2f'], // #f5f8f8
  ['rgb(241, 246, 247)', '#15293d'], // #f1f6f7
  ['rgb(233, 238, 243)', '#1a3147'], // #e9eef3 subtle
  ['rgb(237, 245, 244)', '#15343c'], // #edf5f4 tint
  ['rgb(217, 240, 231)', '#194243'], // #d9f0e7 mint
  // Teal / mint UI palette across category, search, light, stories, daf, sources, mini-player
  ['rgb(239, 245, 242)', '#132a33'], // #eff5f2
  ['rgb(220, 252, 231)', '#14382c'], // #dcfce7
  ['rgb(224, 242, 254)', '#123149'], // #e0f2fe Related match badge
  ['rgb(241, 245, 249)', '#1a2b3d'], // #f1f5f9 Weak match badge
  ['rgb(204, 232, 223)', '#193f3b'], // #cce8df
  ['rgb(248, 250, 252)', '#0f1f2f'], // #f8fafc
  ['rgb(226, 232, 240)', '#1c3044'], // #e2e8f0
  ['rgb(228, 242, 240)', '#15343c'], // #e4f2f0
  ['rgb(231, 240, 237)', '#153138'], // #e7f0ed
  ['rgb(252, 253, 252)', '#122234'], // #fcfdfc
  ['rgb(230, 245, 242)', '#15343c'], // #e6f5f2
  ['rgb(226, 236, 232)', '#19323c'], // #e2ece8
  ['rgb(220, 233, 227)', '#18303b'], // #dce9e3
  ['rgb(229, 242, 241)', '#15343c'], // #e5f2f1
  ['rgb(230, 246, 240)', '#153838'], // #e6f6f0
  ['rgb(232, 244, 243)', '#15343c'], // #e8f4f3
  ['rgb(225, 242, 239)', '#16383d'], // #e1f2ef
  ['rgb(238, 247, 246)', '#132d37'], // #eef7f6
  ['rgb(237, 242, 246)', '#15283a'], // #edf2f6
  ['rgb(238, 243, 246)', '#15283a'], // #eef3f6
  ['rgb(246, 248, 250)', '#0d1b2a'], // #f6f8fa
  ['rgb(247, 251, 251)', '#0f202e'], // #f7fbfb
  ['rgb(237, 245, 255)', '#152c44'], // #edf5ff
  ['rgb(245, 248, 255)', '#13263e'], // #f5f8ff
  ['rgb(242, 238, 231)', '#23201b'], // #f2eee7
  // Notes / highlights / errors
  ['rgb(255, 246, 221)', '#3a2d12'], // #fff6dd
  ['rgb(255, 243, 216)', '#3a2d12'], // #fff3d8
  ['rgb(255, 234, 154)', '#4a3a14'], // #ffea9a
  ['rgb(254, 242, 242)', '#3c1b22'], // #fef2f2
  ['rgb(255, 241, 242)', '#3c1b22'], // #fff1f2
]);

const COLOR_MAP = new Map<string, string>([
  // publicDesign palette
  ['rgb(23, 44, 68)', '#e6eef5'], // #172c44 ink
  ['rgb(16, 43, 69)', '#e6eef5'], // #102b45 navy ink
  ['rgb(24, 48, 67)', '#e6eef5'],
  ['rgb(99, 114, 134)', '#9bb2c5'], // #637286 muted
  ['rgb(82, 100, 121)', '#9bb2c5'], // #526479
  ['rgb(8, 99, 104)', '#6fe2cf'], // #086368 accentInk
  ['rgb(8, 127, 131)', '#5ed8c7'], // #087f83 accent
  ['rgb(18, 71, 63)', '#7ce3d0'],
  // Teal / slate / dark inks across the rest of the app
  ['rgb(25, 59, 66)', '#e6eef5'], // #193b42 (38x!)
  ['rgb(80, 104, 109)', '#9fb7c2'], // #50686d (30x!)
  ['rgb(8, 105, 99)', '#6fe2cf'], // #086963 (26x!)
  ['rgb(8, 104, 100)', '#6fe2cf'], // #086864
  ['rgb(7, 93, 91)', '#6fe2cf'], // #075d5b
  ['rgb(11, 113, 108)', '#6fe2cf'], // #0b716c
  ['rgb(18, 102, 98)', '#6fe2cf'], // #126662
  ['rgb(18, 114, 110)', '#6fe2cf'], // #12726e
  ['rgb(22, 52, 76)', '#e6eef5'], // #16344c
  ['rgb(23, 46, 67)', '#e6eef5'], // #172e43
  ['rgb(23, 51, 75)', '#e6eef5'], // #17334b
  ['rgb(36, 65, 84)', '#d5e4ee'], // #244154
  ['rgb(82, 102, 122)', '#9bb2c5'], // #52667a
  ['rgb(82, 106, 123)', '#9bb2c5'], // #526a7b
  ['rgb(83, 104, 123)', '#9bb2c5'], // #53687b
  ['rgb(84, 101, 119)', '#9bb2c5'], // #546577
  ['rgb(84, 106, 123)', '#9bb2c5'], // #546a7b
  ['rgb(15, 23, 42)', '#e6eef5'], // #0f172a
  ['rgb(51, 65, 85)', '#cbd8e4'], // #334155
  ['rgb(71, 85, 105)', '#9bb2c5'], // #475569
  ['rgb(100, 116, 139)', '#94adc2'], // #64748b
  ['rgb(89, 99, 110)', '#9fb2c2'], // #59636e
  ['rgb(17, 17, 17)', '#e6eef5'], // #111
  ['rgb(16, 19, 23)', '#e6eef5'], // #101317
  ['rgb(0, 0, 0)', '#e6eef5'], // #000
  ['rgb(59, 86, 104)', '#a9c0d1'], // #3b5668
  ['rgb(52, 80, 101)', '#a9c0d1'], // #345065
  // Semantic / accent inks that become unreadable on dark navy
  ['rgb(165, 45, 54)', '#ff9ba3'], // #a52d36
  ['rgb(163, 38, 54)', '#ff9ba3'], // #a32636
  ['rgb(143, 45, 45)', '#ff9ba3'], // #8f2d2d
  ['rgb(178, 58, 58)', '#ff9ba3'], // #b23a3a
  ['rgb(22, 101, 52)', '#86efac'], // #166534
  ['rgb(7, 89, 133)', '#7dd3fc'], // #075985 Related match badge ink
  ['rgb(24, 54, 108)', '#93c5fd'], // #18366c
  ['rgb(20, 41, 80)', '#93c5fd'], // #142950
]);

const BORDER_MAP = new Map<string, string>([
  // publicDesign palette
  ['rgb(220, 228, 235)', '#253c52'], // #dce4eb
  ['rgb(233, 238, 243)', '#203549'], // #e9eef3
  ['rgb(186, 208, 208)', '#2e555e'], // #bad0d0
  ['rgb(212, 226, 226)', '#26444e'], // #d4e2e2
  // Teal / mint / slate borders across the rest of the app
  ['rgb(205, 220, 214)', '#2a4554'], // #cddcd6 (30x!)
  ['rgb(212, 227, 222)', '#284351'], // #d4e3de
  ['rgb(196, 217, 212)', '#2b4d56'], // #c4d9d4
  ['rgb(211, 225, 220)', '#284351'], // #d3e1dc
  ['rgb(206, 221, 217)', '#284351'], // #ceddd9
  ['rgb(207, 221, 217)', '#284351'], // #cfddd9
  ['rgb(220, 233, 227)', '#27404e'], // #dce9e3
  ['rgb(212, 235, 232)', '#294c54'], // #d4ebe8
  ['rgb(220, 230, 236)', '#253c52'], // #dce6ec
  ['rgb(225, 233, 238)', '#243a4e'], // #e1e9ee
  ['rgb(226, 232, 240)', '#253c52'], // #e2e8f0
  ['rgb(226, 236, 232)', '#27404e'], // #e2ece8
  ['rgb(239, 245, 242)', '#213847'], // #eff5f2
  ['rgb(191, 212, 255)', '#2f507a'], // #bfd4ff
  ['rgb(201, 173, 113)', '#7a6434'], // #c9ad71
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
        const btc = BORDER_MAP.get(st.borderTopColor);
        const brc = BORDER_MAP.get(st.borderRightColor);
        const bbc = BORDER_MAP.get(st.borderBottomColor);
        const blc = BORDER_MAP.get(st.borderLeftColor);
        const bc = BORDER_MAP.get(st.borderColor);
        if (bc || (btc && btc === brc && btc === bbc && btc === blc)) {
          decls.push(`border-color:${bc || btc}!important`);
        } else {
          if (btc) decls.push(`border-top-color:${btc}!important`);
          if (brc) decls.push(`border-right-color:${brc}!important`);
          if (bbc) decls.push(`border-bottom-color:${bbc}!important`);
          if (blc) decls.push(`border-left-color:${blc}!important`);
        }
        if (decls.length && !seen.has(sel)) {
          seen.add(sel);
          rules.push(`html[data-theme="dark"] ${sel}{${decls.join(';')}}`);
        }
      } else if (typeof CSSMediaRule !== 'undefined' && rule instanceof CSSMediaRule) {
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
html[data-theme="dark"] .ct-topic-group h3,
html[data-theme="dark"] .ct-group-head strong{color:#f0f6fb!important}
html[data-theme="dark"] .ct-more,
html[data-theme="dark"] .ct-more a{color:#6fe2cf!important}
html[data-theme="dark"] .kd-chevron{color:#7ce3d0!important}
html[data-theme="dark"] .sh-drawer[data-paper=day],
html[data-theme="dark"] .sh-drawer[data-paper=paper]{color-scheme:dark;--page:#101e2b;--soft:#192d3d;--line:#304757;--ink:#e3edf1;--muted:#afc2d2;--accent:#7ce3d0;--tint:#1c4047}
html[data-theme="dark"] .sr-modal[data-theme=day],
html[data-theme="dark"] .sr-modal[data-theme=paper]{color-scheme:dark;--sr-bg:#101f2d;--sr-soft:#182d3f;--sr-line:#2d4659;--sr-ink:#e7f0f4;--sr-muted:#a9c0d1;--sr-accent:#7ce3d0;--sr-tint:#1b3e46;--sr-word-hover:#2b4754;--sr-en-gloss:#bfd2df}
html[data-theme="dark"] [role="link"][style*="edf5f4"],
html[data-theme="dark"] a[style*="edf5f4"]{background:#15343c!important;border-color:#28565d!important}
/* Rabbis gallery (.rg) */
html[data-theme="dark"] .rg{color:#e6eef5!important}
html[data-theme="dark"] .rg h1,
html[data-theme="dark"] .rg h2{color:#f0f6fb!important}
html[data-theme="dark"] .rg-count{color:#9bb2c5!important}
html[data-theme="dark"] .rg label,
html[data-theme="dark"] .rg select,
html[data-theme="dark"] .rg button{background:#122234!important;color:#7ce3d0!important;border-color:#28465a!important}
html[data-theme="dark"] .rg input{color:#e6eef5!important;background:transparent!important}
html[data-theme="dark"] .rg-nav a{background:#0f5f5c!important;color:#f0faf9!important;border-color:#286865!important}
html[data-theme="dark"] .rg button:hover,
html[data-theme="dark"] .rg-nav a:hover{background:#157a76!important;color:#fff!important}
html[data-theme="dark"] .rg-card{background:#122234!important;border-color:#253c52!important;color:#e6eef5!important;box-shadow:0 6px 18px rgba(0,0,0,0.35)!important}
html[data-theme="dark"] .rg-card:hover{border-color:#5ed8c7!important}
html[data-theme="dark"] .rg-card strong{color:#f0f6fb!important}
html[data-theme="dark"] .rg-art{background:linear-gradient(165deg,#17393b 0%,#152c38 66%,#122234 66.5%)!important}
html[data-theme="dark"] .rg-card:nth-child(3n+2) .rg-art{background:linear-gradient(165deg,#1a2f47 0%,#15283a 66%,#122234 66.5%)!important}
html[data-theme="dark"] .rg-card:nth-child(3n) .rg-art{background:linear-gradient(165deg,#332c1d 0%,#1e2835 66%,#122234 66.5%)!important}
html[data-theme="dark"] .rg-art>*{border-color:#253c52!important}
html[data-theme="dark"] .rg-action{color:#6fe2cf!important}
html[data-theme="dark"] ::-webkit-scrollbar{width:10px;height:10px}
html[data-theme="dark"] ::-webkit-scrollbar-track{background:#0b1622}
html[data-theme="dark"] ::-webkit-scrollbar-thumb{background:#253c52;border-radius:999px;border:2px solid #0b1622}
`;

// Auto-generate inline-style overrides from BG_MAP and BORDER_MAP so React Native Web
// Pressable/View inline styles (e.g. /search, /light, /daf cards & buttons) always stay dark.
const INLINE_DARK_CSS = [
  ...Array.from(BG_MAP.entries()).map(
    ([rgb, hex]) => `html[data-theme="dark"] [style*="background-color: ${rgb}"]{background-color:${hex}!important}`
  ),
  ...Array.from(BORDER_MAP.entries()).map(
    ([rgb, hex]) => `html[data-theme="dark"] [style*="border-color: ${rgb}"]{border-color:${hex}!important}`
  ),
].join('\n');

let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let lastRuleSignature = '';

function syncDarkStyleSheet(force = false) {
  if (typeof document === 'undefined') return;
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (currentMode !== 'dark') {
    if (el) el.textContent = '';
    lastRuleSignature = '';
    return;
  }
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  const dynamic = collectDynamicDarkRules();
  const next = BASE_DARK_CSS + '\n' + INLINE_DARK_CSS + '\n' + dynamic;
  if (force || next !== lastRuleSignature) {
    lastRuleSignature = next;
    el.textContent = next;
  }
}

function scheduleRefresh() {
  if (currentMode !== 'dark' || typeof document === 'undefined') return;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => syncDarkStyleSheet(false), 60);
}

function patchInsertRule() {
  if (insertRulePatched || typeof CSSStyleSheet === 'undefined') return;
  insertRulePatched = true;
  const orig = CSSStyleSheet.prototype.insertRule;
  CSSStyleSheet.prototype.insertRule = function patchedInsertRule(rule: string, index?: number) {
    const res = orig.call(this, rule, index);
    if (currentMode === 'dark' && (rule.includes('.r-') || rule.includes('.css-'))) {
      scheduleRefresh();
    }
    return res;
  };
}

function applyModeToDom(mode: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
  if (mode === 'dark') {
    document.documentElement.style.backgroundColor = '#0b1622';
    document.documentElement.style.color = '#e6eef5';
  } else {
    document.documentElement.style.backgroundColor = '';
    document.documentElement.style.color = '';
  }
  syncDarkStyleSheet(true);
  if (mode === 'dark') {
    patchInsertRule();
    if (!observerStarted) {
      observerStarted = true;
      const obs = new MutationObserver((mutations) => {
        if (mutations.some((m) => Array.from(m.addedNodes).some((n) => n.nodeName === 'STYLE'))) {
          scheduleRefresh();
        }
      });
      obs.observe(document.head, { childList: true, subtree: true });
      // Also watch route changes via delayed refreshes.
      setTimeout(() => syncDarkStyleSheet(false), 200);
      setTimeout(() => syncDarkStyleSheet(false), 700);
      setTimeout(() => syncDarkStyleSheet(false), 1600);
    }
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
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && (e.newValue === 'dark' || e.newValue === 'light')) {
        setThemeMode(e.newValue);
      }
    };
    listeners.add(onChange);
    if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(onChange);
      if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
    };
  }, []);
  return [mode, () => { toggleThemeMode(); }];
}
