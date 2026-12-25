import { create } from 'zustand';
import type { LanguagePack, Locale } from '../i18n/translations';
import { DEFAULT_GRID_FONT, DEFAULT_UI_FONT } from '../types/fonts';
import type { ArrayPreview, ParsedHighlight } from '../types/tensor';
import { formatRangeA1, parseRefsFromCode } from '../types/tensor';

export interface GridCoord {
  x: number;
  y: number;
}

export type PickTarget =
  | { kind: 'formula' }
  | { kind: 'chart'; chartId: string }
  | null;

interface InspectorModalState {
  title: string;
  preview: ArrayPreview;
}

export type ThemeMode = 'cad' | 'paper';
export type WorkspaceMode = 'standard' | 'pro';
export type SettingsTab = 'general' | 'graphics' | 'visual';
export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsProfile {
  antialias: boolean;
  idleDpr: number;
  dragDpr: number;
  sheetTexW: number;
  sheetTexH: number;
  spriteW: number;
  spriteH: number;
  anisotropy: number;
  macroSilhouettes: number;
  fogAndRim: boolean;
}

export function getGraphicsProfile(q: GraphicsQuality): GraphicsProfile {
  if (q === 'low') {
    return {
      antialias: false,
      idleDpr: 1.0,
      dragDpr: 0.75,
      sheetTexW: 512,
      sheetTexH: 400,
      spriteW: 256,
      spriteH: 80,
      anisotropy: 1,
      macroSilhouettes: 0,
      fogAndRim: false,
    };
  }
  if (q === 'high') {
    return {
      antialias: true,
      idleDpr: 2.0,
      dragDpr: 1.25,
      sheetTexW: 768,
      sheetTexH: 600,
      spriteW: 512,
      spriteH: 160,
      anisotropy: 4,
      macroSilhouettes: 4,
      fogAndRim: true,
    };
  }
  return {
    antialias: true,
    idleDpr: 1.5,
    dragDpr: 1.0,
    sheetTexW: 640,
    sheetTexH: 500,
    spriteW: 384,
    spriteH: 120,
    anisotropy: 2,
    macroSilhouettes: 2,
    fogAndRim: true,
  };
}

function loadInitialGraphicsQuality(): GraphicsQuality {
  try {
    const saved = window.localStorage.getItem('tensorsheet.gfx');
    if (saved === 'low' || saved === 'medium' || saved === 'high') return saved;
  } catch {
    // ignore storage errors
  }
  return 'medium'; // Balanced for integrated GPUs out of the box
}

function loadInitialLanguagePacks(): LanguagePack[] {
  try {
    const raw = window.localStorage.getItem('tensorsheet.langPacks');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is LanguagePack =>
        Boolean(p && typeof p.id === 'string' && typeof p.name === 'string' && p.strings && typeof p.strings === 'object'),
    );
  } catch {
    return [];
  }
}

function loadInitialLocale(packs: LanguagePack[]): Locale {
  try {
    const saved = window.localStorage.getItem('tensorsheet.locale');
    if (saved === 'zh-TW' || saved === 'en') return saved;
    if (saved && packs.some((p) => p.id === saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return 'en'; // Default English (FB-008)
}

function loadInitialCustomFonts(): string[] {
  try {
    const raw = window.localStorage.getItem('tensorsheet.customFonts');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  } catch {
    return [];
  }
}

function applyUiFontVar(font: string) {
  try {
    document.documentElement.style.setProperty('--ts-ui-font', font);
  } catch {
    // ignore SSR/non-DOM
  }
}

function loadInitialUiFont(): string {
  try {
    const saved = window.localStorage.getItem('tensorsheet.uiFont');
    if (saved && saved.trim()) {
      applyUiFontVar(saved);
      return saved;
    }
  } catch {
    // ignore
  }
  applyUiFontVar(DEFAULT_UI_FONT);
  return DEFAULT_UI_FONT;
}

function loadInitialGridFont(): string {
  try {
    const saved = window.localStorage.getItem('tensorsheet.gridFont');
    if (saved && saved.trim()) return saved;
  } catch {
    // ignore
  }
  return DEFAULT_GRID_FONT;
}

function applyThemeClass(theme: ThemeMode) {
  try {
    document.documentElement.classList.toggle('dark', theme === 'cad');
  } catch {
    // ignore SSR/non-DOM
  }
}

function loadInitialWorkspaceMode(): WorkspaceMode {
  try {
    const saved = window.localStorage.getItem('tensorsheet.mode');
    if (saved === 'standard' || saved === 'pro') return saved;
  } catch {
    // ignore storage errors
  }
  return 'standard'; // Default Standard 2D spreadsheet view for general users
}

function loadInitialThemeByMode(): Record<WorkspaceMode, ThemeMode> {
  const defaults: Record<WorkspaceMode, ThemeMode> = {
    standard: 'paper',
    pro: 'cad',
  };
  try {
    const raw = window.localStorage.getItem('tensorsheet.themeByMode');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<WorkspaceMode, ThemeMode>>;
      if (parsed.standard === 'cad' || parsed.standard === 'paper') defaults.standard = parsed.standard;
      if (parsed.pro === 'cad' || parsed.pro === 'paper') defaults.pro = parsed.pro;
      return defaults;
    }
    const legacy = window.localStorage.getItem('tensorsheet.theme');
    if (legacy === 'cad' || legacy === 'paper') {
      defaults.pro = legacy;
    }
  } catch {
    // ignore storage errors
  }
  return defaults;
}

function loadInitialShowColorbar(): boolean {
  try {
    const saved = window.localStorage.getItem('tensorsheet.colorbar');
    if (saved === '0' || saved === 'false') return false;
    if (saved === '1' || saved === 'true') return true;
  } catch {
    // ignore storage errors
  }
  return true;
}

interface WorkspaceStore {
  workspaceMode: WorkspaceMode;
  themeByMode: Record<WorkspaceMode, ThemeMode>;
  locale: Locale;
  languagePacks: LanguagePack[];
  uiFont: string;
  gridFont: string;
  customFonts: string[];
  theme: ThemeMode;
  graphicsQuality: GraphicsQuality;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  showColorbar: boolean;
  anchor: GridCoord | null;
  focus: GridCoord | null;
  isDragging: boolean;
  editingCell: GridCoord | null;
  editMode: 'replace' | 'caret';
  pickTarget: PickTarget;
  activeHighlightCode: string;
  parsedHighlights: ParsedHighlight[];
  pickerInserter: ((rangeStr: string) => void) | null;
  leftCollapsed: boolean;
  macroPanelOpen: boolean;
  macroPanelMode: 'floating' | 'docked';
  activeChartZMap: Record<string, number>;
  topChartZ: number;
  activeDockTab: string | null;
  dockRightCollapsed: boolean;
  inspectorModal: InspectorModalState | null;
  toastMessage: string | null;
  // Pro Mode Visual Query highlights
  searchHighlightKeys: Set<string>;
  searchHighlightScopes: Set<string>;
  searchHighlightEnabled: boolean;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  setLocale: (loc: Locale) => void;
  installLanguagePack: (pack: LanguagePack) => void;
  removeLanguagePack: (id: string) => void;
  setUiFont: (font: string) => void;
  setGridFont: (font: string) => void;
  addCustomFont: (fontName: string) => void;
  removeCustomFont: (fontName: string) => void;
  setTheme: (theme: ThemeMode) => void;
  setGraphicsQuality: (q: GraphicsQuality) => void;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  setSettingsTab: (tab: SettingsTab) => void;
  setShowColorbar: (v: boolean) => void;
  setSelection: (anchor: GridCoord | null, focus?: GridCoord | null) => void;
  setIsDragging: (v: boolean) => void;
  setEditingCell: (coord: GridCoord | null, mode?: 'replace' | 'caret') => void;
  getSelectionRect: () => { x1: number; y1: number; x2: number; y2: number; range: string } | null;
  setPickTarget: (target: PickTarget, inserter?: ((rangeStr: string) => void) | null) => void;
  setActiveHighlightCode: (code: string) => void;
  insertPickedRange: (rangeStr: string) => void;
  toggleLeftCollapsed: () => void;
  setMacroPanelOpen: (v: boolean) => void;
  setMacroPanelMode: (mode: 'floating' | 'docked') => void;
  bringChartToFront: (chartId: string) => void;
  setActiveDockTab: (chartId: string | null) => void;
  setDockRightCollapsed: (v: boolean) => void;
  setInspectorModal: (m: InspectorModalState | null) => void;
  setSearchHighlights: (cellKeys: Set<string>, scopes: Set<string>) => void;
  clearSearchHighlights: () => void;
  setSearchHighlightEnabled: (v: boolean) => void;
  showToast: (msg: string) => void;
  clearToast: () => void;
}

let toastTimer: number | null = null;
const initialLanguagePacks = loadInitialLanguagePacks();
const initialWorkspaceMode = loadInitialWorkspaceMode();
const initialThemeByMode = loadInitialThemeByMode();
const initialTheme = initialThemeByMode[initialWorkspaceMode];
applyThemeClass(initialTheme);

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
  workspaceMode: initialWorkspaceMode,
  themeByMode: initialThemeByMode,
  locale: loadInitialLocale(initialLanguagePacks),
  languagePacks: initialLanguagePacks,
  uiFont: loadInitialUiFont(),
  gridFont: loadInitialGridFont(),
  customFonts: loadInitialCustomFonts(),
  theme: initialTheme,
  graphicsQuality: loadInitialGraphicsQuality(),
  settingsOpen: false,
  settingsTab: 'general',
  showColorbar: loadInitialShowColorbar(),
  anchor: { x: 1, y: 1 },
  focus: { x: 1, y: 1 },
  isDragging: false,
  editingCell: null,
  editMode: 'replace',
  pickTarget: null,
  activeHighlightCode: '',
  parsedHighlights: [],
  pickerInserter: null,
  leftCollapsed: false,
  macroPanelOpen: false,
  macroPanelMode: 'floating',
  activeChartZMap: {},
  topChartZ: 50,
  activeDockTab: null,
  dockRightCollapsed: false,
  inspectorModal: null,
  toastMessage: null,
  searchHighlightKeys: new Set<string>(),
  searchHighlightScopes: new Set<string>(),
  searchHighlightEnabled: true,

  setWorkspaceMode: (workspaceMode) => {
    const nextTheme = get().themeByMode[workspaceMode];
    try {
      window.localStorage.setItem('tensorsheet.mode', workspaceMode);
    } catch {
      // ignore
    }
    applyThemeClass(nextTheme);
    set((s) => ({
      workspaceMode,
      theme: nextTheme,
      macroPanelOpen: workspaceMode === 'standard' ? false : s.macroPanelOpen,
      settingsTab: workspaceMode === 'standard' ? 'general' : s.settingsTab,
    }));
  },

  setLocale: (locale) => {
    try {
      window.localStorage.setItem('tensorsheet.locale', locale);
    } catch {
      // ignore
    }
    set({ locale });
  },

  installLanguagePack: (pack) => {
    const next = [...get().languagePacks.filter((p) => p.id !== pack.id), pack];
    try {
      window.localStorage.setItem('tensorsheet.langPacks', JSON.stringify(next));
      window.localStorage.setItem('tensorsheet.locale', pack.id);
    } catch {
      // ignore
    }
    set({ languagePacks: next, locale: pack.id });
  },

  removeLanguagePack: (id) => {
    const next = get().languagePacks.filter((p) => p.id !== id);
    const nextLocale = get().locale === id ? 'en' : get().locale;
    try {
      window.localStorage.setItem('tensorsheet.langPacks', JSON.stringify(next));
      window.localStorage.setItem('tensorsheet.locale', nextLocale);
    } catch {
      // ignore
    }
    set({ languagePacks: next, locale: nextLocale });
  },

  setUiFont: (uiFont) => {
    applyUiFontVar(uiFont);
    try {
      window.localStorage.setItem('tensorsheet.uiFont', uiFont);
    } catch {
      // ignore
    }
    set({ uiFont });
  },

  setGridFont: (gridFont) => {
    try {
      window.localStorage.setItem('tensorsheet.gridFont', gridFont);
    } catch {
      // ignore
    }
    set({ gridFont });
  },

  addCustomFont: (fontName) => {
    const clean = fontName.trim().replace(/["']/g, '');
    if (!clean) return;
    const prev = get().customFonts;
    if (prev.some((f) => f.toLowerCase() === clean.toLowerCase())) return;
    const next = [...prev, clean];
    try {
      window.localStorage.setItem('tensorsheet.customFonts', JSON.stringify(next));
    } catch {
      // ignore
    }
    set({ customFonts: next });
  },

  removeCustomFont: (fontName) => {
    const target = fontName.trim().toLowerCase();
    const next = get().customFonts.filter((f) => f.toLowerCase() !== target);
    try {
      window.localStorage.setItem('tensorsheet.customFonts', JSON.stringify(next));
    } catch {
      // ignore
    }
    set({ customFonts: next });
  },

  setTheme: (theme) => {
    const mode = get().workspaceMode;
    const nextByMode = { ...get().themeByMode, [mode]: theme };
    try {
      window.localStorage.setItem('tensorsheet.theme', theme);
      window.localStorage.setItem('tensorsheet.themeByMode', JSON.stringify(nextByMode));
    } catch {
      // ignore
    }
    applyThemeClass(theme);
    set({ theme, themeByMode: nextByMode });
  },

  setGraphicsQuality: (graphicsQuality) => {
    try {
      window.localStorage.setItem('tensorsheet.gfx', graphicsQuality);
    } catch {
      // ignore
    }
    set({ graphicsQuality });
  },

  openSettings: (tab) =>
    set((s) => ({
      settingsOpen: true,
      settingsTab: tab ?? s.settingsTab,
    })),

  closeSettings: () => set({ settingsOpen: false }),
  setSettingsTab: (settingsTab) => set({ settingsTab }),

  setShowColorbar: (showColorbar) => {
    try {
      window.localStorage.setItem('tensorsheet.colorbar', showColorbar ? '1' : '0');
    } catch {
      // ignore
    }
    set({ showColorbar });
  },

  setSelection: (anchor, focus) =>
    set({
      anchor,
      focus: focus !== undefined ? focus : anchor,
    }),

  setIsDragging: (isDragging) => set({ isDragging }),

  setEditingCell: (editingCell, mode = 'replace') =>
    set({ editingCell, editMode: editingCell ? mode : 'replace' }),

  getSelectionRect: () => {
    const { anchor, focus } = get();
    if (!anchor) return null;
    const f = focus ?? anchor;
    const x1 = Math.min(anchor.x, f.x);
    const x2 = Math.max(anchor.x, f.x);
    const y1 = Math.min(anchor.y, f.y);
    const y2 = Math.max(anchor.y, f.y);
    return { x1, y1, x2, y2, range: formatRangeA1(x1, y1, x2, y2) };
  },

  setPickTarget: (pickTarget, inserter) =>
    set((s) => ({
      pickTarget,
      pickerInserter: pickTarget === null ? null : (inserter !== undefined ? inserter : s.pickerInserter),
    })),

  setActiveHighlightCode: (code) =>
    set({
      activeHighlightCode: code,
      parsedHighlights: parseRefsFromCode(code),
    }),

  insertPickedRange: (rangeStr) => {
    const fn = get().pickerInserter;
    if (fn) fn(rangeStr);
  },

  toggleLeftCollapsed: () => set((s) => ({ leftCollapsed: !s.leftCollapsed })),
  setMacroPanelOpen: (macroPanelOpen) => set({ macroPanelOpen }),
  setMacroPanelMode: (macroPanelMode) => set({ macroPanelMode }),

  bringChartToFront: (chartId) =>
    set((s) => {
      const nextZ = s.topChartZ + 1;
      return {
        topChartZ: nextZ,
        activeChartZMap: { ...s.activeChartZMap, [chartId]: nextZ },
      };
    }),

  setActiveDockTab: (activeDockTab) => set({ activeDockTab }),
  setDockRightCollapsed: (dockRightCollapsed) => set({ dockRightCollapsed }),
  setInspectorModal: (inspectorModal) => set({ inspectorModal }),

  setSearchHighlights: (searchHighlightKeys, searchHighlightScopes) =>
    set({ searchHighlightKeys, searchHighlightScopes }),

  clearSearchHighlights: () =>
    set({ searchHighlightKeys: new Set<string>(), searchHighlightScopes: new Set<string>() }),

  setSearchHighlightEnabled: (searchHighlightEnabled) => set({ searchHighlightEnabled }),

  showToast: (msg) => {
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    set({ toastMessage: msg });
    toastTimer = window.setTimeout(() => {
      set({ toastMessage: null });
      toastTimer = null;
    }, 2800);
  },

  clearToast: () => set({ toastMessage: null }),
}));
