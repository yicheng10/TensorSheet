import { useRef, useState } from 'react';
import { Download, Gauge, Moon, Palette, Plus, Settings, SlidersHorizontal, Sun, Upload, X } from 'lucide-react';
import { exportLanguagePackTemplate, useT, type LanguagePack } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import {
  useWorkspaceStore,
  type GraphicsQuality,
  type SettingsTab,
  type ThemeMode,
} from '../../store/useWorkspaceStore';
import { buildFontOptions } from '../../types/fonts';
import { getColormapGradientCSS, type ColormapName } from '../scene3d/helpers';

export function SettingsModal() {
  const t = useT();
  const langFileRef = useRef<HTMLInputElement>(null);
  const [customFontDraft, setCustomFontDraft] = useState('');

  const workspaceMode = useWorkspaceStore((s) => s.workspaceMode);
  const settingsOpen = useWorkspaceStore((s) => s.settingsOpen);
  const settingsTab = useWorkspaceStore((s) => s.settingsTab);
  const setSettingsTab = useWorkspaceStore((s) => s.setSettingsTab);
  const closeSettings = useWorkspaceStore((s) => s.closeSettings);

  const theme = useWorkspaceStore((s) => s.theme);
  const setTheme = useWorkspaceStore((s) => s.setTheme);
  const locale = useWorkspaceStore((s) => s.locale);
  const setLocale = useWorkspaceStore((s) => s.setLocale);
  const languagePacks = useWorkspaceStore((s) => s.languagePacks);
  const installLanguagePack = useWorkspaceStore((s) => s.installLanguagePack);
  const removeLanguagePack = useWorkspaceStore((s) => s.removeLanguagePack);
  const uiFont = useWorkspaceStore((s) => s.uiFont);
  const setUiFont = useWorkspaceStore((s) => s.setUiFont);
  const gridFont = useWorkspaceStore((s) => s.gridFont);
  const setGridFont = useWorkspaceStore((s) => s.setGridFont);
  const customFonts = useWorkspaceStore((s) => s.customFonts);
  const addCustomFont = useWorkspaceStore((s) => s.addCustomFont);
  const removeCustomFont = useWorkspaceStore((s) => s.removeCustomFont);
  const showToast = useWorkspaceStore((s) => s.showToast);
  const graphicsQuality = useWorkspaceStore((s) => s.graphicsQuality);
  const setGraphicsQuality = useWorkspaceStore((s) => s.setGraphicsQuality);
  const showColorbar = useWorkspaceStore((s) => s.showColorbar);
  const setShowColorbar = useWorkspaceStore((s) => s.setShowColorbar);

  const heatmapEnabled = useWorkbookStore((s) => s.heatmapEnabled);
  const setHeatmapEnabled = useWorkbookStore((s) => s.setHeatmapEnabled);
  const macroStat = useWorkbookStore((s) => s.macroStat);
  const setMacroStat = useWorkbookStore((s) => s.setMacroStat);
  const colormap = useWorkbookStore((s) => s.colormap);
  const setColormap = useWorkbookStore((s) => s.setColormap);
  const dataRange = useWorkbookStore((s) => s.dataRange);
  const filterMin = useWorkbookStore((s) => s.filterMin);
  const filterMax = useWorkbookStore((s) => s.filterMax);
  const setFilterRange = useWorkbookStore((s) => s.setFilterRange);
  const resetFilterRange = useWorkbookStore((s) => s.resetFilterRange);

  if (!settingsOpen) return null;

  const isStandard = workspaceMode === 'standard';
  const effectiveTab: SettingsTab = isStandard ? 'general' : settingsTab;

  const span = Math.max(1e-6, dataRange.max - dataRange.min);
  const highThresh = Math.round((dataRange.min + span * 0.75) * 2) / 2;
  const peakThresh = Math.round((dataRange.min + span * 0.9) * 2) / 2;

  const fontOptions = buildFontOptions(customFonts);

  const handleImportLangPack = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<LanguagePack>;
      if (
        !parsed ||
        typeof parsed.id !== 'string' ||
        !parsed.id.trim() ||
        typeof parsed.name !== 'string' ||
        !parsed.name.trim() ||
        !parsed.strings ||
        typeof parsed.strings !== 'object'
      ) {
        showToast(t.langPackInvalid);
        return;
      }
      const pack: LanguagePack = {
        id: parsed.id.trim(),
        name: parsed.name.trim(),
        author: typeof parsed.author === 'string' ? parsed.author : undefined,
        base: parsed.base === 'zh-TW' ? 'zh-TW' : 'en',
        strings: parsed.strings as Record<string, string>,
      };
      installLanguagePack(pack);
      showToast(t.langPackInstalled(pack.name));
    } catch {
      showToast(t.langPackInvalid);
    } finally {
      if (langFileRef.current) langFileRef.current.value = '';
    }
  };

  const handleExportTemplate = () => {
    const base: 'en' | 'zh-TW' = locale === 'zh-TW' ? 'zh-TW' : 'en';
    const json = exportLanguagePackTemplate(base);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tensorsheet-lang-template.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handlePinCustomFont = () => {
    const clean = customFontDraft.trim();
    if (!clean) return;
    addCustomFont(clean);
    setCustomFontDraft('');
  };

  const allTabs: Array<{ id: SettingsTab; label: string; icon: typeof Settings }> = [
    { id: 'general', label: t.settingsGeneral, icon: SlidersHorizontal },
    { id: 'graphics', label: t.settingsGraphics, icon: Gauge },
    { id: 'visual', label: t.settingsVisual, icon: Palette },
  ];
  const tabs = isStandard ? [allTabs[0]] : allTabs;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      onClick={closeSettings}
    >
      <div
        className="paper-panel rounded-2xl max-w-2xl w-full overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
            <h2 className="font-semibold text-sm text-slate-900 dark:text-slate-100">{t.settings}</h2>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-cyan-500/15 text-slate-600 dark:text-cyan-300 border border-slate-300/70 dark:border-cyan-500/30">
              {isStandard ? t.modeStandard : t.modePro}
            </span>
          </div>
          <button
            type="button"
            onClick={closeSettings}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Sidebar tabs + Content */}
        <div className="flex flex-1 min-h-[340px] overflow-hidden flex-col sm:flex-row">
          {!isStandard && (
            <nav className="sm:w-48 shrink-0 border-b sm:border-b-0 sm:border-r border-slate-200 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-900/50 p-2 flex sm:flex-col gap-1 overflow-x-auto">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = effectiveTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSettingsTab(tab.id)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition text-left ${
                      active
                        ? 'bg-blue-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:border dark:border-cyan-500/40'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          )}

          <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs bg-white dark:bg-[#0c1220]">
            {effectiveTab === 'general' && (
              <>
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-slate-800 dark:text-slate-200">{t.themeTitle}</h3>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(
                      [
                        { id: 'paper' as ThemeMode, label: t.themePaper, icon: Sun, desc: '#f4f6f9' },
                        { id: 'cad' as ThemeMode, label: t.themeCad, icon: Moon, desc: '#090d16' },
                      ] as const
                    ).map((item) => {
                      const Icon = item.icon;
                      const active = theme === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setTheme(item.id)}
                          className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition ${
                            active
                              ? 'bg-blue-50 dark:bg-cyan-500/15 border-blue-400 dark:border-cyan-400 text-blue-800 dark:text-cyan-200'
                              : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-500'
                          }`}
                        >
                          <div
                            className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-600 flex items-center justify-center shrink-0"
                            style={{ backgroundColor: item.desc }}
                          >
                            <Icon className={`w-4 h-4 ${item.id === 'cad' ? 'text-cyan-300' : 'text-amber-500'}`} />
                          </div>
                          <div>
                            <div className="font-semibold">{item.label}</div>
                            <div className="text-[10px] font-mono text-slate-400">TensorSheet</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.themePerModeHint}</p>
                </section>

                <section className="space-y-2.5 pt-4 border-t border-slate-200 dark:border-slate-700/60">
                  <h3 className="font-semibold text-slate-800 dark:text-slate-200">{t.languageTitle}</h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(
                      [
                        { id: 'en' as const, label: 'English', sub: 'Built-in' },
                        { id: 'zh-TW' as const, label: '繁體中文', sub: 'Built-in' },
                      ] as const
                    ).map((item) => {
                      const active = locale === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setLocale(item.id)}
                          className={`p-3 rounded-xl border text-left transition ${
                            active
                              ? 'bg-blue-50 dark:bg-cyan-500/15 border-blue-400 dark:border-cyan-400 text-blue-800 dark:text-cyan-200'
                              : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-500'
                          }`}
                        >
                          <div className="font-semibold">{item.label}</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{item.sub}</div>
                        </button>
                      );
                    })}
                    {languagePacks.map((pack) => {
                      const active = locale === pack.id;
                      return (
                        <div
                          key={pack.id}
                          className={`p-3 rounded-xl border text-left transition flex items-start justify-between gap-2 cursor-pointer ${
                            active
                              ? 'bg-blue-50 dark:bg-cyan-500/15 border-blue-400 dark:border-cyan-400 text-blue-800 dark:text-cyan-200'
                              : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-500'
                          }`}
                          onClick={() => setLocale(pack.id)}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{pack.name}</div>
                            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              {pack.id}
                              {pack.author ? ` · ${pack.author}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeLanguagePack(pack.id);
                              showToast(t.langPackRemoved(pack.name));
                            }}
                            className="p-0.5 rounded text-slate-400 hover:text-red-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                            aria-label={`Remove ${pack.name}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      ref={langFileRef}
                      type="file"
                      accept=".json"
                      className="hidden"
                      onChange={(e) => void handleImportLangPack(e.target.files?.[0])}
                    />
                    <button
                      type="button"
                      onClick={() => langFileRef.current?.click()}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-blue-400 dark:hover:border-cyan-400 text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition"
                    >
                      <Upload className="w-3 h-3" />
                      <span>{t.langPackImport}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportTemplate}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-blue-400 dark:hover:border-cyan-400 text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition"
                    >
                      <Download className="w-3 h-3" />
                      <span>{t.langPackExportTpl}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t.langPackHint}
                  </p>
                </section>

                <section className="space-y-2.5 pt-4 border-t border-slate-200 dark:border-slate-700/60">
                  <h3 className="font-semibold text-slate-800 dark:text-slate-200">{t.fontsTitle}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-600 dark:text-slate-400">{t.uiFontLabel}</span>
                      <select
                        value={uiFont}
                        onChange={(e) => setUiFont(e.target.value)}
                        className="w-full h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs focus:outline-none focus:border-blue-400 dark:focus:border-cyan-400"
                      >
                        {fontOptions.map((ff) => (
                          <option key={ff.id} value={ff.value}>
                            {ff.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-600 dark:text-slate-400">{t.gridFontLabel}</span>
                      <select
                        value={gridFont}
                        onChange={(e) => setGridFont(e.target.value)}
                        className="w-full h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs focus:outline-none focus:border-blue-400 dark:focus:border-cyan-400"
                      >
                        {fontOptions.map((ff) => (
                          <option key={ff.id} value={ff.value}>
                            {ff.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={customFontDraft}
                      onChange={(e) => setCustomFontDraft(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handlePinCustomFont()}
                      placeholder={t.customFontPlaceholder}
                      className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs focus:outline-none focus:border-blue-400 dark:focus:border-cyan-400"
                    />
                    <button
                      type="button"
                      onClick={handlePinCustomFont}
                      className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-blue-400 dark:hover:border-cyan-400 text-slate-700 dark:text-slate-200 flex items-center gap-1 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t.addFont}</span>
                    </button>
                  </div>
                  {customFonts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {customFonts.map((fn) => (
                        <span
                          key={fn}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200"
                        >
                          <span>{fn}</span>
                          <button
                            type="button"
                            onClick={() => removeCustomFont(fn)}
                            className="text-slate-400 hover:text-red-500"
                            aria-label={`Remove font ${fn}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div
                    className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/70 text-xs text-slate-700 dark:text-slate-200"
                    style={{ fontFamily: gridFont }}
                  >
                    {t.fontPreviewSample}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t.fontMinimalHint}
                  </p>
                </section>
              </>
            )}

            {effectiveTab === 'graphics' && (
              <section className="space-y-3">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200">{t.gfxTitle}</h3>
                <div className="space-y-2">
                  {(
                    [
                      {
                        key: 'low' as GraphicsQuality,
                        title: t.gfxLow,
                        spec: 'MSAA Off · DPR 1.0x (0.75x drag) · 512×400',
                      },
                      {
                        key: 'medium' as GraphicsQuality,
                        title: t.gfxMed,
                        spec: 'MSAA On · DPR 1.5x (1.0x drag) · 640×500',
                      },
                      {
                        key: 'high' as GraphicsQuality,
                        title: t.gfxHigh,
                        spec: 'MSAA On · DPR 2.0x (1.25x drag) · 768×600',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = graphicsQuality === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setGraphicsQuality(opt.key)}
                        className={`w-full p-3 rounded-xl border text-left transition flex items-center justify-between gap-3 ${
                          active
                            ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-400 dark:border-emerald-400 text-emerald-800 dark:text-emerald-200'
                            : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-500'
                        }`}
                      >
                        <div>
                          <div className="font-semibold">{opt.title}</div>
                          <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {opt.spec}
                          </div>
                        </div>
                        <span
                          className={`w-3 h-3 rounded-full border-2 shrink-0 ${
                            active
                              ? 'bg-emerald-500 border-emerald-600 dark:bg-emerald-400 dark:border-emerald-300'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                  {t.gfxHint}
                </p>
              </section>
            )}

            {effectiveTab === 'visual' && (
              <>
                <section className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-700/60">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-slate-800 dark:text-slate-200">{t.heatmap}</h3>
                    <input
                      type="checkbox"
                      checked={heatmapEnabled}
                      onChange={(e) => setHeatmapEnabled(e.target.checked)}
                      className="w-4 h-4 rounded accent-blue-600 dark:accent-cyan-400 cursor-pointer"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.macroColorHint}</p>

                  <div className={`flex items-center justify-between pt-1 ${heatmapEnabled ? '' : 'opacity-45 pointer-events-none'}`}>
                    <span className="text-[11px] text-slate-600 dark:text-slate-300">
                      4D–6D {t.macroStatMean} / {t.macroStatMax}
                    </span>
                    <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900 text-[11px]">
                      {(['mean', 'max'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setMacroStat(st)}
                          className={`px-2.5 py-1 rounded-md font-medium transition ${
                            macroStat === st
                              ? 'bg-blue-600 text-white dark:bg-cyan-500/25 dark:text-cyan-300'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {st === 'mean' ? t.macroStatMean : t.macroStatMax}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                <section className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-700/60">
                  <h3 className="font-semibold text-slate-800 dark:text-slate-200">{t.colormapTitle}</h3>
                  <div className="grid grid-cols-3 gap-2">
                    {(['turbo', 'viridis', 'plasma'] as ColormapName[]).map((cm) => (
                      <button
                        key={cm}
                        type="button"
                        onClick={() => setColormap(cm)}
                        className={`p-2 rounded-xl border text-left transition ${
                          colormap === cm
                            ? 'bg-blue-50 dark:bg-cyan-500/15 border-blue-400 dark:border-cyan-400 text-blue-700 dark:text-cyan-300'
                            : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <div className="font-mono font-semibold capitalize text-[11px] mb-1.5">{cm}</div>
                        <div
                          className="h-2 w-full rounded-full border border-slate-300/60 dark:border-slate-700"
                          style={{ background: getColormapGradientCSS(cm) }}
                        />
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center justify-between pt-1 cursor-pointer text-[11px] text-slate-600 dark:text-slate-300">
                    <span>{t.showColorbar}</span>
                    <input
                      type="checkbox"
                      checked={showColorbar}
                      onChange={(e) => setShowColorbar(e.target.checked)}
                      className="w-4 h-4 rounded accent-blue-600 dark:accent-cyan-400 cursor-pointer"
                    />
                  </label>
                </section>

                <section className={`space-y-2.5 ${heatmapEnabled ? '' : 'opacity-45 pointer-events-none'}`}>
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-slate-800 dark:text-slate-200">{t.sweetSpotFilter}</h3>
                    <button
                      type="button"
                      onClick={resetFilterRange}
                      className="text-[11px] text-blue-600 dark:text-cyan-400 hover:underline"
                    >
                      {t.reset}
                    </button>
                  </div>
                  <div className="space-y-2">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        <span>{t.filterMin}</span>
                        <span className="font-mono text-blue-700 dark:text-cyan-300 font-semibold">
                          {filterMin.toFixed(1)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={dataRange.min}
                        max={dataRange.max}
                        step={0.5}
                        value={Math.max(dataRange.min, Math.min(dataRange.max, filterMin))}
                        onChange={(e) => setFilterRange(Number(e.target.value), filterMax)}
                        className="ts-slider w-full"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        <span>{t.filterMax}</span>
                        <span className="font-mono text-blue-700 dark:text-cyan-300 font-semibold">
                          {filterMax.toFixed(1)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={dataRange.min}
                        max={dataRange.max}
                        step={0.5}
                        value={Math.max(dataRange.min, Math.min(dataRange.max, filterMax))}
                        onChange={(e) => setFilterRange(filterMin, Number(e.target.value))}
                        className="ts-slider w-full"
                      />
                    </div>
                    <div className="flex gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setFilterRange(highThresh, dataRange.max)}
                        className="flex-1 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/40 text-[11px] text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-cyan-200 transition"
                      >
                        {t.presetHigh}
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterRange(peakThresh, dataRange.max)}
                        className="flex-1 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 hover:bg-amber-50 dark:hover:bg-amber-500/20 border border-slate-200 dark:border-slate-700 hover:border-amber-300 dark:hover:border-amber-500/40 text-[11px] text-slate-700 dark:text-slate-300 hover:text-amber-700 dark:hover:text-amber-200 transition"
                      >
                        {t.presetPeak}
                      </button>
                    </div>
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
