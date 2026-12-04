// Vue 3D du simulateur : labyrinthe aux couleurs IEEE, carte mentale de la souris projetée au sol
// (cases visitées, numéros du floodfill, trajets), murs découverts en surbrillance, et le robot du Studio.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DX, DY, gHas, gNext, goalCells, type Grid } from '../core/grid.ts';
import { FLOOD_INF, floodDistances, type Frame } from '../core/solvers.ts';
import { TextureKit } from '../play/textures.ts';
import { Robot, IR_SENSORS, type RobotDriveState } from '../play/robot.ts';

const CELL = 4;
const WALL_T = 0.27;
const WALL_H = 50 / 45;
const CAP_H = 0.05;

export type CamMode = 'overview' | 'top' | 'follow';

export interface MapState {
  /** index de l'étape courante dans `frames` */
  index: number;
  frames: readonly Frame[];
  /** numéros du floodfill à afficher (null = aucun) */
  flood: 'goal' | 'start' | null;
  /** chemin prévu pour le speed run (affiché en pointillés), ou null */
  plan: readonly number[] | null;
}

export class SimView {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.5, 600);
  private controls: OrbitControls;
  private kit: TextureKit;
  private robot: Robot;
  private mazeGroup = new THREE.Group();
  private caps: THREE.InstancedMesh | null = null;
  private segOf = new Int32Array(0);
  private capKnown = new Uint8Array(0);
  private overlay: HTMLCanvasElement;
  private overlayCtx: CanvasRenderingContext2D;
  private overlayTex: THREE.CanvasTexture;
  private overlayMesh: THREE.Mesh;
  private grid: Grid | null = null;
  private half = 0;
  private camMode: CamMode = 'overview';
  private resizeObs: ResizeObserver;
  private drive: RobotDriveState = { v: 0, yawRate: 0, accel: 0, led: 'idle', power: 1, beamPower: 1, time: 0, beam: new Float32Array(IR_SENSORS.length), scan: 0, celebrate: 0 };
  private sensorTmp = new Float32Array(4);
  private lastPose = { x: 0, z: 0, h: 0 };
  private disposed = false;
  private robotScale = 1;
  private light = false;
  private baseMat: THREE.MeshStandardMaterial | null = null;
  private hemi = new THREE.HemisphereLight(0xa8c4ff, 0x1a140f, 0.55);
  private readonly host: HTMLElement;

  constructor(host: HTMLElement) {
    this.host = host;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'sim-gl';
    host.append(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0x0b0e12);
    this.scene.fog = new THREE.Fog(0x0b0e12, 160, 320);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    pm.dispose();

    const key = new THREE.DirectionalLight(0xfff0e0, 2.2);
    key.position.set(-40, 90, 50);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0005;
    const sc = key.shadow.camera;
    sc.left = sc.bottom = -75;
    sc.right = sc.top = 75;
    sc.near = 10;
    sc.far = 250;
    this.scene.add(key, this.hemi);
    this.scene.add(this.mazeGroup);

    this.overlay = document.createElement('canvas');
    this.overlay.width = this.overlay.height = 1024;
    this.overlayCtx = this.overlay.getContext('2d') as CanvasRenderingContext2D;
    this.overlayTex = new THREE.CanvasTexture(this.overlay);
    this.overlayTex.colorSpace = THREE.SRGBColorSpace;
    this.overlayTex.anisotropy = 8;
    this.overlayMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.overlayTex, transparent: true, depthWrite: false, toneMapped: false }));
    this.overlayMesh.rotation.x = -Math.PI / 2;
    this.overlayMesh.position.y = 0.02;
    this.overlayMesh.renderOrder = 1;
    this.scene.add(this.overlayMesh);

    this.kit = new TextureKit(this.renderer, 7);
    this.kit.generate();
    this.robot = new Robot(this.kit);
    this.robot.setShadows(true);
    this.scene.add(this.robot.root);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.addEventListener('start', () => {
      if (this.camMode === 'follow') this.camMode = 'overview';
    });
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.resize();
  }

  /** Thème clair (fond #f1f3f5 de l'application d'origine) ou sombre ; le sol reste noir dans les deux cas. */
  setTheme(light: boolean): void {
    this.light = light;
    const bg = light ? 0xf1f3f5 : 0x0b0e12;
    (this.scene.background as THREE.Color).setHex(bg);
    (this.scene.fog as THREE.Fog).color.setHex(bg);
    this.hemi.groundColor.setHex(light ? 0x8a8f96 : 0x1a140f);
    this.hemi.intensity = light ? 0.7 : 0.55;
    this.baseMat?.color.setHex(light ? 0xadb5bd : 0x2a2f36);
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------------------
  // Labyrinthe
  // ---------------------------------------------------------------------------

  cellPos(cell: number): [number, number] {
    const n = (this.grid as Grid).size;
    return [((cell % n) - (n - 1) / 2) * CELL, ((n - 1) / 2 - ((cell / n) | 0)) * CELL];
  }

  setGrid(g: Grid): void {
    this.grid = g;
    const n = g.size;
    this.half = (n * CELL) / 2;
    for (const o of [...this.mazeGroup.children]) {
      this.mazeGroup.remove(o);
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose?.();
    }
    // échelle : demi-format (cases de 9 cm) → tout est 2 fois plus petit, on garde la taille de case et on réduit le robot
    this.robotScale = n > 16 ? 0.5 : 1;
    this.robot.root.scale.setScalar(this.robotScale);
    const wallH = WALL_H * this.robotScale;

    const floor = new THREE.Mesh(new THREE.BoxGeometry(n * CELL + 2, 0.4, n * CELL + 2), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.92 }));
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    this.mazeGroup.add(floor);
    this.baseMat = new THREE.MeshStandardMaterial({ color: this.light ? 0xadb5bd : 0x2a2f36, roughness: 0.8 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(n * CELL + 6, 1.2, n * CELL + 6), this.baseMat);
    base.position.y = -1.0;
    this.mazeGroup.add(base);

    // départ et but
    const pad = (cell: number, color: number) => {
      const [x, z] = this.cellPos(cell);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(CELL - 0.5, CELL - 0.5), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.01, z);
      this.mazeGroup.add(m);
    };
    pad(0, 0x4aa8ff);
    for (const c of goalCells(n)) pad(c, 0x79dd6f);

    // murs : énumération identique à la nomenclature (nord de chaque case, sud de la 1re rangée, ouest, est de la dernière colonne)
    const segs: Array<{ x: number; z: number; horiz: boolean }> = [];
    this.segOf = new Int32Array(n * n * 4).fill(-1);
    const addSeg = (cell: number, d: number) => {
      const [x, z] = this.cellPos(cell);
      const i = segs.length;
      segs.push({ x: x + (DX[d] * CELL) / 2, z: z - (DY[d] * CELL) / 2, horiz: d === 0 || d === 2 });
      this.segOf[cell * 4 + d] = i;
      const nb = gNext(n, cell, d);
      if (nb >= 0) this.segOf[nb * 4 + ((d + 2) & 3)] = i;
    };
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const c = y * n + x;
        if (gHas(g, c, 0)) addSeg(c, 0);
        if (y === 0 && gHas(g, c, 2)) addSeg(c, 2);
        if (gHas(g, c, 3)) addSeg(c, 3);
        if (x === n - 1 && gHas(g, c, 1)) addSeg(c, 1);
      }
    }
    const len = CELL - WALL_T;
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf1f1ee, roughness: 0.55 });
    const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(len, wallH - CAP_H, WALL_T), wallMat, Math.max(1, segs.length));
    const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(len, CAP_H, WALL_T + 0.01), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), Math.max(1, segs.length));
    const dm = new THREE.Object3D();
    segs.forEach((s, i) => {
      dm.rotation.set(0, s.horiz ? 0 : Math.PI / 2, 0);
      dm.position.set(s.x, (wallH - CAP_H) / 2, s.z);
      dm.updateMatrix();
      walls.setMatrixAt(i, dm.matrix);
      dm.position.y = wallH - CAP_H / 2;
      dm.updateMatrix();
      caps.setMatrixAt(i, dm.matrix);
    });
    walls.count = caps.count = segs.length;
    walls.castShadow = walls.receiveShadow = true;
    this.capKnown = new Uint8Array(segs.length);
    for (let i = 0; i < segs.length; i++) caps.setColorAt(i, CAP_RED);
    if (caps.instanceColor) caps.instanceColor.needsUpdate = true;
    this.caps = caps;
    // poteaux (sauf celui du centre)
    const posts: Array<[number, number]> = [];
    for (let px = 0; px <= n; px++) for (let py = 0; py <= n; py++) if (!(px === n / 2 && py === n / 2)) posts.push([px, py]);
    const postMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(WALL_T + 0.02, wallH - CAP_H, WALL_T + 0.02), wallMat, posts.length);
    const postCaps = new THREE.InstancedMesh(new THREE.BoxGeometry(WALL_T + 0.03, CAP_H, WALL_T + 0.03), new THREE.MeshStandardMaterial({ color: 0xd8333f, roughness: 0.45 }), posts.length);
    posts.forEach(([px, py], i) => {
      dm.rotation.set(0, 0, 0);
      dm.position.set(px * CELL - this.half, (wallH - CAP_H) / 2, this.half - py * CELL);
      dm.updateMatrix();
      postMesh.setMatrixAt(i, dm.matrix);
      dm.position.y = wallH - CAP_H / 2;
      dm.updateMatrix();
      postCaps.setMatrixAt(i, dm.matrix);
    });
    postMesh.castShadow = true;
    this.mazeGroup.add(walls, caps, postMesh, postCaps);

    // calque « carte mentale » au sol
    const px = Math.min(2048, Math.max(1024, n * 64));
    if (this.overlay.width !== px) {
      // nouvelle taille : le GPU doit réallouer la texture
      this.overlayTex.dispose();
      this.overlay.width = this.overlay.height = px;
    }
    this.overlayMesh.scale.set(n * CELL, n * CELL, 1);
    this.overlayTex.needsUpdate = true;
    this.setCamera(this.camMode, true);
  }

  // ---------------------------------------------------------------------------
  // Carte mentale (murs découverts, cases visitées, numéros, trajets)
  // ---------------------------------------------------------------------------

  drawMap(st: MapState): void {
    const g = this.grid;
    if (!g || !this.caps) return;
    const n = g.size;
    const frames = st.frames;
    const last = Math.min(st.index, frames.length - 1);
    // murs découverts jusqu'à l'étape courante
    const known = new Uint8Array(this.capKnown.length);
    const knownWalls = new Uint8Array(n * n);
    for (let c = 0; c < n * n; c++) for (let d = 0; d < 4; d++) if (gNext(n, c, d) < 0) knownWalls[c] |= 1 << d;
    const visited = new Uint8Array(n * n);
    for (let i = 0; i <= last; i++) {
      const f = frames[i];
      if (!visited[f.cell]) visited[f.cell] = f.phase === 'search' ? 1 : f.phase === 'return' ? 2 : 3;
      for (const e of f.walls) {
        const c = e >> 2;
        const d = e & 3;
        knownWalls[c] |= 1 << d;
        const nb = gNext(n, c, d);
        if (nb >= 0) knownWalls[nb] |= 1 << ((d + 2) & 3);
        const s = this.segOf[e];
        if (s >= 0) known[s] = 1;
      }
    }
    let capDirty = false;
    for (let i = 0; i < known.length; i++) {
      if (known[i] !== this.capKnown[i]) {
        this.caps.setColorAt(i, known[i] ? CAP_KNOWN : CAP_RED);
        this.capKnown[i] = known[i];
        capDirty = true;
      }
    }
    if (capDirty && this.caps.instanceColor) this.caps.instanceColor.needsUpdate = true;

    const ctx = this.overlayCtx;
    const W = this.overlay.width;
    const cp = W / n;
    ctx.clearRect(0, 0, W, W);
    const cxp = (c: number) => ((c % n) + 0.5) * cp;
    const cyp = (c: number) => (n - 1 - ((c / n) | 0) + 0.5) * cp;
    // cases visitées
    for (let c = 0; c < n * n; c++) {
      if (!visited[c]) continue;
      ctx.fillStyle = visited[c] === 1 ? 'rgba(255,179,64,0.16)' : visited[c] === 2 ? 'rgba(74,168,255,0.16)' : 'rgba(121,221,111,0.14)';
      ctx.fillRect((c % n) * cp + 2, (n - 1 - ((c / n) | 0)) * cp + 2, cp - 4, cp - 4);
    }
    // numéros du floodfill (distance au but sur la carte connue)
    if (st.flood) {
      const targets = st.flood === 'goal' ? goalCells(n) : [0];
      const dist = floodDistances(n, knownWalls, targets);
      ctx.font = `600 ${Math.round(cp * 0.34)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let c = 0; c < n * n; c++) {
        if (dist[c] >= FLOOD_INF) continue;
        ctx.fillStyle = visited[c] ? 'rgba(255,255,255,0.92)' : 'rgba(200,214,230,0.45)';
        ctx.fillText(String(dist[c]), cxp(c), cyp(c));
      }
    }
    // chemin prévu du speed run
    if (st.plan && st.plan.length > 1) {
      ctx.save();
      ctx.setLineDash([cp * 0.18, cp * 0.14]);
      ctx.strokeStyle = 'rgba(121,221,111,0.85)';
      ctx.lineWidth = cp * 0.09;
      ctx.lineCap = 'round';
      ctx.beginPath();
      st.plan.forEach((c, i) => (i ? ctx.lineTo(cxp(c), cyp(c)) : ctx.moveTo(cxp(c), cyp(c))));
      ctx.stroke();
      ctx.restore();
    }
    // trajet parcouru (couleur par phase)
    const colors: Record<Frame['phase'], string> = { search: '#ffb340', return: '#4aa8ff', speed: '#79dd6f' };
    ctx.lineWidth = cp * 0.07;
    ctx.lineJoin = ctx.lineCap = 'round';
    for (let i = 1; i <= last; i++) {
      const a = frames[i - 1];
      const b = frames[i];
      if (a.cell === b.cell) continue;
      ctx.strokeStyle = colors[b.phase];
      ctx.globalAlpha = b.phase === 'speed' ? 1 : 0.75;
      ctx.beginPath();
      ctx.moveTo(cxp(a.cell), cyp(a.cell));
      ctx.lineTo(cxp(b.cell), cyp(b.cell));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    this.overlayTex.needsUpdate = true;
  }

  /**
   * Rendu du moteur IEEE de l'équipe (Maze3D.jsx d'origine) : cases explorées en jaune, trace d'exploration
   * jaune, trace du Fast Run à la couleur de l'algorithme. Les murs gardent leur dessus rouge.
   */
  drawTeam(explored: Iterable<number>, exploration: readonly number[], speed: readonly number[], speedColor: string): void {
    const g = this.grid;
    if (!g || !this.caps) return;
    let capDirty = false;
    for (let i = 0; i < this.capKnown.length; i++) {
      if (this.capKnown[i]) {
        this.caps.setColorAt(i, CAP_RED);
        this.capKnown[i] = 0;
        capDirty = true;
      }
    }
    if (capDirty && this.caps.instanceColor) this.caps.instanceColor.needsUpdate = true;
    const n = g.size;
    const ctx = this.overlayCtx;
    const W = this.overlay.width;
    const cp = W / n;
    ctx.clearRect(0, 0, W, W);
    const cxp = (c: number) => ((c % n) + 0.5) * cp;
    const cyp = (c: number) => (n - 1 - ((c / n) | 0) + 0.5) * cp;
    ctx.fillStyle = 'rgba(252,196,25,0.30)';
    for (const c of explored) ctx.fillRect((c % n) * cp + cp * 0.08, (n - 1 - ((c / n) | 0)) * cp + cp * 0.08, cp * 0.84, cp * 0.84);
    const trail = (cells: readonly number[], color: string, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 1; i < cells.length; i++) {
        const a = cells[i - 1];
        const b = cells[i];
        const adjacent = Math.abs((a % n) - (b % n)) + Math.abs(((a / n) | 0) - ((b / n) | 0)) === 1;
        if (!adjacent) continue;
        ctx.moveTo(cxp(a), cyp(a));
        ctx.lineTo(cxp(b), cyp(b));
      }
      ctx.stroke();
    };
    trail(exploration, '#fcc419', cp * 0.07);
    trail(speed, speedColor, cp * 0.1);
    this.overlayTex.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------
  // Robot et caméra
  // ---------------------------------------------------------------------------

  /** Pose du robot en coordonnées monde (x, z, cap) et état d'animation. */
  setRobot(x: number, z: number, heading: number, dt: number, moving: 'idle' | 'search' | 'speed', celebrate: number): void {
    const g = this.grid;
    if (!g) return;
    const dx = x - this.lastPose.x;
    const dz = z - this.lastPose.z;
    const v = dt > 0 ? Math.hypot(dx, dz) / dt / this.robotScale : 0;
    let dh = heading - this.lastPose.h;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    this.lastPose = { x, z, h: heading };
    const d = this.drive;
    d.v = v;
    d.yawRate = dt > 0 ? dh / dt : 0;
    d.accel = 0;
    d.time += dt;
    d.led = moving === 'speed' ? 'boost' : moving === 'search' ? 'run' : celebrate > 0 ? 'rainbow' : 'idle';
    d.celebrate = celebrate;
    d.scan = moving === 'search' ? 1 : 0;
    for (let i = 0; i < IR_SENSORS.length; i++) {
      this.robot.sensorWorld(i, x, z, heading, this.sensorTmp);
      d.beam[i] = this.ray(this.sensorTmp[0], this.sensorTmp[1], this.sensorTmp[2], this.sensorTmp[3], 6 * this.robotScale);
    }
    this.robot.root.position.set(x, 0, z);
    this.robot.root.rotation.set(0, heading, 0);
    this.robot.update(dt, d, x, z, heading);
    if (this.camMode === 'follow') {
      const back = 14;
      const want = new THREE.Vector3(x - Math.sin(heading) * back, 13, z - Math.cos(heading) * back);
      this.camera.position.lerp(want, Math.min(1, dt * 3));
      this.controls.target.lerp(new THREE.Vector3(x + Math.sin(heading) * 4, 0, z + Math.cos(heading) * 4), Math.min(1, dt * 4));
    }
  }

  /** Distance (u) d'un point à un mur le long d'une direction (marche par petits pas). */
  private ray(x: number, z: number, dx: number, dz: number, max: number): number {
    const g = this.grid as Grid;
    const n = g.size;
    const cellAt = (px: number, pz: number) => {
      const cx = Math.floor((px + this.half) / CELL);
      const cy = Math.floor((this.half - pz) / CELL);
      return cx < 0 || cy < 0 || cx >= n || cy >= n ? -1 : cy * n + cx;
    };
    let prev = cellAt(x, z);
    if (prev < 0) return 0;
    const step = 0.05;
    for (let s = step; s <= max; s += step) {
      const c = cellAt(x + dx * s, z + dz * s);
      if (c === prev) continue;
      if (c < 0) return s;
      const ddx = (c % n) - (prev % n);
      const ddy = ((c / n) | 0) - ((prev / n) | 0);
      let d = -1;
      for (let k = 0; k < 4; k++) if (DX[k] === ddx && DY[k] === ddy) d = k;
      if (d < 0 || gHas(g, prev, d)) return Math.max(0, s - WALL_T / 2);
      prev = c;
    }
    return max;
  }

  setCamera(mode: CamMode, snap = false): void {
    this.camMode = mode;
    const span = this.half * 2;
    if (mode === 'top') {
      this.camera.position.set(0, span * 1.45, 0.01);
      this.controls.target.set(0, 0, 0);
    } else if (mode === 'overview') {
      // cadré pour laisser la place au chrono (en haut) et à la barre de lecture (en bas)
      this.camera.position.set(0, span * 1.42, span * 0.74);
      this.controls.target.set(0, 0, span * 0.075);
    } else if (snap) {
      this.camera.position.set(this.lastPose.x, 13, this.lastPose.z + 14);
    }
    this.controls.update();
  }

  get cameraMode(): CamMode {
    return this.camMode;
  }

  render(): void {
    if (this.disposed) return;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.robot.dispose();
    this.kit.dispose();
    this.overlayTex.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[];
        (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose());
      }
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}

const CAP_RED = new THREE.Color(0xd8333f);
const CAP_KNOWN = new THREE.Color(0x35d3c0);

/** Cap three.js (rotation.y) pour une direction de labyrinthe. */
export function headingOf(d: number): number {
  return Math.atan2(DX[d], -DY[d]);
}

export { CELL as SIM_CELL };
