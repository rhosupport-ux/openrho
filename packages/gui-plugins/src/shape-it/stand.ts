import {
  ACESFilmicToneMapping,
  Box3,
  CircleGeometry,
  DirectionalLight,
  Mesh,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"

/**
 * Stands a model on the panel's own ground, under the editor's studio light. It turns slowly until a hand takes it.
 * Undefined when this computer cannot draw it.
 */
export function stand(canvas: HTMLCanvasElement, model: Object3D) {
  const renderer = open(canvas)

  if (!renderer) return

  const box = new Box3().setFromObject(model, true)
  const size = box.getSize(new Vector3())

  // Everything is drawn two units high at most, so the light suits a ring and a house alike.
  const scale = 2 / Math.max(size.x, size.y, size.z)
  const middle = box.getCenter(new Vector3())
  const scene = new Scene()

  model.scale.multiplyScalar(scale)
  model.position.set(-middle.x * scale, -box.min.y * scale, -middle.z * scale)

  renderer.toneMapping = ACESFilmicToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFSoftShadowMap

  const room = new PMREMGenerator(renderer)
  const studio = room.fromScene(new RoomEnvironment(renderer), 0.04)

  scene.environment = studio.texture

  const key = new DirectionalLight("#fff4e6", 2.4)

  key.position.set(-3, 6.4, 3.8)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.radius = 7
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.02
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, far: 20 })

  const edge = new DirectionalLight("#ffd9b0", 1.8)

  edge.position.set(2.5, 3.5, -4.5)

  const ground = new Mesh(new CircleGeometry(6, 48), new ShadowMaterial({ opacity: 0.18 }))

  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(model, key, edge, ground)

  const camera = new PerspectiveCamera(30, 1, 0.05, 60)
  const height = size.y * scale
  const radius = (size.length() * scale) / 2
  const controls = new OrbitControls(camera, canvas)

  controls.enablePan = false
  controls.enableDamping = true
  controls.maxPolarAngle = 1.54
  controls.minDistance = radius
  controls.maxDistance = radius * 14
  controls.autoRotate = !matchMedia("(prefers-reduced-motion: reduce)").matches
  controls.autoRotateSpeed = 1.2
  controls.target.set(0, height / 2, 0)
  controls.addEventListener("start", () => {
    controls.autoRotate = false
  })
  camera.position
    .set(0.42, 0.34, 0.84)
    .normalize()
    .multiplyScalar((radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.08)
  camera.position.y += height / 2
  canvas.style.touchAction = "none"

  const draw = () => {
    const width = canvas.clientWidth
    const tall = canvas.clientHeight

    if (!width || !tall) return
    const ratio = Math.min(devicePixelRatio, 2)

    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(tall * ratio)) {
      renderer.setPixelRatio(ratio)
      renderer.setSize(width, tall, false)
      camera.aspect = width / tall
      // A narrow panel keeps the whole shape in sight.
      camera.zoom = Math.min(1, camera.aspect)
      camera.updateProjectionMatrix()
    }

    controls.update()
    renderer.render(scene, camera)
  }

  renderer.setAnimationLoop(draw)
  draw()

  return {
    /** Width, depth and height, as a print is measured. */
    size: [size.x, size.z, size.y] as const,
    stop() {
      renderer.setAnimationLoop(null)
      controls.dispose()
      studio.dispose()
      room.dispose()
      release(scene)
      renderer.dispose()
      // A page holds only a few drawing contexts: give this one back at once.
      renderer.forceContextLoss()
    },
  }
}

function release(scene: Scene) {
  scene.traverse((item) => {
    if (!(item instanceof Mesh)) return
    item.geometry.dispose()

    for (const material of [item.material].flat()) {
      material.map?.dispose()
      material.dispose()
    }
  })
}

function open(canvas: HTMLCanvasElement) {
  try {
    return new WebGLRenderer({ canvas, antialias: true, alpha: true })
  } catch {
    return
  }
}
