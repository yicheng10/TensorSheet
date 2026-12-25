import * as THREE from 'three';
import type { AxisDef } from '../../types/tensor';
import type { SubspaceStats } from '../../store/useWorkbookStore';
import { clearGroup, createCrispLabel, valueToRGB, type ColormapName } from './helpers';

export interface MacroInteractable {
  mesh: THREE.Mesh;
  wire: THREE.LineSegments;
  hasData: boolean;
  heatmapColored: boolean;
  isDark: boolean;
  baseColorHex: number;
  d0: number;
  d1: number;
  d2: number;
  v0: number;
  v1: number;
  v2: number;
  count: number;
  mean: number | null;
  max: number | null;
  labelText: string;
}

export interface MacroBuildContext {
  layer: number;
  axes: AxisDef[];
  getDimExtent: (dimIdx: number) => number;
  fixedOuter: Record<number, number>;
  countCellsInSubspace: (fixedMap: Record<number, number>) => number;
  getSubspaceStats: (fixedMap: Record<number, number>) => SubspaceStats;
  emptyLabel: string;
  countLabel: (n: number) => string;
  isDark: boolean;
  heatmapEnabled: boolean;
  colormap: ColormapName;
  macroStat: 'mean' | 'max';
  dataMin: number;
  dataMax: number;
  spriteW: number;
  spriteH: number;
  anisotropy: number;
  silhouetteCount: number;
  hasActiveSearch?: boolean;
  countSearchMatchesInSubspace?: (fixedMap: Record<number, number>) => number;
}

function formatAxisCoord(axes: AxisDef[], dimIdx: number, oneBasedVal: number): string {
  const ax = axes[dimIdx];
  const coord = ax?.coords?.[oneBasedVal - 1];
  if (coord !== undefined && coord !== null && String(coord).trim() !== '') {
    return `${coord}${ax?.unit || ''}`;
  }
  return `${ax?.name || `D${dimIdx + 1}`}: ${oneBasedVal}`;
}

export function buildMacroDrawerLayer(macroGroup: THREE.Group, ctx: MacroBuildContext): MacroInteractable[] {
  clearGroup(macroGroup);
  const interactables: MacroInteractable[] = [];
  if (ctx.layer < 2) {
    macroGroup.visible = false;
    return interactables;
  }
  macroGroup.visible = true;

  const d0 = (ctx.layer - 1) * 3;
  const d1 = d0 + 1;
  const d2 = d0 + 2;
  const ext0 = ctx.getDimExtent(d0);
  const ext1 = ctx.getDimExtent(d1);
  const ext2 = ctx.getDimExtent(d2);
  const axisName = (idx: number) => ctx.axes[idx]?.name || `D${idx + 1}`;

  const spacing = 3.6;
  const boxW = 2.4;
  const boxH = 2.0;
  const boxD = 2.2;

  // Shared geometries across all macro drawers (single VBO bind on integrated GPUs)
  const sharedBoxGeo = new THREE.BoxGeometry(boxW, boxH, boxD);
  const sharedEdgesGeo = new THREE.EdgesGeometry(sharedBoxGeo);
  const sharedInnerSheetGeo = new THREE.PlaneGeometry(boxW * 0.84, boxH * 0.78);
  const useBasicFastMat = ctx.silhouetteCount === 0;

  for (let i0 = 1; i0 <= ext0; i0++) {
    for (let i1 = 1; i1 <= ext1; i1++) {
      for (let i2 = 1; i2 <= ext2; i2++) {
        const subFixed = { ...ctx.fixedOuter, [d0]: i0, [d1]: i1, [d2]: i2 };
        const count = ctx.countCellsInSubspace(subFixed);
        const stats = ctx.getSubspaceStats(subFixed);
        const hasData = count > 0;
        const statVal = ctx.macroStat === 'max' ? stats.max : stats.mean;
        const searchMatches =
          ctx.hasActiveSearch && ctx.countSearchMatchesInSubspace
            ? ctx.countSearchMatchesInSubspace(subFixed)
            : 0;
        const isSearchHit = searchMatches > 0;
        // Strict structure/rendering decoupling: never auto-color 4D+ macro drawers unless Heatmap is explicitly enabled
        const useHeatColor = hasData && ctx.heatmapEnabled && statVal !== null;

        const dGroup = new THREE.Group();
        dGroup.position.set(
          (i0 - 1 - (ext0 - 1) / 2) * spacing,
          (i1 - 1 - (ext1 - 1) / 2) * spacing,
          (i2 - 1 - (ext2 - 1) / 2) * spacing,
        );

        let baseColorHex = hasData ? (ctx.isDark ? 0x22d3ee : 0xffffff) : ctx.isDark ? 0x1e293b : 0xf1f5f9;
        if (isSearchHit) {
          baseColorHex = 0xf59e0b;
        } else if (useHeatColor && statVal !== null) {
          const rgb = valueToRGB(statVal, ctx.colormap, ctx.dataMin, ctx.dataMax);
          baseColorHex = new THREE.Color(rgb.rf, rgb.gf, rgb.bf).getHex();
        }

        let baseOpacity = useHeatColor ? 0.28 : hasData ? (ctx.isDark ? 0.22 : 0.68) : ctx.isDark ? 0.08 : 0.25;
        if (ctx.hasActiveSearch) {
          baseOpacity = isSearchHit ? 0.34 : baseOpacity * 0.35;
        }
        // Lightweight iGPU shader (Lambert or Basic instead of heavy PBR MeshPhysicalMaterial)
        const boxMat = useBasicFastMat
          ? new THREE.MeshBasicMaterial({
              color: baseColorHex,
              transparent: true,
              opacity: baseOpacity,
              depthWrite: false,
            })
          : new THREE.MeshLambertMaterial({
              color: baseColorHex,
              transparent: true,
              opacity: baseOpacity,
              depthWrite: false,
            });
        const boxMesh = new THREE.Mesh(sharedBoxGeo, boxMat);
        const idx = interactables.length;

        const parts = [formatAxisCoord(ctx.axes, d0, i0)];
        if (ext1 > 1) parts.push(formatAxisCoord(ctx.axes, d1, i1));
        if (ext2 > 1) parts.push(formatAxisCoord(ctx.axes, d2, i2));
        const labelText = isSearchHit ? `${parts.join(' | ')} (★${searchMatches})` : parts.join(' | ');

        boxMesh.userData = {
          type: 'macroDrawer',
          idx,
          d0,
          d1,
          d2,
          v0: i0,
          v1: i1,
          v2: i2,
          count,
          mean: stats.mean,
          max: stats.max,
          labelText,
        };
        dGroup.add(boxMesh);

        const wireColor = isSearchHit
          ? 0xfbbf24
          : useHeatColor
            ? baseColorHex
            : hasData
              ? ctx.isDark
                ? 0x38bdf8
                : 0x1e293b
              : ctx.isDark
                ? 0x334155
                : 0x94a3b8;
        const wireOpacity = ctx.hasActiveSearch && !isSearchHit ? 0.28 : 0.9;
        const wireMesh = hasData
          ? new THREE.LineSegments(
              sharedEdgesGeo,
              new THREE.LineBasicMaterial({ color: wireColor, transparent: true, opacity: wireOpacity }),
            )
          : new THREE.LineSegments(
              sharedEdgesGeo.clone(),
              new THREE.LineDashedMaterial({ color: wireColor, dashSize: 0.18, gapSize: 0.14 }),
            );
        if (!hasData) wireMesh.computeLineDistances();
        dGroup.add(wireMesh);

        // Internal sheet silhouettes scaled by graphics quality preset (0 in Low, 2 in Medium, 4 in High)
        if (useHeatColor && ctx.silhouetteCount > 0) {
          const nSil = ctx.silhouetteCount;
          const denom = Math.max(1, nSil - 1);
          const silMat = new THREE.MeshBasicMaterial({
            color: baseColorHex,
            transparent: true,
            opacity: 0.14,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          for (let s = 0; s < nSil; s++) {
            const pMesh = new THREE.Mesh(sharedInnerSheetGeo, silMat);
            pMesh.position.z = nSil === 1 ? 0 : (s / denom - 0.5) * (boxD * 0.68);
            dGroup.add(pMesh);
          }
        }

        const subLine = useHeatColor && statVal !== null
          ? `${ctx.macroStat === 'max' ? 'Max' : 'Avg'} ${statVal.toFixed(1)}`
          : hasData
            ? ctx.countLabel(count)
            : ctx.emptyLabel;

        const sprite = createCrispLabel([labelText, subLine], {
          color: ctx.isDark ? '#e2e8f0' : hasData ? '#0f172a' : '#64748b',
          subColor: ctx.isDark ? (useHeatColor ? '#22d3ee' : '#94a3b8') : hasData ? '#2563eb' : '#94a3b8',
          bg: ctx.isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)',
          border: ctx.isDark ? '#334155' : hasData ? '#94a3b8' : '#e2e8f0',
          scaleW: 2.52,
          scaleH: 0.72,
          width: ctx.spriteW,
          height: ctx.spriteH,
          anisotropy: ctx.anisotropy,
        });
        sprite.position.set(0, -boxH * 0.66, boxD * 0.35);
        dGroup.add(sprite);

        macroGroup.add(dGroup);
        interactables.push({
          mesh: boxMesh,
          wire: wireMesh,
          hasData,
          heatmapColored: useHeatColor,
          isDark: ctx.isDark,
          baseColorHex,
          d0,
          d1,
          d2,
          v0: i0,
          v1: i1,
          v2: i2,
          count,
          mean: stats.mean,
          max: stats.max,
          labelText,
        });
      }
    }
  }

  const spanX = ((ext0 - 1) * spacing) / 2 + 2.2;
  const spanY = ((ext1 - 1) * spacing) / 2 + 1.8;
  const spanZ = ((ext2 - 1) * spacing) / 2 + 2.2;

  const ax0 = createCrispLabel([`→ ${axisName(d0)} (1..${ext0})`], {
    bg: null,
    border: null,
    color: ctx.isDark ? '#38bdf8' : '#2563eb',
    scaleW: 3.4,
    scaleH: 0.65,
    width: ctx.spriteW,
    height: ctx.spriteH,
    anisotropy: ctx.anisotropy,
  });
  ax0.position.set(0, -spanY - 0.3, spanZ * 0.6);
  macroGroup.add(ax0);

  if (ext1 > 1) {
    const ax1 = createCrispLabel([`↑ ${axisName(d1)} (1..${ext1})`], {
      bg: null,
      border: null,
      color: ctx.isDark ? '#f59e0b' : '#0f172a',
      scaleW: 3.4,
      scaleH: 0.65,
      width: ctx.spriteW,
      height: ctx.spriteH,
      anisotropy: ctx.anisotropy,
    });
    ax1.position.set(-spanX - 0.6, 0, spanZ * 0.6);
    macroGroup.add(ax1);
  }
  if (ext2 > 1) {
    const ax2 = createCrispLabel([`↗ ${axisName(d2)} (1..${ext2})`], {
      bg: null,
      border: null,
      color: ctx.isDark ? '#a78bfa' : '#475569',
      scaleW: 3.4,
      scaleH: 0.65,
      width: ctx.spriteW,
      height: ctx.spriteH,
      anisotropy: ctx.anisotropy,
    });
    ax2.position.set(spanX + 0.6, -spanY - 0.3, 0);
    macroGroup.add(ax2);
  }

  return interactables;
}

export function updateMacroHoverVisuals(interactables: MacroInteractable[], hoveredIdx: number) {
  interactables.forEach((item, idx) => {
    const isHov = hoveredIdx === idx;
    const wireMat = item.wire.material as THREE.LineBasicMaterial;
    const meshMat = item.mesh.material as THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;

    if (item.heatmapColored) {
      wireMat.color.setHex(isHov ? 0xffffff : item.baseColorHex);
      wireMat.opacity = isHov ? 1.0 : 0.85;
      meshMat.color.setHex(item.baseColorHex);
      meshMat.opacity = isHov ? 0.48 : 0.28;
      return;
    }

    if (item.isDark) {
      wireMat.color.setHex(isHov ? 0xffffff : item.hasData ? 0x38bdf8 : 0x334155);
      meshMat.color.setHex(isHov ? 0x22d3ee : item.hasData ? 0x0ea5e9 : 0x1e293b);
      meshMat.opacity = isHov ? 0.36 : item.hasData ? 0.2 : 0.08;
    } else {
      wireMat.color.setHex(isHov ? 0x2563eb : item.hasData ? 0x1e293b : 0x94a3b8);
      meshMat.color.setHex(isHov ? 0xeff6ff : item.hasData ? 0xffffff : 0xf1f5f9);
      meshMat.opacity = isHov ? 0.88 : item.hasData ? 0.68 : 0.25;
    }
  });
}
