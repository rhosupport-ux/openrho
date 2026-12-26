import {
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { readStl } from "./stl"

/**
 * Draws an STL file on a canvas, turning. It stands as it would on a printer bed (z up). With `hands`, dragging turns it
 * and scrolling or pinching comes closer. Returns what it found and a way to stop, or why nothing is drawn: "no-shape"
 * when the bytes hold none, "no-drawing" when this machine cannot draw 3D.
 */
export function turnModel(canvas: HTMLCanvasElement, bytes: ArrayBuffer, options?: { hands?: boolean }) {
  const model = readStl(bytes)

  if (!model) return "no-shape" as const

  const renderer = open(canvas)

  if (!renderer) return "no-drawing" as const

  const { geometry } = model

  geometry.center()
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  const radius = geometry.boundingSphere!.radius

  const material = new MeshStandardMaterial({ color: new Color("#b4b7bd"), roughness: 0.55, metalness: 0.05 })
  const mesh = new Mesh(geometry, material)

  mesh.rotation.x = -Math.PI / 2

  const scene = new Scene()
  const sun = new DirectionalLight(0xffffff, 1.6)

  sun.position.set(1, 2, 1.5)
  scene.add(mesh, new HemisphereLight(0xffffff, 0x55506a, 2), sun)

  const camera = new PerspectiveCamera(35, 1, radius / 100, radius * 100)
  const distance = radius / Math.sin((camera.fov * Math.PI) / 360)

  camera.position.copy(new Vector3(0.6, 0.55, 1).normalize().multiplyScalar(distance * 1.1))
  camera.lookAt(0, 0, 0)

  const controls = new OrbitControls(camera, options?.hands ? canvas : document.createElement("div"))

  controls.enablePan = false
  controls.autoRotate = !matchMedia("(prefers-reduced-motion: reduce)").matches
  controls.autoRotateSpeed = 4

  if (options?.hands) canvas.style.touchAction = "none"

  const draw = () => {
    const width = canvas.clientWidth
    const height = canvas.clientHeight

    if (!width || !height) return
    const ratio = Math.min(devicePixelRatio, 2)

    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      renderer.setPixelRatio(ratio)
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      // A narrow view keeps the whole shape in sight by standing further back.
      camera.zoom = Math.min(1, camera.aspect)
      camera.updateProjectionMatrix()
    }

    controls.update()
    renderer.render(scene, camera)
  }

  renderer.setAnimationLoop(draw)
  draw()

  return {
    triangles: model.triangles,
    size: model.size,
    stop() {
      renderer.setAnimationLoop(null)
      controls.dispose()
      geometry.dispose()
      material.dispose()
      renderer.dispose()
      // A page holds only a few drawing contexts: give this one back at once.
      renderer.forceContextLoss()
    },
  }
}

function open(canvas: HTMLCanvasElement) {
  try {
    return new WebGLRenderer({ canvas, antialias: true, alpha: true })
  } catch {
    return
  }
}
