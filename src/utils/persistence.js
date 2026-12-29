import { estateManifest, mergeUnitIntoHouse } from '../data/composeEstate.js';
import { parseSafeJson, validateHouseSnapshot } from './houseValidation.js';

export const AUTOSAVE_STORAGE_KEY = 'dutch-townhouse-autosave-v1';

const VALID_UNITS = new Set(['all', '135', '1a', '1b', '1c']);
const VALID_MODES = new Set(['plan', '3d', 'interior', 'walk', 'exterior']);
const VALID_FLOOR_RE = /^-?\d{1,2}F$/;
const VALID_TOKEN_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const DANGEROUS_TOKENS = new Set(['__proto__', 'constructor', 'prototype']);

function getDefaultStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizeUnit(val) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return VALID_UNITS.has(trimmed) ? trimmed : null;
}

function sanitizeMode(val) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return VALID_MODES.has(trimmed) ? trimmed : null;
}

function sanitizeFloor(val) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return VALID_FLOOR_RE.test(trimmed) ? trimmed : null;
}

function sanitizeToken(val) {
  if (typeof val === 'number' && Number.isInteger(val) && val >= 0) {
    return String(val);
  }
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || DANGEROUS_TOKENS.has(trimmed)) return null;
  return VALID_TOKEN_RE.test(trimmed) ? trimmed : null;
}

/**
 * Parse URL deep-link query parameters safely.
 */
export function parseDeepLinkParams(
  search = typeof window !== 'undefined' ? window.location.search : ''
) {
  const params = new URLSearchParams(typeof search === 'string' ? search : '');
  const rawCam = params.get('cam');
  let cam = null;
  if (rawCam !== null) {
    const trimmed = rawCam.trim();
    if (/^\d+$/.test(trimmed)) {
      cam = Number(trimmed);
    } else {
      cam = sanitizeToken(trimmed);
    }
  }

  return {
    unit: sanitizeUnit(params.get('unit')),
    mode: sanitizeMode(params.get('mode')),
    floor: sanitizeFloor(params.get('floor')),
    scenario: sanitizeToken(params.get('scenario') ?? params.get('preset')),
    cam
  };
}

/**
 * Synchronize URL query parameters via window.history.replaceState without reloading
 * or persisting invalid values.
 */
export function syncDeepLinkUrl({ unit, mode, floor, scenario, cam } = {}) {
  if (
    typeof window === 'undefined' ||
    !window.history ||
    typeof window.history.replaceState !== 'function' ||
    !window.location
  ) {
    return null;
  }

  const params = new URLSearchParams(window.location.search || '');
  params.delete('preset');

  const applyParam = (key, val) => {
    if (val === null || val === undefined || val === '') {
      params.delete(key);
    } else {
      params.set(key, String(val));
    }
  };

  applyParam('unit', sanitizeUnit(unit));
  applyParam('mode', sanitizeMode(mode));
  applyParam('floor', sanitizeFloor(floor));
  applyParam('scenario', sanitizeToken(scenario));
  applyParam('cam', sanitizeToken(cam));

  const nextSearch = params.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash || ''}`;
  const currentUrl = `${window.location.pathname}${window.location.search || ''}${window.location.hash || ''}`;

  if (nextUrl !== currentUrl) {
    window.history.replaceState(null, '', nextUrl);
  }
  return nextUrl;
}

/**
 * Share current deep-link via Web Share API, falling back to clipboard copy.
 */
export async function shareOrCopyLink({ title, url } = {}) {
  const shareUrl = url || (typeof window !== 'undefined' ? window.location.href : '');
  const shareTitle = title || 'Dutch Townhouse Row Visualizer';

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: shareTitle, url: shareUrl });
      return { ok: true, method: 'share', url: shareUrl };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { ok: false, aborted: true, method: 'share', url: shareUrl };
      }
      // Fall through to clipboard fallback on non-abort share errors
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(shareUrl);
      return { ok: true, method: 'clipboard', url: shareUrl };
    } catch {
      return { ok: false, method: 'clipboard', url: shareUrl };
    }
  }

  return { ok: false, method: 'none', url: shareUrl };
}

function attachLoadedUnitsSet(house) {
  if (!house || typeof house !== 'object') return house;
  if (!(house.loadedUnits instanceof Set)) {
    const ids = Array.isArray(house.unitsMeta) ? house.unitsMeta.map(u => u.id) : [];
    Object.defineProperty(house, 'loadedUnits', {
      value: new Set(ids),
      writable: true,
      enumerable: false,
      configurable: true
    });
  }
  return house;
}

/**
 * Load and validate an autosaved snapshot from localStorage.
 * Returns null if absent, corrupt, or invalid.
 */
export function loadAutosaveSnapshot(storage = getDefaultStorage()) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const raw = storage.getItem(AUTOSAVE_STORAGE_KEY);
    if (!raw || typeof raw !== 'string') return null;

    const parsed = parseSafeJson(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const houseCandidate = parsed.house && typeof parsed.house === 'object' ? parsed.house : parsed;
    const check = validateHouseSnapshot(houseCandidate);
    if (!check.ok) return null;

    const validatedHouse = attachLoadedUnitsSet(check.data);
    return {
      house: validatedHouse,
      scenario: sanitizeToken(parsed.scenario) || validatedHouse.activePreset || 'current',
      pins: Array.isArray(parsed.pins) ? parsed.pins : [],
      updatedAt: Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : null
    };
  } catch {
    return null;
  }
}

function canonicalComparableSnapshot(house) {
  if (!house || typeof house !== 'object') return null;
  return {
    activePreset: house.activePreset || 'current',
    floors: (house.floors || []).map(f => ({
      id: f.id,
      elevation: f.elevation,
      ceilingHeight: f.ceilingHeight,
      rooms: f.rooms || []
    })),
    walls: house.walls || [],
    stairs: house.stairs || [],
    fixtures: house.fixtures || [],
    renovationPresets: house.renovationPresets || {},
    planOverlays: house.planOverlays || {},
    exterior: house.exterior || {}
  };
}

/**
 * Create a debounced localStorage autosave controller.
 */
export function createAutosaveController({
  delayMs = 500,
  onStatusChange,
  storage = getDefaultStorage()
} = {}) {
  let timerId = null;

  const notify = (status, detail) => {
    if (typeof onStatusChange === 'function') {
      onStatusChange(status, detail);
    }
  };

  const saveNow = payload => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (!storage || typeof storage.setItem !== 'function') {
      notify('unavailable');
      return false;
    }

    const house = payload?.house ?? payload;
    if (!house || typeof house !== 'object') return false;

    const updatedAt = Date.now();
    const record = {
      house,
      scenario: payload?.scenario || payload?.preset || house.activePreset || 'current',
      pins: Array.isArray(payload?.pins) ? payload.pins : [],
      updatedAt
    };

    try {
      storage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(record));
      notify('saved', { updatedAt });
      return true;
    } catch (err) {
      notify('error', err);
      return false;
    }
  };

  const scheduleSave = payload => {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    notify('saving');
    const waitMs = Number.isFinite(delayMs) && delayMs >= 0 ? delayMs : 500;
    timerId = setTimeout(() => {
      timerId = null;
      saveNow(payload);
    }, waitMs);
  };

  const clearAutosave = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (storage && typeof storage.removeItem === 'function') {
      try {
        storage.removeItem(AUTOSAVE_STORAGE_KEY);
      } catch {
        // Ignore storage errors on clear
      }
    }
    notify('cleared');
  };

  const hasUnsavedChanges = (house, baselineHouse) => {
    if (!house || !baselineHouse) return false;
    try {
      return (
        JSON.stringify(canonicalComparableSnapshot(house)) !==
        JSON.stringify(canonicalComparableSnapshot(baselineHouse))
      );
    } catch {
      return true;
    }
  };

  return {
    scheduleSave,
    saveNow,
    clearAutosave,
    hasUnsavedChanges
  };
}

/**
 * Lazy-load interop for autosaved snapshots:
 * If `stateHouse` already contains walls/rooms/fixtures/meta for `loadedUnitId`,
 * preserve those autosaved edits in `stateHouse` while merging `unitData` cleanly
 * into `baselineHouse`. Otherwise merge `unitData` into both.
 */
export function applyAutosavedUnitMerge(
  stateHouse,
  baselineHouse,
  loadedUnitId,
  unitData,
  manifest = estateManifest
) {
  if (!loadedUnitId || !unitData) {
    return { preservedAutosave: false, mergedBaseline: false, mergedState: false };
  }

  const mergedBaseline = baselineHouse
    ? mergeUnitIntoHouse(baselineHouse, loadedUnitId, unitData, manifest)
    : false;

  if (!stateHouse) {
    return { preservedAutosave: false, mergedBaseline, mergedState: false };
  }

  const hasMeta = (stateHouse.unitsMeta || []).some(u => u.id === loadedUnitId);
  const hasWalls = (stateHouse.walls || []).some(w => w.unitId === loadedUnitId);
  const hasRooms = (stateHouse.floors || []).some(f =>
    (f.rooms || []).some(r => r.unitId === loadedUnitId)
  );
  const hasFixtures = (stateHouse.fixtures || []).some(fx => fx.unitId === loadedUnitId);
  const hasAutosavedUnit = hasMeta || hasWalls || hasRooms || hasFixtures;

  if (hasAutosavedUnit) {
    const loadedSet = attachLoadedUnitsSet(stateHouse).loadedUnits;
    loadedSet.add(loadedUnitId);

    if (!hasMeta && baselineHouse?.unitsMeta) {
      const baseMeta = baselineHouse.unitsMeta.find(u => u.id === loadedUnitId);
      if (baseMeta) {
        stateHouse.unitsMeta = stateHouse.unitsMeta || [];
        stateHouse.unitsMeta.push(JSON.parse(JSON.stringify(baseMeta)));
      }
    }
    return { preservedAutosave: true, mergedBaseline, mergedState: false };
  }

  const mergedState = mergeUnitIntoHouse(stateHouse, loadedUnitId, unitData, manifest);
  return { preservedAutosave: false, mergedBaseline, mergedState };
}
