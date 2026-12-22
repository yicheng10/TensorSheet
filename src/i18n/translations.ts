import { useWorkspaceStore } from '../store/useWorkspaceStore';

export interface LanguagePack {
  id: string;
  name: string;
  author?: string;
  base?: 'en' | 'zh-TW';
  strings: Record<string, string>;
}

export type Locale = string;

const en = {
  // Top Toolbar
  open: 'Open',
  save: 'Save',
  saveAs: 'Save As',
  write: 'Write',
  refresh: 'Refresh',
  refreshSheet: 'Refresh Sheet',
  refreshAll: 'Refresh All',
  forceRecalc: 'Force Recalculate',
  stop: 'Stop',
  chart: 'Chart',
  macros: 'Macros',
  expand6d: '+ 4D–6D',
  addSheet: '+ Sheet',
  resetView: 'Reset View',
  drawer3d: '3D Drawer',
  drawerSpace: 'Drawer Space',

  // Left Sidebar
  tabData: 'Data & Files',
  tabVisual: 'Overlays (Opt-in)',
  fileIO: 'File I/O (.tsheet / CSV / NPY)',
  openFile: 'Open / Import File',
  newBlank: 'New Blank 3D',
  presets: 'Sample Presets',
  presetBlank: 'New Blank Workbook (Pure 3D)',
  preset3d: 'Write 3D Sample [2, 1, 3] = 55.9',
  preset4d: 'Write 4D Sample [2, 1, 3, 4] = 55.9',
  preset5d: 'Load 5D Drawer Wall (D4×D5)',
  preset6d: 'Load 6D Turbine LUT (Formulas/Chart/Macro)',
  preset7d: 'Test 7D Recursion [2,1,3,2,1,1,2] = 99.5',
  addOuterDim: 'Expand Outer Drawer Axes',
  advancedTools: 'Advanced Tools',
  axesTitle: 'Axis Names (Axes)',
  batchCoo: 'Batch COO Input',
  batchWrite: 'Write Batch',
  pythonEngine: 'Python Engine',
  disconnected: 'Disconnected',
  visualNoteTitle: 'Structure vs. Rendering:',
  visualNoteBody: '4D+ macro drawers are never value-colored. 3D sheets default to clean white paper with black ink.',
  heatmap: 'Value Heatmap',
  filterMin: 'Filter Min',
  filterMax: 'Filter Max',
  voxelMode: '3D Voxel View',
  voxelDesc: 'Display populated cells as spatial cubes inside the 3D drawer.',
  probeMode: '3D Trilinear Probe',
  probeResult: 'Interpolated Value',
  noNumeric: 'No value',
  cellsUnit: 'cells',

  // 3D Viewport Tooltips
  clickEnter: 'Click to enter',
  clickPullOut: 'Click to edit sheet',
  emptyDrawer: 'Empty drawer (click to enter)',
  hoverPeek: 'Hover peek preview',
  containsCells: (n: number) => `Contains ${n} cells`,

  // 2D Sheet Grid
  backTo3D: 'Back to 3D Drawer',
  sheetEditor: '2D Sheet Editor',
  paused3D: '3D Paused',
  hintEdit: 'Click to type · Click again / Double-click / F2 to edit caret',
  plotSelection: 'Plot Selection',
  chartPresets: 'Chart Templates',
  chartPresetsHint: 'Pick a Python Matplotlib template for the current selection',
  formulaSuggHint: 'Tab / Click to insert · ↑↓ Select · Esc Close',
  cellsCount: 'Cells',
  numericCount: 'Numbers',
  spillLabel: 'Spill',
  staleHint: 'Stale (Ctrl+Enter or F9)',
  pickingLabel: 'Picking range...',
  apply: 'Apply',
  viewTraceback: 'View Traceback',
  formulaPlaceholder: "e.g. np.nanmean(r('A1:C4'))",
  valuePlaceholder: 'Enter value, text, or toggle =py for Python formula',
  pickRangeTooltip: 'Drag-select range in 2D grid to insert r()',

  // Styling Toolbar (FB-006)
  bold: 'Bold (Ctrl+B)',
  italic: 'Italic (Ctrl+I)',
  textColor: 'Text color',
  fillColor: 'Fill color',
  borderAll: 'All borders',
  borderOuter: 'Outer border',
  borderBottom: 'Bottom border',
  borderNone: 'Clear borders',
  clearFormat: 'Clear formatting',

  // Charts & Macros
  staleBanner: 'Source data changed · Click to refresh',
  chartError: 'Chart Error',
  notRendered: 'Chart not rendered yet',
  renderChart: 'Render Chart',
  pick2DRange: 'Pick 2D Range',
  pickX: 'Pick X',
  pickY: 'Pick Y',
  pickData: 'Pick Data',
  dragResizeCode: 'Drag to resize code panel',
  picking: 'Picking...',
  run: 'Run',
  macroTitle: 'Python Macro Editor & Console',
  newMacro: 'New Macro',
  pin: 'Pin',
  consoleOutput: 'Console Output',
  clear: 'Clear',
  noOutput: 'No output yet (use print() or book.log())',
  delete: 'Delete',

  // Footer hints
  hintDrag: 'Drag',
  hintOrbit: 'Orbit',
  hintClick: 'Click Drawer / Tab',
  hintDive: 'Enter & Edit',
  hintRefresh: 'Refresh Sheet',
  hintRefreshAll: 'Refresh All',
  hintEsc: 'Back / Exit',
  hintSave: 'Save',
  hintUndo: 'Undo',
  undo: 'Undo',
  redo: 'Redo',
  undoneToast: (label: string) => `Undone: ${label}`,
  redoneToast: (label: string) => `Redone: ${label}`,

  // Language Packs & Curated Fonts
  langPackImport: 'Import Language Pack (.json)',
  langPackExportTpl: 'Export Template',
  langPackHint: 'Only English and Traditional Chinese are built in to keep menus clean. Add other languages via external JSON packs.',
  langPackInstalled: (name: string) => `Installed language pack: ${name}`,
  langPackInvalid: 'Invalid language pack JSON (requires id, name, strings).',
  langPackRemoved: (name: string) => `Removed language pack: ${name}`,
  fontsTitle: 'Typography (Minimal List)',
  uiFontLabel: 'Interface Font',
  gridFontLabel: 'Default Sheet Font',
  customFontPlaceholder: 'Pin system font (e.g. Consolas)',
  addFont: 'Pin',
  fontPreviewSample: 'AaBbCc 123.45 繁體中文張量',
  fontMinimalHint: 'Curated to 5 essentials instead of dumping every system font. Pin extra fonts only if needed.',

  // Freeze Panes
  freezePanes: 'Freeze',
  freezeTopRow: 'Freeze Top Row',
  freezeFirstCol: 'Freeze First Column',
  freezeAtCell: (cell: string, r: number, c: number) => `Freeze at ${cell} (${r}R, ${c}C)`,
  freezeUpToRow: (r: number) => `Freeze up to Row ${r}`,
  freezeUpToCol: (c: string) => `Freeze up to Column ${c}`,
  unfreezeAll: 'Unfreeze All',
  frozenBadge: (r: number, c: number) => `Frozen ${r}R×${c}C`,
  frozenToast: (r: number, c: number) => `Frozen ${r} row(s), ${c} column(s)`,
  unfrozenToast: 'Unfroze all panes',

  // Toasts
  savedTo: (p: string) => `Saved to ${p}`,
  copiedRange: (r: string) => `Copied ${r} (TSV)`,
  clearedRange: (r: string) => `Cleared ${r}`,
  pastedCells: (n: number, dirty: number) =>
    dirty > 0 ? `Pasted ${n} cells (${dirty} dependents marked stale)` : `Pasted ${n} cells`,
  sheetAdded: 'Added new Z sheet',
  renameSheetHint: 'Double-click to rename (blank resets to Z)',
  sheetRenamed: (name: string) => `Renamed sheet to "${name}"`,
  macroStatMean: 'Mean',
  macroStatMax: 'Max',
  modeFolder: 'Folder Tabs',
  modeVoxel: '3D Voxels',
  sweetSpotFilter: 'Sweet Spot Filter',
  reset: 'Reset',
  presetHigh: 'High ≥75%',
  presetPeak: 'Peak ≥90%',
  colormapTitle: 'Scientific Colormap',
  pinSheet: 'Pin Compare',
  pinnedPrefix: 'Pinned',
  unpin: 'Unpin',
  diffMode: 'Diff Mode',
  sheetMean: 'Mean',
  sheetMax: 'Max',
  sheetMin: 'Min',
  themeCad: 'Dark CAD',
  themePaper: 'Paper Light',
  colorbarTitle: 'Scalar Field',
  pinnedToast: 'Sheet pinned! Switch drawer/sheet to toggle Diff mode.',
  show: 'Show',
  settings: 'Settings',
  settingsGeneral: 'General',
  settingsGraphics: '3D Graphics',
  settingsVisual: 'Visualization',
  themeTitle: 'Appearance Theme',
  languageTitle: 'Interface Language',
  showColorbar: 'Show Colorbar HUD (when Heatmap is on)',
  moreVisualSettings: 'More Visualization Settings...',
  macroColorHint: 'Strict decoupling: 4D+ macro drawers stay neutral unless Heatmap is turned on.',
  // Excel-style Sort / Filter / Text to Columns / Row & Col Ops
  autoFilter: 'Filter',
  clearFilters: 'Clear Filters',
  filteredRows: (shown: number, total: number) => `Showing ${shown} / ${total}`,
  sortAsc: 'Sort A→Z',
  sortDesc: 'Sort Z→A',
  headerRow: 'Row 1 is header',
  filterCondition: 'Condition',
  condNone: 'None',
  condContains: 'Contains',
  condNonEmpty: 'Non-empty',
  condBetween: 'Between',
  searchValues: 'Search values...',
  selectAll: 'Select All',
  clearAll: 'Clear',
  blankLabel: '(Blank)',
  clearColFilter: 'Clear Column',
  textToCols: 'Text to Cols',
  ttcTitle: 'Text to Columns',
  ttcDelimited: 'Delimited',
  ttcFixedWidth: 'Fixed Width',
  ttcComma: 'Comma (,)',
  ttcTab: 'Tab',
  ttcSemicolon: 'Semicolon (;)',
  ttcSpace: 'Space',
  ttcCustom: 'Custom',
  ttcMergeConsec: 'Treat consecutive delimiters as one',
  ttcTrim: 'Trim whitespace',
  ttcWidthsLabel: 'Column widths (comma-separated, e.g. 4, 8, 12)',
  ttcDestCol: 'Destination start column',
  ttcPreview: 'Preview (first 8 rows)',
  ttcNoData: 'No populated rows found in the selected column.',
  ttcDone: (n: number) => `Split into ${n} cells`,
  insertRowAbove: 'Insert Row Above',
  insertRowBelow: 'Insert Row Below',
  deleteRow: 'Delete Row',
  insertColLeft: 'Insert Column Left',
  insertColRight: 'Insert Column Right',
  deleteCol: 'Delete Column',
  filterColMenu: 'Filter Column...',
  addRowShort: '+Row',
  addColShort: '+Col',
  sortedToast: (col: string, asc: boolean) => `Sorted by ${col} (${asc ? 'A→Z' : 'Z→A'})`,
  shiftedToast: (msg: string) => msg,
  // Graphics Quality (High / Medium / Low + Dynamic DPR)
  gfxTitle: '3D Graphics Quality',
  gfxLow: 'Low (iGPU Fast)',
  gfxMed: 'Medium (Balanced)',
  gfxHigh: 'High (Ultra)',
  gfxLowShort: 'Low',
  gfxMedShort: 'Med',
  gfxHighShort: 'High',
  gfxHint: 'Dynamic DPR lowers render scale while orbiting for 60 FPS on integrated GPUs and restores sharp text on release.',
  pickHintFormula: 'Pick mode: drag cells in the 2D grid to insert r()',
  pickHintChart: 'Drag cells in the 2D grid to insert r() into chart code',
  cooFormatErr: 'Invalid format. Example: [2, 1, 3, 4] = 55.9',
};

const zhTW: typeof en = {
  open: '開啟',
  save: '存檔',
  saveAs: '另存',
  write: '寫入',
  refresh: '刷新',
  refreshSheet: '刷新本頁',
  refreshAll: '全部刷新',
  forceRecalc: '強制重算全部',
  stop: '中斷',
  chart: '圖表',
  macros: '巨集',
  expand6d: '+ 4D–6D',
  addSheet: '+ 分頁',
  resetView: '重置視角',
  drawer3d: '3D 抽屜',
  drawerSpace: '抽屜空間',

  tabData: '資料與檔案',
  tabVisual: '視覺化圖層 (可選)',
  fileIO: '檔案 I/O (.tsheet / CSV / NPY)',
  openFile: '開啟 / 匯入檔案',
  newBlank: '新開空白 3D',
  presets: '一鍵測試範例',
  presetBlank: '新開空白檔案 (純 3D)',
  preset3d: '寫入 3D 範例 [2, 1, 3] = 55.9',
  preset4d: '寫入 4D 範例 [2, 1, 3, 4] = 55.9',
  preset5d: '載入 5D 抽屜牆範例 (D4×D5)',
  preset6d: '載入 6D 渦輪查表範例 (含公式/圖表/巨集)',
  preset7d: '測試 7D 遞迴 [2,1,3,2,1,1,2] = 99.5',
  addOuterDim: '新增外層抽屜維度',
  advancedTools: '進階工具',
  axesTitle: '維度名稱設定 (Axes)',
  batchCoo: 'COO 批次寫入',
  batchWrite: '批次寫入',
  pythonEngine: 'Python 運算核心',
  disconnected: '未連線',
  visualNoteTitle: '結構與渲染解耦原則：',
  visualNoteBody: '4D 以上宏觀抽屜永不依數值著色；3D 以下預設素面白紙黑字。',
  heatmap: '數值著色圖層 (Heatmap)',
  filterMin: '濾鏡下限 Min',
  filterMax: '濾鏡上限 Max',
  voxelMode: '3D 體素視圖 (Voxel)',
  voxelDesc: '在 3D 抽屜內將活頁簿轉為空間體素方塊檢視（僅顯示有值儲存格）。',
  probeMode: '3D 三線性查表插值探針',
  probeResult: '三線性插值結果',
  noNumeric: '無數值',
  cellsUnit: '筆資料',

  clickEnter: '點擊進入',
  clickPullOut: '點擊抽出編輯',
  emptyDrawer: '空白抽屜（點擊進入）',
  hoverPeek: '懸停偷看預覽中',
  containsCells: (n: number) => `內含 ${n} 筆資料`,

  backTo3D: '返回 3D 抽屜',
  sheetEditor: '2D 活頁簿編輯器',
  paused3D: '3D 已暫停',
  hintEdit: '單擊即打字 · 再點/雙擊/F2 游標編輯',
  plotSelection: '繪製選區',
  chartPresets: '繪圖範本',
  chartPresetsHint: '套用 Python Matplotlib 範本繪製目前選區',
  formulaSuggHint: 'Tab / 點擊插入 · ↑↓ 選擇 · Esc 關閉',
  cellsCount: '格數',
  numericCount: '數值',
  spillLabel: '溢出填滿 (Spill)',
  staleHint: '過期 (Ctrl+Enter 或 F9 刷新)',
  pickingLabel: '框選拾取中...',
  apply: '套用',
  viewTraceback: '檢視 Traceback',
  formulaPlaceholder: "例如: np.nanmean(r('A1:C4'))",
  valuePlaceholder: '輸入數值、文字，或點 =py 寫 Python 公式',
  pickRangeTooltip: '滑鼠框選拾取 2D 區間插入 r()',

  bold: '粗體 (Ctrl+B)',
  italic: '斜體 (Ctrl+I)',
  textColor: '文字顏色',
  fillColor: '儲存格底色',
  borderAll: '全部框線',
  borderOuter: '外框線',
  borderBottom: '下框線',
  borderNone: '清除框線',
  clearFormat: '清除格式',

  staleBanner: '來源數據已變更・點此刷新',
  chartError: '繪圖錯誤',
  notRendered: '尚未渲染此圖表',
  renderChart: '執行繪圖腳本',
  pick2DRange: '拾取 2D 選區',
  pickX: '拾取 X',
  pickY: '拾取 Y',
  pickData: '拾取資料',
  dragResizeCode: '拖曳調整程式碼區高度',
  picking: '拾取中...',
  run: '執行',
  macroTitle: 'Python 巨集編輯器 & Console',
  newMacro: '新增巨集',
  pin: '釘選',
  consoleOutput: 'Console 輸出',
  clear: '清除',
  noOutput: '尚無輸出（使用 print() 或 book.log()）',
  delete: '刪除',

  hintDrag: '拖曳',
  hintOrbit: '旋轉',
  hintClick: '點擊抽屜 / 分頁',
  hintDive: '鑽入與編輯',
  hintRefresh: '刷新本頁',
  hintRefreshAll: '刷新全部',
  hintEsc: '返回上層',
  hintSave: '存檔',
  hintUndo: '復原',
  undo: '復原',
  redo: '重做',
  undoneToast: (label: string) => `已復原：${label}`,
  redoneToast: (label: string) => `已重做：${label}`,

  langPackImport: '匯入語言包 (.json)',
  langPackExportTpl: '匯出範本',
  langPackHint: '核心預設僅內建繁體中文與英文，維持選單極簡；其他語言可透過外部 JSON 語言包擴充。',
  langPackInstalled: (name: string) => `已安裝語言包：${name}`,
  langPackInvalid: '語言包格式錯誤（需包含 id、name、strings）。',
  langPackRemoved: (name: string) => `已移除語言包：${name}`,
  fontsTitle: '字型設定（精選清單）',
  uiFontLabel: '介面字型',
  gridFontLabel: '表格預設字型',
  customFontPlaceholder: '釘選系統字型（例：Consolas）',
  addFont: '釘選',
  fontPreviewSample: 'AaBbCc 123.45 繁體中文張量',
  fontMinimalHint: '預設僅保留 5 款常用字型，避免超長下拉選單；有需要再手動釘選其他系統字型。',

  freezePanes: '凍結',
  freezeTopRow: '凍結首列',
  freezeFirstCol: '凍結首欄',
  freezeAtCell: (cell: string, r: number, c: number) => `凍結於 ${cell}（${r}列, ${c}欄）`,
  freezeUpToRow: (r: number) => `凍結至第 ${r} 列`,
  freezeUpToCol: (c: string) => `凍結至 ${c} 欄`,
  unfreezeAll: '解除全部凍結',
  frozenBadge: (r: number, c: number) => `凍結 ${r}列×${c}欄`,
  frozenToast: (r: number, c: number) => `已凍結前 ${r} 列、前 ${c} 欄`,
  unfrozenToast: '已解除凍結窗格',

  savedTo: (p: string) => `已儲存至 ${p}`,
  copiedRange: (r: string) => `已複製 ${r} (TSV)`,
  clearedRange: (r: string) => `已清空 ${r}`,
  pastedCells: (n: number, dirty: number) =>
    dirty > 0 ? `已貼上 ${n} 格（${dirty} 個相依項標記為過期）` : `已貼上 ${n} 格`,
  sheetAdded: '已新增 Z 分頁',
  renameSheetHint: '雙擊重新命名（清空可恢復預設 Z 編號）',
  sheetRenamed: (name: string) => `已將頁籤重新命名為「${name}」`,
  macroStatMean: '平均',
  macroStatMax: '最大',
  modeFolder: '資料夾標籤',
  modeVoxel: '3D 體素場',
  sweetSpotFilter: '數值區間濾鏡 (Sweet Spot)',
  reset: '重設',
  presetHigh: '高區段 ≥75%',
  presetPeak: '峰值區 ≥90%',
  colormapTitle: '科學色階 (Colormap)',
  pinSheet: '釘選比對',
  pinnedPrefix: '已釘選',
  unpin: '取消',
  diffMode: '差異模式 (Diff)',
  sheetMean: '頁平均',
  sheetMax: '頁最大',
  sheetMin: '頁最小',
  themeCad: '深色 CAD',
  themePaper: '白底紙本',
  colorbarTitle: '數值場色階',
  pinnedToast: '已釘選此分頁！切換其他抽屜或分頁即可開啟差異比對。',
  show: '顯示',
  settings: '設定',
  settingsGeneral: '一般',
  settingsGraphics: '3D 畫質與效能',
  settingsVisual: '視覺化與色階',
  themeTitle: '外觀主題',
  languageTitle: '介面語言',
  showColorbar: '顯示色階圖例 (Heatmap 開啟時)',
  moreVisualSettings: '更多視覺化設定…',
  macroColorHint: '嚴格解耦原則：關閉 Heatmap 時，4D+ 宏觀抽屜維持素面線框不上色。',
  autoFilter: '篩選',
  clearFilters: '清除篩選',
  filteredRows: (shown: number, total: number) => `顯示 ${shown} / ${total} 列`,
  sortAsc: '排序 A→Z',
  sortDesc: '排序 Z→A',
  headerRow: '第 1 列為標題',
  filterCondition: '條件篩選',
  condNone: '無',
  condContains: '包含文字',
  condNonEmpty: '非空白',
  condBetween: '介於',
  searchValues: '搜尋數值或文字...',
  selectAll: '全選',
  clearAll: '全不選',
  blankLabel: '(空白)',
  clearColFilter: '清除此欄篩選',
  textToCols: '資料剖析',
  ttcTitle: '資料剖析 (Text to Columns)',
  ttcDelimited: '分隔符號',
  ttcFixedWidth: '固定寬度',
  ttcComma: '逗號 (,)',
  ttcTab: 'Tab 定位點',
  ttcSemicolon: '分號 (;)',
  ttcSpace: '空白',
  ttcCustom: '自訂',
  ttcMergeConsec: '將連續分隔符號視為單一',
  ttcTrim: '去除前後空白',
  ttcWidthsLabel: '切分寬度（逗號分隔，例：4, 8, 12）',
  ttcDestCol: '輸出起始欄',
  ttcPreview: '預覽（前 8 列）',
  ttcNoData: '選取欄位中沒有可供剖析的資料。',
  ttcDone: (n: number) => `已完成資料剖析，共寫入 ${n} 格`,
  insertRowAbove: '在上方插入列',
  insertRowBelow: '在下方插入列',
  deleteRow: '刪除列',
  insertColLeft: '在左側插入欄',
  insertColRight: '在右側插入欄',
  deleteCol: '刪除欄',
  filterColMenu: '篩選此欄...',
  addRowShort: '+列',
  addColShort: '+欄',
  sortedToast: (col: string, asc: boolean) => `已依 ${col} 欄排序（${asc ? '遞增' : '遞減'}）`,
  shiftedToast: (msg: string) => msg,
  gfxTitle: '3D 顯示畫質設定',
  gfxLow: '低 (內顯極速)',
  gfxMed: '中 (平衡預設)',
  gfxHigh: '高 (極致銳利)',
  gfxLowShort: '低',
  gfxMedShort: '中',
  gfxHighShort: '高',
  gfxHint: '支援動態 DPR：拖曳旋轉時自動微降解析度確保內顯順暢，停手瞬間恢復超高解析度。',
  pickHintFormula: '拾取模式：請直接在 2D 表格拖曳框選區間',
  pickHintChart: '請直接在 2D 表格拖曳框選區間，將插入圖表程式碼',
  cooFormatErr: '格式錯誤，請輸入如 [2, 1, 3, 4] = 55.9',
};

export type Translations = typeof en;

function applyTemplate(tpl: string, args: unknown[]): string {
  return tpl.replace(/\{(\d+)\}/g, (_m, idxStr: string) => {
    const idx = Number(idxStr);
    return idx >= 0 && idx < args.length ? String(args[idx]) : '';
  });
}

let cachedLocaleKey = '';
let cachedPacksRef: LanguagePack[] | null = null;
let cachedResolved: Translations = en;

export function resolveTranslations(locale: Locale, packs: LanguagePack[] = []): Translations {
  if (locale === 'en') return en;
  if (locale === 'zh-TW') return zhTW;
  const pack = packs.find((p) => p.id === locale);
  if (!pack) return en;
  const base: Translations = pack.base === 'zh-TW' ? zhTW : en;
  const merged: Record<string, unknown> = { ...base };
  for (const [k, rawVal] of Object.entries(pack.strings || {})) {
    if (typeof rawVal !== 'string' || !(k in base)) continue;
    const baseVal = (base as Record<string, unknown>)[k];
    if (typeof baseVal === 'string') {
      merged[k] = rawVal;
    } else if (typeof baseVal === 'function') {
      merged[k] = (...args: unknown[]) => applyTemplate(rawVal, args);
    }
  }
  return merged as Translations;
}

export function exportLanguagePackTemplate(base: 'en' | 'zh-TW' = 'en'): string {
  const src = base === 'zh-TW' ? zhTW : en;
  const strings: Record<string, string> = {};
  for (const [k, v] of Object.entries(src)) {
    if (typeof v === 'string') {
      strings[k] = v;
    } else if (typeof v === 'function') {
      const fn = v as (...args: unknown[]) => string;
      try {
        strings[k] = fn('{0}', '{1}', '{2}');
      } catch {
        // skip complex template
      }
    }
  }
  const tpl: LanguagePack = {
    id: 'custom-lang',
    name: 'Custom Language',
    author: 'Your Name',
    base,
    strings,
  };
  return JSON.stringify(tpl, null, 2);
}

export function getTranslations(locale: Locale, packs?: LanguagePack[]): Translations {
  const list = packs ?? useWorkspaceStore.getState().languagePacks;
  if (locale === cachedLocaleKey && list === cachedPacksRef) {
    return cachedResolved;
  }
  cachedLocaleKey = locale;
  cachedPacksRef = list;
  cachedResolved = resolveTranslations(locale, list);
  return cachedResolved;
}

export function useT(): Translations {
  const locale = useWorkspaceStore((s) => s.locale);
  const languagePacks = useWorkspaceStore((s) => s.languagePacks);
  return getTranslations(locale, languagePacks);
}
