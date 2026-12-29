import * as THREE from 'three';

const DEFAULT_EYE_HEIGHT = 1.62;

function pointInPolygon(x, z, polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const zi = polygon[i][1];
    const xj = polygon[j][0];
    const zj = polygon[j][1];
    const intersect =
      zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInRoom(x, z, room, margin = 0) {
  if (!room) return false;
  if (Array.isArray(room.polygon) && room.polygon.length >= 3) {
    return pointInPolygon(x, z, room.polygon);
  }
  if (room.bounds) {
    const { x1, z1, x2, z2 } = room.bounds;
    return x >= x1 - margin && x <= x2 + margin && z >= z1 - margin && z <= z2 + margin;
  }
  return false;
}

function getFloorBaseElevation(house, floorId, unitId = null) {
  const floorData = (house?.floors || []).find(f => f.id === floorId);
  if (!floorData) return 0;
  if (unitId) {
    const unitRoom = (floorData.rooms || []).find(r => r.unitId === unitId && Number.isFinite(r.unitElevation));
    if (unitRoom) return unitRoom.unitElevation;
  }
  return Number.isFinite(floorData.elevation) ? floorData.elevation : 0;
}

function buildRoomLookup(house) {
  const map = Object.create(null);
  for (const f of house?.floors || []) {
    for (const r of f.rooms || []) {
      map[r.id] = r;
    }
  }
  return map;
}

function openingIdMatches(segOpeningId, targetOpeningId) {
  if (!segOpeningId || !targetOpeningId) return false;
  if (segOpeningId === targetOpeningId) return true;
  if (targetOpeningId.startsWith(`${segOpeningId}_`)) {
    const suffix = targetOpeningId.slice(segOpeningId.length + 1);
    return suffix === 'A' || suffix === 'B' || suffix === 'L' || suffix === 'R';
  }
  return false;
}

/**
 * Sample floor elevation (meters) at world `(x, z)` on `floorId`, accounting for:
 * - Room `unitElevation` + `floorOffset` (e.g. +0.34m Bar Lounge `1.05b`, +0.60m `135_0f_001_raised`)
 * - `threshold_steps`, `straight`, and `quarter_turn_winder` stair ramp planes in `house.stairs`
 */
export function sampleFloorElevationDetail(
  house,
  x,
  z,
  floorId,
  activeUnit = 'all',
  currentFootY = null
) {
  if (!house || !Array.isArray(house.floors)) {
    return { elev: 0, t: 0, stair: null, room: null };
  }

  const floorData = house.floors.find(f => f.id === floorId) || house.floors[0];
  if (!floorData) {
    return { elev: 0, t: 0, stair: null, room: null };
  }

  const baseFloorElev = Number.isFinite(floorData.elevation) ? floorData.elevation : 0;
  const allRooms = floorData.rooms || [];
  const unitFilteredRooms =
    activeUnit && activeUnit !== 'all'
      ? allRooms.filter(r => !r.unitId || r.unitId === activeUnit)
      : allRooms;
  const candidateRooms = unitFilteredRooms.length > 0 ? unitFilteredRooms : allRooms;

  let matchedRoom = null;
  let roomElev = baseFloorElev;
  for (const r of candidateRooms) {
    if (pointInRoom(x, z, r)) {
      matchedRoom = r;
      const uElev = Number.isFinite(r.unitElevation) ? r.unitElevation : baseFloorElev;
      roomElev = uElev + (Number.isFinite(r.floorOffset) ? r.floorOffset : 0);
      break;
    }
  }

  const roomMap = buildRoomLookup(house);
  const stairs = (house.stairs || []).filter(s => {
    if (!s) return false;
    if (activeUnit && activeUnit !== 'all' && s.unitId && s.unitId !== activeUnit) return false;
    return s.fromFloor === floorId || s.toFloor === floorId;
  });

  const stairCandidates = [];
  const refFootY = Number.isFinite(currentFootY) ? currentFootY : roomElev;

  for (const stair of stairs) {
    const yFrom = Number.isFinite(stair.fromElevation)
      ? stair.fromElevation
      : getFloorBaseElevation(house, stair.fromFloor, stair.unitId);
    const yTo = Number.isFinite(stair.toElevation)
      ? stair.toElevation
      : getFloorBaseElevation(house, stair.toFloor || stair.fromFloor, stair.unitId);

    if (stair.kind === 'threshold_steps') {
      if (stair.fromFloor !== floorId) continue;
      const baseOffset = roomMap[stair.roomId]?.floorOffset || 0;
      let bestStepElev = null;
      for (const step of stair.stepsList || []) {
        if (!step?.pos || !step?.size) continue;
        const [sx, sz] = step.pos;
        const [sw, sh, sd] = step.size;
        if (Math.abs(x - sx) <= sw / 2 + 0.05 && Math.abs(z - sz) <= sd / 2 + 0.05) {
          const stepBottom = Number.isFinite(step.yBottom) ? step.yBottom : baseOffset;
          const topY = yFrom + stepBottom + sh;
          if (bestStepElev === null || topY > bestStepElev) {
            bestStepElev = topY;
          }
        }
      }
      if (bestStepElev !== null) {
        stairCandidates.push({ elev: bestStepElev, t: 0.5, stair, isThreshold: true });
      }
      continue;
    }

    if (stair.kind === 'straight' && stair.start && stair.end) {
      const sx = stair.start.x;
      const sz = stair.start.z;
      const ex = stair.end.x;
      const ez = stair.end.z;
      const dx = ex - sx;
      const dz = ez - sz;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-6) continue;
      const len = Math.sqrt(lenSq);
      const halfW = (stair.width ?? stair.stepWidth ?? 0.86) / 2;
      const tRaw = ((x - sx) * dx + (z - sz) * dz) / lenSq;
      const perp = Math.abs((x - sx) * (-dz / len) + (z - sz) * (dx / len));
      if (tRaw >= -0.08 && tRaw <= 1.08 && perp <= halfW + 0.08) {
        const t = Math.max(0, Math.min(1, tRaw));
        const elev = yFrom + t * (yTo - yFrom);
        stairCandidates.push({ elev, t, stair, isThreshold: false });
      }
      continue;
    }

    if (stair.kind === 'quarter_turn_winder') {
      const runs = stair.runs || {};
      const ls = runs.lowerStraight;
      const winders = Array.isArray(runs.winders) ? runs.winders : [];
      const us = runs.upperStraight;
      const lsCount = Math.max(0, Math.floor(Number(ls?.count) || 0));
      const winderCount = winders.length;
      const usCount = Math.max(0, Math.floor(Number(us?.count) || 0));
      const totalSteps = Math.max(1, lsCount + winderCount + usCount || Number(stair.steps) || 14);

      let matchedT = null;

      if (ls && lsCount > 0) {
        const halfW = (ls.width ?? stair.width ?? 0.82) / 2;
        const dirZ = Math.sign(ls.stepDz) || -1;
        const runLen = Math.max(0.12, (lsCount - 1) * Math.abs(ls.stepDz));
        const proj = ((z - ls.startZ) * dirZ) / runLen;
        if (Math.abs(x - ls.x) <= halfW + 0.08 && proj >= -0.15 && proj <= 1.08) {
          matchedT = Math.max(0, Math.min(1, proj)) * (lsCount / totalSteps);
        }
      }

      if (matchedT === null && winderCount > 0) {
        for (let wIdx = 0; wIdx < winderCount; wIdx++) {
          if (pointInPolygon(x, z, winders[wIdx])) {
            matchedT = (lsCount + wIdx + 0.5) / totalSteps;
            break;
          }
        }
      }

      if (matchedT === null && us && usCount > 0) {
        const halfW = (us.width ?? stair.width ?? 0.82) / 2;
        const dirX = Math.sign(us.stepDx) || 1;
        const runLen = Math.max(0.12, (usCount - 1) * Math.abs(us.stepDx));
        const proj = ((x - us.startX) * dirX) / runLen;

        let winderExitX = null;
        if (winderCount > 0) {
          for (const poly of winders) {
            if (!Array.isArray(poly)) continue;
            for (const pt of poly) {
              const wx = pt?.[0];
              if (!Number.isFinite(wx)) continue;
              if (winderExitX === null || (dirX > 0 ? wx > winderExitX : wx < winderExitX)) {
                winderExitX = wx;
              }
            }
          }
        }

        const gapDist = winderExitX !== null ? (us.startX - winderExitX) * dirX : 0;
        const minProj = -Math.max(0.25, gapDist > 0 ? (gapDist + 0.06) / runLen : 0.25);

        if (Math.abs(z - us.z) <= halfW + 0.08 && proj >= minProj && proj <= 1.15) {
          if (proj < 0) {
            if (winderCount > 0 && gapDist > 1e-4) {
              const distFromWinder = (x - winderExitX) * dirX;
              const frac = Math.max(0, Math.min(1, distFromWinder / gapDist));
              matchedT = (lsCount + winderCount - 0.5 + 0.5 * frac) / totalSteps;
            } else {
              matchedT = (lsCount + winderCount) / totalSteps;
            }
          } else {
            matchedT = (lsCount + winderCount + Math.min(1, proj) * usCount) / totalSteps;
          }
        }
      }

      if (matchedT === null && ls && lsCount > 0) {
        const halfW = (ls.width ?? stair.width ?? 0.82) / 2;
        const dirZ = Math.sign(ls.stepDz) || -1;
        const runLen = Math.max(0.12, (lsCount - 1) * Math.abs(ls.stepDz));
        const proj = ((z - ls.startZ) * dirZ) / runLen;
        if (Math.abs(x - ls.x) <= halfW + 0.08 && proj > 1.08 && proj <= 1.25) {
          matchedT = lsCount / totalSteps;
        }
      }

      if (matchedT === null && !ls && !us && stair.start && stair.end) {
        const sx = stair.start.x;
        const sz = stair.start.z;
        const ex = stair.end.x;
        const ez = stair.end.z;
        const dx = ex - sx;
        const dz = ez - sz;
        const lenSq = dx * dx + dz * dz;
        if (lenSq > 1e-6) {
          const len = Math.sqrt(lenSq);
          const halfW = (stair.width ?? stair.stepWidth ?? 0.82) / 2;
          const tRaw = ((x - sx) * dx + (z - sz) * dz) / lenSq;
          const perp = Math.abs((x - sx) * (-dz / len) + (z - sz) * (dx / len));
          if (tRaw >= -0.08 && tRaw <= 1.08 && perp <= halfW + 0.08) {
            matchedT = Math.max(0, Math.min(1, tRaw));
          }
        }
      }

      if (matchedT !== null) {
        matchedT = Math.max(0, Math.min(1, matchedT));
        const elev = yFrom + matchedT * (yTo - yFrom);
        stairCandidates.push({ elev, t: matchedT, stair, isThreshold: false });
      }
    }
  }

  if (stairCandidates.length > 0) {
    // Disambiguate overlapping multi-story stairs by closeness to current/floor foot elevation
    let best = null;
    let bestDist = Infinity;
    for (const c of stairCandidates) {
      const dist = Math.abs(c.elev - refFootY);
      const isCrossFloor = c.stair.fromFloor !== c.stair.toFloor;
      if (isCrossFloor && dist > 1.95 && c.stair.fromFloor !== floorId) continue;
      if (isCrossFloor && !Number.isFinite(currentFootY) && c.stair.fromFloor !== floorId && c.t < 0.5) {
        continue;
      }
      if (dist < bestDist) {
        bestDist = dist;
        best = c;
      }
    }
    if (best) {
      return { elev: best.elev, t: best.t, stair: best.stair, room: matchedRoom };
    }
  }

  return { elev: roomElev, t: 0, stair: null, room: matchedRoom };
}

export function sampleFloorElevation(house, x, z, floorId, activeUnit = 'all', currentFootY = null) {
  return sampleFloorElevationDetail(house, x, z, floorId, activeUnit, currentFootY).elev;
}

/**
 * 2D bounding-segment wall-sliding collision engine with dynamic door toggling,
 * room floorOffset elevation, and stair ramp traversal in Walk mode.
 * Rebuilt dynamically whenever walls or openings change.
 */
export class WalkController {
  constructor({
    camera,
    getFloor,
    getMode,
    getCollisionSegments,
    getHouse,
    getActiveUnit,
    onFloorChange,
    onActivity
  } = {}) {
    this.camera = camera;
    this.getFloor = getFloor;
    this.getMode = getMode;
    this.getCollisionSegments = getCollisionSegments;
    this.getHouse = typeof getHouse === 'function' ? getHouse : null;
    this.getActiveUnit = typeof getActiveUnit === 'function' ? getActiveUnit : null;
    this.onFloorChange = typeof onFloorChange === 'function' ? onFloorChange : null;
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
    this.eyeHeight = DEFAULT_EYE_HEIGHT;
    this.openDoors = new Map();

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

  setDoorPassable(wallId, openingId, isOpen) {
    if (!wallId || !openingId) return 0;
    const nextOpen = Boolean(isOpen);
    this.openDoors.set(`${wallId}::${openingId}`, nextOpen);

    const segments = this.getCollisionSegments?.() || [];
    let updated = 0;
    for (const seg of segments) {
      if (!seg || seg.wallId !== wallId || !openingIdMatches(seg.openingId, openingId)) continue;
      seg.passable = seg.alwaysPassable ? true : nextOpen;
      updated++;
    }
    return updated;
  }

  updateDoorStates(openDoorMap) {
    this.openDoors.clear();
    const lookup = openDoorMap instanceof Map ? openDoorMap : null;
    const obj = !lookup && openDoorMap && typeof openDoorMap === 'object' ? openDoorMap : null;

    if (lookup) {
      for (const [k, v] of lookup.entries()) {
        this.openDoors.set(String(k), Boolean(v));
      }
    } else if (obj) {
      for (const [k, v] of Object.entries(obj)) {
        if (Object.hasOwn(obj, k)) {
          this.openDoors.set(String(k), Boolean(v));
        }
      }
    }

    const segments = this.getCollisionSegments?.() || [];
    for (const seg of segments) {
      if (!seg?.openingId) continue;
      if (seg.alwaysPassable) {
        seg.passable = true;
        continue;
      }
      const compoundKey = seg.wallId ? `${seg.wallId}::${seg.openingId}` : seg.openingId;
      let matched = this.openDoors.get(compoundKey);
      if (matched === undefined) {
        matched = this.openDoors.get(seg.openingId);
      }
      if (matched === undefined && seg.wallId) {
        for (const [k, v] of this.openDoors.entries()) {
          if (k.startsWith(`${seg.wallId}::`)) {
            const candidateOp = k.slice(seg.wallId.length + 2);
            if (openingIdMatches(seg.openingId, candidateOp)) {
              matched = v;
              break;
            }
          }
        }
      }
      seg.passable = Boolean(matched);
    }
  }

  sampleFloorElevation(x, z, floorId = this.getFloor?.(), currentFootY = null) {
    const house = this.getHouse?.();
    const activeUnit = this.getActiveUnit?.() || 'all';
    return sampleFloorElevation(house, x, z, floorId, activeUnit, currentFootY);
  }

  teleportTo(x, z, floorId = this.getFloor?.()) {
    if (!this.camera || !Number.isFinite(x) || !Number.isFinite(z)) return null;
    const house = this.getHouse?.();
    const elev = house
      ? this.sampleFloorElevation(x, z, floorId)
      : (this.camera.position.y - this.eyeHeight);
    const nextY = elev + this.eyeHeight;
    this.camera.position.set(x, nextY, z);
    this.updateCamera();
    this.onActivity?.();
    return { x, y: nextY, z, floor: floorId };
  }

  collides(nx, nz, floorId) {
    const segments = this.getCollisionSegments?.() || [];
    const R = this.radius;
    for (const seg of segments) {
      if (seg.floor !== floorId) continue;
      if (seg.passable) continue;
      if (seg.wallId && seg.openingId && this.openDoors.size > 0) {
        const direct = this.openDoors.get(`${seg.wallId}::${seg.openingId}`);
        if (direct === true) continue;
      }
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

    // Walk-only elevation sampling & stair floor transitions (never modifies Interior presets)
    const house = this.getHouse?.();
    if (house && this.getMode() === 'walk') {
      const floorId = this.getFloor();
      const activeUnit = this.getActiveUnit?.() || 'all';
      const currentFootY = this.camera.position.y - this.eyeHeight;
      const sampled = sampleFloorElevationDetail(
        house,
        this.camera.position.x,
        this.camera.position.z,
        floorId,
        activeUnit,
        currentFootY
      );
      if (Number.isFinite(sampled.elev)) {
        const targetY = sampled.elev + this.eyeHeight;
        if (safeDt > 0) {
          const alpha = 1 - Math.exp(-12 * safeDt);
          this.camera.position.y += (targetY - this.camera.position.y) * alpha;
        }
      }
      if (
        sampled.stair &&
        sampled.stair.fromFloor &&
        sampled.stair.toFloor &&
        sampled.stair.fromFloor !== sampled.stair.toFloor
      ) {
        if (floorId === sampled.stair.fromFloor && sampled.t >= 0.72) {
          this.onFloorChange?.(sampled.stair.toFloor, sampled.stair);
        } else if (floorId === sampled.stair.toFloor && sampled.t <= 0.28) {
          this.onFloorChange?.(sampled.stair.fromFloor, sampled.stair);
        }
      }
    }

    this.updateCamera();
  }
}
