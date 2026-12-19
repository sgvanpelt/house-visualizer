import * as THREE from 'three';

/**
 * 2D bounding-segment wall-sliding collision engine.
 * Rebuilt dynamically whenever walls or openings change.
 */
export class WalkController {
  constructor({ camera, getFloor, getMode, getCollisionSegments }) {
    this.camera = camera;
    this.getFloor = getFloor;
    this.getMode = getMode;
    this.getCollisionSegments = getCollisionSegments;

    this.yaw = 0;
    this.pitch = 0;
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.keys = Object.create(null);
    this.joyX = 0;
    this.joyY = 0;
    this.joyActive = false;
    this.radius = 0.28;
    this.speed = 2.4;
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
    const dir = new THREE.Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch)
    );
    this.camera.lookAt(this.camera.position.clone().add(dir));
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
    domElement.addEventListener('pointerdown', e => {
      const mode = this.getMode();
      if (mode === 'interior' || mode === 'walk') {
        this.dragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
    });

    window.addEventListener('pointermove', e => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.yaw += dx * 0.0045;
      this.pitch = Math.max(-1.15, Math.min(1.15, this.pitch + dy * 0.0045));
      this.updateCamera();
    });

    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });

    window.addEventListener('keydown', e => {
      // Ignore keyboard movement while typing in an input inside Renovation Studio
      if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
      this.keys[e.code] = true;
    });
    window.addEventListener('keyup', e => {
      this.keys[e.code] = false;
    });

    // Mobile & mouse virtual joystick
    const updateJoy = (clientX, clientY) => {
      const r = joyZone.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const maxR = r.width / 2 - 18;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.joyX = dx / maxR;
      this.joyY = -dy / maxR;
    };

    joyZone.addEventListener('pointerdown', e => {
      e.stopPropagation();
      this.joyActive = true;
      joyZone.setPointerCapture(e.pointerId);
      updateJoy(e.clientX, e.clientY);
    });
    joyZone.addEventListener('pointermove', e => {
      if (this.joyActive) updateJoy(e.clientX, e.clientY);
    });
    joyZone.addEventListener('pointerup', () => {
      this.joyActive = false;
      this.joyX = 0;
      this.joyY = 0;
      joyKnob.style.transform = 'translate(0, 0)';
    });
    joyZone.addEventListener('pointercancel', () => {
      this.joyActive = false;
      this.joyX = 0;
      this.joyY = 0;
      joyKnob.style.transform = 'translate(0, 0)';
    });
  }

  update(dt) {
    if (this.getMode() !== 'walk') return;

    let fwd = this.joyY;
    let right = this.joyX;
    if (this.keys.KeyW || this.keys.ArrowUp) fwd += 1;
    if (this.keys.KeyS || this.keys.ArrowDown) fwd -= 1;
    if (this.keys.KeyD || this.keys.ArrowRight) right += 1;
    if (this.keys.KeyA || this.keys.ArrowLeft) right -= 1;

    if (Math.abs(fwd) > 0.05 || Math.abs(right) > 0.05) {
      const step = this.speed * dt;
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
