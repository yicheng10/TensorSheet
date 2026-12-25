import * as THREE from 'three';
import type { AxisDef, CellData } from '../../types/tensor';
import {
  cellHasData,
  formatCellDisplay,
  getSheetHeaderLabel,
  getSheetTabLabel,
  indexToCol,
  isFormulaKind,
} from '../../types/tensor';
import { clearGroup, diffToRGB, valueToRGB, type ColormapName } from './helpers';

export const SHEET_W = 4.4;
export const SHEET_H = 3.5;
export const SHEET_SPACING_Z = 0.78;
export const TAB_W = 0.88;
export const TAB_H = 0.34;
export const TAB_MIN_W = 0.92;
export const TAB_MAX_W = 1.85;

export function computeTabWidth(label: string): number {
  let units = 0;
  for (const ch of label) {
    units += (ch.codePointAt(0) ?? 0) > 255 ? 1.65 : 1.0;
  }
  return Math.max(TAB_MIN_W, Math.min(TAB_MAX_W, 0.42 + units * 0.115));
}

export function computeTabCanvasWidth(tabW: number): number {
  return Math.max(192, Math.min(420, Math.round((tabW / TAB_H) * 80)));
}

export interface SheetObject {
  z: number;
  group: THREE.Group;
  sheetMesh: THREE.Mesh;
  tabMesh: THREE.Mesh;
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  tabCanvas: HTMLCanvasElement;
  tabTex: THREE.CanvasTexture;
  basePos: THREE.Vector3;
  targetPos: THREE.Vector3;
  targetRotY: number;
  targetOpacity: number;
}

export interface DrawerRenderOptions {
  axes: AxisDef[];
  gridX: number;
  gridY: number;
  zCount: number;
  getCellAt: (x: number, y: number, z: number) => CellData | undefined;
  selectedSheetZ: number | null;
  hoveredSheetZ: number;
  heatmapEnabled: boolean;
  colormap: ColormapName;
  dataMin: number;
  dataMax: number;
  filterMin: number;
  filterMax: number;
  isDark: boolean;
  diffMode: boolean;
  getPinnedVal?: (x: number, y: number) => number | null;
  sheetTexW?: number;
  sheetTexH?: number;
  anisotropy?: number;
  fontFamily?: string;
  hasActiveSearch?: boolean;
  isCellMatched?: (x: number, y: number, z: number) => boolean;
  sheetMatchCount?: (z: number) => number;
}

export function renderSheetCanvas(canvas: HTMLCanvasElement, z: number, opts: DrawerRenderOptions) {
  const ctx = canvas.getContext('2d')!;
  const W = 768;
  const H = 600;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(canvas.width / W, canvas.height / H);

  const matchCount = opts.hasActiveSearch && opts.sheetMatchCount ? opts.sheetMatchCount(z) : 0;

  ctx.fillStyle = opts.isDark ? '#0f172a' : '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle =
    matchCount > 0
      ? '#f59e0b'
      : opts.isDark
        ? 'rgba(56, 189, 248, 0.58)'
        : '#1e293b';
  ctx.lineWidth = matchCount > 0 ? 8 : 4;
  ctx.strokeRect(2, 2, W - 4, H - 4);

  const cols = Math.min(8, Math.max(6, opts.gridX));
  const rows = Math.min(8, Math.max(6, opts.gridY));
  const padLeft = 80;
  const padTop = 60;
  const padRight = 18;
  const padBottom = 18;
  const gridW = W - padLeft - padRight;
  const gridH = H - padTop - padBottom;
  const cellW = gridW / cols;
  const cellH = gridH / rows;

  const isDiff = Boolean(opts.diffMode && opts.getPinnedVal && opts.selectedSheetZ === z);

  const sheetFont = opts.fontFamily || '"JetBrains Mono", "Microsoft JhengHei", sans-serif';
  ctx.fillStyle = matchCount > 0 ? '#f59e0b' : opts.isDark ? (isDiff ? '#fbbf24' : '#94a3b8') : '#334155';
  ctx.font = `700 20px ${sheetFont}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const hdrTitle = isDiff ? `DIFF | ${getSheetHeaderLabel(opts.axes, z)}` : getSheetHeaderLabel(opts.axes, z);
  ctx.fillText(matchCount > 0 ? `${hdrTitle}  ★ ${matchCount}` : hdrTitle, 18, 25);

  ctx.font = '700 15px "JetBrains Mono", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = opts.isDark ? '#38bdf8' : '#2563eb';
  for (let x = 1; x <= cols; x++) {
    const coord = opts.axes[0]?.coords?.[x - 1];
    const lbl = coord !== undefined && coord !== null && String(coord) !== '' ? String(coord) : `${indexToCol(x)}(${x})`;
    ctx.fillText(lbl, padLeft + (x - 0.5) * cellW, padTop - 16);
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = opts.isDark ? '#f59e0b' : '#475569';
  for (let y = 1; y <= rows; y++) {
    const coord = opts.axes[1]?.coords?.[y - 1];
    const lbl =
      coord !== undefined && coord !== null && String(coord) !== ''
        ? `${coord}${opts.axes[1]?.unit || ''}`
        : `${y}`;
    ctx.fillText(lbl, padLeft - 10, padTop + (y - 0.5) * cellH);
  }

  for (let y = 1; y <= rows; y++) {
    for (let x = 1; x <= cols; x++) {
      const cx = padLeft + (x - 1) * cellW;
      const cy = padTop + (y - 1) * cellH;
      const cell = opts.getCellAt(x, y, z);
      const hasData = cellHasData(cell);
      const isMatched = Boolean(opts.hasActiveSearch && opts.isCellMatched && opts.isCellMatched(x, y, z));
      const rawDisplayVal = hasData && cell
        ? isFormulaKind(cell.kind)
          ? cell.cachedValue
          : (cell.cachedValue ?? cell.raw)
        : undefined;
      const hasNum = typeof rawDisplayVal === 'number' && Number.isFinite(rawDisplayVal);

      if (isDiff && hasNum && opts.getPinnedVal) {
        const refVal = opts.getPinnedVal(x, y);
        if (refVal !== null) {
          const diff = rawDisplayVal - refVal;
          const rgb = diffToRGB(diff);
          ctx.fillStyle = `rgb(${rgb.r},${rgb.g},${rgb.b})`;
          ctx.fillRect(cx + 2, cy + 2, cellW - 4, cellH - 4);
          ctx.fillStyle = '#f8fafc';
          ctx.font = '700 20px "JetBrains Mono", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const sign = diff > 0 ? '+' : '';
          ctx.fillText(`${sign}${diff.toFixed(1)}`, cx + cellW / 2, cy + cellH / 2);
          continue;
        }
      }

      if (isMatched) {
        ctx.fillStyle = opts.isDark ? 'rgba(245, 158, 11, 0.35)' : 'rgba(251, 191, 36, 0.38)';
      } else if (opts.heatmapEnabled && hasNum) {
        const inRange = rawDisplayVal >= opts.filterMin && rawDisplayVal <= opts.filterMax;
        const rgb = valueToRGB(rawDisplayVal, opts.colormap, opts.dataMin, opts.dataMax);
        ctx.fillStyle = inRange ? `rgb(${rgb.r},${rgb.g},${rgb.b})` : `rgba(${rgb.r},${rgb.g},${rgb.b},0.14)`;
      } else {
        ctx.fillStyle = opts.isDark
          ? hasData
            ? '#1e293b'
            : '#0f172a'
          : hasData
            ? '#f8fafc'
            : '#ffffff';
      }
      ctx.fillRect(cx + 1, cy + 1, cellW - 2, cellH - 2);

      ctx.strokeStyle = isMatched ? '#f59e0b' : opts.isDark ? 'rgba(51, 65, 85, 0.55)' : '#cbd5e1';
      ctx.lineWidth = isMatched ? 3.5 : 1.5;
      ctx.strokeRect(cx + 1, cy + 1, cellW - 2, cellH - 2);

      if (isFormulaKind(cell?.kind) && cell?.dirty) {
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(cx + cellW - 14, cy + 1);
        ctx.lineTo(cx + cellW - 1, cy + 1);
        ctx.lineTo(cx + cellW - 1, cy + 14);
        ctx.closePath();
        ctx.fill();
      }

      if (hasData && cell) {
        const textStr = formatCellDisplay(cell).slice(0, 7);
        if (cell.cachedType === 'error') {
          ctx.fillStyle = '#f87171';
        } else if (isMatched) {
          ctx.fillStyle = opts.isDark ? '#fef08a' : '#92400e';
        } else if (opts.heatmapEnabled && hasNum) {
          const inRange = rawDisplayVal >= opts.filterMin && rawDisplayVal <= opts.filterMax;
          ctx.fillStyle = inRange ? '#ffffff' : opts.isDark ? 'rgba(148,163,184,0.35)' : '#94a3b8';
          if (inRange) {
            ctx.shadowColor = 'rgba(0,0,0,0.78)';
            ctx.shadowBlur = 4;
          }
        } else if (cell.kind === 'py_formula') {
          ctx.fillStyle = opts.isDark ? '#38bdf8' : '#1d4ed8';
        } else {
          ctx.fillStyle = opts.isDark ? '#f1f5f9' : '#0f172a';
        }
        ctx.font =
          cell.cachedType === 'array' || cell.cachedType === 'dataframe'
            ? '600 15px "JetBrains Mono", sans-serif'
            : '700 20px "JetBrains Mono", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(textStr, cx + cellW / 2, cy + cellH / 2);
        ctx.shadowBlur = 0;
      }
    }
  }
  ctx.restore();
}

export function renderTabCanvas(
  canvas: HTMLCanvasElement,
  label: string,
  isActive: boolean,
  hasDirty: boolean,
  isDark = false,
  fontFamily?: string,
) {
  const ctx = canvas.getContext('2d')!;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = isDark ? (isActive ? '#0891b2' : '#1e293b') : isActive ? '#2563eb' : '#ffffff';
  ctx.beginPath();
  ctx.roundRect(3, 3, W - 6, H - 3, [14, 14, 0, 0]);
  ctx.fill();
  ctx.strokeStyle = isDark ? (isActive ? '#22d3ee' : '#475569') : isActive ? '#1d4ed8' : '#1e293b';
  ctx.lineWidth = 5;
  ctx.stroke();

  if (hasDirty) {
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(W - 22, 22, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  const fontSize = label.length <= 10 ? 26 : 22;
  const fFam = fontFamily || '"Microsoft JhengHei", "JetBrains Mono", sans-serif';
  ctx.fillStyle = isActive ? '#ffffff' : isDark ? '#cbd5e1' : '#1e293b';
  ctx.font = `700 ${fontSize}px ${fFam}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxTextW = W - (hasDirty ? 44 : 26);
  ctx.fillText(label, hasDirty ? (W - 14) / 2 : W / 2, H / 2 + 2, maxTextW);
}

export function buildActiveDrawerLayer(
  folderGroup: THREE.Group,
  opts: DrawerRenderOptions,
  sheetHasDirty: (z: number) => boolean,
): SheetObject[] {
  clearGroup(folderGroup);
  const sheetObjects: SheetObject[] = [];

  const frameW = SHEET_W + 0.45;
  const frameD = Math.max(1, opts.zCount - 1) * SHEET_SPACING_Z + 1.1;

  const baseMesh = new THREE.Mesh(
    new THREE.BoxGeometry(frameW, 0.08, frameD),
    new THREE.MeshStandardMaterial({
      color: opts.isDark ? 0x1e293b : 0xe2e8f0,
      roughness: opts.isDark ? 0.6 : 0.7,
      metalness: opts.isDark ? 0.3 : 0.0,
    }),
  );
  baseMesh.position.y = -SHEET_H / 2 - 0.1;
  folderGroup.add(baseMesh);

  const trayWire = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(frameW, 0.75, frameD)),
    new THREE.LineBasicMaterial({
      color: opts.isDark ? 0x38bdf8 : 0x64748b,
      transparent: true,
      opacity: opts.isDark ? 0.38 : 0.55,
    }),
  );
  trayWire.position.y = -SHEET_H / 2 + 0.28;
  folderGroup.add(trayWire);

  const texW = opts.sheetTexW ?? 640;
  const texH = opts.sheetTexH ?? 500;
  const aniso = opts.anisotropy ?? 2;
  const sharedSheetGeo = new THREE.PlaneGeometry(SHEET_W, SHEET_H);
  const sharedTabGeo = new THREE.PlaneGeometry(1, TAB_H);

  // Staggered / wrapping cursor: lay tabs left-to-right across SHEET_W, wrap back to left edge when full
  const TAB_PAD_X = 0.12;
  const TAB_GAP_X = 0.1;
  const minLeft = -SHEET_W / 2 + TAB_PAD_X;
  const maxRight = SHEET_W / 2 - TAB_PAD_X;
  let cursorLeft = minLeft;

  for (let z = 1; z <= opts.zCount; z++) {
    const sGroup = new THREE.Group();
    const baseZ = (z - 1 - (opts.zCount - 1) / 2) * SHEET_SPACING_Z;
    sGroup.position.set(0, 0, baseZ);

    const canvas = document.createElement('canvas');
    canvas.width = texW;
    canvas.height = texH;
    renderSheetCanvas(canvas, z, opts);
    const texture = new THREE.CanvasTexture(canvas);
    texture.anisotropy = aniso;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;

    const sheetMesh = new THREE.Mesh(
      sharedSheetGeo,
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.98, side: THREE.DoubleSide }),
    );
    sheetMesh.userData = { type: 'sheet', z };
    sGroup.add(sheetMesh);

    const tabLabel = getSheetTabLabel(opts.axes, z);
    const tabW = computeTabWidth(tabLabel);
    if (cursorLeft > minLeft && cursorLeft + tabW > maxRight) {
      cursorLeft = minLeft;
    }
    const tabX = cursorLeft + tabW / 2;
    cursorLeft += tabW + TAB_GAP_X;

    const tabCanvas = document.createElement('canvas');
    tabCanvas.width = computeTabCanvasWidth(tabW);
    tabCanvas.height = 80;
    renderTabCanvas(
      tabCanvas,
      tabLabel,
      opts.selectedSheetZ === z || opts.hoveredSheetZ === z,
      sheetHasDirty(z),
      opts.isDark,
      opts.fontFamily,
    );
    const tabTex = new THREE.CanvasTexture(tabCanvas);
    tabTex.anisotropy = aniso;
    tabTex.generateMipmaps = false;
    tabTex.minFilter = THREE.LinearFilter;

    const tabMesh = new THREE.Mesh(
      sharedTabGeo,
      new THREE.MeshBasicMaterial({ map: tabTex, transparent: true, opacity: 1.0, side: THREE.DoubleSide }),
    );
    tabMesh.scale.set(tabW, 1, 1);
    tabMesh.position.set(tabX, SHEET_H / 2 + TAB_H / 2 - 0.01, 0.002);
    tabMesh.userData = { type: 'sheet', z };
    sGroup.add(tabMesh);

    folderGroup.add(sGroup);
    sheetObjects.push({
      z,
      group: sGroup,
      sheetMesh,
      tabMesh,
      canvas,
      texture,
      tabCanvas,
      tabTex,
      basePos: new THREE.Vector3(0, 0, baseZ),
      targetPos: new THREE.Vector3(0, 0, baseZ),
      targetRotY: 0,
      targetOpacity: 0.98,
    });
  }

  return sheetObjects;
}
