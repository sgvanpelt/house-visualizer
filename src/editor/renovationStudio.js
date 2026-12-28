import { MATERIAL_OPTIONS, normalizeMaterialKey } from '../materials/proceduralMaterials.js';
import { resolveWallMaterials } from '../scene/wallBuilder.js';
import { getUnitMeta } from '../data/composeEstate.js';
import { MAX_IMPORT_BYTES, parseSafeJson, validateHouseSnapshot } from '../utils/houseValidation.js';

const ALLOWED_OPENING_KEYS = new Set(['offset', 'width', 'height', 'sill']);
const DESIRED_OPENING_KEY_MAP = {
  offset: 'desiredOffset',
  width: 'desiredWidth',
  height: 'desiredHeight',
  sill: 'desiredSill'
};

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Update floor ceiling height for the active unit (or all units) without lowering
 * the shared floor.ceilingHeight below other units on the same floor.
 */
export function applyFloorCeilingHeight(house, floorId, activeUnit, newHeight) {
  const floor = (house?.floors || []).find(f => f.id === floorId);
  if (!floor) return null;
  const parsed = Number(newHeight);
  if (!Number.isFinite(parsed)) return null;
  const clamped = Math.max(1.0, Math.min(5.0, parsed));
  const isAll = !activeUnit || activeUnit === 'all';

  for (const r of floor.rooms || []) {
    if (isAll || (r.unitId || '1b') === activeUnit) {
      r.unitCeilingHeight = clamped;
    }
  }
  for (const w of house.walls || []) {
    if (w.floor === floorId && (isAll || (w.unitId || '1b') === activeUnit)) {
      w.height = clamped;
    }
  }
  for (const rc of house.exterior?.roofCaps || []) {
    if (rc.floor === floorId && (isAll || (rc.unitId || '1b') === activeUnit)) {
      rc.unitCeilingHeight = clamped;
    }
  }

  const rooms = floor.rooms || [];
  floor.ceilingHeight =
    rooms.length > 0
      ? Math.max(...rooms.map(r => r.unitCeilingHeight ?? floor.ceilingHeight))
      : clamped;
  return clamped;
}

/**
 * Read an opening field respecting preset overrides (`desired*` when preset !== 'current').
 */
export function getOpeningFieldValue(op, preset, key) {
  if (!op || !ALLOWED_OPENING_KEYS.has(key)) return undefined;
  if (preset && preset !== 'current') {
    const desKey = DESIRED_OPENING_KEY_MAP[key];
    if (op[desKey] !== undefined) return op[desKey];
  }
  return op[key];
}

/**
 * Write an opening field to `desired*` when preset !== 'current', or base field for 'current'.
 */
export function setOpeningFieldValue(op, preset, key, val) {
  if (!op || !ALLOWED_OPENING_KEYS.has(key)) return;
  if (preset && preset !== 'current') {
    const desKey = DESIRED_OPENING_KEY_MAP[key];
    op[desKey] = val;
  } else {
    op[key] = val;
  }
}

/**
 * Interactive Renovation Studio: wall selection, perpendicular sliding, coordinate/thickness edits,
 * remove/restore, Side A/B material finishes, opening CRUD, floor ceiling heights, undo/redo, JSON import/export.
 */
export class RenovationStudio {
  constructor({ state, baselineHouse, onChange, onToast }) {
    this.state = state;
    this.baselineHouse = baselineHouse;
    this.onChange = onChange;
    this.onToast = onToast;

    this.undoStack = [];
    this.redoStack = [];
    this.maxHistory = 40;

    this.drawerEl = document.getElementById('renovate-drawer');
    this.btnToggle = document.getElementById('btn-renovate');
    this.btnClose = document.getElementById('btn-close-drawer');
    this.btnUndo = document.getElementById('btn-undo');
    this.btnRedo = document.getElementById('btn-redo');

    this.bindUI();
  }

  pushHistory() {
    this.undoStack.push(deepClone(this.state.house));
    if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
    this.redoStack.length = 0;
    this.updateHistoryButtons();
  }

  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(deepClone(this.state.house));
    this.state.house = this.undoStack.pop();
    this.updateHistoryButtons();
    this.onChange();
    this.onToast('Undid last change');
  }

  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(deepClone(this.state.house));
    this.state.house = this.redoStack.pop();
    this.updateHistoryButtons();
    this.onChange();
    this.onToast('Redid change');
  }

  updateHistoryButtons() {
    if (this.btnUndo) this.btnUndo.disabled = this.undoStack.length === 0;
    if (this.btnRedo) this.btnRedo.disabled = this.redoStack.length === 0;
  }

  toggleDrawer(force) {
    this.state.renovateOpen = typeof force === 'boolean' ? force : !this.state.renovateOpen;
    this.drawerEl.classList.toggle('closed', !this.state.renovateOpen);
    this.btnToggle.classList.toggle('cyan-active', this.state.renovateOpen);
    if (!this.state.renovateOpen && this.state.selectedWallId) {
      this.state.selectedWallId = null;
      this.onChange('select');
    } else if (this.state.renovateOpen) {
      this.refreshUI();
    }
  }

  selectWall(wallId) {
    this.state.selectedWallId = wallId;
    if (wallId && !this.state.renovateOpen) {
      this.toggleDrawer(true);
    }
    this.onChange('select');
  }

  getSelectedWall() {
    return this.state.house.walls.find(w => w.id === this.state.selectedWallId) || null;
  }

  renderFloorCeilings() {
    const ceilList = document.getElementById('floor-ceilings-list');
    if (!ceilList) return;
    ceilList.replaceChildren();
    const um = getUnitMeta(this.state.house, this.state.activeUnit);
    const visibleFloors = (this.state.house?.floors || []).filter(
      f => !um || um.floors.includes(f.id)
    );
    for (const f of visibleFloors) {
      const row = document.createElement('div');
      row.className = 'field-row';
      const lbl = document.createElement('span');
      lbl.textContent = `${f.label || f.id} Height (m)`;
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = '0.05';
      inp.min = '1.0';
      inp.max = '5.0';
      inp.id = `inp-ceil-${f.id}`;
      const unitRoom =
        this.state.activeUnit && this.state.activeUnit !== 'all'
          ? (f.rooms || []).find(r => (r.unitId || '1b') === this.state.activeUnit)
          : null;
      const displayVal = unitRoom?.unitCeilingHeight ?? f.ceilingHeight;
      inp.value = Number(displayVal).toFixed(2);
      inp.onchange = () => {
        const val = parseFloat(inp.value);
        if (!Number.isFinite(val)) return;
        this.pushHistory();
        applyFloorCeilingHeight(this.state.house, f.id, this.state.activeUnit, val);
        this.onChange();
      };
      row.append(lbl, inp);
      ceilList.appendChild(row);
    }
  }

  refreshUI() {
    this.updateHistoryButtons();
    this.renderFloorCeilings();

    const wall = this.getSelectedWall();
    const noMsg = document.getElementById('no-wall-msg');
    const ctrls = document.getElementById('wall-controls');

    if (!wall) {
      noMsg.style.display = 'block';
      ctrls.style.display = 'none';
      return;
    }

    noMsg.style.display = 'none';
    ctrls.style.display = 'flex';
    const unitTag = wall.unitId ? `[${wall.unitId}] ` : '';
    document.getElementById('sel-wall-name').textContent = `${unitTag}${wall.name || wall.id} (${wall.floor})`;

    const remBtn = document.getElementById('btn-toggle-wall-removed');
    remBtn.textContent = wall.removed ? 'Restore Wall' : 'Remove Wall';
    remBtn.classList.toggle('danger', !wall.removed);

    document.getElementById('inp-wall-x1').value = wall.x1.toFixed(2);
    document.getElementById('inp-wall-z1').value = wall.z1.toFixed(2);
    document.getElementById('inp-wall-x2').value = wall.x2.toFixed(2);
    document.getElementById('inp-wall-z2').value = wall.z2.toFixed(2);
    document.getElementById('inp-wall-thick').value = (wall.thickness || 0.14).toFixed(2);

    const { matA, matB } = resolveWallMaterials(wall, this.state.house, this.state.preset);
    const fillSelect = (elId, currentVal) => {
      const sel = document.getElementById(elId);
      const normVal = normalizeMaterialKey(currentVal);
      sel.replaceChildren();
      for (const [k, lbl] of MATERIAL_OPTIONS) {
        const opt = document.createElement('option');
        opt.value = k;
        opt.textContent = lbl;
        if (k === normVal) opt.selected = true;
        sel.appendChild(opt);
      }
    };
    fillSelect('sel-wall-matA', matA);
    fillSelect('sel-wall-matB', matB);

    const list = document.getElementById('openings-list');
    list.replaceChildren();
    (wall.openings || []).forEach((op, idx) => {
      const div = document.createElement('div');
      div.className = 'opening-item';

      const head = document.createElement('div');
      head.className = 'opening-head';
      const titleSpan = document.createElement('span');
      const safeType = ['door', 'window', 'passage'].includes(op.type) ? op.type : 'opening';
      titleSpan.textContent = `${safeType.toUpperCase()} #${idx + 1}`;
      const delBtn = document.createElement('button');
      delBtn.className = 'btn btn-sm danger';
      delBtn.textContent = 'Delete';
      delBtn.onclick = () => {
        this.pushHistory();
        wall.openings.splice(idx, 1);
        this.onChange();
      };
      head.append(titleSpan, delBtn);

      const grid = document.createElement('div');
      grid.className = 'opening-grid';
      const fields = [
        ['Offset (m)', 'offset', Number(getOpeningFieldValue(op, this.state.preset, 'offset'))],
        ['Width (m)', 'width', Number(getOpeningFieldValue(op, this.state.preset, 'width'))],
        ['Height (m)', 'height', Number(getOpeningFieldValue(op, this.state.preset, 'height'))]
      ];
      if (safeType === 'window') {
        fields.push(['Sill (m)', 'sill', Number(getOpeningFieldValue(op, this.state.preset, 'sill') ?? 0.85)]);
      }

      for (const [labelText, key, rawVal] of fields) {
        const label = document.createElement('label');
        label.textContent = labelText;
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.step = '0.05';
        inp.min = '0';
        inp.max = '500';
        inp.value = Number.isFinite(rawVal) ? rawVal.toFixed(2) : '0.50';
        inp.dataset.k = key;
        inp.onchange = () => {
          const fieldKey = inp.dataset.k;
          if (!ALLOWED_OPENING_KEYS.has(fieldKey)) return;
          const num = parseFloat(inp.value);
          if (!Number.isFinite(num)) return;
          this.pushHistory();
          const minVal = fieldKey === 'sill' ? 0 : 0.05;
          setOpeningFieldValue(
            op,
            this.state.preset,
            fieldKey,
            Math.max(minVal, Math.min(500, num))
          );
          this.onChange();
        };
        label.appendChild(inp);
        grid.appendChild(label);
      }

      div.append(head, grid);
      list.appendChild(div);
    });
  }

  slideSelectedWall(delta) {
    const wall = this.getSelectedWall();
    if (!wall) return;
    const len = Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1);
    if (len < 0.05) return;

    this.pushHistory();
    const nx = -(wall.z2 - wall.z1) / len;
    const nz = (wall.x2 - wall.x1) / len;
    wall.x1 = Number((wall.x1 + nx * delta).toFixed(3));
    wall.x2 = Number((wall.x2 + nx * delta).toFixed(3));
    wall.z1 = Number((wall.z1 + nz * delta).toFixed(3));
    wall.z2 = Number((wall.z2 + nz * delta).toFixed(3));
    this.onChange();
  }

  addOpening(type) {
    const wall = this.getSelectedWall();
    if (!wall) return;

    this.pushHistory();
    const len = Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1);
    const width = Math.min(0.9, Math.max(0.45, len * 0.4));
    wall.openings = wall.openings || [];
    wall.openings.push({
      id: `op_${Date.now()}`,
      type,
      offset: Number(Math.max(0.15, (len - width) / 2).toFixed(2)),
      width: Number(width.toFixed(2)),
      sill: type === 'window' ? 0.85 : 0,
      height: type === 'window' ? 1.25 : 2.08,
      style: type === 'door' ? 'flush_white' : 'standard'
    });
    this.onChange();
  }

  bindUI() {
    this.btnToggle.onclick = () => this.toggleDrawer();
    this.btnClose.onclick = () => this.toggleDrawer(false);
    this.btnUndo.onclick = () => this.undo();
    this.btnRedo.onclick = () => this.redo();

    // Keyboard shortcuts for Undo/Redo
    window.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        if (this.undoStack.length) {
          e.preventDefault();
          this.undo();
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        if (this.redoStack.length) {
          e.preventDefault();
          this.redo();
        }
      }
    });

    // Dynamic floor ceiling heights container
    this.renderFloorCeilings();

    // Wall actions
    document.getElementById('btn-toggle-wall-removed').onclick = () => {
      const wall = this.getSelectedWall();
      if (!wall) return;
      this.pushHistory();
      wall.removed = !wall.removed;
      this.onChange();
    };

    document.getElementById('btn-slide-neg').onclick = () => this.slideSelectedWall(-0.1);
    document.getElementById('btn-slide-pos').onclick = () => this.slideSelectedWall(0.1);

    ['x1', 'z1', 'x2', 'z2'].forEach(coord => {
      document.getElementById(`inp-wall-${coord}`).onchange = e => {
        const wall = this.getSelectedWall();
        const val = parseFloat(e.target.value);
        if (!wall || !Number.isFinite(val)) return;
        this.pushHistory();
        wall[coord] = Number(Math.max(-500, Math.min(500, val)).toFixed(3));
        this.onChange();
      };
    });

    document.getElementById('inp-wall-thick').onchange = e => {
      const wall = this.getSelectedWall();
      if (!wall) return;
      this.pushHistory();
      wall.thickness = Math.max(0.06, Math.min(0.45, parseFloat(e.target.value) || 0.14));
      this.onChange();
    };

    document.getElementById('sel-wall-matA').onchange = e => {
      const wall = this.getSelectedWall();
      if (!wall) return;
      this.pushHistory();
      wall.sideA = e.target.value;
      wall.manualMatA = e.target.value;
      this.onChange();
    };

    document.getElementById('sel-wall-matB').onchange = e => {
      const wall = this.getSelectedWall();
      if (!wall) return;
      this.pushHistory();
      wall.sideB = e.target.value;
      wall.manualMatB = e.target.value;
      this.onChange();
    };

    document.getElementById('btn-add-door').onclick = () => this.addOpening('door');
    document.getElementById('btn-add-win').onclick = () => this.addOpening('window');
    document.getElementById('btn-add-pass').onclick = () => this.addOpening('passage');

    // JSON Export / Import / Reset
    document.getElementById('btn-export-json').onclick = () => {
      const payload = { ...this.state.house, activePreset: this.state.preset };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'dutch-bovenwoning-design.json';
      a.rel = 'noopener';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.onToast('Exported houseData JSON');
    };

    const fileInp = document.getElementById('file-import-json');
    document.getElementById('btn-import-json').onclick = () => fileInp.click();
    fileInp.onchange = e => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > MAX_IMPORT_BYTES) {
        this.onToast('JSON file exceeds 5 MB limit');
        fileInp.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => {
        this.onToast('Failed to read JSON file');
        fileInp.value = '';
      };
      reader.onload = () => {
        try {
          const parsed = parseSafeJson(reader.result);
          const check = validateHouseSnapshot(parsed);
          if (!check.ok) {
            this.onToast(`Invalid JSON: ${check.error}`);
            return;
          }
          const validated = check.data;
          this.pushHistory();
          if (!Array.isArray(validated.stairs) || validated.stairs.some(s => !s?.kind)) {
            validated.stairs = deepClone(this.baselineHouse.stairs || []);
          }
          if (!Array.isArray(validated.fixtures)) {
            validated.fixtures = deepClone(this.baselineHouse.fixtures || []);
          }
          if (!validated.planOverlays) {
            validated.planOverlays = deepClone(this.baselineHouse.planOverlays || {});
          }
          if (!validated.exterior) {
            validated.exterior = deepClone(this.baselineHouse.exterior || {});
          }
          if (!Array.isArray(validated.exteriorPresets) || validated.exteriorPresets.length === 0) {
            validated.exteriorPresets = deepClone(this.baselineHouse.exteriorPresets || []);
          }
          if (!Array.isArray(validated.cameraPresets) || validated.cameraPresets.length === 0) {
            validated.cameraPresets = deepClone(this.baselineHouse.cameraPresets || []);
          }
          if (!validated.renovationPresets) {
            validated.renovationPresets = deepClone(this.baselineHouse.renovationPresets || {});
          }
          // Backfill v1.2 per-room metadata when importing legacy v1.1.0 snapshots
          const baseRooms = new Map();
          for (const bf of this.baselineHouse.floors || []) {
            for (const br of bf.rooms || []) baseRooms.set(br.id, br);
          }
          for (const f of validated.floors) {
            for (const r of f.rooms || []) {
              const br = baseRooms.get(r.id);
              if (!br) continue;
              if (r.planFill === undefined && br.planFill !== undefined) r.planFill = deepClone(br.planFill);
              if (r.hasCeilingSlab === undefined && br.hasCeilingSlab !== undefined) r.hasCeilingSlab = br.hasCeilingSlab;
              if (r.ceilingLight === undefined && br.ceilingLight !== undefined) r.ceilingLight = deepClone(br.ceilingLight);
            }
          }
          this.state.house = validated;
          if (validated.activePreset === 'current' || validated.activePreset === 'desired') {
            this.state.preset = validated.activePreset;
          }
          this.state.selectedWallId = null;
          this.onChange();
          this.onToast('Imported houseData JSON');
        } catch (err) {
          this.onToast(err instanceof Error && err.message === 'Forbidden property in JSON file'
            ? 'Rejected JSON containing forbidden properties'
            : 'Invalid JSON file');
        }
      };
      reader.readAsText(file);
      fileInp.value = '';
    };

    document.getElementById('btn-reset-house').onclick = () => {
      this.pushHistory();
      this.state.house = deepClone(this.baselineHouse);
      this.state.selectedWallId = null;
      this.onChange();
      this.onToast('Reset to baseline houseData.json');
    };
  }
}
