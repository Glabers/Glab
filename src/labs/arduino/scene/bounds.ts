import { Box3, Mesh, type Object3D } from 'three'

/** World box of a part's meshes. Sprites are left out: the LED glow is much larger than the part. */
export function partBox(group: Object3D, pad: number): Box3 {
  // expandByObject refreshes only the mesh's own matrix; a just-built or moved part has stale group matrices.
  group.updateMatrixWorld(true)
  const box = new Box3()
  group.traverse((o) => {
    if (o instanceof Mesh) box.expandByObject(o)
  })
  return box.expandByScalar(pad)
}
