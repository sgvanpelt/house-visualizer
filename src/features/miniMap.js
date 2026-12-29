const SVG_NS = 'http://www.w3.org/2000/svg';

function isActiveInPreset(item, preset) {
  return !item?.presetOnly || !preset || item.presetOnly === preset;
}

export function isPointInRoom(x, z, room, margin = 0) {
  if (!room || !Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (Array.isArray(room.polygon) && room.polygon.length >= 3) {
    let inside = false;
    const poly = room.polygon;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0];
      const zi = poly[i][1];
      const xj = poly[j][0];
      const zj = poly[j][1];
      const intersect =
        zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }
  if (room.bounds) {
    const { x1, z1, x2, z2 } = room.bounds;
    return x >= x1 - margin && x <= x2 + margin && z >= z1 - margin && z <= z2 + margin;
  }
  return false;
}

export function findRoomAtPoint(rooms, x, z, margin = 0.05) {
  if (!Array.isArray(rooms)) return null;
  for (const room of rooms) {
    if (isPointInRoom(x, z, room, 0)) return room;
  }
  if (margin > 0) {
    for (const room of rooms) {
      if (isPointInRoom(x, z, room, margin)) return room;
    }
  }
  return null;
}

export function computeMiniMapTransform(house, floorId, activeUnit = 'all', size = 200, padMeters = 0.65) {
  const floorData = house?.floors?.find(f => f.id === floorId);
  const matchesUnit = item => activeUnit === 'all' || !item?.unitId || item.unitId === activeUnit;
  const rooms = (floorData?.rooms || []).filter(matchesUnit);
  const walls = (house?.walls || []).filter(w => w.floor === floorId && matchesUnit(w));

  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;

  const expand = (x, z) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };

  for (const r of rooms) {
    if (Array.isArray(r.polygon)) {
      for (const [px, pz] of r.polygon) expand(px, pz);
    } else if (r.bounds) {
      expand(r.bounds.x1, r.bounds.z1);
      expand(r.bounds.x2, r.bounds.z2);
    }
  }

  for (const w of walls) {
    expand(w.x1, w.z1);
    expand(w.x2, w.z2);
  }

  if (!Number.isFinite(minX)) {
    const unitMeta = activeUnit !== 'all' ? (house?.unitsMeta || []).find(u => u.id === activeUnit) : null;
    const b = unitMeta?.bounds || house?.estateBounds || { x1: 0, z1: 0, x2: 6.2, z2: 6.4 };
    minX = b.x1;
    minZ = b.z1;
    maxX = b.x2;
    maxZ = b.z2;
  }

  const worldW = Math.max(1, maxX - minX + padMeters * 2);
  const worldH = Math.max(1, maxZ - minZ + padMeters * 2);
  const scale = size / Math.max(worldW, worldH);
  const cxWorld = (minX + maxX) / 2;
  const czWorld = (minZ + maxZ) / 2;
  const half = size / 2;

  return {
    size,
    scale,
    cxWorld,
    czWorld,
    half,
    minX,
    minZ,
    maxX,
    maxZ
  };
}

export function worldToMiniMap(wx, wz, transform) {
  return [
    transform.half + (wx - transform.cxWorld) * transform.scale,
    transform.half + (wz - transform.czWorld) * transform.scale
  ];
}

export function miniMapToWorld(sx, sy, transform) {
  return [
    transform.cxWorld + (sx - transform.half) / transform.scale,
    transform.czWorld + (sy - transform.half) / transform.scale
  ];
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function resolveCameraPose(cam) {
  if (!cam || typeof cam !== 'object') return null;

  let x = null;
  let z = null;
  if (Number.isFinite(cam.x) && Number.isFinite(cam.z)) {
    x = cam.x;
    z = cam.z;
  } else if (cam.position && Number.isFinite(cam.position.x) && Number.isFinite(cam.position.z)) {
    x = cam.position.x;
    z = cam.position.z;
  } else if (Array.isArray(cam.pos) && Number.isFinite(cam.pos[0]) && Number.isFinite(cam.pos[2])) {
    x = cam.pos[0];
    z = cam.pos[2];
  }
  if (x === null || z === null) return null;

  let fx = 0;
  let fz = -1;
  if (Number.isFinite(cam.yaw)) {
    fx = -Math.sin(cam.yaw);
    fz = -Math.cos(cam.yaw);
  } else if (Array.isArray(cam.lookAt) && cam.lookAt.length >= 3) {
    const dx = cam.lookAt[0] - x;
    const dz = cam.lookAt[2] - z;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) {
      fx = dx / len;
      fz = dz / len;
    }
  } else if (cam.dir && Number.isFinite(cam.dir.x) && Number.isFinite(cam.dir.z)) {
    const len = Math.hypot(cam.dir.x, cam.dir.z);
    if (len > 1e-4) {
      fx = cam.dir.x / len;
      fz = cam.dir.z / len;
    }
  }

  const fovDeg = Number.isFinite(cam.fov) ? Math.max(20, Math.min(130, cam.fov)) : 66;
  return { x, z, fx, fz, fovDeg };
}

/**
 * Collapsible corner 2D mini-map for Interior & Walk modes.
 * Renders active floor rooms, walls, live camera dot + directional FOV cone,
 * and supports tap-to-teleport inside any room using safe DOM APIs only.
 */
export function createMiniMapController({
  containerEl,
  getHouse,
  getFloor,
  getActiveUnit,
  getCameraState,
  getPreset,
  onTeleport
} = {}) {
  let collapsed = false;
  let visible = false;
  let currentTransform = computeMiniMapTransform(null, '1F', 'all');
  let activeRooms = [];

  let headerEl = null;
  let titleEl = null;
  let toggleBtn = null;
  let bodyEl = null;
  let svgEl = null;
  let roomsLayer = null;
  let wallsLayer = null;
  let cameraLayer = null;
  let coneEl = null;
  let dotEl = null;

  let pointerDownPos = null;

  const ensureDom = () => {
    if (!containerEl || typeof document === 'undefined' || svgEl) return;
    containerEl.replaceChildren();
    containerEl.classList.add('minimap-card');

    headerEl = document.createElement('div');
    headerEl.className = 'minimap-header';

    titleEl = document.createElement('span');
    titleEl.className = 'minimap-title';
    titleEl.textContent = 'Mini-Map';

    toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'minimap-toggle-btn';
    toggleBtn.setAttribute('aria-label', 'Toggle Mini-Map');
    toggleBtn.setAttribute('aria-expanded', 'true');
    toggleBtn.textContent = '−';
    toggleBtn.addEventListener('click', e => {
      e.stopPropagation();
      toggleCollapsed();
    });

    headerEl.append(titleEl, toggleBtn);

    bodyEl = document.createElement('div');
    bodyEl.className = 'minimap-body';

    svgEl = createSvgEl('svg', {
      viewBox: '0 0 200 200',
      class: 'minimap-svg',
      role: 'img',
      'aria-label': 'Floor Mini-Map — tap a room to teleport'
    });

    roomsLayer = createSvgEl('g', { class: 'minimap-rooms' });
    wallsLayer = createSvgEl('g', { class: 'minimap-walls' });
    cameraLayer = createSvgEl('g', { class: 'minimap-camera', 'pointer-events': 'none' });

    coneEl = createSvgEl('polygon', {
      class: 'minimap-fov-cone',
      fill: 'rgba(6, 182, 212, 0.28)',
      stroke: 'rgba(6, 182, 212, 0.65)',
      'stroke-width': '1'
    });
    dotEl = createSvgEl('circle', {
      class: 'minimap-cam-dot',
      r: '4.5',
      fill: '#06b6d4',
      stroke: '#ffffff',
      'stroke-width': '1.8'
    });
    cameraLayer.append(coneEl, dotEl);

    svgEl.append(roomsLayer, wallsLayer, cameraLayer);
    bodyEl.appendChild(svgEl);
    containerEl.append(headerEl, bodyEl);

    svgEl.addEventListener('pointerdown', onSvgPointerDown);
    svgEl.addEventListener('click', onSvgClick);
  };

  const clientToWorld = (clientX, clientY) => {
    if (!svgEl || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    const rect = svgEl.getBoundingClientRect();
    const rw = rect.width > 0 ? rect.width : currentTransform.size;
    const rh = rect.height > 0 ? rect.height : currentTransform.size;
    const size = currentTransform.size;
    const scalePx = Math.min(rw / size, rh / size);
    const renderedW = size * scalePx;
    const renderedH = size * scalePx;
    const offsetX = rect.left + (rw - renderedW) / 2;
    const offsetY = rect.top + (rh - renderedH) / 2;
    const sx = (clientX - offsetX) / (scalePx || 1);
    const sy = (clientY - offsetY) / (scalePx || 1);
    return miniMapToWorld(sx, sy, currentTransform);
  };

  const onSvgPointerDown = e => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  const onSvgClick = e => {
    if (pointerDownPos && Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) >= 8) {
      pointerDownPos = null;
      return;
    }
    pointerDownPos = null;
    const worldPt = clientToWorld(e.clientX, e.clientY);
    if (!worldPt) return;
    const [wx, wz] = worldPt;
    const hitRoom = findRoomAtPoint(activeRooms, wx, wz, 0.05);
    if (!hitRoom) return;
    onTeleport?.(Number(wx.toFixed(3)), Number(wz.toFixed(3)), hitRoom);
    updateCameraCone();
  };

  const toggleCollapsed = forceState => {
    collapsed = typeof forceState === 'boolean' ? forceState : !collapsed;
    if (containerEl) {
      containerEl.classList.toggle('collapsed', collapsed);
    }
    if (bodyEl) {
      bodyEl.classList.toggle('hidden', collapsed);
    }
    if (toggleBtn) {
      toggleBtn.textContent = collapsed ? '+' : '−';
      toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
    return collapsed;
  };

  const setVisible = nextVisible => {
    visible = Boolean(nextVisible);
    if (containerEl) {
      containerEl.classList.toggle('hidden', !visible);
      containerEl.setAttribute('aria-hidden', visible ? 'false' : 'true');
    }
    if (visible) {
      render();
    }
  };

  const updateCameraCone = () => {
    if (!svgEl || !coneEl || !dotEl) return;
    const pose = resolveCameraPose(getCameraState?.());
    if (!pose) {
      coneEl.setAttribute('points', '');
      dotEl.setAttribute('cx', '-100');
      dotEl.setAttribute('cy', '-100');
      return;
    }

    const [px, py] = worldToMiniMap(pose.x, pose.z, currentTransform);
    dotEl.setAttribute('cx', px.toFixed(2));
    dotEl.setAttribute('cy', py.toFixed(2));

    const coneLen = Math.max(16, Math.min(34, currentTransform.scale * 1.9));
    const halfFov = (pose.fovDeg * Math.PI) / 360;
    const baseAngle = Math.atan2(pose.fz, pose.fx);
    const leftAngle = baseAngle - halfFov;
    const rightAngle = baseAngle + halfFov;

    const lx = px + Math.cos(leftAngle) * coneLen;
    const ly = py + Math.sin(leftAngle) * coneLen;
    const rx = px + Math.cos(rightAngle) * coneLen;
    const ry = py + Math.sin(rightAngle) * coneLen;

    coneEl.setAttribute(
      'points',
      `${px.toFixed(2)},${py.toFixed(2)} ${lx.toFixed(2)},${ly.toFixed(2)} ${rx.toFixed(2)},${ry.toFixed(2)}`
    );
  };

  const render = () => {
    ensureDom();
    const house = getHouse?.();
    const floorId = getFloor?.();
    const activeUnit = getActiveUnit?.() ?? 'all';
    const preset = getPreset?.() ?? house?.activePreset ?? 'current';

    currentTransform = computeMiniMapTransform(house, floorId, activeUnit, 200, 0.65);

    const floorData = house?.floors?.find(f => f.id === floorId);
    const matchesUnit = item => activeUnit === 'all' || !item?.unitId || item.unitId === activeUnit;
    activeRooms = (floorData?.rooms || []).filter(matchesUnit);
    const walls = (house?.walls || []).filter(
      w => w.floor === floorId && !w.removed && isActiveInPreset(w, preset) && matchesUnit(w)
    );

    if (titleEl) {
      const unitLabel = activeUnit === 'all' ? 'All' : activeUnit;
      titleEl.textContent = `${unitLabel} · ${floorId || ''}`.trim();
    }

    if (!svgEl || !roomsLayer || !wallsLayer) return;

    roomsLayer.replaceChildren();
    wallsLayer.replaceChildren();

    for (const r of activeRooms) {
      if (Array.isArray(r.polygon) && r.polygon.length >= 3) {
        const pts = r.polygon
          .map(([rx, rz]) => {
            const [sx, sy] = worldToMiniMap(rx, rz, currentTransform);
            return `${sx.toFixed(2)},${sy.toFixed(2)}`;
          })
          .join(' ');
        roomsLayer.appendChild(
          createSvgEl('polygon', {
            points: pts,
            fill: '#f1f5f9',
            stroke: '#cbd5e1',
            'stroke-width': '1',
            'data-room-id': r.id || ''
          })
        );
      } else if (r.bounds) {
        const [x1, y1] = worldToMiniMap(r.bounds.x1, r.bounds.z1, currentTransform);
        const [x2, y2] = worldToMiniMap(r.bounds.x2, r.bounds.z2, currentTransform);
        roomsLayer.appendChild(
          createSvgEl('rect', {
            x: Math.min(x1, x2).toFixed(2),
            y: Math.min(y1, y2).toFixed(2),
            width: Math.max(1, Math.abs(x2 - x1)).toFixed(2),
            height: Math.max(1, Math.abs(y2 - y1)).toFixed(2),
            fill: '#f1f5f9',
            stroke: '#cbd5e1',
            'stroke-width': '1',
            'data-room-id': r.id || ''
          })
        );
      }
    }

    for (const w of walls) {
      const [wx1, wy1] = worldToMiniMap(w.x1, w.z1, currentTransform);
      const [wx2, wy2] = worldToMiniMap(w.x2, w.z2, currentTransform);
      const sw = Math.max(1.5, (w.thickness || 0.14) * currentTransform.scale);
      wallsLayer.appendChild(
        createSvgEl('line', {
          x1: wx1.toFixed(2),
          y1: wy1.toFixed(2),
          x2: wx2.toFixed(2),
          y2: wy2.toFixed(2),
          stroke: w.exterior ? '#0f172a' : '#475569',
          'stroke-width': sw.toFixed(2),
          'stroke-linecap': 'square'
        })
      );

      // Show door/passage gaps clearly on the mini-map
      const len = Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
      if (len >= 0.05) {
        const ux = (w.x2 - w.x1) / len;
        const uz = (w.z2 - w.z1) / len;
        for (const op of (w.openings || []).filter(o => isActiveInPreset(o, preset))) {
          const opType = preset === 'desired' && op.desiredType ? op.desiredType : op.type;
          if (opType !== 'door' && opType !== 'passage') continue;
          const off = preset === 'desired' && op.desiredOffset !== undefined ? op.desiredOffset : op.offset;
          const ow = preset === 'desired' && op.desiredWidth !== undefined ? op.desiredWidth : op.width;
          const [ox1, oy1] = worldToMiniMap(w.x1 + ux * off, w.z1 + uz * off, currentTransform);
          const [ox2, oy2] = worldToMiniMap(w.x1 + ux * (off + ow), w.z1 + uz * (off + ow), currentTransform);
          wallsLayer.appendChild(
            createSvgEl('line', {
              x1: ox1.toFixed(2),
              y1: oy1.toFixed(2),
              x2: ox2.toFixed(2),
              y2: oy2.toFixed(2),
              stroke: opType === 'passage' ? '#e2e8f0' : '#38bdf8',
              'stroke-width': (sw + 0.6).toFixed(2),
              'pointer-events': 'none'
            })
          );
        }
      }
    }

    updateCameraCone();
  };

  const destroy = () => {
    if (svgEl) {
      svgEl.removeEventListener('pointerdown', onSvgPointerDown);
      svgEl.removeEventListener('click', onSvgClick);
    }
    if (containerEl) {
      containerEl.replaceChildren();
    }
    svgEl = null;
    roomsLayer = null;
    wallsLayer = null;
    cameraLayer = null;
    coneEl = null;
    dotEl = null;
  };

  ensureDom();

  return {
    render,
    updateCameraCone,
    toggleCollapsed,
    isCollapsed: () => collapsed,
    setVisible,
    isVisible: () => visible,
    getTransform: () => currentTransform,
    destroy
  };
}
