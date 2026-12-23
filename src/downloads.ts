import * as THREE from 'three';

/**
 * Loads each model and picture once.
 *
 * The arcade plays games in a sandbox that keeps no HTTP cache, so a picture named by ten models used to be ten
 * downloads, ten decodes and ten copies on the graphics card.
 */

const sources = new Map<unknown, THREE.Texture['source']>();

/** Share downloads until the returned function is called, which also lets go of the files. */
export function shareDownloads(): () => void {
  THREE.Cache.enabled = true;
  return () => {
    THREE.Cache.enabled = false;
    THREE.Cache.clear();
    sources.clear();
  };
}

/** Point textures that show the same picture at one source, so it is uploaded once. Call before the first draw. */
export function sharePicture(tex: THREE.Texture | null): void {
  if (!tex?.image) return;
  const known = sources.get(tex.image);
  if (known) tex.source = known;
  else sources.set(tex.image, tex.source);
}
