import * as THREE from 'three';

export type ColormapName = 'turbo' | 'viridis' | 'plasma';

export const COLORMAPS: Record<ColormapName, Array<[number, number, number]>> = {
  turbo: [
    [0.18995, 0.07176, 0.23217],
    [0.25107, 0.25237, 0.63374],
    [0.19376, 0.48368, 0.92935],
    [0.10665, 0.70829, 0.85884],
    [0.29803, 0.87534, 0.56213],
    [0.64362, 0.95854, 0.27351],
    [0.92282, 0.82297, 0.22335],
    [0.98541, 0.51718, 0.14045],
    [0.85552, 0.22552, 0.0566],
    [0.4796, 0.01583, 0.01055],
  ],
  viridis: [
    [0.267, 0.00487, 0.32942],
    [0.28262, 0.14093, 0.45752],
    [0.25394, 0.26525, 0.52998],
    [0.20676, 0.37176, 0.55312],
    [0.16363, 0.47113, 0.55815],
    [0.12757, 0.56695, 0.55056],
    [0.13469, 0.65864, 0.51765],
    [0.26694, 0.74875, 0.44057],
    [0.4775, 0.82144, 0.3182],
    [0.99325, 0.90616, 0.14394],
  ],
  plasma: [
    [0.05038, 0.0298, 0.52798],
    [0.25463, 0.01388, 0.61542],
    [0.41764, 0.00056, 0.65839],
    [0.56274, 0.05155, 0.64151],
    [0.69284, 0.16514, 0.56452],
    [0.79822, 0.2802, 0.46954],
    [0.88144, 0.39253, 0.38323],
    [0.94922, 0.51776, 0.29566],
    [0.98826, 0.65233, 0.21136],
    [0.94002, 0.97516, 0.13133],
  ],
};

export function sampleColormap(t: number, name: ColormapName): [number, number, number] {
  const stops = COLORMAPS[name] ?? COLORMAPS.turbo;
  const c = Math.max(0, Math.min(1, t));
  const idx = c * (stops.length - 1);
  const i0 = Math.floor(idx);
  const i1 = Math.min(stops.length - 1, i0 + 1);
  const f = idx - i0;
  return [
    stops[i0][0] + (stops[i1][0] - stops[i0][0]) * f,
    stops[i0][1] + (stops[i1][1] - stops[i0][1]) * f,
    stops[i0][2] + (stops[i1][2] - stops[i0][2]) * f,
  ];
}

export function valueToRGB(val: number, colormap: ColormapName, min = 0, max = 100) {
  const span = max > min ? max - min : 100;
  const t = (val - min) / span;
  const [rf, gf, bf] = sampleColormap(t, colormap);
  return { r: Math.round(rf * 255), g: Math.round(gf * 255), b: Math.round(bf * 255), rf, gf, bf };
}

/** Diverging Blue (-) -> Slate (0) -> Warm Red (+) for Pin & Diff mode. */
export function diffToRGB(diff: number, maxAbs = 10.0) {
  const t = Math.max(-1, Math.min(1, diff / maxAbs));
  let r: number;
  let g: number;
  let b: number;
  if (t >= 0) {
    r = 30 + (239 - 30) * t;
    g = 41 + (68 - 41) * t;
    b = 59 + (68 - 59) * t;
  } else {
    const u = -t;
    r = 30 + (59 - 30) * u;
    g = 41 + (130 - 41) * u;
    b = 59 + (246 - 59) * u;
  }
  return { r: Math.round(r), g: Math.round(g), b: Math.round(b) };
}

export function getColormapGradientCSS(name: ColormapName): string {
  const stops: string[] = [];
  for (let i = 0; i <= 10; i++) {
    const [r, g, b] = sampleColormap(i / 10, name);
    stops.push(`rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`);
  }
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

export function clearGroup(grp: THREE.Group) {
  while (grp.children.length > 0) {
    const child = grp.children[0];
    grp.remove(child);
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
      child.geometry?.dispose();
      const mat = child.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => {
          if ('map' in m && m.map) (m.map as THREE.Texture).dispose();
          m.dispose();
        });
      } else if (mat) {
        if ('map' in mat && mat.map) (mat.map as THREE.Texture).dispose();
        mat.dispose();
      }
    } else if (child instanceof THREE.Sprite) {
      child.material.map?.dispose();
      child.material.dispose();
    } else if (child instanceof THREE.Group) {
      clearGroup(child);
    }
  }
}

export function createCrispLabel(
  lines: string[],
  opts: {
    color?: string;
    subColor?: string;
    bg?: string | null;
    border?: string | null;
    scaleW?: number;
    scaleH?: number;
    width?: number;
    height?: number;
    anisotropy?: number;
    fontFamily?: string;
  } = {},
): THREE.Sprite {
  const {
    color = '#1e293b',
    subColor = '#64748b',
    bg = 'rgba(255,255,255,0.92)',
    border = '#cbd5e1',
    scaleW = 2.4,
    scaleH = 0.72,
    width = 384,
    height = 120,
    anisotropy = 2,
    fontFamily = '"JetBrains Mono", "Microsoft JhengHei", "Noto Sans TC", sans-serif',
  } = opts;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.save();
  ctx.scale(width / 512, height / 160);

  if (bg) {
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(8, 8, 512 - 16, 160 - 16, 18);
    ctx.fill();
  }
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (lines.length === 1) {
    ctx.fillStyle = color;
    ctx.font = `700 34px ${fontFamily}`;
    ctx.fillText(lines[0], 256, 80, 464);
  } else {
    ctx.fillStyle = color;
    ctx.font = `700 30px ${fontFamily}`;
    ctx.fillText(lines[0], 256, 56, 464);
    ctx.fillStyle = subColor;
    ctx.font = `600 25px ${fontFamily}`;
    ctx.fillText(lines[1], 256, 108, 464);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scaleW, scaleH, 1);
  return sprite;
}
