import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Eraser,
  Italic,
  Grid,
  Square,
  Minus,
} from 'lucide-react';
import { useT } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { buildFontOptions } from '../../types/fonts';
import type { CellStylePatch } from '../../types/tensor';

interface StyleToolbarProps {
  sheetZ: number;
}

const FONT_SIZES = [10, 11, 12, 13, 14, 16, 18, 20];

const TEXT_SWATCHES = ['#0f172a', '#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed'];
const FILL_SWATCHES = ['#ffffff', '#f1f5f9', '#dbeafe', '#fef3c7', '#dcfce7', '#fee2e2'];

export function StyleToolbar({ sheetZ }: StyleToolbarProps) {
  const t = useT();
  const anchor = useWorkspaceStore((s) => s.anchor);
  const focus = useWorkspaceStore((s) => s.focus);
  const gridFont = useWorkspaceStore((s) => s.gridFont);
  const customFonts = useWorkspaceStore((s) => s.customFonts);
  const buildFullPos = useWorkbookStore((s) => s.buildFullPos);
  const getCellStyle = useWorkbookStore((s) => s.getCellStyle);
  const styleCells = useWorkbookStore((s) => s.styleCells);
  const styleCellsBatch = useWorkbookStore((s) => s.styleCellsBatch);

  const fontOptions = buildFontOptions(customFonts);
  const activeStyle = anchor ? getCellStyle(buildFullPos(anchor.x, anchor.y, sheetZ)) : undefined;
  const activeFontVal = activeStyle?.fontFamily || gridFont;
  const hasActiveFontOption = fontOptions.some((f) => f.value === activeFontVal);

  const getSelectedPositions = (): number[][] => {
    if (!anchor) return [];
    const f = focus ?? anchor;
    const x1 = Math.min(anchor.x, f.x);
    const x2 = Math.max(anchor.x, f.x);
    const y1 = Math.min(anchor.y, f.y);
    const y2 = Math.max(anchor.y, f.y);
    const positions: number[][] = [];
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) {
        positions.push(buildFullPos(x, y, sheetZ));
      }
    }
    return positions;
  };

  const applyPatch = (patch: CellStylePatch) => {
    const positions = getSelectedPositions();
    if (positions.length === 0) return;
    void styleCells(positions, patch, false);
  };

  const applyBorderPreset = (preset: 'all' | 'outer' | 'bottom' | 'none') => {
    if (!anchor) return;
    const f = focus ?? anchor;
    const x1 = Math.min(anchor.x, f.x);
    const x2 = Math.max(anchor.x, f.x);
    const y1 = Math.min(anchor.y, f.y);
    const y2 = Math.max(anchor.y, f.y);

    if (preset === 'all') {
      applyPatch({ border: { top: true, right: true, bottom: true, left: true, color: '#334155', width: 1 } });
      return;
    }
    if (preset === 'none') {
      applyPatch({ border: null });
      return;
    }
    if (preset === 'bottom') {
      applyPatch({ border: { bottom: true, color: '#334155', width: 2 } });
      return;
    }
    // Outer box border around the selected rectangle as ONE atomic undo transaction
    const batchOps: Array<{ positions: number[][]; patch: CellStylePatch }> = [];
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) {
        const top = y === y1;
        const bottom = y === y2;
        const left = x === x1;
        const right = x === x2;
        if (top || bottom || left || right) {
          batchOps.push({
            positions: [buildFullPos(x, y, sheetZ)],
            patch: { border: { top, right, bottom, left, color: '#1e293b', width: 2 } },
          });
        }
      }
    }
    void styleCellsBatch(batchOps);
  };

  return (
    <div className="px-3 py-1 border-b border-slate-200 dark:border-slate-700/70 bg-slate-50/90 dark:bg-slate-900/65 flex flex-wrap items-center gap-1.5 text-[11px]">
      {/* Font Family (Minimal curated list + pinned custom fonts) */}
      <select
        value={activeFontVal}
        onChange={(e) => applyPatch({ fontFamily: e.target.value })}
        className="h-6 max-w-[140px] px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] focus:outline-none focus:border-blue-400 dark:focus:border-cyan-400"
      >
        {!hasActiveFontOption && (
          <option value={activeFontVal}>{activeFontVal.split(',')[0].replace(/["']/g, '')}</option>
        )}
        {fontOptions.map((ff) => (
          <option key={ff.id} value={ff.value}>
            {ff.label}
          </option>
        ))}
      </select>

      {/* Font Size */}
      <select
        value={activeStyle?.fontSize || 12}
        onChange={(e) => applyPatch({ fontSize: Number(e.target.value) })}
        className="h-6 w-12 px-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-slate-700 dark:text-slate-200 text-[11px] focus:outline-none focus:border-blue-400 dark:focus:border-cyan-400"
      >
        {FONT_SIZES.map((sz) => (
          <option key={sz} value={sz}>
            {sz}
          </option>
        ))}
      </select>

      <div className="w-px h-4 bg-slate-300 dark:bg-slate-700 mx-0.5" />

      {/* Bold / Italic */}
      <button
        type="button"
        onClick={() => applyPatch({ bold: !activeStyle?.bold })}
        className={`w-6 h-6 rounded border flex items-center justify-center transition ${
          activeStyle?.bold
            ? 'bg-blue-600 dark:bg-cyan-600 text-white border-blue-600 dark:border-cyan-400'
            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-400'
        }`}
        title={t.bold}
      >
        <Bold className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => applyPatch({ italic: !activeStyle?.italic })}
        className={`w-6 h-6 rounded border flex items-center justify-center transition ${
          activeStyle?.italic
            ? 'bg-blue-600 dark:bg-cyan-600 text-white border-blue-600 dark:border-cyan-400'
            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-400'
        }`}
        title={t.italic}
      >
        <Italic className="w-3.5 h-3.5" />
      </button>

      <div className="w-px h-4 bg-slate-300 dark:bg-slate-700 mx-0.5" />

      {/* Alignment */}
      {(
        [
          { key: 'left', Icon: AlignLeft },
          { key: 'center', Icon: AlignCenter },
          { key: 'right', Icon: AlignRight },
        ] as const
      ).map(({ key, Icon }) => (
        <button
          key={key}
          type="button"
          onClick={() => applyPatch({ align: key })}
          className={`w-6 h-6 rounded border flex items-center justify-center transition ${
            activeStyle?.align === key
              ? 'bg-blue-50 dark:bg-cyan-500/20 text-blue-700 dark:text-cyan-300 border-blue-300 dark:border-cyan-500/40'
              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-400'
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
        </button>
      ))}

      <div className="w-px h-4 bg-slate-300 dark:bg-slate-700 mx-0.5" />

      {/* Text Color */}
      <div className="flex items-center gap-0.5" title={t.textColor}>
        <span className="font-serif font-bold text-slate-600 dark:text-slate-300 px-0.5">A</span>
        {TEXT_SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => applyPatch({ color: c })}
            className="w-3.5 h-3.5 rounded-sm border border-slate-300 hover:scale-110 transition"
            style={{ backgroundColor: c }}
          />
        ))}
        <input
          type="color"
          value={activeStyle?.color || '#0f172a'}
          onChange={(e) => applyPatch({ color: e.target.value })}
          className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
        />
      </div>

      <div className="w-px h-4 bg-slate-300 dark:bg-slate-700 mx-0.5" />

      {/* Fill Color */}
      <div className="flex items-center gap-0.5" title={t.fillColor}>
        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 px-0.5">Bg</span>
        {FILL_SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => applyPatch({ fill: c === '#ffffff' ? null : c })}
            className="w-3.5 h-3.5 rounded-sm border border-slate-300 hover:scale-110 transition"
            style={{ backgroundColor: c }}
          />
        ))}
        <input
          type="color"
          value={activeStyle?.fill || '#ffffff'}
          onChange={(e) => applyPatch({ fill: e.target.value })}
          className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
        />
      </div>

      <div className="w-px h-4 bg-slate-300 dark:bg-slate-700 mx-0.5" />

      {/* Borders */}
      <button
        type="button"
        onClick={() => applyBorderPreset('all')}
        className="w-6 h-6 rounded border bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-400 flex items-center justify-center"
        title={t.borderAll}
      >
        <Grid className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => applyBorderPreset('outer')}
        className="w-6 h-6 rounded border bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-400 flex items-center justify-center"
        title={t.borderOuter}
      >
        <Square className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => applyBorderPreset('bottom')}
        className="w-6 h-6 rounded border bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-400 flex items-center justify-center"
        title={t.borderBottom}
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => void styleCells(getSelectedPositions(), undefined, true)}
        className="w-6 h-6 rounded border bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:text-red-600 dark:hover:text-red-400 hover:border-red-300 flex items-center justify-center"
        title={t.clearFormat}
      >
        <Eraser className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
