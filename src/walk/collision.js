import * as THREE from 'three';

/**
 * 2D bounding-segment wall-sliding collision engine.
 * Rebuilt dynamically whenever walls or openings change.
 */
export class WalkController {
  constructor({ camera, getFloor, getMode, getCollisionSegments, onActivity } = {}) {
    this.camera = camera;
    this.getFloor = getFloor;
    this.getMode = getMode;
    this.getCollisionSegments = getCollisionSegments;
    this.onActivity = typeof onActivity === 'function' ? onActivity : null;

    this.yaw = 0;
    this.pitch = 0;
    this.dragging = false;
    this.lookPointerId = null;
    this.joyPointerId = null;
    this.lastX = 0;
    this.lastY = 0;
    this.keys = new Set();
    this.joyX = 0;
    this.joyY = 0;
    this.joyActive = false;
    this.radius = 0.28;
    this.speed = 2.4;

    // Pre-allocated scratch vectors for zero-allocation per-frame camera updates
    this._lookDir = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
  }

  isInputActive() {
    if (this.keys.size > 0 || this.joyActive || this.lookPointerId !== null) {
      return true;
    }
    for (const k of Object.keys(this.keys)) {
      if (this.keys[k]) return true;
    }
    return false;
  }

  isActiveInput() {
    return this.isInputActive();
  }

  setLookAt(pos, lookAt) {
    this.camera.position.set(pos[0], pos[1], pos[2]);
    const dx = lookAt[0] - pos[0];
    const dy = lookAt[1] - pos[1];
    const dz = lookAt[2] - pos[2];
    const horiz = Math.hypot(dx, dz) || 1e-5;
    this.yaw = Math.atan2(-dx, -dz);
    this.pitch = Math.max(-1.15, Math.min(1.15, Math.atan2(dy, horiz)));
    this.updateCamera();
  }

  updateCamera() {
    const cosPitch = Math.cos(this.pitch);
    this._lookDir.set(
      -Math.sin(this.yaw) * cosPitch,
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * cosPitch
    );
    this._lookTarget.copy(this.camera.position).add(this._lookDir);
    this.camera.lookAt(this._lookTarget);
  }

  collides(nx, nz, floorId) {
    const segments = this.getCollisionSegments();
    const R = this.radius;
    for (const seg of segments) {
      if (seg.floor !== floorId) continue;
      const vx = seg.x2 - seg.x1;
      const vz = seg.z2 - seg.z1;
      const l2 = vx * vx + vz * vz;
      let t = l2 > 0 ? ((nx - seg.x1) * vx + (nz - seg.z1) * vz) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const px = seg.x1 + t * vx;
      const pz = seg.z1 + t * vz;
      if (Math.hypot(nx - px, nz - pz) < R) return true;
    }
    return false;
  }

  bindEvents(domElement, joyZone, joyKnob) {
    const isInJoyZone = e => {
      if (!joyZone) return false;
      if (e.target === joyZone || joyZone.contains?.(e.target)) return true;
      if (typeof joyZone.getBoundingClientRect === 'function') {
        const r = joyZone.getBoundingClientRect();
        if (
          r.width > 0 &&
          r.height > 0 &&
          e.clientX >= r.left &&
          e.clientX <= r.right &&
          e.clientY >= r.top &&
          e.clientY <= r.bottom
        ) {
          return true;
        }
      }
      return false;
    };

    domElement.addEventListener('pointerdown', e => {
      const mode = this.getMode();
      if (mode !== 'interior' && mode !== 'walk') return;
      if (this.lookPointerId !== null) return;
      if (isInJoyZone(e)) return;
      const pid = e.pointerId ?? 0;
      this.lookPointerId = pid;
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.onActivity?.();
    });

    window.addEventListener('pointermove', e => {
      const pid = e.pointerId ?? 0;
      if (this.lookPointerId === null || pid !== this.lookPointerId) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.yaw += dx * 0.0045;
      this.pitch = Math.max(-1.15, Math.min(1.15, this.pitch + dy * 0.0045));
      this.updateCamera();
      this.onActivity?.();
    });

    const onLookEnd = e => {
      const pid = e.pointerId ?? 0;
      if (this.lookPointerId !== null && pid === this.lookPointerId) {
        this.lookPointerId = null;
        this.dragging = false;
      }
    };
    window.addEventListener('pointerup', onLookEnd);
    window.addEventListener('pointercancel', onLookEnd);

    window.addEventListener('keydown', e => {
      // Ignore keyboard movement while typing in an input inside Renovation Studio
      if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
      this.keys.add(e.code);
      this.onActivity?.();
    });
    window.addEventListener('keyup', e => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.lookPointerId = null;
      this.dragging = false;
      this.joyPointerId = null;
      this.joyActive = false;
      this.joyX = 0;
      this.joyY = 0;
      if (joyKnob?.style) joyKnob.style.transform = 'translate(0, 0)';
    });

    // Mobile & mouse virtual joystick
    const updateJoy = (clientX, clientY) => {
      if (!joyZone) return;
      const r = joyZone.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const maxR = Math.max(1, r.width / 2 - 18);
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      if (joyKnob?.style) joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.joyX = dx / maxR;
      this.joyY = -dy / maxR;
    };

    if (joyZone) {
      joyZone.addEventListener('pointerdown', e => {
        e.stopPropagation();
        const pid = e.pointerId ?? 0;
        if (this.joyPointerId !== null && this.joyPointerId !== pid) return;
        this.joyPointerId = pid;
        this.joyActive = true;
        joyZone.setPointerCapture?.(pid);
        updateJoy(e.clientX, e.clientY);
        this.onActivity?.();
      });
      joyZone.addEventListener('pointermove', e => {
        const pid = e.pointerId ?? 0;
        if (!this.joyActive || pid !== this.joyPointerId) return;
        updateJoy(e.clientX, e.clientY);
        this.onActivity?.();
      });
      const onJoyEnd = e => {
        const pid = e.pointerId ?? 0;
        if (this.joyPointerId === null || pid !== this.joyPointerId) return;
        this.joyPointerId = null;
        this.joyActive = false;
        this.joyX = 0;
        this.joyY = 0;
        if (joyKnob?.style) joyKnob.style.transform = 'translate(0, 0)';
      };
      joyZone.addEventListener('pointerup', onJoyEnd);
      joyZone.addEventListener('pointercancel', onJoyEnd);
    }
  }

  update(dt) {
    if (this.getMode() !== 'walk') return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const hasKey = code => this.keys.has(code) || Boolean(this.keys[code]);

    let fwd = this.joyY;
    let right = this.joyX;
    if (hasKey('KeyW') || hasKey('ArrowUp')) fwd += 1;
    if (hasKey('KeyS') || hasKey('ArrowDown')) fwd -= 1;
    if (hasKey('KeyD') || hasKey('ArrowRight')) right += 1;
    if (hasKey('KeyA') || hasKey('ArrowLeft')) right -= 1;

    if (safeDt > 0 && (Math.abs(fwd) > 0.05 || Math.abs(right) > 0.05)) {
      const step = this.speed * safeDt;
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);

      const mx = (fx * fwd + rx * right) * step;
      const mz = (fz * fwd + rz * right) * step;

      const floorId = this.getFloor();
      const nx = this.camera.position.x + mx;
      const nz = this.camera.position.z + mz;

      // Independent axis wall-sliding check
      if (!this.collides(nx, this.camera.position.z, floorId)) {
        this.camera.position.x = nx;
      }
      if (!this.collides(this.camera.position.x, nz, floorId)) {
        this.camera.position.z = nz;
      }
    }

    this.updateCamera();
  }
}
