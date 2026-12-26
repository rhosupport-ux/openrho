// stage.js: light, sky, shadow, camera, clock. RHOBEAR, MIT. Needs three (MIT).
//   const s = stage({ sky: "day", look: [0, 2, 0], from: [8, 5, 10] })
//   s.scene.add(thing); s.fit(thing); s.tick((dt, t) => { ... })
import * as THREE from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"

// sun: [turn, height] in degrees. Colours are sRGB hex.
export const SKIES = {
  day: { top: 0x3f7fc4, low: 0xcfe3ee, sun: [35, 48], light: 0xfff1dc, power: 3.2, fill: 0.6, clouds: 0.5, exposure: 0.95 },
  dusk: { top: 0x33436f, low: 0xf0a878, sun: [60, 17], light: 0xffb277, power: 4.0, fill: 0.75, clouds: 0.6, exposure: 1.0 },
  overcast: { top: 0x8d9aa3, low: 0xc9cdca, sun: [20, 55], light: 0xf2f0ea, power: 1.6, fill: 0.9, clouds: 0.9, exposure: 0.95 },
  night: { top: 0x070b1c, low: 0x24304f, sun: [-40, 40], light: 0x9db8ff, power: 1.8, fill: 1.3, clouds: 0.2, exposure: 1.3 },
  studio: { top: 0xe9ebee, low: 0xf7f7f5, sun: [35, 50], light: 0xffffff, power: 2.4, fill: 0.7, clouds: 0, exposure: 0.95 },
}

export function stage({ sky = "day", look = [0, 1, 0], from = [6, 4, 8], fov = 40, orbit = true, shadow = 14, parent = document.body } = {}) {
  const k = typeof sky === "string" ? SKIES[sky] : { ...SKIES.day, ...sky }
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = k.exposure
  Object.assign(renderer.domElement.style, { position: "fixed", inset: "0", display: "block", touchAction: "none" })
  parent.style.margin = "0"
  parent.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.05, 900)
  camera.position.set(...from)
  camera.lookAt(...look)

  const [turn, high] = k.sun.map(THREE.MathUtils.degToRad)
  const toSun = new THREE.Vector3(Math.sin(turn) * Math.cos(high), Math.sin(high), Math.cos(turn) * Math.cos(high))
  const dome = skyDome(k, toSun)
  scene.add(dome)
  scene.fog = new THREE.Fog(k.low, 60, 320)

  // The sky also lights the things: soft light from all sides and something for metal to mirror.
  const only = new THREE.Scene()
  only.add(skyDome(k, toSun))
  const pm = new THREE.PMREMGenerator(renderer)
  scene.environment = pm.fromScene(only, 0.03, 1, 1000).texture
  scene.environmentIntensity = k.fill

  const sun = new THREE.DirectionalLight(k.light, k.power)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.03
  scene.add(sun, sun.target)
  const centre = new THREE.Vector3(...look)
  function light(at = centre, r = shadow) {
    const c = sun.shadow.camera
    c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = r * 6
    c.updateProjectionMatrix()
    sun.target.position.copy(at)
    sun.position.copy(at).addScaledVector(toSun, r * 3)
  }
  light()

  let controls = null
  if (orbit) {
    controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(...look)
    controls.enableDamping = true
    controls.maxPolarAngle = Math.PI * 0.495
  }

  const steps = []
  const timer = { last: null, t: 0 }
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(innerWidth, innerHeight)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
  }
  addEventListener("resize", resize)
  resize()
  function loop(now) {
    requestAnimationFrame(loop)
    // A hidden tab or a slow frame must not throw things through walls: never more than a twentieth of a second.
    const dt = timer.last === null ? 0 : Math.min((now - timer.last) / 1000, 0.05)
    timer.last = now
    timer.t += dt
    for (const f of steps) f(dt, timer.t)
    controls?.update()
    dome.position.copy(camera.position)
    renderer.render(scene, camera)
  }
  requestAnimationFrame(loop)

  const self = {
    scene, camera, renderer, sun, controls, light,
    tick: (f) => (steps.push(f), f),
    // Put the camera so that the whole thing is in the picture, with some air around it.
    fit(thing, air = 1.25, side = [0.75, 0.42, 1]) {
      const box = new THREE.Box3().setFromObject(thing), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2
      const half = THREE.MathUtils.degToRad(camera.fov / 2), narrow = Math.atan(Math.tan(half) * Math.min(1, camera.aspect))
      camera.position.copy(c).addScaledVector(new THREE.Vector3(...side).normalize(), (r * air) / Math.sin(narrow))
      camera.lookAt(c)
      controls?.target.copy(c)
      light(c, r * 1.6)
    },
  }
  window.__stage = self // look.mjs reads the scene through this
  return self
}

function skyDome(k, toSun) {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { top: { value: new THREE.Color(k.top) }, low: { value: new THREE.Color(k.low) }, glow: { value: new THREE.Color(k.light) }, sun: { value: toSun }, clouds: { value: k.clouds } },
    vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec3 d; uniform vec3 top, low, glow, sun; uniform float clouds;
      float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * n(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      void main(){ vec3 v = normalize(d); float y = max(v.y, 0.0);
        vec3 c = mix(low, top, pow(smoothstep(0.0, 0.75, y), 0.6));
        float s = max(dot(v, sun), 0.0);
        c += glow * (0.28 * pow(s, 12.0) + 2.5 * smoothstep(0.9994, 0.9998, s));
        if (clouds > 0.0 && v.y > 0.02) { vec2 p = v.xz / (v.y + 0.18) * 1.1;
          float a = smoothstep(0.62 - clouds * 0.25, 0.95 - clouds * 0.2, fbm(p)) * smoothstep(0.02, 0.25, v.y);
          c = mix(c, mix(low * 0.92, vec3(1.0), 0.55) * (0.85 + 0.3 * s), a * 0.8); }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), m)
  mesh.name = "sky"
  mesh.renderOrder = -1
  mesh.frustumCulled = false
  return mesh
}

// Short names for the materials people mean. Colour stays yours.
export const mat = {
  matte: (color, o) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o }),
  plastic: (color, o) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.25, ...o }),
  metal: (color, o) => new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.95, ...o }),
  rubber: (color, o) => new THREE.MeshStandardMaterial({ color, roughness: 0.95, ...o }),
  glow: (color, o) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: 2.5, ...o }),
}

// Everything in it throws and takes shadow.
export function shaded(thing) {
  thing.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true })
  return thing
}
