import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const BATCHABLE_LAYER_NAMES = ['floors', 'ceilings', 'fixtures', 'walls', 'furniture'];

const _invContainerMatrix = new THREE.Matrix4();
const _relMatrix = new THREE.Matrix4();

function shouldSkipObject(obj, skipObjects) {
  if (!obj) return true;
  if (obj.visible === false) return true;
  if (skipObjects && skipObjects.has(obj)) return true;
  if (obj.isLight || obj.isInstancedMesh) return true;
  const ud = obj.userData;
  if (ud && (ud.isInteractiveDoor || ud.interactiveDoor || ud.skipBatch)) {
    return true;
  }
  return false;
}

function isMergeableMesh(mesh) {
  if (!mesh?.isMesh) return false;
  if (!mesh.material || Array.isArray(mesh.material)) return false;
  const geo = mesh.geometry;
  if (!geo || !geo.isBufferGeometry) return false;
  if (!geo.attributes?.position || geo.attributes.position.count === 0) return false;
  if (geo.morphAttributes && Object.keys(geo.morphAttributes).length > 0) return false;
  return true;
}

function collectLayerCandidates(
  node,
  layerName,
  floorId,
  inheritedUnitId,
  inheritedPresetTag,
  skipObjects,
  buckets,
  fixtureGroups
) {
  if (shouldSkipObject(node, skipObjects)) return;

  const ud = node.userData || {};
  const unitId = ud.unitId || inheritedUnitId || '1b';
  const presetTag = ud.presetScope || ud.presetTag || inheritedPresetTag || 'both';

  // Preserve fixtureId nodes as independent selectable/movable containers:
  // - single fixtureId Mesh: leave untouched
  // - fixtureId Group (with children): defer to per-fixtureId local-space batching
  if (ud.fixtureId) {
    if (!node.isMesh && node.children.length > 0) {
      fixtureGroups.push({
        group: node,
        fixtureId: ud.fixtureId,
        unitId,
        presetTag
      });
    }
    return;
  }

  if (node.isMesh) {
    if (!isMergeableMesh(node)) return;
    _relMatrix.multiplyMatrices(_invContainerMatrix, node.matrixWorld);
    if (_relMatrix.determinant() <= 0) return;

    const castShadow = Boolean(node.castShadow);
    const receiveShadow = Boolean(node.receiveShadow);
    const key = `${unitId}|${floorId}|${layerName}|${presetTag}|${node.material.uuid}|${castShadow}|${receiveShadow}`;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        unitId,
        floorId,
        layerName,
        presetTag,
        material: node.material,
        castShadow,
        receiveShadow,
        items: []
      };
      buckets.set(key, bucket);
    }
    bucket.items.push({
      mesh: node,
      matrix: _relMatrix.clone()
    });
    return;
  }

  for (const child of node.children) {
    collectLayerCandidates(
      child,
      layerName,
      floorId,
      unitId,
      presetTag,
      skipObjects,
      buckets,
      fixtureGroups
    );
  }
}

function collectFixtureInternalCandidates(
  node,
  rootGroup,
  inheritedPresetTag,
  skipObjects,
  buckets
) {
  if (shouldSkipObject(node, skipObjects)) return;
  const ud = node.userData || {};
  // Do not merge nested distinct fixtureId sub-groups into parent fixture
  if (node !== rootGroup && ud.fixtureId) return;

  const presetTag = ud.presetScope || ud.presetTag || inheritedPresetTag || 'both';

  if (node.isMesh) {
    if (!isMergeableMesh(node)) return;
    _relMatrix.multiplyMatrices(_invContainerMatrix, node.matrixWorld);
    if (_relMatrix.determinant() <= 0) return;

    const castShadow = Boolean(node.castShadow);
    const receiveShadow = Boolean(node.receiveShadow);
    const key = `${presetTag}|${node.material.uuid}|${castShadow}|${receiveShadow}`;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        presetTag,
        material: node.material,
        castShadow,
        receiveShadow,
        items: []
      };
      buckets.set(key, bucket);
    }
    bucket.items.push({
      mesh: node,
      matrix: _relMatrix.clone()
    });
    return;
  }

  for (const child of node.children) {
    collectFixtureInternalCandidates(child, rootGroup, presetTag, skipObjects, buckets);
  }
}

function prepareNormalizedGeometries(items) {
  const clones = [];
  let allIndexed = true;
  let anyHasUv = false;

  for (const { mesh, matrix } of items) {
    const g = mesh.geometry.clone();
    g.applyMatrix4(matrix);
    if (!g.attributes.normal) {
      g.computeVertexNormals();
    }
    if (g.index === null) {
      allIndexed = false;
    }
    if (g.attributes.uv) {
      anyHasUv = true;
    }
    clones.push(g);
  }

  const normalized = [];
  for (let i = 0; i < clones.length; i++) {
    let g = clones[i];
    if (!allIndexed && g.index !== null) {
      const nonIndexed = g.toNonIndexed();
      g.dispose();
      g = nonIndexed;
    }

    const vertCount = g.attributes.position.count;
    if (anyHasUv && !g.attributes.uv) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(vertCount * 2), 2));
    }

    for (const attrName of Object.keys(g.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        g.deleteAttribute(attrName);
      }
    }

    normalized.push(g);
  }

  return normalized;
}

function pruneEmptyAncestorGroups(parent, containerRoot, skipObjects, removedObjects) {
  let curr = parent;
  while (curr && curr !== containerRoot) {
    if (curr.children.length > 0) break;
    if (shouldSkipObject(curr, skipObjects)) break;
    if (curr.userData?.fixtureId) break;
    const nextParent = curr.parent;
    if (!nextParent) break;
    nextParent.remove(curr);
    removedObjects.add(curr);
    curr = nextParent;
  }
}

function mergeBucketIntoContainer(bucket, container, meta, skipObjects, removedObjects, candidateGeometries) {
  const prepared = prepareNormalizedGeometries(bucket.items);
  let mergedGeo = null;
  try {
    mergedGeo = mergeGeometries(prepared, false);
  } finally {
    for (const g of prepared) g.dispose();
  }
  if (!mergedGeo) return null;

  mergedGeo.computeBoundingBox();
  mergedGeo.computeBoundingSphere();

  const batchedMesh = new THREE.Mesh(mergedGeo, bucket.material);
  batchedMesh.name = meta.name;
  batchedMesh.castShadow = bucket.castShadow;
  batchedMesh.receiveShadow = bucket.receiveShadow;
  batchedMesh.userData.unitId = meta.unitId;
  batchedMesh.userData.presetTag = bucket.presetTag;
  batchedMesh.userData.presetScope = bucket.presetTag;
  batchedMesh.userData.isBatched = true;
  if (meta.fixtureId) {
    batchedMesh.userData.fixtureId = meta.fixtureId;
  }

  container.add(batchedMesh);

  for (const { mesh } of bucket.items) {
    const parent = mesh.parent;
    if (parent) {
      parent.remove(mesh);
      pruneEmptyAncestorGroups(parent, container, skipObjects, removedObjects);
    }
    removedObjects.add(mesh);
    if (mesh.geometry) candidateGeometries.add(mesh.geometry);
  }

  return batchedMesh;
}

function updateUnitObjectsCollection(unitObjects, removedObjects, addedBatches, unitTrackedSet) {
  if (!unitObjects) return;

  if (Array.isArray(unitObjects)) {
    let write = 0;
    for (let i = 0; i < unitObjects.length; i++) {
      const entry = unitObjects[i];
      if (!entry || removedObjects.has(entry.obj)) continue;
      unitObjects[write++] = entry;
    }
    unitObjects.length = write;
    for (const added of addedBatches) {
      unitObjects.push(added);
    }
    return;
  }

  if (unitObjects instanceof Map) {
    for (const [uid, list] of unitObjects.entries()) {
      if (!Array.isArray(list)) continue;
      unitObjects.set(
        uid,
        list.filter(obj => !removedObjects.has(obj))
      );
    }
    for (const { obj, unitId } of addedBatches) {
      if (unitTrackedSet && !unitTrackedSet.has(obj)) continue;
      if (!unitObjects.has(unitId)) unitObjects.set(unitId, []);
      unitObjects.get(unitId).push(obj);
    }
    return;
  }

  if (typeof unitObjects === 'object') {
    for (const uid of Object.keys(unitObjects)) {
      const list = unitObjects[uid];
      if (Array.isArray(list)) {
        unitObjects[uid] = list.filter(obj => !removedObjects.has(obj));
      }
    }
    for (const { obj, unitId } of addedBatches) {
      if (unitTrackedSet && !unitTrackedSet.has(obj)) continue;
      if (!Array.isArray(unitObjects[unitId])) unitObjects[unitId] = [];
      unitObjects[unitId].push(obj);
    }
  }
}

function buildUnitTrackedSet(unitObjects) {
  const set = new Set();
  if (!unitObjects) return set;
  if (Array.isArray(unitObjects)) {
    for (const entry of unitObjects) {
      if (entry?.obj) set.add(entry.obj);
    }
  } else if (unitObjects instanceof Map) {
    for (const list of unitObjects.values()) {
      if (Array.isArray(list)) {
        for (const obj of list) set.add(obj);
      }
    }
  } else if (typeof unitObjects === 'object') {
    for (const list of Object.values(unitObjects)) {
      if (Array.isArray(list)) {
        for (const obj of list) set.add(obj);
      }
    }
  }
  return set;
}

/**
 * Create a Three.js InstancedMesh from a shared BufferGeometry, material, and array of Matrix4 transforms.
 */
export function createInstancedGroup(baseGeometry, material, matrices = [], options = {}) {
  const count = Array.isArray(matrices) ? matrices.length : 0;
  const instanced = new THREE.InstancedMesh(baseGeometry, material, count);
  instanced.castShadow = options.castShadow ?? true;
  instanced.receiveShadow = options.receiveShadow ?? true;
  if (options.frustumCulled !== undefined) {
    instanced.frustumCulled = options.frustumCulled;
  }
  if (options.name) {
    instanced.name = options.name;
  }
  if (options.userData && typeof options.userData === 'object') {
    Object.assign(instanced.userData, options.userData);
  }
  for (let i = 0; i < count; i++) {
    instanced.setMatrixAt(i, matrices[i]);
  }
  instanced.instanceMatrix.needsUpdate = true;
  if (count > 0) {
    instanced.computeBoundingBox();
    instanced.computeBoundingSphere();
  }
  return instanced;
}

/**
 * Merge static, non-interactive meshes across each floor's architectural layers
 * (`floors`, `ceilings`, `fixtures`, non-interactive sub-meshes inside `walls`, and
 * static non-fixtureId items in `furniture`), plus optional `exteriorEnvGroup`.
 *
 * Interactive walls (`wallHitMeshes`), interactive door pivot groups, `InstancedMesh`es,
 * `Light`s, and anything in `skipObjects` are left untouched.
 *
 * `fixtureId` groups remain independent selectable/movable nodes and are batched
 * internally in their own local space by `${presetTag}|${material.uuid}|${castShadow}|${receiveShadow}`.
 */
export function batchFloorLayerGroups({ layers, unitObjects, skipObjects, exteriorEnvGroup } = {}) {
  if (!layers || typeof layers !== 'object') {
    return { batchedMeshCount: 0, mergedSourceCount: 0 };
  }

  const trackedBefore = buildUnitTrackedSet(unitObjects);
  const removedObjects = new Set();
  const addedBatches = [];
  const addedTrackedSet = new Set();
  const candidateGeometries = new Set();
  const fixtureGroups = [];
  let batchedMeshCount = 0;
  let mergedSourceCount = 0;

  const processContainer = (containerGroup, floorId, layerName, defaultUnitId, trackInUnitObjects) => {
    if (!containerGroup) return;
    containerGroup.updateMatrixWorld(true);
    _invContainerMatrix.copy(containerGroup.matrixWorld).invert();

    const buckets = new Map();
    for (const child of containerGroup.children) {
      collectLayerCandidates(
        child,
        layerName,
        floorId,
        defaultUnitId,
        undefined,
        skipObjects,
        buckets,
        fixtureGroups
      );
    }

    for (const bucket of buckets.values()) {
      if (bucket.items.length < 2) continue;
      const batchedMesh = mergeBucketIntoContainer(
        bucket,
        containerGroup,
        {
          name: `batch_${bucket.unitId}_${floorId}_${layerName}`,
          unitId: bucket.unitId
        },
        skipObjects,
        removedObjects,
        candidateGeometries
      );
      if (!batchedMesh) continue;

      if (trackInUnitObjects) {
        const entry = { obj: batchedMesh, unitId: bucket.unitId };
        addedBatches.push(entry);
        addedTrackedSet.add(batchedMesh);
      }
      batchedMeshCount++;
      mergedSourceCount += bucket.items.length;
    }
  };

  for (const [floorId, floorLayers] of Object.entries(layers)) {
    if (!floorLayers || typeof floorLayers !== 'object') continue;
    for (const layerName of BATCHABLE_LAYER_NAMES) {
      processContainer(floorLayers[layerName], floorId, layerName, undefined, true);
    }
  }

  if (exteriorEnvGroup) {
    processContainer(exteriorEnvGroup, 'exterior', 'exterior', 'exterior', false);
  }

  // Batch internally within each independent fixtureId group (in its own local space)
  for (const fg of fixtureGroups) {
    const fxGroup = fg.group;
    if (!fxGroup || shouldSkipObject(fxGroup, skipObjects)) continue;

    fxGroup.updateMatrixWorld(true);
    _invContainerMatrix.copy(fxGroup.matrixWorld).invert();

    const fxBuckets = new Map();
    for (const child of fxGroup.children) {
      collectFixtureInternalCandidates(child, fxGroup, fg.presetTag, skipObjects, fxBuckets);
    }

    for (const bucket of fxBuckets.values()) {
      if (bucket.items.length < 2) continue;
      const batchedMesh = mergeBucketIntoContainer(
        bucket,
        fxGroup,
        {
          name: `batch_${fg.fixtureId}_${bucket.presetTag}`,
          unitId: fg.unitId,
          fixtureId: fg.fixtureId
        },
        skipObjects,
        removedObjects,
        candidateGeometries
      );
      if (!batchedMesh) continue;

      const hadTrackedChild = bucket.items.some(({ mesh }) => trackedBefore.has(mesh));
      if (hadTrackedChild) {
        addedBatches.push({ obj: batchedMesh, unitId: fg.unitId });
        addedTrackedSet.add(batchedMesh);
      }
      batchedMeshCount++;
      mergedSourceCount += bucket.items.length;
    }
  }

  if (candidateGeometries.size > 0) {
    const stillUsedGeometries = new Set();
    const scanGroup = group => {
      if (!group || typeof group.traverse !== 'function') return;
      group.traverse(obj => {
        if (obj.geometry) stillUsedGeometries.add(obj.geometry);
      });
    };
    for (const floorLayers of Object.values(layers)) {
      if (!floorLayers || typeof floorLayers !== 'object') continue;
      for (const group of Object.values(floorLayers)) {
        scanGroup(group);
      }
    }
    if (exteriorEnvGroup) scanGroup(exteriorEnvGroup);

    for (const geo of candidateGeometries) {
      if (!stillUsedGeometries.has(geo)) {
        geo.dispose();
      }
    }
  }

  updateUnitObjectsCollection(unitObjects, removedObjects, addedBatches, addedTrackedSet);

  return { batchedMeshCount, mergedSourceCount };
}
