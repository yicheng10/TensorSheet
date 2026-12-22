import { useMemo, useState } from 'react';
import { Columns3, X } from 'lucide-react';
import { useT } from '../../i18n/translations';
import { colToIndex, indexToCol } from '../../types/tensor';

export interface TextToColumnsRow {
  rowY: number;
  text: string;
}

interface TextToColumnsModalProps {
  sourceCol: number;
  rows: TextToColumnsRow[];
  onApply: (destCol: number, results: Array<{ rowY: number; parts: Array<string | number | null> }>) => Promise<void>;
  onClose: () => void;
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseCellToken(token: string, trim: boolean): string | number | null {
  const s = trim ? token.trim() : token;
  if (s === '') return null;
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

export function TextToColumnsModal({ sourceCol, rows, onApply, onClose }: TextToColumnsModalProps) {
  const t = useT();
  const [mode, setMode] = useState<'delimited' | 'fixed'>('delimited');
  const [useComma, setUseComma] = useState(true);
  const [useTab, setUseTab] = useState(false);
  const [useSemicolon, setUseSemicolon] = useState(false);
  const [useSpace, setUseSpace] = useState(false);
  const [customDelim, setCustomDelim] = useState('');
  const [mergeConsec, setMergeConsec] = useState(true);
  const [trimWs, setTrimWs] = useState(true);
  const [widthsText, setWidthsText] = useState('4, 8');
  const [destColText, setDestColText] = useState(indexToCol(sourceCol));

  const splitLine = (text: string): Array<string | number | null> => {
    if (mode === 'fixed') {
      const widths = widthsText
        .split(',')
        .map((s) => parseInt(s.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0);
      if (widths.length === 0) return [parseCellToken(text, trimWs)];
      const parts: Array<string | number | null> = [];
      let pos = 0;
      for (const w of widths) {
        if (pos >= text.length) break;
        parts.push(parseCellToken(text.slice(pos, pos + w), trimWs));
        pos += w;
      }
      if (pos < text.length) {
        parts.push(parseCellToken(text.slice(pos), trimWs));
      }
      return parts;
    }

    const tokens: string[] = [];
    if (useComma) tokens.push(',');
    if (useTab) tokens.push('\\t');
    if (useSemicolon) tokens.push(';');
    if (useSpace) tokens.push(' ');
    if (customDelim) tokens.push(escapeRegExp(customDelim));
    if (tokens.length === 0) return [parseCellToken(text, trimWs)];

    const pattern =
      customDelim.length > 1
        ? new RegExp(`(?:${tokens.join('|')})${mergeConsec ? '+' : ''}`)
        : new RegExp(`[${tokens.join('')}]${mergeConsec ? '+' : ''}`);
    return text.split(pattern).map((part) => parseCellToken(part, trimWs));
  };

  const parsedRows = useMemo(
    () => rows.map((r) => ({ rowY: r.rowY, parts: splitLine(r.text) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, mode, useComma, useTab, useSemicolon, useSpace, customDelim, mergeConsec, trimWs, widthsText],
  );

  const previewRows = parsedRows.slice(0, 8);
  const maxCols = useMemo(
    () => Math.max(1, ...previewRows.map((r) => r.parts.length)),
    [previewRows],
  );

  const destCol = useMemo(() => {
    const clean = destColText.trim().replace(/[^A-Za-z]/g, '');
    if (!clean) return sourceCol;
    const idx = colToIndex(clean);
    return Number.isFinite(idx) && idx >= 1 ? idx : sourceCol;
  }, [destColText, sourceCol]);

  const handleConfirm = async () => {
    if (parsedRows.length === 0) {
      onClose();
      return;
    }
    await onApply(destCol, parsedRows);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/65 flex items-center justify-center p-4"
      onMouseDown={onClose}
    >
      <div
        className="paper-panel rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col text-xs"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-sm text-slate-800 dark:text-slate-100">
            <Columns3 className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
            <span>{t.ttcTitle}</span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-cyan-300">({indexToCol(sourceCol)}, {rows.length} rows)</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {rows.length === 0 ? (
            <div className="p-6 text-center text-slate-500 dark:text-slate-400">{t.ttcNoData}</div>
          ) : (
            <>
              {/* Mode Switch */}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMode('delimited')}
                  className={`flex-1 py-1.5 rounded-lg border font-medium transition ${
                    mode === 'delimited'
                      ? 'bg-blue-50 dark:bg-cyan-500/20 text-blue-700 dark:text-cyan-300 border-blue-300 dark:border-cyan-500/50'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t.ttcDelimited}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('fixed')}
                  className={`flex-1 py-1.5 rounded-lg border font-medium transition ${
                    mode === 'fixed'
                      ? 'bg-blue-50 dark:bg-cyan-500/20 text-blue-700 dark:text-cyan-300 border-blue-300 dark:border-cyan-500/50'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t.ttcFixedWidth}
                </button>
              </div>

              {mode === 'delimited' ? (
                <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
                  <div className="flex flex-wrap items-center gap-4 text-slate-700 dark:text-slate-200">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={useComma} onChange={(e) => setUseComma(e.target.checked)} className="accent-blue-600 dark:accent-cyan-400" />
                      <span>{t.ttcComma}</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={useTab} onChange={(e) => setUseTab(e.target.checked)} className="accent-blue-600 dark:accent-cyan-400" />
                      <span>{t.ttcTab}</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={useSemicolon} onChange={(e) => setUseSemicolon(e.target.checked)} className="accent-blue-600 dark:accent-cyan-400" />
                      <span>{t.ttcSemicolon}</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={useSpace} onChange={(e) => setUseSpace(e.target.checked)} className="accent-blue-600 dark:accent-cyan-400" />
                      <span>{t.ttcSpace}</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span>{t.ttcCustom}:</span>
                      <input
                        type="text"
                        value={customDelim}
                        onChange={(e) => setCustomDelim(e.target.value)}
                        className="w-16 px-1.5 py-0.5 rounded bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-mono text-slate-900 dark:text-slate-100"
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-4 text-[11px] text-slate-600 dark:text-slate-300">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={mergeConsec} onChange={(e) => setMergeConsec(e.target.checked)} className="accent-blue-600 dark:accent-cyan-400" />
                      <span>{t.ttcMergeConsec}</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={trimWs} onChange={(e) => setTrimWs(e.target.checked)} className="accent-blue-600 dark:accent-cyan-400" />
                      <span>{t.ttcTrim}</span>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
                  <div className="text-slate-600 dark:text-slate-300">{t.ttcWidthsLabel}</div>
                  <input
                    type="text"
                    value={widthsText}
                    onChange={(e) => setWidthsText(e.target.value)}
                    placeholder="4, 8, 12"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              {/* Destination Column */}
              <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                <span>{t.ttcDestCol}:</span>
                <input
                  type="text"
                  value={destColText}
                  onChange={(e) => setDestColText(e.target.value.toUpperCase())}
                  className="w-16 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-mono font-bold text-center text-blue-700 dark:text-cyan-300"
                />
                <span className="font-mono text-[11px] text-slate-400">
                  → {indexToCol(destCol)}..{indexToCol(destCol + maxCols - 1)}
                </span>
              </div>

              {/* Preview Table */}
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{t.ttcPreview}</div>
                <div className="max-h-48 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <table className="w-full border-collapse font-mono text-[11px]">
                    <thead>
                      <tr>
                        <th className="p-1.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-400 w-10">Row</th>
                        {Array.from({ length: maxCols }, (_, i) => (
                          <th key={i} className="p-1.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-blue-700 dark:text-cyan-300">
                            {indexToCol(destCol + i)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {previewRows.map((r) => (
                        <tr key={r.rowY}>
                          <td className="p-1 border border-slate-200 dark:border-slate-800 text-center text-slate-400">{r.rowY}</td>
                          {Array.from({ length: maxCols }, (_, i) => {
                            const val = r.parts[i];
                            return (
                              <td key={i} className="p-1 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 truncate max-w-[140px]">
                                {val === null || val === undefined ? '' : String(val)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-medium"
            >
              {t.clearAll === '全不選' ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={() => void handleConfirm()}
              className="px-4 py-1.5 rounded-lg bg-blue-600 dark:bg-cyan-600 hover:bg-blue-700 dark:hover:bg-cyan-500 disabled:opacity-40 text-white font-semibold"
            >
              {t.apply}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
