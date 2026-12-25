import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { getTranslations } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { getGraphicsProfile, useWorkspaceStore } from '../../store/useWorkspaceStore';
import { canonicalKey, getSheetHeaderLabel, getSheetTabLabel, isFormulaKind } from '../../types/tensor';
import {
  buildActiveDrawerLayer,
  renderTabCanvas,
  SHEET_H,
  type SheetObject,
} from './ActiveDrawerLayer';
import {
  buildMacroDrawerLayer,
  updateMacroHoverVisuals,
  type MacroInteractable,
} from './MacroDrawerLayer';
import { rebuildVoxelGroup, updateProbeGroup } from './OptInOverlays';
import { SmoothOrbitController, type SavedOrbitState } from './SmoothOrbitController';

type WorkbookStoreState = ReturnType<typeof useWorkbookStore.getState>;

function checkSheetHasDirty(st: WorkbookStoreState, z: number): boolean {
  const fixed = st.getFixedOuterMap();
  for (const c of st.cellsMap.values()) {
    if (isFormulaKind(c.kind) && c.dirty && c.pos[2] === z) {
      let match = true;
      for (const [dStr, req] of Object.entries(fixed)) {
        if ((c.pos[Number(dStr)] ?? 1) !== req) {
          match = false;
          break;
        }
      }
      if (match) return true;
    }
  }
  return false;
}

/**
 * iGPU-Optimized On-Demand 3D Spatial Viewport (Dark CAD / Paper Light):
 * - Frame-rate-independent SmoothOrbitController (decouples raw mouse polling from VSync rAF).
 * - Dynamic DPR Scaling: lowers WebGL pixel ratio while dragging/zooming and restores sharp DPR on stop.
 * - Game-style Low / Medium / High graphics presets (MSAA, texture scale, anisotropy, fog/rim, silhouettes).
 * - Strict decoupling: 4D+ macro drawers stay neutral unless Heatmap is explicitly enabled.
 * - Zero React re-renders during hover or drag (all hover state & tooltip DOM updates use refs).
 * - 0 FPS when idle, completely paused while in fullscreen 2D editing mode.
 */
export function TensorViewport() {
  const containerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const tooltipTitleRef = useRef<HTMLDivElement>(null);
  const tooltipBodyRef = useRef<HTMLDivElement>(null);
  const tooltipStatsRef = useRef<HTMLDivElement>(null);

  const lastHoverKeyRef = useRef<string | null>(null);
  const hoveredMacroIdxRef = useRef<number>(-1);
  const hoveredSheetZRef = useRef<number>(-1);
  const sheetsAnimatingRef = useRef<boolean>(true);
  const wheelActiveRef = useRef<boolean>(false);

  const savedOrbitRef = useRef<SavedOrbitState | null>(null);
  const orbitRef = useRef<SmoothOrbitController | null>(null);
  const currentDprRef = useRef<number>(1);
  const applyDprModeRef = useRef<(mode: 'idle' | 'drag') => void>(() => {});
  const prevCamResetTickRef = useRef<number>(useWorkbookStore.getState().camResetTick);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const gridHelperRef = useRef<THREE.GridHelper | null>(null);
  const rimLightRef = useRef<THREE.DirectionalLight | null>(null);
  const macroGroupRef = useRef<THREE.Group | null>(null);
  const drawerGroupRef = useRef<THREE.Group | null>(null);
  const folderGroupRef = useRef<THREE.Group | null>(null);
  const voxelGroupRef = useRef<THREE.Group | null>(null);
  const probeGroupRef = useRef<THREE.Group | null>(null);
  const probeSphereRef = useRef<THREE.Mesh | null>(null);
  const probeHaloRef = useRef<THREE.Mesh | null>(null);
  const probeLinesRef = useRef<THREE.LineSegments | null>(null);

  const macroInteractablesRef = useRef<MacroInteractable[]>([]);
  const sheetObjectsRef = useRef<SheetObject[]>([]);
  const invalidateRef = useRef<() => void>(() => {});
  const stopLoopRef = useRef<() => void>(() => {});
  const seededClosingZRef = useRef<number | null>(null);

  const cellsMap = useWorkbookStore((s) => s.cellsMap);
  const axes = useWorkbookStore((s) => s.axes);
  const explicitExtents = useWorkbookStore((s) => s.explicitExtents);
  const minZCount = useWorkbookStore((s) => s.minZCount);
  const navStack = useWorkbookStore((s) => s.navStack);
  const selectedSheetZ = useWorkbookStore((s) => s.selectedSheetZ);
  const closingSheetZ = useWorkbookStore((s) => s.closingSheetZ);
  const sheetTransition = useWorkbookStore((s) => s.sheetTransition);
  const camResetTick = useWorkbookStore((s) => s.camResetTick);
  const heatmapEnabled = useWorkbookStore((s) => s.heatmapEnabled);
  const colormap = useWorkbookStore((s) => s.colormap);
  const macroStat = useWorkbookStore((s) => s.macroStat);
  const dataRange = useWorkbookStore((s) => s.dataRange);
  const filterMin = useWorkbookStore((s) => s.filterMin);
  const filterMax = useWorkbookStore((s) => s.filterMax);
  const voxelEnabled = useWorkbookStore((s) => s.voxelEnabled);
  const probeEnabled = useWorkbookStore((s) => s.probeEnabled);
  const probe = useWorkbookStore((s) => s.probe);
  const pinnedSheet = useWorkbookStore((s) => s.pinnedSheet);
  const diffMode = useWorkbookStore((s) => s.diffMode);

  const locale = useWorkspaceStore((s) => s.locale);
  const languagePacks = useWorkspaceStore((s) => s.languagePacks);
  const gridFont = useWorkspaceStore((s) => s.gridFont);
  const theme = useWorkspaceStore((s) => s.theme);
  const graphicsQuality = useWorkspaceStore((s) => s.graphicsQuality);
  const searchHighlightKeys = useWorkspaceStore((s) => s.searchHighlightKeys);
  const searchHighlightEnabled = useWorkspaceStore((s) => s.searchHighlightEnabled);

  const profile = getGraphicsProfile(graphicsQuality);
  const antialias = profile.antialias;
  const isDark = theme === 'cad';
  const is3DActive = sheetTransition !== 'open';

  const refreshSingleSheetTab = (z: number) => {
    if (z < 1) return;
    const obj = sheetObjectsRef.current.find((s) => s.z === z);
    if (!obj) return;
    const st = useWorkbookStore.getState();
    const isDarkNow = useWorkspaceStore.getState().theme === 'cad';
    const fontNow = useWorkspaceStore.getState().gridFont;
    const isActive = st.selectedSheetZ === z || hoveredSheetZRef.current === z;
    const hasDirty = checkSheetHasDirty(st, z);
    renderTabCanvas(obj.tabCanvas, getSheetTabLabel(st.axes, z), isActive, hasDirty, isDarkNow, fontNow);
    obj.tabTex.needsUpdate = true;
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const wsInit = useWorkspaceStore.getState();
    const initDark = wsInit.theme === 'cad';
    const initProfile = getGraphicsProfile(wsInit.graphicsQuality);
    const initLayer = useWorkbookStore.getState().getCurrentLayer();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initDark ? 0x090d16 : 0xf4f6f9);
    scene.fog = initDark && initProfile.fogAndRim ? new THREE.FogExp2(0x090d16, 0.018) : null;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 200);
    if (initLayer >= 2) {
      camera.position.set(8.6, 6.2, 11.8);
    } else {
      camera.position.set(5.6, 3.6, 7.4);
    }

    const renderer = new THREE.WebGLRenderer({
      antialias,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.domElement.style.cursor = 'grab';

    const computeTargetDpr = (mode: 'idle' | 'drag'): number => {
      const p = getGraphicsProfile(useWorkspaceStore.getState().graphicsQuality);
      const deviceDpr = Math.max(1, window.devicePixelRatio || 1);
      const effectiveIdle = Math.min(deviceDpr, p.idleDpr);
      if (mode === 'idle') return effectiveIdle;
      return Math.max(0.65, Math.min(effectiveIdle * 0.85, p.dragDpr));
    };

    const applyTargetDpr = (mode: 'idle' | 'drag') => {
      const nextDpr = computeTargetDpr(mode);
      if (Math.abs(currentDprRef.current - nextDpr) > 0.01) {
        currentDprRef.current = nextDpr;
        renderer.setPixelRatio(nextDpr);
      }
    };

    currentDprRef.current = -1;
    applyTargetDpr('idle');
    applyDprModeRef.current = applyTargetDpr;

    container.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(initDark ? 0xdbeafe : 0xffffff, 0.88));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.92);
    dirLight.position.set(10, 16, 12);
    scene.add(dirLight);
    const rimLight = new THREE.DirectionalLight(
      0x38bdf8,
      initDark && initProfile.fogAndRim ? 0.55 : 0.0,
    );
    rimLight.position.set(-12, -6, -10);
    scene.add(rimLight);

    const gridHelper = new THREE.GridHelper(
      40,
      40,
      initDark ? 0x1e293b : 0xcbd5e1,
      initDark ? 0x111827 : 0xe2e8f0,
    );
    gridHelper.position.y = -3.4;
    scene.add(gridHelper);

    const macroGroup = new THREE.Group();
    const drawerGroup = new THREE.Group();
    const folderGroup = new THREE.Group();
    const voxelGroup = new THREE.Group();
    const probeGroup = new THREE.Group();
    drawerGroup.add(folderGroup);
    drawerGroup.add(voxelGroup);
    drawerGroup.add(probeGroup);
    scene.add(macroGroup);
    scene.add(drawerGroup);

    const probeSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 16, 16),
      new THREE.MeshBasicMaterial({ color: initDark ? 0xf59e0b : 0x2563eb }),
    );
    probeGroup.add(probeSphere);

    const probeHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 14, 14),
      new THREE.MeshBasicMaterial({
        color: initDark ? 0xf59e0b : 0x2563eb,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    probeGroup.add(probeHalo);

    const probeLineGeo = new THREE.BufferGeometry();
    probeLineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 2 * 3), 3));
    const probeLines = new THREE.LineSegments(
      probeLineGeo,
      new THREE.LineBasicMaterial({
        color: initDark ? 0x22d3ee : 0x2563eb,
        transparent: true,
        opacity: 0.72,
      }),
    );
    probeGroup.add(probeLines);

    sceneRef.current = scene;
    gridHelperRef.current = gridHelper;
    rimLightRef.current = rimLight;
    macroGroupRef.current = macroGroup;
    drawerGroupRef.current = drawerGroup;
    folderGroupRef.current = folderGroup;
    voxelGroupRef.current = voxelGroup;
    probeGroupRef.current = probeGroup;
    probeSphereRef.current = probeSphere;
    probeHaloRef.current = probeHalo;
    probeLinesRef.current = probeLines;

    let rafId: number | null = null;
    let lastTimeMs = 0;
    let wheelTimer: number | null = null;

    const hideTooltip = () => {
      lastHoverKeyRef.current = null;
      if (tooltipRef.current) tooltipRef.current.style.display = 'none';
    };

    const showTooltipDOM = (
      x: number,
      y: number,
      key: string,
      title: string,
      body: string,
      stats?: string,
    ) => {
      const el = tooltipRef.current;
      if (!el) return;
      if (lastHoverKeyRef.current !== key) {
        lastHoverKeyRef.current = key;
        if (tooltipTitleRef.current) tooltipTitleRef.current.textContent = title;
        if (tooltipBodyRef.current) tooltipBodyRef.current.textContent = body;
        if (tooltipStatsRef.current) {
          tooltipStatsRef.current.textContent = stats || '';
          tooltipStatsRef.current.style.display = stats ? 'block' : 'none';
        }
      }
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      el.style.display = 'block';
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTimeMs = 0;
    };

    const invalidate = () => {
      if (useWorkbookStore.getState().sheetTransition === 'open') return;
      if (rafId === null) {
        lastTimeMs = 0;
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const orbit = new SmoothOrbitController(camera, renderer.domElement, {
      onWake: invalidate,
      onDragActiveChange: (dragging) => {
        if (dragging) {
          document.body.classList.add('ts-orbiting');
          hideTooltip();
          if (hoveredSheetZRef.current !== -1) {
            const prevZ = hoveredSheetZRef.current;
            hoveredSheetZRef.current = -1;
            refreshSingleSheetTab(prevZ);
            sheetsAnimatingRef.current = true;
          }
          if (hoveredMacroIdxRef.current !== -1) {
            hoveredMacroIdxRef.current = -1;
            updateMacroHoverVisuals(macroInteractablesRef.current, -1);
          }
          renderer.domElement.style.cursor = 'grabbing';
          applyTargetDpr('drag');
          invalidate();
        } else {
          document.body.classList.remove('ts-orbiting');
          renderer.domElement.style.cursor = 'grab';
          invalidate();
        }
      },
      onWheelActive: () => {
        wheelActiveRef.current = true;
        applyTargetDpr('drag');
        if (wheelTimer !== null) window.clearTimeout(wheelTimer);
        wheelTimer = window.setTimeout(() => {
          wheelTimer = null;
          wheelActiveRef.current = false;
          invalidate();
        }, 150);
      },
    });

    if (savedOrbitRef.current) {
      orbit.setState(savedOrbitRef.current);
    }
    orbitRef.current = orbit;

    function renderFrame(nowMs: number) {
      rafId = null;
      const st = useWorkbookStore.getState();
      if (st.sheetTransition === 'open') {
        lastTimeMs = 0;
        return;
      }

      const dt = lastTimeMs > 0 ? (nowMs - lastTimeMs) / 1000 : 1 / 60;
      lastTimeMs = nowMs;

      let stillAnimating = orbit.update(dt);

      const trans = st.sheetTransition;
      if (
        st.getCurrentLayer() === 1 &&
        !st.voxelEnabled &&
        (trans !== 'closed' || sheetsAnimatingRef.current)
      ) {
        const animZ = trans === 'closing' ? st.closingSheetZ : st.selectedSheetZ;
        const hovZ = hoveredSheetZRef.current;
        let anySheetMoving = false;
        const speed = 1 - Math.exp(-(trans === 'opening' || trans === 'closing' ? 13 : 11.5) * Math.min(dt, 0.05));
        const opSpeed = 1 - Math.exp(-13 * Math.min(dt, 0.05));

        for (let i = 0; i < sheetObjectsRef.current.length; i++) {
          const s = sheetObjectsRef.current[i];
          const isAnimSheet = animZ !== null && s.z === animZ;
          const isHovered = trans === 'closed' && hovZ === s.z;
          const isInFront = trans === 'closed' && hovZ !== -1 && s.z > hovZ;

          let targetScale = 1.0;
          if (trans === 'opening' && isAnimSheet) {
            s.targetPos.set(0, 0.25, s.basePos.z + 2.6);
            s.targetRotY = 0;
            s.targetOpacity = 1.0;
            targetScale = 1.75;
          } else if (trans === 'opening') {
            s.targetPos.set(0, 0, s.basePos.z);
            s.targetRotY = 0;
            s.targetOpacity = 0.12;
          } else if (trans === 'closing' && isAnimSheet) {
            s.targetPos.set(0, 0, s.basePos.z);
            s.targetRotY = 0;
            s.targetOpacity = 0.96;
          } else if (isHovered) {
            s.targetPos.set(0, SHEET_H * 0.16, s.basePos.z);
            s.targetRotY = 0;
            s.targetOpacity = 1.0;
          } else {
            s.targetPos.set(0, 0, s.basePos.z);
            s.targetRotY = 0;
            s.targetOpacity = isInFront ? 0.16 : 0.96;
          }

          s.group.position.lerp(s.targetPos, speed);
          s.group.rotation.y += (s.targetRotY - s.group.rotation.y) * speed;
          const nextScale = s.group.scale.x + (targetScale - s.group.scale.x) * speed;
          s.group.scale.set(nextScale, nextScale, 1);
          const mat = s.sheetMesh.material as THREE.MeshBasicMaterial;
          mat.opacity += (s.targetOpacity - mat.opacity) * opSpeed;

          if (
            s.group.position.distanceTo(s.targetPos) > 0.004 ||
            Math.abs(s.targetRotY - s.group.rotation.y) > 0.003 ||
            Math.abs(targetScale - s.group.scale.x) > 0.004 ||
            Math.abs(s.targetOpacity - mat.opacity) > 0.008
          ) {
            anySheetMoving = true;
            stillAnimating = true;
          } else {
            s.group.position.copy(s.targetPos);
            s.group.rotation.y = s.targetRotY;
            s.group.scale.set(targetScale, targetScale, 1);
            mat.opacity = s.targetOpacity;
          }
        }

        if (trans === 'closed' && !anySheetMoving) {
          sheetsAnimatingRef.current = false;
        }
      }

      if (!stillAnimating && !orbit.isDragging && !wheelActiveRef.current) {
        applyTargetDpr('idle');
      }

      renderer.render(scene, camera);

      if (stillAnimating) {
        rafId = requestAnimationFrame(renderFrame);
      } else {
        lastTimeMs = 0;
      }
    }

    invalidateRef.current = invalidate;
    stopLoopRef.current = stopLoop;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const updatePointer = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
      hideTooltip();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.buttons !== 0 || orbit.isDragging || orbit.isPointerDown) {
        return;
      }
      const st = useWorkbookStore.getState();
      if (st.sheetTransition !== 'closed') return;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const t = getTranslations(useWorkspaceStore.getState().locale);
      const curLayer = st.getCurrentLayer();

      if (curLayer >= 2) {
        const meshes = new Array<THREE.Object3D>(macroInteractablesRef.current.length);
        for (let i = 0; i < macroInteractablesRef.current.length; i++) {
          meshes[i] = macroInteractablesRef.current[i].mesh;
        }
        const hits = raycaster.intersectObjects(meshes, false);
        if (hits.length > 0) {
          const ud = hits[0].object.userData;
          if (hoveredMacroIdxRef.current !== ud.idx) {
            hoveredMacroIdxRef.current = ud.idx;
            updateMacroHoverVisuals(macroInteractablesRef.current, ud.idx);
            invalidate();
          }
          const statsLine =
            ud.mean !== null && ud.max !== null
              ? `${t.macroStatMean}: ${Number(ud.mean).toFixed(1)}  |  ${t.macroStatMax}: ${Number(ud.max).toFixed(1)}`
              : undefined;
          showTooltipDOM(
            e.clientX + 14,
            e.clientY + 14,
            `m:${ud.idx}`,
            `${ud.labelText} — ${t.clickEnter}`,
            ud.count > 0 ? t.containsCells(ud.count) : t.emptyDrawer,
            statsLine,
          );
          renderer.domElement.style.cursor = 'pointer';
        } else {
          if (hoveredMacroIdxRef.current !== -1) {
            hoveredMacroIdxRef.current = -1;
            updateMacroHoverVisuals(macroInteractablesRef.current, -1);
            invalidate();
          }
          hideTooltip();
          renderer.domElement.style.cursor = 'grab';
        }
      } else if (!st.voxelEnabled) {
        const targets: THREE.Object3D[] = [];
        for (let i = 0; i < sheetObjectsRef.current.length; i++) {
          const s = sheetObjectsRef.current[i];
          targets.push(s.sheetMesh, s.tabMesh);
        }
        const hits = raycaster.intersectObjects(targets, false);
        if (hits.length > 0) {
          const z = hits[0].object.userData.z as number;
          if (hoveredSheetZRef.current !== z) {
            const prevZ = hoveredSheetZRef.current;
            hoveredSheetZRef.current = z;
            refreshSingleSheetTab(prevZ);
            refreshSingleSheetTab(z);
            sheetsAnimatingRef.current = true;
            invalidate();
          }
          const key = `s:${z}:${st.axes[2]?.coords?.[z - 1] ?? ''}`;
          if (lastHoverKeyRef.current !== key) {
            const sStats = st.getSheetStats(z);
            const statsLine =
              sStats.mean !== null && sStats.max !== null
                ? `${t.sheetMean}: ${sStats.mean.toFixed(1)}  |  ${t.sheetMax}: ${sStats.max.toFixed(1)}`
                : undefined;
            showTooltipDOM(
              e.clientX + 14,
              e.clientY + 14,
              key,
              `${getSheetHeaderLabel(st.axes, z)} — ${t.clickPullOut}`,
              t.hoverPeek,
              statsLine,
            );
          } else if (tooltipRef.current) {
            tooltipRef.current.style.transform = `translate3d(${e.clientX + 14}px, ${e.clientY + 14}px, 0)`;
          }
          renderer.domElement.style.cursor = 'pointer';
        } else {
          if (hoveredSheetZRef.current !== -1) {
            const prevZ = hoveredSheetZRef.current;
            hoveredSheetZRef.current = -1;
            refreshSingleSheetTab(prevZ);
            sheetsAnimatingRef.current = true;
            invalidate();
          }
          hideTooltip();
          renderer.domElement.style.cursor = 'grab';
        }
      } else {
        hideTooltip();
        renderer.domElement.style.cursor = 'grab';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) >= 5) return;
      const st = useWorkbookStore.getState();
      if (st.sheetTransition !== 'closed') return;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const curLayer = st.getCurrentLayer();

      if (curLayer >= 2) {
        const hits = raycaster.intersectObjects(
          macroInteractablesRef.current.map((m) => m.mesh),
          false,
        );
        if (hits.length > 0) {
          const ud = hits[0].object.userData;
          hideTooltip();
          hoveredMacroIdxRef.current = -1;
          st.diveIn({ d0: ud.d0, d1: ud.d1, d2: ud.d2, v0: ud.v0, v1: ud.v1, v2: ud.v2 });
        }
      } else if (!st.voxelEnabled) {
        const targets: THREE.Object3D[] = [];
        sheetObjectsRef.current.forEach((s) => targets.push(s.sheetMesh, s.tabMesh));
        const hits = raycaster.intersectObjects(targets, false);
        if (hits.length > 0) {
          const z = hits[0].object.userData.z as number;
          hideTooltip();
          hoveredSheetZRef.current = -1;
          st.selectSheet(z);
        }
      }
    };

    const onPointerLeave = () => {
      hideTooltip();
      if (!orbit.isDragging) {
        if (hoveredMacroIdxRef.current !== -1) {
          hoveredMacroIdxRef.current = -1;
          updateMacroHoverVisuals(macroInteractablesRef.current, -1);
          invalidate();
        }
        if (hoveredSheetZRef.current !== -1) {
          const prevZ = hoveredSheetZRef.current;
          hoveredSheetZRef.current = -1;
          refreshSingleSheetTab(prevZ);
          sheetsAnimatingRef.current = true;
          invalidate();
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      currentDprRef.current = -1;
      applyTargetDpr(orbit.isDragging || wheelActiveRef.current ? 'drag' : 'idle');
      invalidate();
    };
    window.addEventListener('resize', onResize);

    invalidate();

    return () => {
      savedOrbitRef.current = orbit.getState();
      orbitRef.current = null;
      document.body.classList.remove('ts-orbiting');
      if (wheelTimer !== null) window.clearTimeout(wheelTimer);
      wheelActiveRef.current = false;
      stopLoop();
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      orbit.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [antialias]);

  useEffect(() => {
    const scene = sceneRef.current;
    const rim = rimLightRef.current;
    const ps = probeSphereRef.current;
    const ph = probeHaloRef.current;
    const pl = probeLinesRef.current;
    if (!scene) return;

    const p = getGraphicsProfile(graphicsQuality);
    scene.background = new THREE.Color(isDark ? 0x090d16 : 0xf4f6f9);
    scene.fog = isDark && p.fogAndRim ? new THREE.FogExp2(0x090d16, 0.018) : null;
    if (rim) rim.intensity = isDark && p.fogAndRim ? 0.55 : 0.0;

    if (gridHelperRef.current) {
      scene.remove(gridHelperRef.current);
      gridHelperRef.current.geometry.dispose();
      const oldMat = gridHelperRef.current.material;
      if (Array.isArray(oldMat)) oldMat.forEach((m) => m.dispose());
      else oldMat.dispose();
      const nextGrid = new THREE.GridHelper(
        40,
        40,
        isDark ? 0x1e293b : 0xcbd5e1,
        isDark ? 0x111827 : 0xe2e8f0,
      );
      nextGrid.position.y = -3.4;
      scene.add(nextGrid);
      gridHelperRef.current = nextGrid;
    }

    if (ps) (ps.material as THREE.MeshBasicMaterial).color.setHex(isDark ? 0xf59e0b : 0x2563eb);
    if (ph) (ph.material as THREE.MeshBasicMaterial).color.setHex(isDark ? 0xf59e0b : 0x2563eb);
    if (pl) (pl.material as THREE.LineBasicMaterial).color.setHex(isDark ? 0x22d3ee : 0x2563eb);

    applyDprModeRef.current('idle');
    invalidateRef.current();
  }, [isDark, graphicsQuality, antialias]);

  useEffect(() => {
    if (is3DActive) {
      sheetsAnimatingRef.current = true;
      invalidateRef.current();
    } else {
      stopLoopRef.current();
      lastHoverKeyRef.current = null;
      if (tooltipRef.current) tooltipRef.current.style.display = 'none';
    }
  }, [is3DActive]);

  useEffect(() => {
    if (!is3DActive) return;
    const macroGroup = macroGroupRef.current;
    const drawerGroup = drawerGroupRef.current;
    const folderGroup = folderGroupRef.current;
    const voxelGroup = voxelGroupRef.current;
    if (!macroGroup || !drawerGroup || !folderGroup || !voxelGroup) return;

    const st = useWorkbookStore.getState();
    const curLayer = st.getCurrentLayer();
    const p = getGraphicsProfile(graphicsQuality);

    const t3d = getTranslations(locale, languagePacks);
    const hasActiveSearch = searchHighlightEnabled && searchHighlightKeys.size > 0;
    const countSearchMatchesInSubspace = (fixedMap: Record<number, number>): number => {
      if (!hasActiveSearch) return 0;
      const entries = Object.entries(fixedMap).map(([k, v]) => [Number(k), v] as const);
      let hits = 0;
      for (const key of searchHighlightKeys) {
        const cell = st.cellsMap.get(key);
        if (!cell) continue;
        let ok = true;
        for (const [d, req] of entries) {
          if ((cell.pos[d] ?? 1) !== req) {
            ok = false;
            break;
          }
        }
        if (ok) hits++;
      }
      return hits;
    };

    macroInteractablesRef.current = buildMacroDrawerLayer(macroGroup, {
      layer: curLayer,
      axes: st.axes,
      getDimExtent: st.getDimExtent,
      fixedOuter: st.getFixedOuterMap(),
      countCellsInSubspace: st.countCellsInSubspace,
      getSubspaceStats: st.getSubspaceStats,
      emptyLabel: locale === 'zh-TW' ? '空白抽屜' : 'Empty',
      countLabel: (n) => `${n} ${t3d.cellsUnit}`,
      isDark,
      heatmapEnabled: st.heatmapEnabled,
      colormap: st.colormap,
      macroStat: st.macroStat,
      dataMin: st.dataRange.min,
      dataMax: st.dataRange.max,
      spriteW: p.spriteW,
      spriteH: p.spriteH,
      anisotropy: p.anisotropy,
      silhouetteCount: p.macroSilhouettes,
      hasActiveSearch,
      countSearchMatchesInSubspace,
    });
    updateMacroHoverVisuals(macroInteractablesRef.current, hoveredMacroIdxRef.current);

    if (curLayer !== 1) {
      drawerGroup.visible = false;
      invalidateRef.current();
      return;
    }
    drawerGroup.visible = true;

    const gridX = st.getDimExtent(0);
    const gridY = st.getDimExtent(1);
    const zCount = st.getDimExtent(2);
    const getCellAt = (x: number, y: number, z: number) => st.getCell(st.buildFullPos(x, y, z));
    const isCellMatched = (x: number, y: number, z: number) =>
      hasActiveSearch && searchHighlightKeys.has(canonicalKey(st.buildFullPos(x, y, z)));
    const curFixedOuter = st.getFixedOuterMap();
    const sheetMatchCount = (z: number) => countSearchMatchesInSubspace({ ...curFixedOuter, 2: z });

    folderGroup.visible = !st.voxelEnabled;
    sheetObjectsRef.current = buildActiveDrawerLayer(
      folderGroup,
      {
        axes: st.axes,
        gridX,
        gridY,
        zCount,
        getCellAt,
        selectedSheetZ: st.selectedSheetZ,
        hoveredSheetZ: hoveredSheetZRef.current,
        heatmapEnabled: st.heatmapEnabled,
        colormap: st.colormap,
        dataMin: st.dataRange.min,
        dataMax: st.dataRange.max,
        filterMin: st.filterMin,
        filterMax: st.filterMax,
        isDark,
        diffMode: st.diffMode && Boolean(st.pinnedSheet),
        getPinnedVal: st.pinnedSheet ? st.getPinnedCellNumeric : undefined,
        sheetTexW: p.sheetTexW,
        sheetTexH: p.sheetTexH,
        anisotropy: p.anisotropy,
        fontFamily: gridFont,
        hasActiveSearch,
        isCellMatched,
        sheetMatchCount,
      },
      (z) => checkSheetHasDirty(st, z),
    );
    sheetsAnimatingRef.current = true;

    if (
      st.sheetTransition === 'closing' &&
      st.closingSheetZ !== null &&
      seededClosingZRef.current !== st.closingSheetZ
    ) {
      seededClosingZRef.current = st.closingSheetZ;
      const closingObj = sheetObjectsRef.current.find((s) => s.z === st.closingSheetZ);
      if (closingObj) {
        closingObj.group.position.set(0, 0.25, closingObj.basePos.z + 2.2);
        closingObj.group.scale.set(1.65, 1.65, 1);
      }
    } else if (st.sheetTransition !== 'closing') {
      seededClosingZRef.current = null;
    }

    rebuildVoxelGroup(voxelGroup, {
      enabled: st.voxelEnabled,
      gridX,
      gridY,
      zCount,
      getCellAt,
      heatmapEnabled: st.heatmapEnabled,
      colormap: st.colormap,
      dataMin: st.dataRange.min,
      dataMax: st.dataRange.max,
      filterMin: st.filterMin,
      filterMax: st.filterMax,
      isDark,
      axes: st.axes,
      anisotropy: p.anisotropy,
      fontFamily: gridFont,
      hasActiveSearch,
      isCellMatched,
    });

    invalidateRef.current();
  }, [
    is3DActive,
    isDark,
    graphicsQuality,
    antialias,
    cellsMap,
    axes,
    explicitExtents,
    minZCount,
    navStack,
    selectedSheetZ,
    closingSheetZ,
    sheetTransition,
    heatmapEnabled,
    colormap,
    macroStat,
    dataRange,
    filterMin,
    filterMax,
    voxelEnabled,
    pinnedSheet,
    diffMode,
    locale,
    languagePacks,
    gridFont,
    searchHighlightKeys,
    searchHighlightEnabled,
  ]);

  useEffect(() => {
    if (!is3DActive) return;
    const pg = probeGroupRef.current;
    const ps = probeSphereRef.current;
    const ph = probeHaloRef.current;
    const pl = probeLinesRef.current;
    if (!pg || !ps || !ph || !pl) return;
    const st = useWorkbookStore.getState();
    updateProbeGroup(
      pg,
      ps,
      ph,
      pl,
      probeEnabled && st.getCurrentLayer() === 1,
      st.voxelEnabled,
      probe,
      st.getDimExtent(0),
      st.getDimExtent(1),
      st.getDimExtent(2),
    );
    invalidateRef.current();
  }, [is3DActive, antialias, probeEnabled, voxelEnabled, probe, cellsMap, navStack, minZCount]);

  useEffect(() => {
    if (prevCamResetTickRef.current === camResetTick) return;
    prevCamResetTickRef.current = camResetTick;
    const orbit = orbitRef.current;
    if (!orbit) return;

    const st = useWorkbookStore.getState();
    const curLayer = st.getCurrentLayer();
    if (curLayer >= 2) {
      orbit.moveTo(new THREE.Vector3(8.6, 6.2, 11.8), new THREE.Vector3(0, 0, 0));
    } else if (st.sheetTransition === 'opening') {
      orbit.moveTo(new THREE.Vector3(0, 0.25, 5.2), new THREE.Vector3(0, 0.2, 1.4));
    } else {
      orbit.moveTo(new THREE.Vector3(5.6, 3.6, 7.4), new THREE.Vector3(0, 0, 0));
    }
    sheetsAnimatingRef.current = true;
    invalidateRef.current();
  }, [camResetTick]);

  return (
    <>
      <div
        ref={containerRef}
        className="ts-webgl-host fixed inset-0 w-screen h-screen z-0"
        style={{ visibility: is3DActive ? 'visible' : 'hidden' }}
      />
      <div
        ref={tooltipRef}
        style={{ display: 'none', top: 0, left: 0 }}
        className="fixed pointer-events-none z-40 px-3 py-2 rounded-xl paper-panel text-xs text-slate-800 dark:text-slate-100 border-blue-400/60 dark:border-cyan-500/50 will-change-transform"
      >
        <div ref={tooltipTitleRef} className="font-semibold text-blue-700 dark:text-cyan-300 mb-0.5" />
        <div ref={tooltipBodyRef} className="font-mono text-[11px] text-slate-600 dark:text-slate-300" />
        <div ref={tooltipStatsRef} className="font-mono text-[11px] text-blue-600 dark:text-amber-300 mt-0.5" />
      </div>
    </>
  );
}
