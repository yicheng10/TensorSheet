import * as THREE from 'three';

export interface SavedOrbitState {
  radius: number;
  phi: number;
  theta: number;
  target: [number, number, number];
}

export interface SmoothOrbitCallbacks {
  onWake: () => void;
  onDragActiveChange: (dragging: boolean) => void;
  onWheelActive: () => void;
}

const MIN_PHI = 0.08;
const MAX_PHI = Math.PI - 0.08;
const MIN_RADIUS = 2.0;
const MAX_RADIUS = 50.0;
const DAMPING_LAMBDA = 20.0; // Exponential smoothing speed (frame-rate independent)

/**
 * Frame-rate-independent (dt-damped) spherical orbit, pan & zoom controller.
 *
 * Unlike Three.js OrbitControls (which calls update() synchronously inside every raw
 * pointermove event, causing polling-rate-dependent damping jitter on 500Hz-1000Hz mice),
 * pointermove and wheel ONLY accumulate float deltas in O(1) (~0.0001 ms) and update
 * camera matrices strictly ONCE per VSync requestAnimationFrame.
 */
export class SmoothOrbitController {
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private callbacks: SmoothOrbitCallbacks;

  private spherical = new THREE.Spherical(9.5, 1.15, 0.65);
  private targetSpherical = new THREE.Spherical(9.5, 1.15, 0.65);
  private target = new THREE.Vector3(0, 0, 0);
  private targetLook = new THREE.Vector3(0, 0, 0);

  private pointerId: number | null = null;
  private dragMode: 'none' | 'rotate' | 'pan' = 'none';
  private startX = 0;
  private startY = 0;
  private lastX = 0;
  private lastY = 0;
  private exceededThreshold = false;

  private tmpOffset = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();
  private tmpUp = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    callbacks: SmoothOrbitCallbacks,
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.callbacks = callbacks;

    this.syncFromCamera(camera.position, new THREE.Vector3(0, 0, 0));

    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.domElement.addEventListener('pointermove', this.onPointerMove);
    this.domElement.addEventListener('pointerup', this.onPointerUp);
    this.domElement.addEventListener('pointercancel', this.onPointerUp);
    this.domElement.addEventListener('wheel', this.onWheel, { passive: false });
    this.domElement.addEventListener('contextmenu', this.onContextMenu);
  }

  public get isDragging(): boolean {
    return this.pointerId !== null && this.exceededThreshold;
  }

  public get isPointerDown(): boolean {
    return this.pointerId !== null;
  }

  public syncFromCamera(pos: THREE.Vector3, look: THREE.Vector3) {
    this.target.copy(look);
    this.targetLook.copy(look);
    this.tmpOffset.copy(pos).sub(look);
    this.spherical.setFromVector3(this.tmpOffset);
    this.spherical.phi = Math.max(MIN_PHI, Math.min(MAX_PHI, this.spherical.phi));
    this.spherical.radius = Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, this.spherical.radius));
    this.targetSpherical.copy(this.spherical);
    this.applyCameraTransform();
  }

  /** Smoothly glide camera to a preset position & look-at target using shortest-angle unwrap. */
  public moveTo(pos: THREE.Vector3, look: THREE.Vector3) {
    this.targetLook.copy(look);
    this.tmpOffset.copy(pos).sub(look);
    const nextSph = new THREE.Spherical().setFromVector3(this.tmpOffset);
    nextSph.phi = Math.max(MIN_PHI, Math.min(MAX_PHI, nextSph.phi));
    nextSph.radius = Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, nextSph.radius));

    // Unwrap theta relative to current spherical.theta so camera always rotates shortest path
    let deltaTheta = (nextSph.theta - this.spherical.theta) % (Math.PI * 2);
    if (deltaTheta > Math.PI) deltaTheta -= Math.PI * 2;
    if (deltaTheta < -Math.PI) deltaTheta += Math.PI * 2;

    this.targetSpherical.radius = nextSph.radius;
    this.targetSpherical.phi = nextSph.phi;
    this.targetSpherical.theta = this.spherical.theta + deltaTheta;
    this.callbacks.onWake();
  }

  public getState(): SavedOrbitState {
    return {
      radius: this.spherical.radius,
      phi: this.spherical.phi,
      theta: this.spherical.theta,
      target: [this.target.x, this.target.y, this.target.z],
    };
  }

  public setState(saved: SavedOrbitState) {
    this.spherical.set(saved.radius, saved.phi, saved.theta);
    this.targetSpherical.copy(this.spherical);
    this.target.set(saved.target[0], saved.target[1], saved.target[2]);
    this.targetLook.copy(this.target);
    this.applyCameraTransform();
  }

  /**
   * Advance camera smoothing once per VSync frame.
   * Returns true if camera is still actively moving or being dragged.
   */
  public update(dt: number): boolean {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    const alpha = 1 - Math.exp(-DAMPING_LAMBDA * safeDt);

    const dTheta = this.targetSpherical.theta - this.spherical.theta;
    const dPhi = this.targetSpherical.phi - this.spherical.phi;
    const dRad = this.targetSpherical.radius - this.spherical.radius;
    const dLookSq = this.target.distanceToSquared(this.targetLook);

    const hasRemaining =
      Math.abs(dTheta) > 1e-4 ||
      Math.abs(dPhi) > 1e-4 ||
      Math.abs(dRad) > 1e-4 ||
      dLookSq > 1e-7;

    if (hasRemaining) {
      this.spherical.theta += dTheta * alpha;
      this.spherical.phi = Math.max(MIN_PHI, Math.min(MAX_PHI, this.spherical.phi + dPhi * alpha));
      this.spherical.radius = Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, this.spherical.radius + dRad * alpha));
      this.target.lerp(this.targetLook, alpha);
      this.applyCameraTransform();
      return true;
    }

    // Snap cleanly to exact rest state so loop stops at 0 FPS when stationary
    this.spherical.copy(this.targetSpherical);
    this.target.copy(this.targetLook);
    this.applyCameraTransform();
    return false;
  }

  private applyCameraTransform() {
    this.tmpOffset.setFromSpherical(this.spherical);
    this.camera.position.copy(this.target).add(this.tmpOffset);
    this.camera.lookAt(this.target);
  }

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onPointerDown = (e: PointerEvent) => {
    if (this.pointerId !== null) return;
    this.pointerId = e.pointerId;
    this.startX = e.clientX;
    this.startY = e.clientY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.exceededThreshold = false;

    const isPan = e.button === 1 || e.button === 2 || (e.button === 0 && (e.shiftKey || e.ctrlKey || e.metaKey));
    this.dragMode = isPan ? 'pan' : 'rotate';
  };

  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId || this.dragMode === 'none') return;

    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;

    if (!this.exceededThreshold) {
      if (Math.hypot(e.clientX - this.startX, e.clientY - this.startY) < 4) {
        return;
      }
      this.exceededThreshold = true;
      try {
        this.domElement.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer already released
      }
      this.callbacks.onDragActiveChange(true);
    }

    const h = Math.max(200, this.domElement.clientHeight);

    if (this.dragMode === 'rotate') {
      const rotScale = (2 * Math.PI * 0.85) / h;
      this.targetSpherical.theta -= dx * rotScale;
      this.targetSpherical.phi = Math.max(
        MIN_PHI,
        Math.min(MAX_PHI, this.targetSpherical.phi - dy * rotScale),
      );
    } else if (this.dragMode === 'pan') {
      // Pan along current camera screen plane without mutating camera inside pointermove
      const fovRad = (this.camera.fov * Math.PI) / 180;
      const worldPerPx = (2 * this.spherical.radius * Math.tan(fovRad / 2)) / h;
      this.tmpRight.setFromMatrixColumn(this.camera.matrix, 0);
      this.tmpUp.setFromMatrixColumn(this.camera.matrix, 1);
      this.targetLook.addScaledVector(this.tmpRight, -dx * worldPerPx);
      this.targetLook.addScaledVector(this.tmpUp, dy * worldPerPx);
    }

    this.callbacks.onWake();
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return;
    const wasDragging = this.exceededThreshold;
    if (wasDragging) {
      try {
        this.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    this.pointerId = null;
    this.dragMode = 'none';
    this.exceededThreshold = false;
    if (wasDragging) {
      this.callbacks.onDragActiveChange(false);
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const zoomFactor = Math.exp(e.deltaY * 0.0011);
    this.targetSpherical.radius = Math.max(
      MIN_RADIUS,
      Math.min(MAX_RADIUS, this.targetSpherical.radius * zoomFactor),
    );
    this.callbacks.onWheelActive();
    this.callbacks.onWake();
  };

  public dispose() {
    this.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.domElement.removeEventListener('pointermove', this.onPointerMove);
    this.domElement.removeEventListener('pointerup', this.onPointerUp);
    this.domElement.removeEventListener('pointercancel', this.onPointerUp);
    this.domElement.removeEventListener('wheel', this.onWheel);
    this.domElement.removeEventListener('contextmenu', this.onContextMenu);
  }
}
