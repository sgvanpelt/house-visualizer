const EPS = 1e-4;

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function fmtNum(n) {
  return Number((Number(n) || 0).toFixed(3)).toString();
}

function fmtPt2(x, z) {
  return `(${fmtNum(x)}, ${fmtNum(z)})`;
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) < EPS;
  }
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a).filter(k => a[k] !== undefined);
  const keysB = Object.keys(b).filter(k => b[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.hasOwn(b, k) || !deepEqual(a[k], b[k])) return false;
  }
  return true;
}

function buildOffsetMap(estate, house, baselineHouse) {
  const offsets = new Map();
  const ingest = list => {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      if (entry?.id && Array.isArray(entry.offset) && entry.offset.length >= 2 && !offsets.has(entry.id)) {
        offsets.set(entry.id, [Number(entry.offset[0]) || 0, Number(entry.offset[1]) || 0]);
      }
    }
  };
  ingest(estate?.units);
  ingest(estate?.houses);
  ingest(house?.unitsMeta);
  ingest(baselineHouse?.unitsMeta);
  if (!offsets.has('1b')) offsets.set('1b', [0, 0]);
  return offsets;
}

function getOffset(offsetMap, unitId) {
  return offsetMap.get(unitId || '1b') || [0, 0];
}

function toLocal2(pt, ox, oz) {
  if (!Array.isArray(pt) || pt.length < 2) return [0, 0];
  return [round2((pt[0] ?? 0) - ox), round2((pt[1] ?? 0) - oz)];
}

function matchesUnit(item, activeUnit) {
  if (!activeUnit || activeUnit === 'all') return true;
  return (item?.unitId || '1b') === activeUnit;
}

function diffCeilingHeights(house, baselineHouse, activeUnit) {
  const lines = [];
  const baseFloors = new Map((baselineHouse?.floors || []).map(f => [f.id, f]));

  const unitSet = new Set();
  for (const f of house?.floors || []) {
    for (const r of f.rooms || []) {
      const uid = r.unitId || '1b';
      if (matchesUnit({ unitId: uid }, activeUnit)) unitSet.add(uid);
    }
  }
  if (unitSet.size === 0 && activeUnit && activeUnit !== 'all') {
    unitSet.add(activeUnit);
  }

  for (const floor of house?.floors || []) {
    const baseFloor = baseFloors.get(floor.id);
    if (!baseFloor) continue;

    for (const unitId of unitSet) {
      const curRoom = (floor.rooms || []).find(r => (r.unitId || '1b') === unitId);
      const baseRoom = (baseFloor.rooms || []).find(r => (r.unitId || '1b') === unitId);
      if (!curRoom && !baseRoom) continue;

      const curH = curRoom?.unitCeilingHeight ?? floor.ceilingHeight;
      const baseH = baseRoom?.unitCeilingHeight ?? baseFloor.ceilingHeight;
      if (Number.isFinite(curH) && Number.isFinite(baseH) && Math.abs(curH - baseH) > EPS) {
        lines.push(`- **${unitId} · ${floor.id}**: ceiling height \`${fmtNum(baseH)} m\` -> \`${fmtNum(curH)} m\``);
      }
    }
  }

  return lines;
}

function diffOpeningEntry(op, baseOp) {
  const changes = [];
  const scalarFields = [
    ['type', 'type'],
    ['desiredType', 'desiredType'],
    ['offset', 'offset'],
    ['width', 'width'],
    ['height', 'height'],
    ['sill', 'sill'],
    ['desiredOffset', 'desiredOffset'],
    ['desiredWidth', 'desiredWidth'],
    ['desiredHeight', 'desiredHeight'],
    ['desiredSill', 'desiredSill'],
    ['style', 'style'],
    ['desiredStyle', 'desiredStyle'],
    ['presetOnly', 'presetOnly']
  ];

  for (const [key, label] of scalarFields) {
    if (!deepEqual(op[key], baseOp[key])) {
      changes.push(`${label}: \`${JSON.stringify(baseOp[key] ?? null)}\` -> \`${JSON.stringify(op[key] ?? null)}\``);
    }
  }

  if (!deepEqual(op.descriptor, baseOp.descriptor)) {
    changes.push(`descriptor updated: \`${JSON.stringify(op.descriptor ?? null)}\``);
  }
  if (!deepEqual(op.desiredDescriptor, baseOp.desiredDescriptor)) {
    changes.push(`desiredDescriptor updated: \`${JSON.stringify(op.desiredDescriptor ?? null)}\``);
  }
  if (!deepEqual(op.presetOverrides, baseOp.presetOverrides)) {
    changes.push(`presetOverrides updated: \`${JSON.stringify(op.presetOverrides ?? null)}\``);
  }
  if (!deepEqual(op.removedInScenarios, baseOp.removedInScenarios)) {
    changes.push(`removedInScenarios: \`${JSON.stringify(op.removedInScenarios || [])}\``);
  }

  return changes;
}

function diffWallsAndOpenings(house, baselineHouse, activeUnit, offsetMap) {
  const wallLines = [];
  const openingLines = [];

  const curWalls = (house?.walls || []).filter(w => matchesUnit(w, activeUnit));
  const baseWalls = (baselineHouse?.walls || []).filter(w => matchesUnit(w, activeUnit));
  const baseById = new Map(baseWalls.map(w => [w.id, w]));
  const curById = new Map(curWalls.map(w => [w.id, w]));

  for (const w of curWalls) {
    const uid = w.unitId || '1b';
    const [ox, oz] = getOffset(offsetMap, uid);
    const bw = baseById.get(w.id);

    if (!bw) {
      wallLines.push(
        `- **ADDED** \`${w.id}\` (${uid} · ${w.floor}): ${fmtPt2(w.x1 - ox, w.z1 - oz)} -> ${fmtPt2(w.x2 - ox, w.z2 - oz)}, thickness \`${fmtNum(w.thickness ?? 0.14)} m\`, sideA=\`${w.sideA || 'white_plaster'}\`, sideB=\`${w.sideB || 'white_plaster'}\`${w.presetOnly ? ` (presetOnly: \`${w.presetOnly}\`)` : ''}`
      );
      for (const op of w.openings || []) {
        openingLines.push(
          `- **ADDED** \`${op.id}\` on \`${w.id}\` (${uid} · ${w.floor}): ${op.type} offset=\`${fmtNum(op.offset)} m\`, size=\`${fmtNum(op.width)}x${fmtNum(op.height)} m\``
        );
      }
      continue;
    }

    const changes = [];
    const moved =
      Math.abs((w.x1 ?? 0) - (bw.x1 ?? 0)) > EPS ||
      Math.abs((w.z1 ?? 0) - (bw.z1 ?? 0)) > EPS ||
      Math.abs((w.x2 ?? 0) - (bw.x2 ?? 0)) > EPS ||
      Math.abs((w.z2 ?? 0) - (bw.z2 ?? 0)) > EPS;
    if (moved) {
      changes.push(
        `coords ${fmtPt2(bw.x1 - ox, bw.z1 - oz)}->${fmtPt2(bw.x2 - ox, bw.z2 - oz)} to ${fmtPt2(w.x1 - ox, w.z1 - oz)}->${fmtPt2(w.x2 - ox, w.z2 - oz)}`
      );
    }

    if (Boolean(w.removed) !== Boolean(bw.removed)) {
      changes.push(w.removed ? '**removed** (`removed: true`)' : '**restored** (`removed: false`)');
    }
    if (!deepEqual(w.removedInScenarios, bw.removedInScenarios)) {
      changes.push(`removedInScenarios: \`${JSON.stringify(w.removedInScenarios || [])}\``);
    }
    if (Math.abs((w.thickness ?? 0.14) - (bw.thickness ?? 0.14)) > EPS) {
      changes.push(`thickness \`${fmtNum(bw.thickness ?? 0.14)}\` -> \`${fmtNum(w.thickness ?? 0.14)} m\``);
    }
    if (w.height !== undefined || bw.height !== undefined) {
      if (Math.abs((w.height ?? 0) - (bw.height ?? 0)) > EPS) {
        changes.push(`height \`${fmtNum(bw.height)}\` -> \`${fmtNum(w.height)} m\``);
      }
    }

    const curMatA = w.manualMatA || w.sideA;
    const baseMatA = bw.manualMatA || bw.sideA;
    if (curMatA !== baseMatA) {
      changes.push(`sideA \`${baseMatA || 'default'}\` -> \`${curMatA || 'default'}\``);
    }

    const curMatB = w.manualMatB || w.sideB;
    const baseMatB = bw.manualMatB || bw.sideB;
    if (curMatB !== baseMatB) {
      changes.push(`sideB \`${baseMatB || 'default'}\` -> \`${curMatB || 'default'}\``);
    }

    if (!deepEqual(w.presetOverrides, bw.presetOverrides)) {
      changes.push(`presetOverrides updated`);
    }

    if (changes.length > 0) {
      wallLines.push(`- **MODIFIED** \`${w.id}\` (${uid} · ${w.floor}): ${changes.join('; ')}`);
    }

    // Diff openings on this wall
    const curOps = w.openings || [];
    const baseOps = bw.openings || [];
    const baseOpById = new Map(baseOps.map(o => [o.id, o]));
    const curOpById = new Map(curOps.map(o => [o.id, o]));

    for (const op of curOps) {
      const bop = baseOpById.get(op.id);
      if (!bop) {
        const sillNote = op.type === 'window' ? `, sill=\`${fmtNum(op.sill ?? 0.85)} m\`` : '';
        openingLines.push(
          `- **ADDED** \`${op.id}\` on \`${w.id}\` (${uid} · ${w.floor}): ${op.type} offset=\`${fmtNum(op.offset)} m\`, width=\`${fmtNum(op.width)} m\`, height=\`${fmtNum(op.height)} m\`${sillNote}${op.style ? `, style=\`${op.style}\`` : ''}`
        );
      } else {
        const opChanges = diffOpeningEntry(op, bop);
        if (opChanges.length > 0) {
          openingLines.push(
            `- **MODIFIED** \`${op.id}\` on \`${w.id}\` (${uid} · ${w.floor}): ${opChanges.join('; ')}`
          );
        }
      }
    }

    for (const bop of baseOps) {
      if (!curOpById.has(bop.id)) {
        openingLines.push(
          `- **DELETED** \`${bop.id}\` from \`${w.id}\` (${uid} · ${w.floor}): was ${bop.type} at offset \`${fmtNum(bop.offset)} m\``
        );
      }
    }
  }

  for (const bw of baseWalls) {
    if (!curById.has(bw.id)) {
      const uid = bw.unitId || '1b';
      const [ox, oz] = getOffset(offsetMap, uid);
      wallLines.push(
        `- **DELETED** \`${bw.id}\` (${uid} · ${bw.floor}): was ${fmtPt2(bw.x1 - ox, bw.z1 - oz)} -> ${fmtPt2(bw.x2 - ox, bw.z2 - oz)}`
      );
    }
  }

  return { wallLines, openingLines };
}

function diffFixtures(house, baselineHouse, activeUnit, offsetMap) {
  const lines = [];
  const curFixtures = (house?.fixtures || []).filter(fx => matchesUnit(fx, activeUnit));
  const baseFixtures = (baselineHouse?.fixtures || []).filter(fx => matchesUnit(fx, activeUnit));
  const baseById = new Map(baseFixtures.map(fx => [fx.id, fx]));
  const curById = new Map(curFixtures.map(fx => [fx.id, fx]));

  for (const fx of curFixtures) {
    const uid = fx.unitId || '1b';
    const [ox, oz] = getOffset(offsetMap, uid);
    const bfx = baseById.get(fx.id);

    if (!bfx) {
      const [lx, lz] = toLocal2(fx.pos, ox, oz);
      const ovNote =
        fx.fixtureOverrides && Object.keys(fx.fixtureOverrides).length > 0
          ? `, fixtureOverrides=\`${JSON.stringify(fx.fixtureOverrides)}\``
          : '';
      lines.push(
        `- **ADDED** \`${fx.id}\` (${uid} · ${fx.floor} · ${fx.roomId || '?'}): kind=\`${fx.kind}\`${fx.variant ? `/${fx.variant}` : ''}, pos=${fmtPt2(lx, lz)}, rotY=\`${fmtNum(fx.rotY ?? 0)}\`, material=\`${fx.material || 'default'}\`${ovNote}`
      );
      continue;
    }

    const changes = [];
    const [lx, lz] = toLocal2(fx.pos, ox, oz);
    const [blx, blz] = toLocal2(bfx.pos, ox, oz);
    if (Math.abs(lx - blx) > EPS || Math.abs(lz - blz) > EPS) {
      changes.push(`pos ${fmtPt2(blx, blz)} -> ${fmtPt2(lx, lz)}`);
    }
    if (Math.abs((fx.rotY ?? 0) - (bfx.rotY ?? 0)) > EPS) {
      changes.push(`rotY \`${fmtNum(bfx.rotY ?? 0)}\` -> \`${fmtNum(fx.rotY ?? 0)}\``);
    }
    if (!deepEqual(fx.hiddenInScenarios || [], bfx.hiddenInScenarios || [])) {
      changes.push(`hiddenInScenarios: \`${JSON.stringify(bfx.hiddenInScenarios || [])}\` -> \`${JSON.stringify(fx.hiddenInScenarios || [])}\``);
    }
    if (fx.presetOnly !== bfx.presetOnly) {
      changes.push(`presetOnly \`${bfx.presetOnly || 'all'}\` -> \`${fx.presetOnly || 'all'}\``);
    }
    if (fx.material !== bfx.material) {
      changes.push(`material \`${bfx.material || 'default'}\` -> \`${fx.material || 'default'}\``);
    }
    if (!deepEqual(fx.materialByPreset, bfx.materialByPreset)) {
      changes.push(`materialByPreset: \`${JSON.stringify(fx.materialByPreset || {})}\``);
    }
    if (!deepEqual(fx.materials, bfx.materials)) {
      changes.push(`materials: \`${JSON.stringify(fx.materials || {})}\``);
    }
    if (!deepEqual(fx.size, bfx.size)) {
      changes.push(`size: \`${JSON.stringify(fx.size || null)}\``);
    }
    if (!deepEqual(fx.fixtureOverrides || {}, bfx.fixtureOverrides || {})) {
      const curOvs = fx.fixtureOverrides || {};
      const baseOvs = bfx.fixtureOverrides || {};
      const ovParts = [];
      const allScenarios = new Set([...Object.keys(baseOvs), ...Object.keys(curOvs)]);
      for (const scId of allScenarios) {
        const cov = curOvs[scId];
        const bov = baseOvs[scId];
        if (deepEqual(cov, bov)) continue;
        if (!cov) {
          ovParts.push(`${scId}: removed`);
          continue;
        }
        const fieldDiffs = [];
        if ((cov.pos !== undefined || bov?.pos !== undefined) && !deepEqual(cov.pos, bov?.pos)) {
          const cPosStr = Array.isArray(cov.pos) ? fmtPt2(cov.pos[0] - ox, cov.pos[1] - oz) : 'unset';
          const bPosStr = Array.isArray(bov?.pos) ? fmtPt2(bov.pos[0] - ox, bov.pos[1] - oz) : 'unset';
          fieldDiffs.push(bov?.pos !== undefined ? `pos ${bPosStr} -> ${cPosStr}` : `pos=${cPosStr}`);
        }
        if (!deepEqual(cov.rotY, bov?.rotY)) {
          fieldDiffs.push(
            bov?.rotY !== undefined
              ? `rotY \`${fmtNum(bov.rotY)}\` -> \`${cov.rotY !== undefined ? fmtNum(cov.rotY) : 'unset'}\``
              : `rotY=\`${fmtNum(cov.rotY)}\``
          );
        }
        if (!deepEqual(cov.yOffset, bov?.yOffset)) {
          fieldDiffs.push(
            bov?.yOffset !== undefined
              ? `yOffset \`${fmtNum(bov.yOffset)}\` -> \`${cov.yOffset !== undefined ? fmtNum(cov.yOffset) : 'unset'}\``
              : `yOffset=\`${fmtNum(cov.yOffset)}\``
          );
        }
        if ((cov.mat ?? undefined) !== (bov?.mat ?? undefined)) {
          fieldDiffs.push(
            bov?.mat !== undefined
              ? `mat \`${bov.mat}\` -> \`${cov.mat ?? 'default'}\``
              : `mat=\`${cov.mat}\``
          );
        }
        if (cov.hidden !== bov?.hidden) {
          fieldDiffs.push(
            bov?.hidden !== undefined
              ? `hidden \`${Boolean(bov.hidden)}\` -> \`${cov.hidden !== undefined ? Boolean(cov.hidden) : 'unset'}\``
              : `hidden=\`${Boolean(cov.hidden)}\``
          );
        }
        if (fieldDiffs.length > 0) {
          ovParts.push(`${scId}: ${fieldDiffs.join(', ')}`);
        }
      }
      if (ovParts.length > 0) {
        changes.push(`fixtureOverrides (${ovParts.join('; ')})`);
      }
    }

    if (changes.length > 0) {
      lines.push(`- **MODIFIED** \`${fx.id}\` (${uid} · ${fx.floor}): ${changes.join('; ')}`);
    }
  }

  for (const bfx of baseFixtures) {
    if (!curById.has(bfx.id)) {
      const uid = bfx.unitId || '1b';
      const [ox, oz] = getOffset(offsetMap, uid);
      const [blx, blz] = toLocal2(bfx.pos, ox, oz);
      lines.push(
        `- **DELETED** \`${bfx.id}\` (${uid} · ${bfx.floor}): was \`${bfx.kind}\` at ${fmtPt2(blx, blz)}`
      );
    }
  }

  return lines;
}

function diffScenarios(house, baselineHouse) {
  const lines = [];
  const curPresets = house?.renovationPresets || {};
  const basePresets = baselineHouse?.renovationPresets || {};

  for (const [id, preset] of Object.entries(curPresets)) {
    const basePreset = basePresets[id];
    if (!basePreset) {
      lines.push(`- **ADDED SCENARIO** \`${id}\` ("${preset?.label || id}"): overrides=${JSON.stringify(preset?.roomOverrides || {})}`);
      continue;
    }
    const changes = [];
    if ((preset?.label || '') !== (basePreset?.label || '')) {
      changes.push(`label "${basePreset?.label || ''}" -> "${preset?.label || ''}"`);
    }
    if (!deepEqual(preset?.roomOverrides || {}, basePreset?.roomOverrides || {})) {
      changes.push(`roomOverrides updated: \`${JSON.stringify(preset?.roomOverrides || {})}\``);
    }
    if (changes.length > 0) {
      lines.push(`- **MODIFIED SCENARIO** \`${id}\`: ${changes.join('; ')}`);
    }
  }

  for (const id of Object.keys(basePresets)) {
    if (!Object.hasOwn(curPresets, id)) {
      lines.push(`- **DELETED SCENARIO** \`${id}\``);
    }
  }

  return lines;
}

/**
 * Generate a concise, unit-local Markdown diff ready to paste into Gemini / Antigravity.
 */
export function generateGeminiDiff({
  house,
  baselineHouse,
  activeUnit = 'all',
  activeScenario = 'current',
  estate
} = {}) {
  const offsetMap = buildOffsetMap(estate, house, baselineHouse);

  const ceilingLines = diffCeilingHeights(house, baselineHouse, activeUnit);
  const { wallLines, openingLines } = diffWallsAndOpenings(
    house,
    baselineHouse,
    activeUnit,
    offsetMap
  );
  const fixtureLines = diffFixtures(house, baselineHouse, activeUnit, offsetMap);
  const scenarioLines = diffScenarios(house, baselineHouse);

  const sections = [
    `# Renovation Diff Patch`,
    `- **Active Unit**: \`${activeUnit || 'all'}\``,
    `- **Active Scenario**: \`${activeScenario || house?.activePreset || 'current'}\``,
    `- **Coordinate Space**: unit-local meters (world offset subtracted per unit)`,
    ``
  ];

  let hasChanges = false;
  const pushSection = (title, lines) => {
    if (lines.length === 0) return;
    hasChanges = true;
    sections.push(`## ${title}`, ...lines, ``);
  };

  pushSection('Ceiling Heights', ceilingLines);
  pushSection('Walls', wallLines);
  pushSection('Openings', openingLines);
  pushSection('Fixtures & Furniture', fixtureLines);
  pushSection('Renovation Scenarios', scenarioLines);

  if (!hasChanges) {
    sections.push(`_No differences detected relative to baseline._`, ``);
  }

  return sections.join('\n').trimEnd() + '\n';
}
