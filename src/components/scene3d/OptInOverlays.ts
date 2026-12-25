import * as THREE from 'three';
import type { AxisDef, CellData } from '../../types/tensor';
import { cellHasData, isFormulaKind } from '../../types/tensor';
import { SHEET_H, SHEET_SPACING_Z, SHEET_W } from './ActiveDrawerLayer';
import { clearGroup, createCrispLabel, valueToRGB, type ColormapName } from './helpers';

export interface VoxelOptions {
  enabled: boolean;
  gridX: number;
  gridY: number;
  zCount: number;
  getCellAt: (x: number, y: number, z: number) => CellData | undefined;
  heatmapEnabled: boolean;
  colormap: ColormapName;
  dataMin: number;
  dataMax: number;
  filterMin: number;
  filterMax: number;
  isDark: boolean;
  axes?: AxisDef[];
  anisotropy?: number;
  fontFamily?: string;
  hasActiveSearch?: boolean;
  isCellMatched?: (x: number, y: number, z: number) => boolean;
}

function formatVoxelAxisLabel(dimIdx: number, axes?: AxisDef[]): string {
  const tag = `D${dimIdx + 1}`;
  const name = axes?.[dimIdx]?.name?.trim();
  if (!name) return tag;
  return name.toUpperCase().startsWith(tag) ? name : `${tag} · ${name}`;
}

function getVoxelBounds(gx: number, gy: number, gz: number) {
  return {
    boxW: gx * 0.62,
    boxH: gy * 0.52,
    boxD: Math.max(1, gz) * 0.65,
  };
}

function getVoxelLocalPos(x: number, y: number, z: number, gx: number, gy: number, gz: number) {
  const { boxW, boxH, boxD } = getVoxelBounds(gx, gy, gz);
  const px = gx > 1 ? ((x - 1) / (gx - 1) - 0.5) * (boxW - 0.62) : 0;
  const py = gy > 1 ? (0.5 - (y - 1) / (gy - 1)) * (boxH - 0.52) : 0;
  const pz = gz > 1 ? ((z - 1) / (gz - 1) - 0.5) * (boxD - 0.62) : 0;
  return new THREE.Vector3(px, py, pz);
}

/** High-performance InstancedMesh voxel field with Sweet Spot iso-range shrinking (single draw call). */
export function rebuildVoxelGroup(voxelGroup: THREE.Group, opts: VoxelOptions) {
  clearGroup(voxelGroup);
  voxelGroup.visible = opts.enabled;
  if (!opts.enabled) return;

  const gx = Math.max(2, Math.min(16, opts.gridX));
  const gy = Math.max(2, Math.min(16, opts.gridY));
  const gz = Math.max(1, opts.zCount);
  const { boxW, boxH, boxD } = getVoxelBounds(gx, gy, gz);

  voxelGroup.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(boxW, boxH, boxD)),
      new THREE.LineBasicMaterial({
        color: opts.isDark ? 0x38bdf8 : 0x94a3b8,
        transparent: true,
        opacity: opts.isDark ? 0.45 : 0.75,
      }),
    ),
  );

  // 3D Axis Arrows & Labels anchored at the (x=1, y=1, z=1) origin corner
  const axesGroup = new THREE.Group();
  const pad = 0.24;
  const origin = new THREE.Vector3(-boxW / 2 - pad, boxH / 2 + pad, -boxD / 2 - pad);
  const upVec = new THREE.Vector3(0, 1, 0);

  const originSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 10, 10),
    new THREE.MeshBasicMaterial({ color: opts.isDark ? 0xe2e8f0 : 0x334155 }),
  );
  originSphere.position.copy(origin);
  axesGroup.add(originSphere);

  const axisDefs = [
    {
      dimIdx: 0,
      dir: new THREE.Vector3(1, 0, 0),
      len: Math.max(1.25, Math.min(boxW, boxW * 0.68)),
      hex: opts.isDark ? 0x38bdf8 : 0x2563eb,
      css: opts.isDark ? '#38bdf8' : '#2563eb',
    },
    {
      dimIdx: 1,
      dir: new THREE.Vector3(0, -1, 0),
      len: Math.max(1.25, Math.min(boxH, boxH * 0.68)),
      hex: opts.isDark ? 0xf59e0b : 0xd97706,
      css: opts.isDark ? '#fbbf24' : '#b45309',
    },
    {
      dimIdx: 2,
      dir: new THREE.Vector3(0, 0, 1),
      len: Math.max(1.25, Math.min(boxD, boxD * 0.68)),
      hex: opts.isDark ? 0x34d399 : 0x059669,
      css: opts.isDark ? '#34d399' : '#047857',
    },
  ];

  const shaftR = 0.024;
  const headR = 0.072;
  const headLen = 0.22;

  for (const ax of axisDefs) {
    const sub = new THREE.Group();
    sub.position.copy(origin);
    sub.quaternion.setFromUnitVectors(upVec, ax.dir);

    const mat = new THREE.MeshBasicMaterial({ color: ax.hex });
    const shaftLen = Math.max(0.4, ax.len - headLen);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shaftR, shaftR, shaftLen, 8), mat);
    shaft.position.y = shaftLen / 2;
    sub.add(shaft);

    const cone = new THREE.Mesh(new THREE.ConeGeometry(headR, headLen, 10), mat);
    cone.position.y = shaftLen + headLen / 2;
    sub.add(cone);

    axesGroup.add(sub);

    const label = createCrispLabel([formatVoxelAxisLabel(ax.dimIdx, opts.axes)], {
      color: ax.css,
      bg: opts.isDark ? 'rgba(9, 13, 22, 0.88)' : 'rgba(255, 255, 255, 0.92)',
      border: ax.css,
      scaleW: 1.85,
      scaleH: 0.56,
      width: 384,
      height: 116,
      anisotropy: opts.anisotropy ?? 2,
      fontFamily: opts.fontFamily,
    });
    label.position.copy(origin).addScaledVector(ax.dir, ax.len + 0.34);
    axesGroup.add(label);
  }
  voxelGroup.add(axesGroup);

  const items: Array<{ x: number; y: number; z: number; val: number | null; inRange: boolean; matched: boolean }> = [];
  for (let z = 1; z <= gz; z++) {
    for (let y = 1; y <= gy; y++) {
      for (let x = 1; x <= gx; x++) {
        const cell = opts.getCellAt(x, y, z);
        if (!cellHasData(cell) || !cell) continue;
        const rawVal = isFormulaKind(cell.kind) ? cell.cachedValue : (cell.cachedValue ?? cell.raw);
        const isNum = typeof rawVal === 'number' && Number.isFinite(rawVal);
        const inRange = !isNum || !opts.heatmapEnabled || (rawVal >= opts.filterMin && rawVal <= opts.filterMax);
        const matched = Boolean(opts.hasActiveSearch && opts.isCellMatched && opts.isCellMatched(x, y, z));
        items.push({ x, y, z, val: isNum ? rawVal : null, inRange, matched });
      }
    }
  }

  if (items.length === 0) return;

  const voxelGeo = new THREE.BoxGeometry(0.45, 0.39, 0.45);
  // Lightweight MeshLambertMaterial for smooth performance on integrated GPUs
  const voxelMat = new THREE.MeshLambertMaterial({
    transparent: true,
    opacity: 0.92,
  });
  const instanced = new THREE.InstancedMesh(voxelGeo, voxelMat, items.length);
  const dummy = new THREE.Object3D();

  items.forEach((item, idx) => {
    dummy.position.copy(getVoxelLocalPos(item.x, item.y, item.z, gx, gy, gz));
    const s = opts.hasActiveSearch
      ? item.matched
        ? 1.12
        : 0.22
      : item.inRange
        ? 1.0
        : 0.24;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    instanced.setMatrixAt(idx, dummy.matrix);

    let col: THREE.Color;
    if (opts.hasActiveSearch) {
      col = item.matched
        ? new THREE.Color(0xfbbf24)
        : new THREE.Color(opts.isDark ? 0x1e293b : 0xcbd5e1);
    } else if (!item.inRange) {
      col = new THREE.Color(opts.isDark ? 0x1e293b : 0xcbd5e1);
    } else if (opts.heatmapEnabled && item.val !== null) {
      const rgb = valueToRGB(item.val, opts.colormap, opts.dataMin, opts.dataMax);
      col = new THREE.Color(rgb.rf, rgb.gf, rgb.bf);
    } else {
      col = new THREE.Color(opts.isDark ? 0x22d3ee : 0x2563eb);
    }
    instanced.setColorAt(idx, col);
  });

  instanced.instanceMatrix.needsUpdate = true;
  if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
  voxelGroup.add(instanced);
}

export function computeTrilinearProbe(
  probe: { x: number; y: number; z: number },
  gridX: number,
  gridY: number,
  zCount: number,
  getCellAt: (x: number, y: number, z: number) => CellData | undefined,
): number | null {
  const x0 = Math.max(1, Math.floor(probe.x));
  const x1 = Math.min(gridX, x0 + 1);
  const tx = Math.max(0, Math.min(1, probe.x - x0));
  const y0 = Math.max(1, Math.floor(probe.y));
  const y1 = Math.min(gridY, y0 + 1);
  const ty = Math.max(0, Math.min(1, probe.y - y0));
  const z0 = Math.max(1, Math.floor(probe.z));
  const z1 = Math.min(zCount, z0 + 1);
  const tz = Math.max(0, Math.min(1, probe.z - z0));

  let sum = 0;
  let wSum = 0;
  for (let dz = 0; dz <= 1; dz++) {
    const iz = dz === 0 ? z0 : z1;
    const wz = dz === 0 ? 1 - tz : tz;
    for (let dy = 0; dy <= 1; dy++) {
      const iy = dy === 0 ? y0 : y1;
      const wy = dy === 0 ? 1 - ty : ty;
      for (let dx = 0; dx <= 1; dx++) {
        const ix = dx === 0 ? x0 : x1;
        const wx = dx === 0 ? 1 - tx : tx;
        const cell = getCellAt(ix, iy, iz);
        const v = cellHasData(cell) && cell
          ? isFormulaKind(cell.kind)
            ? cell.cachedValue
            : (cell.cachedValue ?? cell.raw)
          : undefined;
        if (typeof v === 'number' && Number.isFinite(v)) {
          const w = wx * wy * wz;
          sum += v * w;
          wSum += w;
        }
      }
    }
  }
  return wSum > 0 ? sum / wSum : null;
}

export function updateProbeGroup(
  probeGroup: THREE.Group,
  probeSphere: THREE.Mesh,
  probeHalo: THREE.Mesh,
  probeLines: THREE.LineSegments,
  enabled: boolean,
  voxelMode: boolean,
  probe: { x: number; y: number; z: number },
  gridX: number,
  gridY: number,
  zCount: number,
) {
  probeGroup.visible = enabled;
  if (!enabled) return;

  const gx = Math.max(2, gridX);
  const gy = Math.max(2, gridY);
  const x0 = Math.max(1, Math.floor(probe.x));
  const x1 = Math.min(gx, x0 + 1);
  const y0 = Math.max(1, Math.floor(probe.y));
  const y1 = Math.min(gy, y0 + 1);
  const z0 = Math.max(1, Math.floor(probe.z));
  const z1 = Math.min(zCount, z0 + 1);

  const mapLocal = (ix: number, iy: number, iz: number) =>
    voxelMode
      ? getVoxelLocalPos(ix, iy, iz, gx, gy, zCount)
      : new THREE.Vector3(
          ((ix - 1) / (gx - 1) - 0.5) * (SHEET_W * 0.78) + 0.18,
          (0.5 - (iy - 1) / (gy - 1)) * (SHEET_H * 0.74) - 0.12,
          zCount > 1 ? (iz - 1 - (zCount - 1) / 2) * SHEET_SPACING_Z : 0,
        );

  const pPos = mapLocal(probe.x, probe.y, probe.z);
  probeSphere.position.copy(pPos);
  probeHalo.position.copy(pPos);

  const arr = probeLines.geometry.attributes.position.array as Float32Array;
  let ptr = 0;
  for (let dz = 0; dz <= 1; dz++) {
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        const vPos = mapLocal(dx ? x1 : x0, dy ? y1 : y0, dz ? z1 : z0);
        arr[ptr++] = pPos.x;
        arr[ptr++] = pPos.y;
        arr[ptr++] = pPos.z;
        arr[ptr++] = vPos.x;
        arr[ptr++] = vPos.y;
        arr[ptr++] = vPos.z;
      }
    }
  }
  probeLines.geometry.attributes.position.needsUpdate = true;
}
