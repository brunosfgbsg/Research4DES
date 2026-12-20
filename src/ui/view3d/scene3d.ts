/**
 * Vista 3D do modelo (Three.js): o mesmo modelo do fluxo, com objetos, ligações e
 * entidades animadas. Os objetos podem usar modelos glTF e ser ajustados com pegas.
 */
import { locale } from '../../app/i18n';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { EditorStore } from '../../app/editorStore';
import { getType } from '../../app/modelOps';
import { DEFAULT_PICTURE, pictureFor, type Model, type ObjectInstance, type VisualSpec } from '../../engine';
import { esc } from '../util';
import { Animator, type EntityPlace } from './animator';

/** Píxeis do fluxo 2D por metro na cena 3D. */
export const PX_PER_M = 25;
const BASE_SIZE = 1.6;

const COLORS: Record<string, number> = { Source: 0x2f9e6a, Server: 0x3a72c4, Sink: 0xc4513a, Decide: 0xc48a1f, Data: 0x2a8f99 };

/** Forma 3D de cada bloco do fluxo do processo. */
const SHAPE_OF: Record<string, string> = {
  Criar: 'Source',
  Eliminar: 'Sink',
  Processo: 'Server',
  Ocupar: 'Server',
  Libertar: 'Server',
  Esperar: 'Server',
  Decidir: 'Decide',
  Atribuir: 'Data',
  Registar: 'Data',
  Sinal: 'Data',
  Reter: 'Decide',
  Sincronizar: 'Server',
  Juntar: 'Server',
  Separar: 'Server',
};

export interface View3D {
  element: HTMLElement;
  setActive(active: boolean): void;
  /** Enquadra a câmara no modelo. */
  frame(): void;
}

interface ObjVisual {
  group: THREE.Group;
  /** Ponto de entrada e de saída (coordenadas do mundo). */
  inPt: THREE.Vector3;
  outPt: THREE.Vector3;
  /** Direção de onde vêm as entidades (para alinhar a fila). */
  queueDir: THREE.Vector3;
  top: number;
  mixer?: THREE.AnimationMixer;
}

const loader = new GLTFLoader();
const gltfCache = new Map<string, Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }>>();
function loadGltf(url: string) {
  let p = gltfCache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then((g) => ({ scene: g.scene, animations: g.animations }));
    gltfCache.set(url, p);
    p.catch(() => gltfCache.delete(url));
  }
  return p;
}

/** Ajusta um modelo glTF: tamanho normalizado, assente no chão e centrado. */
function normalize(obj: THREE.Object3D, size: number): THREE.Object3D {
  const box = new THREE.Box3().setFromObject(obj);
  const dim = box.getSize(new THREE.Vector3());
  const k = size / Math.max(dim.x, dim.y, dim.z, 1e-6);
  const wrap = new THREE.Group();
  obj.scale.multiplyScalar(k);
  const box2 = new THREE.Box3().setFromObject(obj);
  const c = box2.getCenter(new THREE.Vector3());
  obj.position.sub(new THREE.Vector3(c.x, box2.min.y, c.z));
  wrap.add(obj);
  wrap.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return wrap;
}

function label(text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const font = '600 44px system-ui, sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 32;
  c.width = w;
  c.height = 64;
  ctx.font = font;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.roundRect(0, 0, w, 64, 14);
  ctx.fill();
  ctx.fillStyle = '#1c2330';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 16, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  s.scale.set((w / 64) * 0.45, 0.45, 1);
  return s;
}

function primitive(base: string, color: number): THREE.Object3D {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1 });
  const g = new THREE.Group();
  if (base === 'Source') {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.3, 1.6), mat);
    m.position.y = 0.15;
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.7, 3), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    arrow.rotation.z = -Math.PI / 2;
    arrow.position.set(0.1, 0.45, 0);
    g.add(m, arrow);
  } else if (base === 'Decide') {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.4, 0.9), mat);
    m.rotation.y = Math.PI / 4;
    m.position.y = 0.2;
    g.add(m);
  } else if (base === 'Data') {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.35, 6), mat);
    m.position.y = 0.18;
    g.add(m);
  } else if (base === 'Sink') {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 0.5, 24), mat);
    m.position.y = 0.25;
    g.add(m);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.3), mat);
    body.position.y = 0.55;
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 1.4), new THREE.MeshStandardMaterial({ color: 0xdfe4ea }));
    top.position.y = 1.14;
    g.add(body, top);
  }
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return g;
}

export function create3DView(store: EditorStore, onMessage: (msg: string, isError?: boolean) => void): View3D {
  const el = document.createElement('div');
  el.className = 'view3d';
  el.innerHTML = `
    <div class="view3d-bar">
      <button type="button" class="btn" data-a="play" title="Reproduzir / pausa (espaço)">▶</button>
      <button type="button" class="btn" data-a="reset" title="Recomeçar">⟲</button>
      <button type="button" class="btn" data-a="frame" title="Ajustar a vista ao modelo">⤢</button>
      <label class="speed">Velocidade
        <select data-a="speed">
          <option value="0.5">0,5×</option><option value="1">1×</option><option value="2" selected>2×</option>
          <option value="5">5×</option><option value="20">20×</option><option value="100">100×</option>
        </select></label>
      <span class="clock">t = 0</span>
      <span class="sep"></span>
      <span class="gizmo-modes" hidden>
        <button type="button" class="btn" data-mode="translate" title="Mover (W)">Mover</button>
        <button type="button" class="btn" data-mode="rotate" title="Rodar (E)">Rodar</button>
        <button type="button" class="btn" data-mode="scale" title="Escalar (R)">Escalar</button>
      </span>
    </div>
    <div class="view3d-info"></div>
    <div class="view3d-error" hidden></div>`;
  const bar = el.querySelector<HTMLDivElement>('.view3d-bar')!;
  const clock = el.querySelector<HTMLSpanElement>('.clock')!;
  const info = el.querySelector<HTMLDivElement>('.view3d-info')!;
  const errBox = el.querySelector<HTMLDivElement>('.view3d-error')!;
  const playBtn = el.querySelector<HTMLButtonElement>('[data-a=play]')!;
  const gizmoModes = el.querySelector<HTMLSpanElement>('.gizmo-modes')!;

  // --- cena
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.className = 'view3d-canvas';
  el.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe9edf2);
  scene.fog = new THREE.Fog(0xe9edf2, 80, 220);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
  camera.position.set(10, 14, 22);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.maxPolarAngle = Math.PI / 2 - 0.05;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(20, 30, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 120 });
  scene.add(sun, sun.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const grid = new THREE.GridHelper(400, 200, 0xc9d0d8, 0xdde2e8);
  (grid.material as THREE.Material).transparent = true;
  (grid.material as THREE.Material).opacity = 0.6;
  grid.position.y = 0.002;
  scene.add(grid);

  const objectsRoot = new THREE.Group();
  const linksRoot = new THREE.Group();
  const entitiesRoot = new THREE.Group();
  scene.add(objectsRoot, linksRoot, entitiesRoot);

  const gizmo = new TransformControls(camera, renderer.domElement);
  gizmo.setTranslationSnap(0.4);
  gizmo.setRotationSnap(THREE.MathUtils.degToRad(15));
  scene.add(gizmo.getHelper());
  gizmo.addEventListener('dragging-changed', (e) => {
    orbit.enabled = !e.value;
    if (!e.value) commitGizmo();
  });

  // --- estado
  let visuals = new Map<string, ObjVisual>();
  const entityMeshes = new Map<number, THREE.Object3D>();
  let entityTemplate: { obj: THREE.Object3D; animations: THREE.AnimationClip[] } | null = null;
  const entityMixers = new Map<number, THREE.AnimationMixer>();
  let structureKey = '';
  let visualKey = '';
  let active = false;
  let gizmoTarget: string | null = null;
  const animator = new Animator(clone(store.model));

  const toWorld = (o: ObjectInstance) =>
    new THREE.Vector3((o.position?.x ?? 0) / PX_PER_M, 0, (o.position?.y ?? 0) / PX_PER_M);

  function clone<T>(x: T): T {
    return JSON.parse(JSON.stringify(x)) as T;
  }

  /** Parte do modelo que muda o comportamento (sem posições nem aspeto). */
  function behaviourKey(m: Model): string {
    return JSON.stringify({ ...m, name: '', description: '', entityVisual: null, objects: m.objects.map((o) => ({ ...o, position: null, visual: null })) });
  }

  function rebuildObjects(): void {
    const m = store.model;
    gizmo.detach();
    objectsRoot.clear();
    linksRoot.clear();
    visuals = new Map();
    for (const o of m.objects) {
      let base = o.type;
      try {
        base = getType(m, o.type).lineage[0];
      } catch {
        /* tipo desconhecido */
      }
      base = SHAPE_OF[base] ?? base;
      const g = new THREE.Group();
      g.userData.id = o.id;
      const p = toWorld(o);
      const v: VisualSpec = o.visual ?? {};
      g.position.copy(p).add(new THREE.Vector3(v.offset?.x ?? 0, v.offset?.y ?? 0, v.offset?.z ?? 0));
      g.rotation.y = THREE.MathUtils.degToRad(v.rotation ?? 0);
      g.scale.setScalar(v.scale ?? 1);
      const body = new THREE.Group();
      g.add(body);
      body.add(primitive(base, COLORS[base] ?? 0x8a5cc4));
      const lab = label(o.id);
      lab.position.set(0, 2.1 * (1 / (v.scale ?? 1)) + 0.3, 0);
      g.add(lab);
      objectsRoot.add(g);
      const vis: ObjVisual = { group: g, inPt: p.clone().add(new THREE.Vector3(-0.95, 0, 0)), outPt: p.clone().add(new THREE.Vector3(0.95, 0, 0)), queueDir: new THREE.Vector3(-1, 0, 0), top: base === 'Sink' ? 0.5 : base === 'Source' ? 0.3 : base === 'Decide' || base === 'Data' ? 0.4 : 1.18 };
      visuals.set(o.id, vis);
      if (v.model) {
        const url = v.model;
        loadGltf(url)
          .then(({ scene: src, animations }) => {
            if (visuals.get(o.id) !== vis) return;
            body.clear();
            const inst = normalize(cloneSkinned(src), BASE_SIZE);
            body.add(inst);
            const box = new THREE.Box3().setFromObject(inst);
            vis.top = box.max.y;
            if (animations.length) {
              vis.mixer = new THREE.AnimationMixer(inst);
              animations.forEach((a) => vis.mixer!.clipAction(a).play());
            }
          })
          .catch(() => onMessage(`Não foi possível carregar o modelo 3D de ${o.id}. Confirme o endereço (tem de ser .glb ou .gltf e permitir acesso de outros sites).`, true));
      }
    }
    // ligações e direção das filas
    for (const l of m.links) {
      const a = visuals.get(l.from);
      const b = visuals.get(l.to);
      if (!a || !b) continue;
      const dir = b.group.position.clone().sub(a.group.position).setY(0);
      if (dir.lengthSq() < 1e-6) continue;
      dir.normalize();
      a.outPt = a.group.position.clone().addScaledVector(dir, 0.95);
      b.inPt = b.group.position.clone().addScaledVector(dir, -0.95);
      b.queueDir = dir.clone().negate();
    }
    for (const l of m.links) {
      const lane = laneEnds(l.from, l.to, 0);
      if (!lane) continue;
      const { start, end } = lane;
      const len = start.distanceTo(end);
      if (len < 1e-3) continue;
      const strip = new THREE.Mesh(
        new THREE.PlaneGeometry(len, 0.35),
        new THREE.MeshStandardMaterial({ color: 0x9aa6b5, roughness: 0.9, transparent: true, opacity: 0.7 }),
      );
      strip.rotation.x = -Math.PI / 2;
      strip.rotation.z = -Math.atan2(end.z - start.z, end.x - start.x);
      strip.position.copy(start.clone().add(end).multiplyScalar(0.5)).setY(0.01);
      strip.receiveShadow = true;
      linksRoot.add(strip);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 12), new THREE.MeshStandardMaterial({ color: 0x7d8896 }));
      arrow.position.copy(start.clone().lerp(end, 0.5)).setY(0.05);
      arrow.rotation.set(0, 0, -Math.PI / 2);
      arrow.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), -Math.atan2(end.z - start.z, end.x - start.x));
      linksRoot.add(arrow);
    }
    attachGizmo();
  }

  function loadEntityTemplate(): void {
    entityTemplate = null;
    for (const [, mesh] of entityMeshes) entitiesRoot.remove(mesh);
    entityMeshes.clear();
    entityMixers.clear();
    const url = store.model.entityVisual?.model;
    if (!url) return;
    loadGltf(url)
      .then(({ scene: src, animations }) => {
        if (store.model.entityVisual?.model !== url) return;
        entityTemplate = { obj: src, animations };
        for (const [, mesh] of entityMeshes) entitiesRoot.remove(mesh);
        entityMeshes.clear();
        entityMixers.clear();
      })
      .catch(() => onMessage('Não foi possível carregar o modelo 3D das entidades.', true));
  }

  const entityGeo = new THREE.SphereGeometry(0.22, 18, 12);
  /** Um material por figura (cor), partilhado pelas esferas com a mesma figura. */
  const entityMats = new Map<number, THREE.MeshStandardMaterial>();
  function entityMat(picture: number): THREE.MeshStandardMaterial {
    let mat = entityMats.get(picture);
    if (!mat) entityMats.set(picture, (mat = new THREE.MeshStandardMaterial({ color: pictureFor(picture).color, roughness: 0.5 })));
    return mat;
  }
  /** Muda a cor da entidade para a da sua figura. Nos modelos glTF tinge os materiais (cópias próprias). */
  function applyPicture(m: THREE.Object3D, picture: number): void {
    if (m.userData.picture === picture) return;
    m.userData.picture = picture;
    if (m instanceof THREE.Mesh && m.geometry === entityGeo) {
      m.material = entityMat(picture);
      return;
    }
    const tint = new THREE.Color(pictureFor(picture).color);
    m.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (!o.userData.ownMats) {
        o.material = Array.isArray(o.material) ? o.material.map((x) => x.clone()) : o.material.clone();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        o.userData.ownMats = mats;
        o.userData.baseColors = mats.map((x) => ('color' in x && x.color instanceof THREE.Color ? x.color.clone() : null));
      }
      (o.userData.ownMats as THREE.Material[]).forEach((x, i) => {
        const base = (o.userData.baseColors as (THREE.Color | null)[])[i];
        if (base && 'color' in x && x.color instanceof THREE.Color)
          x.color.copy(picture === DEFAULT_PICTURE ? base : base.clone().lerp(tint, 0.65));
      });
    });
  }
  function entityMesh(id: number): THREE.Object3D {
    let m = entityMeshes.get(id);
    if (!m) {
      if (entityTemplate) {
        m = normalize(cloneSkinned(entityTemplate.obj), 0.6 * (store.model.entityVisual?.scale ?? 1));
        if (entityTemplate.animations.length) {
          const mixer = new THREE.AnimationMixer(m);
          entityTemplate.animations.forEach((a) => mixer.clipAction(a).play());
          entityMixers.set(id, mixer);
        }
      } else {
        m = new THREE.Mesh(entityGeo, entityMat(DEFAULT_PICTURE));
        m.userData.picture = DEFAULT_PICTURE;
        m.castShadow = true;
      }
      entityMeshes.set(id, m);
      entitiesRoot.add(m);
    }
    return m;
  }

  function placeEntities(): void {
    const seen = new Set<number>();
    const serviceSlots = new Map<string, number[]>();
    for (const [id, place] of animator.entities) if (place.kind === 'service') {
      const arr = serviceSlots.get(place.obj) ?? [];
      arr.push(id);
      serviceSlots.set(place.obj, arr);
    }
    for (const [id, place] of animator.entities) {
      const pos = positionOf(id, place, serviceSlots);
      if (!pos) continue;
      const m = entityMesh(id);
      applyPicture(m, animator.pictures.get(id) ?? DEFAULT_PICTURE);
      const prev = m.position.clone();
      m.position.copy(pos);
      const d = pos.clone().sub(prev).setY(0);
      if (d.lengthSq() > 1e-6 && entityTemplate) m.rotation.y = Math.atan2(d.x, d.z);
      seen.add(id);
    }
    for (const [id, m] of entityMeshes) {
      if (!seen.has(id)) {
        entitiesRoot.remove(m);
        entityMeshes.delete(id);
        entityMixers.delete(id);
      }
    }
  }

  /** Há ligação nos dois sentidos entre os dois blocos? */
  function twoWay(from: string, to: string): boolean {
    const ls = store.model.links;
    return ls.some((l) => l.from === from && l.to === to) && ls.some((l) => l.from === to && l.to === from);
  }

  /**
   * Extremos do caminho de uma ligação (recuados `inset` a partir do centro de cada bloco). Quando há ida e
   * volta entre os mesmos blocos, cada sentido fica na sua faixa, desviada para a direita de quem segue.
   */
  function laneEnds(from: string, to: string, inset: number): { start: THREE.Vector3; end: THREE.Vector3 } | null {
    const a = visuals.get(from);
    const b = visuals.get(to);
    if (!a || !b) return null;
    const pa = a.group.position.clone();
    const pb = b.group.position.clone();
    const dir = pb.clone().sub(pa).setY(0);
    if (dir.lengthSq() < 1e-6) return { start: pa, end: pb };
    dir.normalize();
    const off = twoWay(from, to) ? new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(0.42) : new THREE.Vector3();
    return { start: pa.addScaledVector(dir, inset).add(off), end: pb.addScaledVector(dir, -inset).add(off) };
  }

  function positionOf(id: number, place: EntityPlace, slots: Map<string, number[]>): THREE.Vector3 | null {
    const r = entityTemplate ? 0 : 0.22;
    if (place.kind === 'transit') {
      const a = visuals.get(place.from);
      const b = visuals.get(place.to);
      if (!a || !b) return null;
      const f = Math.min(1, Math.max(0, (animator.time - place.t0) / (place.t1 - place.t0)));
      const lane = twoWay(place.from, place.to) ? laneEnds(place.from, place.to, 0.95) : null;
      return (lane ? lane.start.lerp(lane.end, f) : a.outPt.clone().lerp(b.inPt, f)).setY(r + 0.02);
    }
    const v = visuals.get(place.obj);
    if (!v) return null;
    if (place.kind === 'queue') {
      const q = animator.sim.objectState(place.obj)?.queue ?? [];
      const i = Math.max(0, q.indexOf(id));
      return v.inPt.clone().addScaledVector(v.queueDir, 0.35 + i * 0.6).setY(r + 0.02);
    }
    if (place.kind === 'service') {
      const arr = slots.get(place.obj) ?? [id];
      const i = arr.indexOf(id);
      const n = arr.length;
      const s = v.group.scale.x;
      const offset = (i - (n - 1) / 2) * 0.5;
      const side = new THREE.Vector3(-v.queueDir.z, 0, v.queueDir.x);
      return v.group.position.clone().addScaledVector(side, offset).setY(v.top * s + r);
    }
    return v.group.position.clone().setY(v.top * v.group.scale.x + r);
  }

  // --- pegas (TransformControls)
  function attachGizmo(): void {
    const s = store.selection;
    gizmoTarget = s?.kind === 'object' ? s.id : null;
    const vis = gizmoTarget ? visuals.get(gizmoTarget) : undefined;
    if (vis) {
      gizmo.attach(vis.group);
      gizmoModes.hidden = false;
    } else {
      gizmo.detach();
      gizmoModes.hidden = true;
    }
  }

  function commitGizmo(): void {
    const id = gizmoTarget;
    const vis = id ? visuals.get(id) : undefined;
    if (!id || !vis) return;
    const g = vis.group;
    store.edit((m) => {
      const o = m.objects.find((x) => x.id === id);
      if (!o) return;
      const off = o.visual?.offset ?? { x: 0, y: 0, z: 0 };
      o.position = { ...(o.position ?? { x: 0, y: 0 }), x: Math.round((g.position.x - off.x) * PX_PER_M), y: Math.round((g.position.z - off.z) * PX_PER_M) };
      const vis2: VisualSpec = { ...(o.visual ?? {}) };
      const rot = Math.round(THREE.MathUtils.radToDeg(g.rotation.y));
      const sc = Math.round(g.scale.x * 100) / 100;
      if (rot) vis2.rotation = rot;
      else delete vis2.rotation;
      if (sc !== 1) vis2.scale = sc;
      else delete vis2.scale;
      o.visual = Object.keys(vis2).length ? vis2 : undefined;
      if (!o.visual) delete o.visual;
    });
  }
  gizmo.addEventListener('objectChange', () => {
    if (gizmo.mode === 'scale') {
      const g = gizmo.object!;
      const k = (g.scale.x + g.scale.y + g.scale.z) / 3; // escala proporcional
      g.scale.setScalar(Math.max(0.1, k));
    }
  });
  gizmoModes.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => setMode(b.dataset.mode as 'translate' | 'rotate' | 'scale')),
  );
  function setMode(mode: 'translate' | 'rotate' | 'scale'): void {
    gizmo.setMode(mode);
    gizmo.showX = mode !== 'rotate';
    gizmo.showZ = mode !== 'rotate';
    gizmo.showY = mode !== 'translate';
    if (mode === 'scale') {
      gizmo.showX = gizmo.showY = gizmo.showZ = true;
    }
    gizmoModes.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  }
  setMode('translate');

  // clicar para selecionar
  const ray = new THREE.Raycaster();
  let downAt: { x: number; y: number } | null = null;
  renderer.domElement.addEventListener('pointerdown', (e) => (downAt = { x: e.clientX, y: e.clientY }));
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4) return;
    if ((gizmo as unknown as { dragging: boolean }).dragging) return;
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(objectsRoot.children, true)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && o.userData.id === undefined) o = o.parent;
    if (o) store.select({ kind: 'object', id: o.userData.id as string });
    else if (!hit) store.select(null);
  });

  // --- controlos da animação
  const updatePlay = () => (playBtn.textContent = animator.playing ? '⏸' : '▶');
  playBtn.addEventListener('click', () => {
    animator.playing = !animator.playing;
    updatePlay();
  });
  el.querySelector('[data-a=frame]')!.addEventListener('click', () => frameCamera());
  el.querySelector('[data-a=reset]')!.addEventListener('click', () => {
    animator.reset(clone(store.model));
    placeEntities();
  });
  el.querySelector<HTMLSelectElement>('[data-a=speed]')!.addEventListener('change', (e) => {
    animator.speed = Number((e.target as HTMLSelectElement).value);
  });
  el.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    if (e.key === ' ') {
      e.preventDefault();
      playBtn.click();
    } else if (e.key === 'w') setMode('translate');
    else if (e.key === 'e') setMode('rotate');
    else if (e.key === 'r') setMode('scale');
  });
  el.tabIndex = 0;
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());

  function frameCamera(): void {
    const box = new THREE.Box3();
    for (const v of visuals.values()) box.expandByPoint(v.group.position);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const size = Math.max(8, box.getSize(new THREE.Vector3()).length());
    orbit.target.copy(c);
    const dist = size / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / Math.min(1, camera.aspect) * 1.05;
    camera.position.copy(c).add(new THREE.Vector3(0, dist * 0.75, dist * 0.66));
    sun.position.copy(c).add(new THREE.Vector3(20, 30, 12));
    sun.target.position.copy(c);
  }

  function sync(): void {
    const vk = JSON.stringify([store.model.objects, store.model.links]);
    if (vk !== visualKey) {
      const first = visualKey === '';
      visualKey = vk;
      rebuildObjects();
      if (first) frameCamera();
    } else attachGizmo();
    const bk = behaviourKey(store.model);
    if (bk !== structureKey) {
      structureKey = bk;
      animator.reset(clone(store.model));
    }
    const eu = store.model.entityVisual?.model ?? '';
    if (eu !== (entityTemplateUrl ?? '')) {
      entityTemplateUrl = eu;
      loadEntityTemplate();
    }
  }
  let entityTemplateUrl: string | null = null;

  function resize(): void {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(el);

  const timer = new THREE.Timer();
  let infoTick = 0;
  function loop(ts: number): void {
    if (!active) return;
    requestAnimationFrame(loop);
    timer.update(ts);
    const dt = Math.min(0.1, timer.getDelta());
    animator.tick(dt);
    placeEntities();
    for (const v of visuals.values()) v.mixer?.update(dt);
    for (const mx of entityMixers.values()) mx.update(dt);
    orbit.update();
    renderer.render(scene, camera);
    const unit = store.model.timeUnit ? ` ${store.model.timeUnit}` : '';
    clock.textContent = `t = ${animator.time.toLocaleString(locale(), { maximumFractionDigits: 1, minimumFractionDigits: 1 })}${unit}`;
    if (animator.error) {
      errBox.hidden = false;
      errBox.textContent = animator.error;
      updatePlay();
    } else errBox.hidden = true;
    if ((infoTick += dt) > 0.25) {
      infoTick = 0;
      info.innerHTML = [...visuals.keys()]
        .map((id) => {
          const s = animator.sim.objectState(id);
          if (!s || !Number.isFinite(s.capacity)) return '';
          return `<div><strong>${esc(id)}</strong> em serviço ${s.busy}/${s.capacity} · fila ${s.queue.length}</div>`;
        })
        .join('');
    }
  }

  store.subscribe(() => {
    if (active) sync();
  });

  return {
    element: el,
    frame: () => frameCamera(),
    setActive(a: boolean) {
      if (a === active) return;
      active = a;
      if (a) {
        resize();
        sync();
        requestAnimationFrame(loop);
        el.focus();
      } else {
        animator.playing = false;
        updatePlay();
      }
    },
  };
}
