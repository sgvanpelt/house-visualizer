import * as slopedRoofPlane from './sloped_roof_plane.js';
import * as radiator from './radiator.js';
import * as curtainSet from './curtain_set.js';
import * as cabinetRun from './cabinet_run.js';
import * as wardrobe from './wardrobe.js';
import * as shelvingUnit from './shelving_unit.js';
import * as wallHardware from './wall_hardware.js';
import * as structuralMember from './structural_member.js';
import * as lightFixture from './light_fixture.js';
import * as sanitaryFixture from './sanitary_fixture.js';
import * as seatingTable from './seating_table.js';
import * as stairAssembly from './stair_assembly.js';
import * as outdoorFeature from './outdoor_feature.js';

export const PRIMITIVE_MODULES = [
  slopedRoofPlane,
  radiator,
  curtainSet,
  cabinetRun,
  wardrobe,
  shelvingUnit,
  wallHardware,
  structuralMember,
  lightFixture,
  sanitaryFixture,
  seatingTable,
  stairAssembly,
  outdoorFeature
];

const PRIMITIVE_REGISTRY = new Map(PRIMITIVE_MODULES.map(mod => [mod.kind, mod]));

export const PRIMITIVE_KINDS = new Set(PRIMITIVE_REGISTRY.keys());

export function isPrimitiveKind(kind) {
  return typeof kind === 'string' && PRIMITIVE_REGISTRY.has(kind);
}

export function getPrimitiveModule(kind) {
  return typeof kind === 'string' ? PRIMITIVE_REGISTRY.get(kind) || null : null;
}

export function validatePrimitiveFixture(fx) {
  if (!fx || typeof fx !== 'object') {
    return { valid: false, errors: ['Fixture must be an object'] };
  }
  const mod = PRIMITIVE_REGISTRY.get(fx.kind);
  if (!mod) {
    return { valid: false, errors: [`Unknown primitive kind "${fx.kind}"`] };
  }
  const res = mod.validate(fx);
  const errors = Array.isArray(res?.errors) ? res.errors : [];
  return { valid: errors.length === 0, errors };
}

export function buildPrimitive3D(fx, ctx = {}) {
  const mod = PRIMITIVE_REGISTRY.get(fx?.kind);
  if (!mod) return null;
  return mod.build3D(fx, ctx);
}

export function renderPrimitive2D(fx, tx, ty, scale, svgHelpers) {
  const mod = PRIMITIVE_REGISTRY.get(fx?.kind);
  if (!mod) return null;
  return mod.render2D(fx, tx, ty, scale, svgHelpers);
}

export function getPrimitiveCollisionBoxes(fx, ctx = {}) {
  const mod = PRIMITIVE_REGISTRY.get(fx?.kind);
  if (!mod) return [];
  const boxes = mod.getCollisionBoxes(fx, ctx);
  return Array.isArray(boxes) ? boxes : [];
}
