// The white laboratory Rho is shown in: panelled walls, a ring of rectangular ceiling
// lights around a round skylight, a pedestal, and a polished floor. The room is also
// captured into a cube map so the glass can reflect and refract it.
import * as THREE from '/vendor/three.module.js';

const ROOM_R = 9;      // room radius (octagonal hall)
const ROOM_H = 6.4;
export const PED_TOP = 0.14;   // the reflection plane: pedestal top (the floor is 0.14 lower)

function panelLight(w, d, intensity) {
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(intensity) });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

export function buildLab() {
  const lab = new THREE.Group();
  lab.name = 'lab';

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe9edf1, roughness: 0.6 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xdfe4e9, roughness: 0.45 });

  // octagonal walls, each with an inset panel and a recessed seam
  const sides = 8;
  const wallW = 2 * ROOM_R * Math.tan(Math.PI / sides);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const wall = new THREE.Group();
    const slab = new THREE.Mesh(new THREE.BoxGeometry(wallW, ROOM_H, 0.2), wallMat);
    slab.position.y = ROOM_H / 2;
    wall.add(slab);
    const inset = new THREE.Mesh(new THREE.BoxGeometry(wallW * 0.62, ROOM_H * 0.46, 0.08), trimMat);
    inset.position.set(0, ROOM_H * 0.5, 0.12);
    wall.add(inset);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(wallW * 0.7, 0.12, 0.7), trimMat);
    bench.position.set(0, 1.05, 0.45);
    wall.add(bench);
    wall.position.set(Math.sin(a) * ROOM_R, 0, Math.cos(a) * ROOM_R);
    wall.lookAt(0, 0, 0);
    lab.add(wall);
  }

  // ceiling with a ring of rectangular light panels and a round skylight
  const ceiling = new THREE.Mesh(new THREE.CircleGeometry(ROOM_R * 1.1, sides), wallMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.rotation.z = Math.PI / sides;
  ceiling.position.y = ROOM_H;
  lab.add(ceiling);
  // two rings of rectangular light panels, like the reference lab
  for (const [count, radius, w, d] of [[12, 5.4, 2.0, 0.85], [6, 2.5, 1.5, 0.7]]) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (count === 6 ? Math.PI / 6 : 0);
      const p = panelLight(w, d, 3.4);
      p.position.set(Math.sin(a) * radius, ROOM_H - 0.02, Math.cos(a) * radius);
      p.rotation.z = -a;
      lab.add(p);
    }
  }
  // glowing seams where the wall panels meet
  for (let i = 0; i < sides; i++) {
    const a = ((i + 0.5) / sides) * Math.PI * 2;
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.08, ROOM_H * 0.8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.3, 2.4) }));
    const r = ROOM_R / Math.cos(Math.PI / sides) - 0.15;
    strip.position.set(Math.sin(a) * r, ROOM_H * 0.5, Math.cos(a) * r);
    strip.lookAt(0, ROOM_H * 0.5, 0);
    lab.add(strip);
  }

  // pedestal under the floating orb
  // (its polished top is part of the reflective floor, see buildFloor)
  const pedMat = new THREE.MeshStandardMaterial({ color: 0xf7f8fa, roughness: 0.25 });
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.6, PED_TOP, 96, 1, true), pedMat);
  pedestal.position.y = PED_TOP / 2;
  lab.add(pedestal);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.012, 8, 128), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.9, 2.2) }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = PED_TOP + 0.004;
  lab.add(ring);

  // the room is lit like its fixtures suggest: bright from above, soft fill everywhere
  lab.add(new THREE.HemisphereLight(0xffffff, 0xc9d2db, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(2, 8, 3);
  lab.add(key);

  return lab;
}

// polished floor and pedestal top: semi-transparent, drawn over a mirrored copy of the
// character (main.js), which is what makes them read as polished
export function buildFloor() {
  const group = new THREE.Group();
  group.name = 'floor';
  const gloss = new THREE.MeshStandardMaterial({ color: 0xeef1f4, roughness: 0.12, metalness: 0.0, transparent: true, opacity: 0.8 });
  const floor = new THREE.Mesh(new THREE.RingGeometry(1.5, ROOM_R * 1.1, 8, 1), gloss)   // open under the pedestal top;
  floor.rotation.x = -Math.PI / 2;
  floor.rotation.z = Math.PI / 8;
  const top = new THREE.Mesh(new THREE.CircleGeometry(1.5, 96), gloss.clone());
  top.material.color.set(0xf7f8fa);
  top.material.opacity = 0.74;
  top.rotation.x = -Math.PI / 2;
  top.position.y = PED_TOP;
  floor.renderOrder = top.renderOrder = 5;
  group.add(floor, top);
  return group;
}

// HDR cube capture of the room from the orb's position, for the glass shaders,
// plus a prefiltered version that lights the standard materials
export function captureEnvironment(renderer, scene, at) {
  const target = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cam = new THREE.CubeCamera(0.05, 60, target);
  cam.position.copy(at);
  cam.update(renderer, scene);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const lit = pmrem.fromCubemap(target.texture).texture;
  pmrem.dispose();
  return { cube: target.texture, lit };
}
