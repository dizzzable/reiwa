import { type RootState } from '@react-three/fiber';
import type { Mesh, Object3D } from 'three';

/**
 * Delete the GPU objects hanging off a scene before the context that owns them
 * goes away. Losing the context frees the driver allocations but leaves every
 * three.js wrapper — geometry buffers, material programs — attached to the
 * renderer's internal maps.
 */
function releaseSceneResources(scene: Object3D): void {
  scene.traverse(object => {
    const mesh = object as Partial<Mesh>;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) {
      for (const entry of material) entry.dispose();
    } else {
      material?.dispose();
    }
  });
}

/**
 * Hand a fiber root's WebGL context back to the driver — synchronously, and
 * exactly once.
 * ──────────────────────────────────────────────────────────────
 * WHY SYNCHRONOUSLY. fiber does release the context on unmount, but from
 * inside a 500 ms `setTimeout` and without ever calling `gl.dispose()`. Half a
 * second is several slides of a carousel swipe, and WebKit allows only 16 live
 * WebGL contexts per web-content process before it starts recycling the oldest
 * and handing out an unrecoverable SyntheticLostContext. So the slot goes back
 * while unmounting, not half a second later.
 *
 * WHY EXACTLY ONCE, AND WHY THE METHOD IS SPENT. fiber's `setTimeout` still
 * fires. Its body is `state.gl?.forceContextLoss?.()` against the context this
 * function has already destroyed, and `WEBGL_lose_context.loseContext()` on an
 * already-lost context is INVALID_OPERATION per the extension spec. That is
 * what shipped: two console lines per card, one `THREE.Clock` deprecation from
 * fiber's store on mount and one `loseContext: context already lost` on
 * unmount, every time a card crossed its IntersectionObserver gate.
 *
 * A flag the CALLERS consult cannot reach it. The second caller is fiber's own
 * module code reading its own store — it consults nothing of ours — so
 * replacing the method on the renderer is the only lever on that call site
 * short of patching the package. Its blast radius is the one instance this
 * line has just spent: three assigns `forceContextLoss` as an OWN property in
 * the `WebGLRenderer` constructor (`this.forceContextLoss = function () { … }`)
 * rather than on the prototype, so nothing is shadowed and no other canvas can
 * see it. A no-op rather than deleting the method, because
 * `WebGLRenderer.forceContextLoss` is typed non-optional: fiber's `?.()` would
 * skip an absent one, but any other caller would throw on it.
 *
 * THE GUARD LIVES HERE AND NOWHERE ELSE. Each caller still clears its own
 * `rootRef` before calling — that is what keeps a re-invoked effect cleanup
 * from arriving twice — and this is what keeps fiber's timer from arriving at
 * all. One invariant, one place: a second guard in the components is how the
 * ambiguity about who owns the release survives the next edit.
 */
export function releaseFiberRoot(root: RootState): void {
  releaseSceneResources(root.scene);
  // dispose() detaches THREE.WebGLRenderer's own webglcontextlost /
  // webglcontextrestored listeners, so the loss below cannot re-enter the
  // restore path and rebuild what we are freeing.
  root.gl.dispose();
  root.gl.forceContextLoss();
  root.gl.forceContextLoss = () => {};
}
