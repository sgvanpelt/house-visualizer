import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * Lazy-loaded HDR selective bloom post-processor wrapper.
 */
export async function createPostProcessor(renderer, scene, camera, width, height, pr) {
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(pr);

  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, width), Math.max(1, height)),
    0.16,
    0.34,
    0.96
  );
  const outputPass = new OutputPass();

  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);

  return {
    composer,
    bloomPass,
    setStrength(strength) {
      bloomPass.strength = strength;
    },
    setSize(w, h, nextPr) {
      if (nextPr !== undefined) composer.setPixelRatio(nextPr);
      composer.setSize(Math.max(1, w), Math.max(1, h));
      bloomPass.setSize(Math.max(1, w), Math.max(1, h));
    },
    render() {
      composer.render();
    }
  };
}
