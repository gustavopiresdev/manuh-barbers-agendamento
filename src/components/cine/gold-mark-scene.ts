/* Monograma "M" da Manuhbarbers em ouro 3D (three.js) — só a letra, escultural e arredondada.
   Carregado sob demanda (import dinâmico) apenas quando a seção se aproxima da tela. */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

type V = [number, number];

/** Contorno de uma linha grossa com pontas e cantos externos arredondados (y para cima). */
function roundedStrokeShape(pts: V[], h: number) {
  const n = pts.length;
  const dirs: V[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1]![0] - pts[i]![0];
    const dy = pts[i + 1]![1] - pts[i]![1];
    const l = Math.hypot(dx, dy);
    dirs.push([dx / l, dy / l]);
  }
  const nrm = (d: V): V => [-d[1], d[0]]; // normal à esquerda
  const neg = (v: V): V => [-v[0], -v[1]];
  const add = (p: V, v: V, k: number): V => [p[0] + v[0] * k, p[1] + v[1] * k];
  const ang = (v: V) => Math.atan2(v[1], v[0]);
  const cross = (a: V, b: V) => a[0] * b[1] - a[1] * b[0];
  // interseção das retas (p1 + t*d1) e (p2 + s*d2)
  const meet = (p1: V, d1: V, p2: V, d2: V): V => {
    const t = cross([p2[0] - p1[0], p2[1] - p1[1]], d2) / cross(d1, d2);
    return add(p1, d1, t);
  };

  const s = new THREE.Shape();
  // lado esquerdo, indo para frente
  const start = add(pts[0]!, nrm(dirs[0]!), h);
  s.moveTo(start[0], start[1]);
  for (let j = 1; j < n - 1; j++) {
    const a = dirs[j - 1]!;
    const b = dirs[j]!;
    const P = pts[j]!;
    if (cross(a, b) > 0) {
      // virando à esquerda: o lado esquerdo é o de dentro (canto vivo)
      const q = meet(add(P, nrm(a), h), a, add(P, nrm(b), h), b);
      s.lineTo(q[0], q[1]);
    } else {
      const q = add(P, nrm(a), h);
      s.lineTo(q[0], q[1]);
      s.absarc(P[0], P[1], h, ang(nrm(a)), ang(nrm(b)), true);
    }
  }
  const last = dirs[n - 2]!;
  const end = add(pts[n - 1]!, nrm(last), h);
  s.lineTo(end[0], end[1]);
  // ponta final arredondada
  s.absarc(pts[n - 1]![0], pts[n - 1]![1], h, ang(nrm(last)), ang(nrm(last)) - Math.PI, true);
  // lado direito, voltando
  for (let j = n - 2; j >= 1; j--) {
    const a = dirs[j - 1]!;
    const b = dirs[j]!;
    const P = pts[j]!;
    const ra = neg(nrm(a));
    const rb = neg(nrm(b));
    if (cross(a, b) > 0) {
      const q = add(P, rb, h);
      s.lineTo(q[0], q[1]);
      s.absarc(P[0], P[1], h, ang(rb), ang(ra), true);
    } else {
      const q = meet(add(P, rb, h), b, add(P, ra, h), a);
      s.lineTo(q[0], q[1]);
    }
  }
  const first = dirs[0]!;
  const back = add(pts[0]!, neg(nrm(first)), h);
  s.lineTo(back[0], back[1]);
  // ponta inicial arredondada
  s.absarc(pts[0]![0], pts[0]![1], h, ang(neg(nrm(first))), ang(neg(nrm(first))) - Math.PI, true);
  return s;
}

export interface GoldMarkHandle {
  setPointer(x: number, y: number): void;
  setScroll(p: number): void;
  setActive(on: boolean): void;
  resize(): void;
  dispose(): void;
}

export function createGoldMark(
  canvas: HTMLCanvasElement,
  opts: { compact: boolean },
): GoldMarkHandle {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, opts.compact ? 1.75 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environment = env;

  const camera = new THREE.PerspectiveCamera(30, 1, 1, 1000);

  /* ---- ouro polido ---- */
  const gold = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#e4bd74"),
    metalness: 1,
    roughness: 0.16,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.4,
  });

  /* ---- o M: hastes grossas, pontas e cantos externos arredondados ---- */
  const shape = roundedStrokeShape(
    [
      [-15, -15],
      [-15, 15],
      [0, -5],
      [15, 15],
      [15, -15],
    ],
    4.4,
  );
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 7,
    bevelEnabled: true,
    bevelThickness: 2.4,
    bevelSize: 1.7,
    bevelSegments: 12,
    curveSegments: 28,
  });
  geo.center();
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, gold);
  const group = new THREE.Group();
  group.add(m);
  scene.add(group);

  /* ---- luzes que desenham o volume ---- */
  const key = new THREE.DirectionalLight("#fff3d6", 2.2);
  key.position.set(60, 80, 120);
  scene.add(key);
  const rim = new THREE.PointLight("#f0dcaa", 3200, 320, 1.6);
  rim.position.set(-80, -20, 50);
  scene.add(rim);
  const sweep = new THREE.PointLight("#ffffff", 0, 260, 1.4);
  sweep.position.set(-120, 10, 55);
  scene.add(sweep);

  /* ---- estado ---- */
  let px = 0,
    py = 0,
    tx = 0,
    ty = 0,
    scroll = 0.5,
    sScroll = 0.5,
    baseX = 0,
    baseY = 0,
    active = false,
    raf = 0;
  const clock = new THREE.Clock();
  const born = performance.now();

  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const wide = camera.aspect > 1.25;
    const fit = wide ? 84 : 62; // altura do quadro em unidades da cena
    camera.position.set(
      0,
      0,
      (fit / 2 / Math.tan((camera.fov * Math.PI) / 360)) * Math.max(1, 1 / camera.aspect),
    );
    camera.updateProjectionMatrix();
    const visH = 2 * camera.position.z * Math.tan((camera.fov * Math.PI) / 360);
    const visW = visH * camera.aspect;
    baseX = wide ? Math.min(visW * 0.2, visW / 2 - 30) : 0;
    baseY = wide ? visH * 0.03 : 0;
  };
  resize();

  const loop = () => {
    raf = active ? requestAnimationFrame(loop) : 0;
    const t = clock.getElapsedTime();
    px += (tx - px) * 0.045;
    py += (ty - py) * 0.045;
    sScroll += (scroll - sScroll) * 0.06;
    const k = Math.min(1, (performance.now() - born) / 2000);
    const ease = 1 - Math.pow(1 - k, 4);

    // reação sutil ao cursor + respiração lenta + leve giro com a rolagem
    group.rotation.y =
      Math.sin(t * 0.32) * 0.2 + px * 0.5 + (sScroll - 0.5) * 0.7 + (1 - ease) * -0.9;
    group.rotation.x = Math.sin(t * 0.25) * 0.06 - py * 0.28;
    group.position.set(baseX, baseY + Math.sin(t * 0.7) * 0.9, 0);
    group.scale.setScalar(0.86 + ease * 0.14);

    // lâmina de luz atravessando o metal a cada ~5 s
    const cyc = (t % 5.4) / 5.4;
    sweep.position.x = -120 + cyc * 240;
    sweep.intensity = Math.sin(Math.min(1, cyc * 1.4) * Math.PI) * 7000;
    rim.position.x = -80 + px * 70;
    rim.position.y = -20 - py * 50;

    renderer.render(scene, camera);
  };

  return {
    setPointer(x, y) {
      tx = x;
      ty = y;
    },
    setScroll(p) {
      scroll = p;
    },
    setActive(on) {
      if (on === active) return;
      active = on;
      if (on) raf = requestAnimationFrame(loop);
      else cancelAnimationFrame(raf);
    },
    resize,
    dispose() {
      active = false;
      cancelAnimationFrame(raf);
      geo.dispose();
      gold.dispose();
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
