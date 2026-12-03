// Monde 3D : murs et poteaux instanciés, sol MDF, décals d'usure, trajet coloré, zone d'arrivée, lumières.
// Aucune texture n'est échantillonnée avec des UV d'objet : tout est en coordonnées monde + variation par instance.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  SIZE, NORTH, EAST, SOUTH, WEST, hasWall, idx, cx, cy, hash32, mulberry32, isCenter, openings, type Maze,
} from '../core/maze.ts';
import {
  CELL, WALL_T, WALL_FACE, SEG_ARC, SEG_PIVOT, poseAt, type NavPlan, type Pose,
} from '../core/nav.ts';
import { legColor } from '../core/project.ts';
import { DECAL_GRID, DECAL_ROUGHNESS, makeCanvas, type TextureKit } from './textures.ts';

export const PANEL_W = 3.6;
export const PANEL_BOTTOM = 0.95;
export const PANEL_TOP_MARGIN = 0.38;
export const GOAL_PANEL_W = 7.0;
export const HALF_MAZE = (SIZE * CELL) / 2;

/** Hauteur stylisée des murs, calculée d'après le ratio des panneaux (slides lisibles). */
export function wallHeightFor(ratio: number): number {
  const r = Math.min(2.4, Math.max(1.0, ratio));
  return PANEL_BOTTOM + PANEL_W / r + PANEL_TOP_MARGIN;
}

export function cornerX(i: number): number {
  return i * CELL - HALF_MAZE;
}
export function cornerZ(j: number): number {
  return HALF_MAZE - j * CELL;
}

/** Distance du point (x, z) au premier mur dans la direction unitaire (dx, dz) — DDA sur la grille. */
export function rayToWall(maze: Maze, x: number, z: number, dx: number, dz: number, maxDist: number): number {
  // coordonnées « cellule » : u vers l'est, v vers le nord
  const u0 = (x + HALF_MAZE) / CELL;
  const v0 = (HALF_MAZE - z) / CELL;
  const du = dx / CELL;
  const dv = -dz / CELL;
  let cu = Math.floor(u0);
  let cv = Math.floor(v0);
  if (cu < 0 || cv < 0 || cu >= SIZE || cv >= SIZE) return maxDist;
  const stepU = du > 0 ? 1 : -1;
  const stepV = dv > 0 ? 1 : -1;
  const tDeltaU = du !== 0 ? Math.abs(1 / du) : Infinity;
  const tDeltaV = dv !== 0 ? Math.abs(1 / dv) : Infinity;
  let tMaxU = du !== 0 ? ((du > 0 ? cu + 1 - u0 : u0 - cu) / Math.abs(du)) : Infinity;
  let tMaxV = dv !== 0 ? ((dv > 0 ? cv + 1 - v0 : v0 - cv) / Math.abs(dv)) : Infinity;
  const halfT = (WALL_T / 2);
  for (let k = 0; k < 40; k++) {
    if (tMaxU < tMaxV) {
      const d = stepU > 0 ? EAST : WEST;
      if (hasWall(maze, idx(cu, cv), d)) return Math.max(0, Math.min(maxDist, tMaxU - halfT / Math.max(1e-6, Math.abs(dx))));
      cu += stepU;
      if (cu < 0 || cu >= SIZE) return Math.min(maxDist, tMaxU);
      if (tMaxU > maxDist) return maxDist;
      tMaxU += tDeltaU;
    } else {
      const d = stepV > 0 ? NORTH : SOUTH;
      if (hasWall(maze, idx(cu, cv), d)) return Math.max(0, Math.min(maxDist, tMaxV - halfT / Math.max(1e-6, Math.abs(dz))));
      cv += stepV;
      if (cv < 0 || cv >= SIZE) return Math.min(maxDist, tMaxV);
      if (tMaxV > maxDist) return maxDist;
      tMaxV += tDeltaV;
    }
  }
  return maxDist;
}

// ---------------------------------------------------------------------------
// Shaders injectés (onBeforeCompile)
// ---------------------------------------------------------------------------

const VERT_WORLD = /* glsl */ `
#include <worldpos_vertex>
vec4 mmW = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  mmW = instanceMatrix * mmW;
#endif
mmW = modelMatrix * mmW;
vWPos = mmW.xyz;
vLocal = position;
#ifdef USE_INSTANCING
  vInst = float(gl_InstanceID);
  vec3 mmN = mat3(instanceMatrix) * objectNormal;
#else
  vInst = 0.0;
  vec3 mmN = objectNormal;
#endif
vWNormal = normalize(mat3(modelMatrix) * mmN);
`;

const VARYINGS = 'varying vec3 vWPos;\nvarying vec3 vLocal;\nvarying float vInst;\nvarying vec3 vWNormal;\n';

function injectVertex(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VARYINGS}`)
    .replace('#include <worldpos_vertex>', VERT_WORLD);
}

/**
 * Construction du labyrinthe (séquence des coûts) : chaque mur / poteau a un ordre d'apparition (aOrder, 0..1,
 * distance au départ dans le labyrinthe) ; il « pousse » du sol quand la vague uWave le dépasse.
 */
const RISE_PARS = 'attribute float aOrder;\nuniform float uWave;\n';
const RISE = /* glsl */ `
#include <begin_vertex>
{
  float mmLt = clamp((uWave - aOrder) / 0.14, 0.0, 1.0);
  float mmQ = mmLt - 1.0;
  float mmE = 1.0 + 2.70158 * mmQ * mmQ * mmQ + 1.70158 * mmQ * mmQ;
  transformed.y *= mmE;
  if (mmLt <= 0.0) transformed = vec3(0.0);
}
`;
export const WAVE_W = 0.14;

function injectRise(shader: THREE.WebGLProgramParametersWithUniforms, wave: { value: number }): void {
  shader.uniforms.uWave = wave;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${RISE_PARS}`)
    .replace('#include <begin_vertex>', RISE);
}

const WALL_FRAG_PARS = /* glsl */ `
${VARYINGS}
uniform sampler2D uDetail;
uniform sampler2D uNoise;
uniform vec3 uDims;
uniform float uSeed;
uniform float uDetailOn;
uniform float uPaint;
uniform vec2 uOrigin;
uniform float uSpan;
`;

const WALL_MAP = /* glsl */ `
float ih = fract(sin(vInst * 12.9898 + uSeed) * 43758.5453);
float ih2 = fract(sin(vInst * 78.233 + uSeed * 1.7) * 24634.6345);
vec3 mmNw = normalize(vWNormal);
float mmTop = step(0.5, mmNw.y);
vec2 wuv = mmTop > 0.5 ? vWPos.xz : vec2(abs(mmNw.x) > 0.5 ? vWPos.z * sign(mmNw.x) : -vWPos.x * sign(mmNw.z), vWPos.y);
wuv += vec2(ih * 37.0 + mmNw.x * 13.7 + mmNw.z * 7.3, ih2 * 11.0);
vec2 mmUv = wuv / 2.3;
vec2 mmUv2 = mat2(0.857, -0.515, 0.515, 0.857) * (wuv / 5.9) + 0.37;
vec4 dA = mix(vec4(0.5), texture2D(uDetail, mmUv), uDetailOn);
vec4 dB = mix(vec4(0.5), texture2D(uDetail, mmUv2), uDetailOn);
vec4 nz = texture2D(uNoise, vWPos.xz * 0.0091 + vec2(vWPos.y * 0.013, ih * 0.21));
vec4 nz2 = texture2D(uNoise, wuv * 0.043 + vec2(ih2, ih));
float peel = mix(dA.r, dB.r, 0.4);
float grain = dA.g * 0.6 + dB.g * 0.4;
vec3 paint = vec3(0.80, 0.79, 0.745);
paint *= 0.95 + 0.05 * peel;
paint = mix(paint, paint * vec3(1.0, 0.93, 0.76), smoothstep(0.34, 0.8, nz.r) * 0.75);
paint *= 1.0 - 0.11 * grain;
paint *= 1.0 - 0.10 * dA.a;
float grime = (1.0 - smoothstep(0.0, 1.1, vWPos.y)) * (0.25 + 0.55 * nz2.g);
paint *= 1.0 - grime * 0.42;
paint *= vec3(1.0 + (ih - 0.5) * 0.05, 1.0, 1.0 + (ih2 - 0.5) * 0.06);
float mmEdge = min(uDims.y - vLocal.y, uDims.x * 0.5 - abs(vLocal.x));
float chipSel = step(0.5, fract(ih2 * 3.7 + ih));
float chipN = texture2D(uNoise, wuv * 0.31 + vec2(ih, ih2)).a;
float chipN2 = texture2D(uNoise, wuv * 1.9 + vec2(ih2, ih)).r;
float chipW = min(0.012 + 0.05 * smoothstep(0.55, 0.85, chipN), uDims.x * 0.1);
float mmChip = chipSel * (1.0 - mmTop) * (1.0 - smoothstep(chipW * 0.55, chipW, mmEdge)) * smoothstep(0.56, 0.66, chipN * 0.65 + chipN2 * 0.5);
vec3 wood = vec3(0.60, 0.44, 0.27) * (0.78 + 0.45 * dA.g);
vec3 lacquer = vec3(0.50, 0.03, 0.025) * (0.88 + 0.24 * nz.g);
float topWear = smoothstep(0.55, 0.95, dB.a * 0.6 + nz2.r * 0.7);
vec3 mmCol = mmTop > 0.5 ? mix(lacquer, lacquer * 1.7 + 0.04, topWear * 0.55) : mix(paint, wood, mmChip);
// peinture (séquence des coûts) : MDF brut tant que le front de peinture n'est pas passé
float mmPo = clamp(length(vWPos.xz - uOrigin) / uSpan, 0.0, 1.0) * 0.9 + (1.0 - clamp(vWPos.y / 3.0, 0.0, 1.0)) * 0.06 + nz.g * 0.04;
float mmPaint = smoothstep(mmPo, mmPo + 0.025, uPaint);
vec3 mmRaw = vec3(0.56, 0.42, 0.27) * (0.8 + 0.4 * dA.g) * (0.92 + 0.16 * nz.r);
diffuseColor.rgb = mix(mmRaw, mmCol, mmPaint);
`;

const WALL_ROUGH = /* glsl */ `
float roughnessFactor = mix(0.6, 0.8, dA.b) + (peel - 0.5) * 0.08 + (ih - 0.5) * 0.08;
roughnessFactor = mix(roughnessFactor, 0.88, mmChip);
roughnessFactor = mix(roughnessFactor, 0.2 + 0.3 * topWear, mmTop);
roughnessFactor = mix(0.86, roughnessFactor, mmPaint);
`;

const WALL_NORMAL = /* glsl */ `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN = texture2D(normalMap, mmUv).xyz * 2.0 - 1.0;
  vec3 mapN2 = texture2D(normalMap, mmUv2).xyz * 2.0 - 1.0;
  mapN = normalize(vec3(mapN.xy + mapN2.xy * 0.6, mapN.z));
  mapN.xy *= normalScale * (1.0 + mmChip * 3.0) * mix(1.0, 0.3, mmTop);
  mat3 mmTbn = getTangentFrame(-vViewPosition, normal, mmUv);
  normal = normalize(mmTbn * mapN);
#endif
`;

const FLOOR_FRAG_PARS = /* glsl */ `
${VARYINGS}
uniform sampler2D uDetail;
uniform sampler2D uNoise;
uniform sampler2D uMacro;
uniform float uDetailOn;
uniform float uMacroSize;
uniform vec2 uOrigin;
uniform float uFloorR;
uniform float uFloorGrid;
uniform vec2 uPulse;
`;

const FLOOR_MAP = /* glsl */ `
vec2 wp = vWPos.xz;
float mmFd = length(wp - uOrigin);
if (mmFd > uFloorR) discard;
vec2 uvM = (wp + uMacroSize * 0.5) / uMacroSize;
vec3 macro = texture2D(uMacro, vec2(uvM.x, 1.0 - uvM.y)).rgb;
vec2 mmUv = wp / 2.7;
vec2 mmUv2 = mat2(0.788, -0.616, 0.616, 0.788) * (wp / 6.3) + 0.61;
vec4 dA = mix(vec4(0.5, 0.0, 0.0, 0.5), texture2D(uDetail, mmUv), uDetailOn);
vec4 dB = mix(vec4(0.5, 0.0, 0.0, 0.5), texture2D(uDetail, mmUv2), uDetailOn);
vec4 nz = texture2D(uNoise, wp * 0.0113);
vec4 nz2 = texture2D(uNoise, wp * 0.047 + 0.3);
vec3 base = vec3(0.030, 0.030, 0.032) * (0.82 + 0.36 * nz.r) * (0.9 + 0.2 * dA.r);
base *= 0.45 + 1.1 * macro.r;
float scratch = max(dA.g, dB.g * 0.8);
base += vec3(0.055) * scratch;
float dust = clamp(macro.b * 1.2 + dA.b * 0.45 + smoothstep(0.6, 0.9, nz2.g) * 0.18, 0.0, 1.0);
base = mix(base, vec3(0.19, 0.18, 0.165), dust * 0.5);
float outside = step(${(HALF_MAZE + 0.2).toFixed(2)}, max(abs(wp.x), abs(wp.y)));
base = mix(base, base * 0.55, outside);
diffuseColor.rgb = base;
`;

/** Lueurs de construction : front du sol, quadrillage « plan », onde d'énergie de la mise sous tension. */
const FLOOR_GLOW = /* glsl */ `
#include <emissivemap_fragment>
{
  float mmEdge = uFloorR < 900.0 ? exp(-pow((uFloorR - mmFd) * 1.3, 2.0)) : 0.0;
  vec2 mmG = abs(fract(wp / ${CELL.toFixed(1)} + 0.5) - 0.5) * ${CELL.toFixed(1)};
  float mmGrid = (1.0 - smoothstep(0.02, 0.075, min(mmG.x, mmG.y))) * uFloorGrid * step(abs(wp.x), ${HALF_MAZE.toFixed(1)} + 0.1) * step(abs(wp.y), ${HALF_MAZE.toFixed(1)} + 0.1);
  float mmPulse = uPulse.y * exp(-pow((mmFd - uPulse.x) * 0.9, 2.0));
  totalEmissiveRadiance += vec3(0.2, 0.75, 1.0) * (mmEdge * 2.2 + mmGrid * 0.3 + mmPulse * 2.6);
}
`;

const FLOOR_ROUGH = /* glsl */ `
float roughnessFactor = 0.74 + (dA.a - 0.5) * 0.18 + (macro.g - 0.5) * 0.7 + scratch * 0.12 + dust * 0.15;
roughnessFactor = clamp(roughnessFactor, 0.25, 1.0);
`;

const FLOOR_NORMAL = /* glsl */ `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN = texture2D(normalMap, mmUv).xyz * 2.0 - 1.0;
  vec3 mapN2 = texture2D(normalMap, mmUv2).xyz * 2.0 - 1.0;
  mapN = normalize(vec3(mapN.xy * 0.7 + mapN2.xy * 0.5, mapN.z));
  mapN.xy *= normalScale;
  mat3 mmTbn = getTangentFrame(-vViewPosition, normal, mmUv);
  normal = normalize(mmTbn * mapN);
#endif
`;

const DECAL_VERT_PARS = /* glsl */ `
attribute vec4 aDecal;
attribute vec4 aCrop;
varying vec4 vDecal;
`;

const DECAL_UV = /* glsl */ `
#include <uv_vertex>
vec2 cuv = uv;
if (aDecal.z > 0.5) cuv.x = 1.0 - cuv.x;
cuv = cuv * aCrop.xy + aCrop.zw;
vec2 cellXY = vec2(mod(aDecal.x, ${DECAL_GRID.toFixed(1)}), floor(aDecal.x / ${DECAL_GRID.toFixed(1)}));
vMapUv = vec2((cellXY.x + cuv.x) / ${DECAL_GRID.toFixed(1)}, 1.0 - (cellXY.y + 1.0 - cuv.y) / ${DECAL_GRID.toFixed(1)});
vDecal = aDecal;
`;

// ---------------------------------------------------------------------------
// Monde
// ---------------------------------------------------------------------------

export interface WorldStats {
  walls: number;
  posts: number;
  decals: number;
  macroMs: number;
}

export class World {
  readonly group = new THREE.Group();
  readonly maze: Maze;
  readonly wallH: number;
  readonly keyLight: THREE.DirectionalLight;
  readonly fill: THREE.HemisphereLight;
  readonly pathMat: THREE.ShaderMaterial;
  readonly goalMat: THREE.ShaderMaterial;
  readonly walls: THREE.InstancedMesh;
  readonly posts: THREE.InstancedMesh;
  readonly decals: THREE.InstancedMesh;
  readonly floor: THREE.Mesh;
  readonly stats: WorldStats;
  /** Uniformes de construction (séquence des coûts). Valeurs « au repos » = labyrinthe complet. */
  readonly build = {
    uWallWave: { value: 9 }, uPostWave: { value: 9 }, uPaint: { value: 2 }, uFloorR: { value: 1000 }, uFloorGrid: { value: 0 },
    uOrigin: { value: new THREE.Vector2() }, uSpan: { value: 40 }, uPulse: { value: new THREE.Vector2(0, 0) },
  };
  /** Distance du départ au coin le plus éloigné du sol. */
  readonly floorReach: number;
  private goalMesh: THREE.Mesh;
  private depthMats: THREE.MeshDepthMaterial[] = [];
  private detailOn = true;
  private buildComplete = true;
  private wallMat: THREE.MeshStandardMaterial;
  private postMat: THREE.MeshStandardMaterial;
  private floorMat: THREE.MeshStandardMaterial;
  private decalMat: THREE.MeshStandardMaterial;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private disposables: Array<{ dispose(): void }> = [];
  private macroTex: THREE.CanvasTexture;
  private shadowTexel = 1;
  private keyDir = new THREE.Vector3(-0.42, 1, 0.33).normalize();
  private tmpV = new THREE.Vector3();

  readonly renderer: THREE.WebGLRenderer;
  readonly kit: TextureKit;
  readonly nav: NavPlan;
  readonly seed: number;

  constructor(renderer: THREE.WebGLRenderer, kit: TextureKit, nav: NavPlan, maze: Maze, panelRatio: number, seed: number, scene: THREE.Scene) {
    this.renderer = renderer;
    this.kit = kit;
    this.nav = nav;
    this.seed = seed;
    this.maze = maze;
    this.wallH = wallHeightFor(panelRatio);
    const H = this.wallH;

    // --- Environnement et lumières (une seule lumière à ombres) ---
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.envRT = pmrem.fromScene(room, 0.04);
    room.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    pmrem.dispose();
    scene.environment = this.envRT.texture;
    scene.environmentIntensity = 0.32;
    scene.background = new THREE.Color(0x06080a);

    this.keyLight = new THREE.DirectionalLight(0xffe2c4, 2.3);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    const sc = this.keyLight.shadow.camera;
    sc.left = -11;
    sc.right = 11;
    sc.top = 11;
    sc.bottom = -11;
    sc.near = 1;
    sc.far = 80;
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.025;
    this.keyLight.shadow.radius = 3;
    this.shadowTexel = 22 / 2048;
    this.group.add(this.keyLight, this.keyLight.target);
    this.fill = new THREE.HemisphereLight(0x9db6ff, 0x17130f, 0.42);
    this.group.add(this.fill);

    // --- Ordre de construction : distance (dans le labyrinthe) depuis la cellule de départ ---
    const start = poseAt(nav.traj, 0, { x: 0, z: 0, h: 0 });
    this.build.uOrigin.value.set(start.x, start.z);
    const su = Math.min(SIZE - 1, Math.max(0, Math.floor((start.x + HALF_MAZE) / CELL)));
    const sv = Math.min(SIZE - 1, Math.max(0, Math.floor((HALF_MAZE - start.z) / CELL)));
    const dist = new Int32Array(SIZE * SIZE).fill(-1);
    const queue = [idx(su, sv)];
    dist[queue[0]] = 0;
    for (let qi = 0; qi < queue.length; qi++) {
      const c = queue[qi];
      for (let d = 0; d < 4; d++) {
        if (hasWall(maze, c, d)) continue;
        const nx = cx(c) + [0, 1, 0, -1][d];
        const ny = cy(c) + [1, 0, -1, 0][d];
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) continue;
        const n = idx(nx, ny);
        if (dist[n] >= 0) continue;
        dist[n] = dist[c] + 1;
        queue.push(n);
      }
    }
    let maxD = 1;
    for (let i = 0; i < dist.length; i++) maxD = Math.max(maxD, dist[i]);
    const jr = mulberry32(hash32(seed, 0xb11d));
    const orderOf = (cells: number[]) => {
      let m = Infinity;
      for (const c of cells) if (c >= 0 && dist[c] >= 0) m = Math.min(m, dist[c]);
      if (!Number.isFinite(m)) m = maxD;
      return Math.min(0.999, (m / maxD) * 0.9 + jr() * 0.05);
    };
    const cellAt = (x: number, y: number) => (x >= 0 && y >= 0 && x < SIZE && y < SIZE ? idx(x, y) : -1);
    const reach = (m: number) => Math.max(...[[-m, -m], [m, -m], [-m, m], [m, m]].map(([x, z]) => Math.hypot(x - start.x, z - start.z)));
    this.floorReach = reach(HALF_MAZE + 6);
    this.build.uSpan.value = reach(HALF_MAZE);

    // --- Murs et poteaux ---
    const wallLen = CELL - WALL_T;
    const wallGeo = new THREE.BoxGeometry(wallLen, H, WALL_T);
    wallGeo.translate(0, H / 2, 0);
    const postGeo = new THREE.BoxGeometry(WALL_T + 0.004, H + 0.006, WALL_T + 0.004);
    postGeo.translate(0, (H + 0.006) / 2, 0);
    this.disposables.push(wallGeo, postGeo);

    this.wallMat = this.makeWallMaterial(new THREE.Vector3(wallLen, H, WALL_T), 1.7, this.build.uWallWave);
    this.postMat = this.makeWallMaterial(new THREE.Vector3(WALL_T, H + 0.006, WALL_T), 91.3, this.build.uPostWave);

    const wallMats: THREE.Matrix4[] = [];
    const wallOrder: number[] = [];
    const m4 = new THREE.Matrix4();
    const rotY = new THREE.Matrix4().makeRotationY(Math.PI / 2);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const c = idx(x, y);
        const X = x * CELL - HALF_MAZE + CELL / 2;
        const Z = HALF_MAZE - y * CELL - CELL / 2;
        if (hasWall(maze, c, NORTH)) {
          wallMats.push(m4.makeTranslation(X, 0, Z - CELL / 2).clone());
          wallOrder.push(orderOf([c, cellAt(x, y + 1)]));
        }
        if (y === 0 && hasWall(maze, c, SOUTH)) {
          wallMats.push(m4.makeTranslation(X, 0, Z + CELL / 2).clone());
          wallOrder.push(orderOf([c]));
        }
        if (hasWall(maze, c, WEST)) {
          wallMats.push(new THREE.Matrix4().makeTranslation(X - CELL / 2, 0, Z).multiply(rotY));
          wallOrder.push(orderOf([c, cellAt(x - 1, y)]));
        }
        if (x === SIZE - 1 && hasWall(maze, c, EAST)) {
          wallMats.push(new THREE.Matrix4().makeTranslation(X + CELL / 2, 0, Z).multiply(rotY));
          wallOrder.push(orderOf([c]));
        }
      }
    }
    wallGeo.setAttribute('aOrder', new THREE.InstancedBufferAttribute(new Float32Array(wallOrder), 1));
    this.walls = new THREE.InstancedMesh(wallGeo, this.wallMat, wallMats.length);
    this.walls.customDepthMaterial = this.makeDepthMaterial(this.build.uWallWave);
    wallMats.forEach((m, i) => this.walls.setMatrixAt(i, m));
    this.walls.castShadow = true;
    this.walls.receiveShadow = true;
    this.walls.name = 'walls';
    this.walls.computeBoundingSphere();

    const postMats: THREE.Matrix4[] = [];
    const postOrder: number[] = [];
    for (let j = 0; j <= SIZE; j++) {
      for (let i = 0; i <= SIZE; i++) {
        if (i === 8 && j === 8) continue; // poteau central omis : il masquerait la slide de clôture
        postMats.push(new THREE.Matrix4().makeTranslation(cornerX(i), 0, cornerZ(j)));
        // coin (i, j) : cellules voisines (i-1..i, j-1..j)
        postOrder.push(orderOf([cellAt(i - 1, j), cellAt(i, j), cellAt(i - 1, j - 1), cellAt(i, j - 1)]));
      }
    }
    postGeo.setAttribute('aOrder', new THREE.InstancedBufferAttribute(new Float32Array(postOrder), 1));
    this.posts = new THREE.InstancedMesh(postGeo, this.postMat, postMats.length);
    this.posts.customDepthMaterial = this.makeDepthMaterial(this.build.uPostWave);
    postMats.forEach((m, i) => this.posts.setMatrixAt(i, m));
    this.posts.castShadow = true;
    this.posts.receiveShadow = true;
    this.posts.name = 'posts';
    this.posts.computeBoundingSphere();

    // --- Sol ---
    const t0 = performance.now();
    const macroSize = HALF_MAZE * 2 + 12;
    this.macroTex = kit.canvasTexture(floorMacroCanvas(maze, nav, seed, macroSize, H), { srgb: false });
    const macroMs = performance.now() - t0;
    this.floorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0, normalMap: kit.floorNormal, normalScale: new THREE.Vector2(0.55, 0.55) });
    this.floorMat.onBeforeCompile = (shader) => {
      injectVertex(shader);
      Object.assign(shader.uniforms, {
        uDetail: { value: kit.floorDetail }, uNoise: { value: kit.noise }, uMacro: { value: this.macroTex },
        uDetailOn: this.detailUniform, uMacroSize: { value: macroSize },
        uOrigin: this.build.uOrigin, uFloorR: this.build.uFloorR, uFloorGrid: this.build.uFloorGrid, uPulse: this.build.uPulse,
      });
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FLOOR_FRAG_PARS}`)
        .replace('#include <map_fragment>', FLOOR_MAP)
        .replace('#include <emissivemap_fragment>', FLOOR_GLOW)
        .replace('#include <roughnessmap_fragment>', FLOOR_ROUGH)
        .replace('#include <normal_fragment_maps>', FLOOR_NORMAL);
    };
    this.floorMat.customProgramCacheKey = () => 'mms-floor';
    const floorGeo = new THREE.PlaneGeometry(macroSize, macroSize);
    floorGeo.rotateX(-Math.PI / 2);
    this.floor = new THREE.Mesh(floorGeo, this.floorMat);
    this.floor.receiveShadow = true;
    this.floor.name = 'floor';
    const tableGeo = new THREE.PlaneGeometry(600, 600);
    tableGeo.rotateX(-Math.PI / 2);
    const table = new THREE.Mesh(tableGeo, new THREE.MeshStandardMaterial({ color: 0x0a0b0c, roughness: 0.95 }));
    table.position.y = -0.03;
    this.disposables.push(floorGeo, tableGeo, table.material as THREE.Material);

    // --- Décals ---
    this.decalMat = new THREE.MeshStandardMaterial({
      map: kit.decalAtlas, transparent: true, depthWrite: false, roughness: 0.7, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    this.decalMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${DECAL_VERT_PARS}`)
        .replace('#include <uv_vertex>', DECAL_UV);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vDecal;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vDecal.y;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vDecal.w;');
    };
    this.decalMat.customProgramCacheKey = () => 'mms-decal';
    this.decals = buildDecals(maze, nav, seed, H, this.decalMat);
    this.decals.receiveShadow = true;
    this.decals.name = 'decals';

    // --- Trajet coloré ---
    this.pathMat = new THREE.ShaderMaterial({
      uniforms: { uProgress: { value: 0 }, uOpacity: { value: 0.35 }, uTime: { value: 0 }, uGain: { value: 1.2 } },
      vertexShader: /* glsl */ `
        attribute float aS; attribute float aSide; attribute vec3 color;
        varying float vS; varying float vSide; varying vec3 vCol;
        void main() { vS = aS; vSide = aSide; vCol = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uProgress; uniform float uOpacity; uniform float uTime; uniform float uGain;
        varying float vS; varying float vSide; varying vec3 vCol;
        void main() {
          float head = 1.0 - smoothstep(uProgress - 0.05, uProgress + 0.05, vS);
          if (head <= 0.0) discard;
          float edge = 1.0 - pow(abs(vSide), 3.0);
          float pulse = 0.75 + 0.25 * sin(vS * 1.4 - uTime * 5.0);
          gl_FragColor = vec4(vCol * uGain * pulse, uOpacity * edge * head);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pathMesh = new THREE.Mesh(buildPathRibbon(nav), this.pathMat);
    pathMesh.renderOrder = 2;
    pathMesh.frustumCulled = false;
    pathMesh.name = 'path';
    this.disposables.push(pathMesh.geometry);

    // --- Zone d'arrivée (lueur verte pulsante) ---
    this.goalMat = new THREE.ShaderMaterial({
      uniforms: { uPulse: { value: 0 }, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uPulse; uniform float uTime; varying vec2 vUv;
        void main() {
          vec2 g = abs(fract(vUv * 8.0) - 0.5);
          float grid = smoothstep(0.47, 0.5, max(g.x, g.y));
          float d = length(vUv - 0.5) * 2.0;
          float ring = smoothstep(0.08, 0.0, abs(d - fract(uTime * 0.6) * 1.2));
          float a = 0.05 + uPulse * (0.25 + 0.2 * sin(uTime * 7.0)) + grid * (0.08 + uPulse * 0.35) + ring * uPulse * 0.6;
          gl_FragColor = vec4(vec3(0.35, 1.0, 0.45) * (1.0 + uPulse * 2.0), a * (1.0 - smoothstep(0.85, 1.0, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)) * 2.0)));
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const goalGeo = new THREE.PlaneGeometry(2 * CELL - WALL_T, 2 * CELL - WALL_T);
    goalGeo.rotateX(-Math.PI / 2);
    const goal = new THREE.Mesh(goalGeo, this.goalMat);
    this.goalMesh = goal;
    goal.position.y = 0.006;
    goal.renderOrder = 1;
    this.disposables.push(goalGeo);

    this.group.add(this.floor, table, this.walls, this.posts, this.decals, pathMesh, goal);
    this.stats = { walls: wallMats.length, posts: postMats.length, decals: this.decals.count, macroMs };
  }

  /** 1 = détails (normal maps, textures de détail) ; 0 = qualité basse. */
  readonly detailUniform = { value: 1 };

  private makeWallMaterial(dims: THREE.Vector3, seed: number, wave: { value: number }): THREE.MeshStandardMaterial {
    const kit = this.kit;
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0, normalMap: kit.wallNormal, normalScale: new THREE.Vector2(0.3, 0.3) });
    m.onBeforeCompile = (shader) => {
      injectVertex(shader);
      injectRise(shader, wave);
      Object.assign(shader.uniforms, {
        uDetail: { value: kit.wallDetail }, uNoise: { value: kit.noise }, uDims: { value: dims },
        uSeed: { value: seed + (this.seed % 1000) * 0.37 }, uDetailOn: this.detailUniform,
        uPaint: this.build.uPaint, uOrigin: this.build.uOrigin, uSpan: this.build.uSpan,
      });
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${WALL_FRAG_PARS}`)
        .replace('#include <map_fragment>', WALL_MAP)
        .replace('#include <roughnessmap_fragment>', WALL_ROUGH)
        .replace('#include <normal_fragment_maps>', WALL_NORMAL);
    };
    m.customProgramCacheKey = () => `mms-wall-${seed}`;
    return m;
  }

  /** Ombres des murs pendant leur construction (même déformation que le rendu). */
  private makeDepthMaterial(wave: { value: number }): THREE.MeshDepthMaterial {
    const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    m.onBeforeCompile = (shader) => injectRise(shader, wave);
    m.customProgramCacheKey = () => 'mms-rise-depth';
    this.depthMats.push(m);
    return m;
  }

  /**
   * Construction (0..1 par élément ; 1 = terminé). grid = quadrillage « plan » sur le sol.
   * Tout à 1 : état normal, aucun coût supplémentaire visible.
   */
  setBuild(floor: number, posts: number, walls: number, paint: number, grid: number): void {
    const b = this.build;
    b.uFloorR.value = floor >= 1 ? 1000 : Math.max(0, floor) * this.floorReach;
    b.uPostWave.value = posts >= 1 ? 9 : Math.max(0, posts) * (1 + WAVE_W);
    b.uWallWave.value = walls >= 1 ? 9 : Math.max(0, walls) * (1 + WAVE_W);
    b.uPaint.value = paint >= 1 ? 2 : Math.max(0, paint) * 1.06;
    b.uFloorGrid.value = Math.max(0, Math.min(1, grid));
    this.buildComplete = floor >= 1 && posts >= 1 && walls >= 1 && paint >= 1;
    this.goalMesh.visible = walls >= 1;
    this.decals.visible = this.detailOn && this.buildComplete;
  }

  /** Onde d'énergie (mise sous tension) : rayon et intensité. */
  setPulse(radius: number, intensity: number): void {
    this.build.uPulse.value.set(radius, intensity);
  }

  /** Bascule qualité : normal maps / textures de détail / décals. */
  setDetail(on: boolean): void {
    this.detailOn = on;
    this.detailUniform.value = on ? 1 : 0;
    const nm = on ? this.kit.wallNormal : null;
    for (const m of [this.wallMat, this.postMat]) {
      if ((m.normalMap !== null) !== on) {
        m.normalMap = nm;
        m.needsUpdate = true;
      }
    }
    if ((this.floorMat.normalMap !== null) !== on) {
      this.floorMat.normalMap = on ? this.kit.floorNormal : null;
      this.floorMat.needsUpdate = true;
    }
    this.decals.visible = on && this.buildComplete;
  }

  setShadowQuality(soft: boolean, size: number): void {
    this.keyLight.shadow.radius = soft ? 3 : 1;
    if (this.keyLight.shadow.mapSize.x !== size) {
      this.keyLight.shadow.mapSize.set(size, size);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
      this.shadowTexel = 22 / size;
    }
  }

  /** Lumière clé : frustum serré centré sur le robot, aligné sur la grille de texels (pas de scintillement). */
  updateShadow(x: number, z: number): void {
    const t = this.shadowTexel;
    // repère de la lumière : on arrondit la position dans le plan perpendiculaire à la lumière
    const d = this.keyDir;
    const right = this.tmpV.set(d.z, 0, -d.x).normalize();
    const upX = -d.y * right.z;
    const upY = d.z * right.x - d.x * right.z;
    const upZ = d.y * right.x;
    const pr = x * right.x + z * right.z;
    const pu = x * upX + z * upZ;
    const sr = Math.round(pr / t) * t - pr;
    const su = Math.round(pu / t) * t - pu;
    const tx = x + right.x * sr + upX * su;
    const ty = upY * su;
    const tz = z + right.z * sr + upZ * su;
    this.keyLight.target.position.set(tx, ty, tz);
    this.keyLight.position.set(tx + d.x * 40, ty + d.y * 40, tz + d.z * 40);
    this.keyLight.target.updateMatrixWorld();
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.walls.dispose();
    this.posts.dispose();
    this.decals.geometry.dispose();
    this.decals.dispose();
    this.wallMat.dispose();
    this.postMat.dispose();
    this.floorMat.dispose();
    this.decalMat.dispose();
    this.pathMat.dispose();
    this.goalMat.dispose();
    for (const m of this.depthMats) m.dispose();
    this.macroTex.dispose();
    this.envRT?.dispose();
    this.keyLight.shadow.map?.dispose();
  }
}

// ---------------------------------------------------------------------------
// Ruban du trajet (une couleur par tronçon)
// ---------------------------------------------------------------------------

function buildPathRibbon(nav: NavPlan): THREE.BufferGeometry {
  const t = nav.traj;
  const step = 0.2;
  const n = Math.max(2, Math.ceil(t.total / step) + 1);
  const pos = new Float32Array(n * 2 * 3);
  const col = new Float32Array(n * 2 * 3);
  const sArr = new Float32Array(n * 2);
  const side = new Float32Array(n * 2);
  const p: Pose = { x: 0, z: 0, h: 0 };
  const c = new THREE.Color();
  const w = 0.17;
  for (let i = 0; i < n; i++) {
    const s = Math.min(t.total, i * step);
    poseAt(t, s, p);
    let leg = 0;
    while (leg + 1 < t.legS.length - 1 && s > t.legS[leg + 1]) leg++;
    c.set(legColor(leg)).convertSRGBToLinear();
    const nx = Math.cos(p.h);
    const nz = -Math.sin(p.h);
    for (let k = 0; k < 2; k++) {
      const sd = k === 0 ? -1 : 1;
      const o = (i * 2 + k) * 3;
      pos[o] = p.x + nx * w * sd;
      pos[o + 1] = 0.012;
      pos[o + 2] = p.z + nz * w * sd;
      col[o] = c.r;
      col[o + 1] = c.g;
      col[o + 2] = c.b;
      sArr[i * 2 + k] = s;
      side[i * 2 + k] = sd;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aS', new THREE.BufferAttribute(sArr, 1));
  g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  g.setIndex(index);
  return g;
}

// ---------------------------------------------------------------------------
// Texture « macro » du sol (unique par seed) : traces de pneus le long du trajet réel,
// marques de pivot, poussière au pied des murs, taches, jonctions de dalles tous les 4 cellules.
// Canaux : R = albédo (0,5 neutre), G = rugosité (0,5 neutre), B = poussière.
// ---------------------------------------------------------------------------

function floorMacroCanvas(maze: Maze, nav: NavPlan, seed: number, size: number, _wallH: number): HTMLCanvasElement {
  const PX = 2048;
  const { c, g } = makeCanvas(PX, PX);
  const k = PX / size;
  const X = (x: number) => (x + size / 2) * k;
  const Y = (z: number) => (z + size / 2) * k;
  const rnd = mulberry32(hash32(seed, 0xf1002));
  g.fillStyle = 'rgb(128,128,0)';
  g.fillRect(0, 0, PX, PX);
  g.lineCap = 'round';
  g.lineJoin = 'round';

  // Variation large (taches d'usure, zones polies)
  g.globalCompositeOperation = 'lighten';
  for (let i = 0; i < 90; i++) {
    const x = (rnd() - 0.5) * size * 0.95;
    const z = (rnd() - 0.5) * size * 0.95;
    const r = (0.6 + rnd() * 3.5) * k;
    const grd = g.createRadialGradient(X(x), Y(z), 0, X(x), Y(z), r);
    const lv = 128 + Math.floor(rnd() * 40);
    grd.addColorStop(0, `rgba(${lv},0,0,${0.25 + rnd() * 0.3})`);
    grd.addColorStop(1, `rgba(${lv},0,0,0)`);
    g.fillStyle = grd;
    g.fillRect(X(x) - r, Y(z) - r, 2 * r, 2 * r);
  }
  g.globalCompositeOperation = 'darken';
  for (let i = 0; i < 70; i++) {
    const x = (rnd() - 0.5) * size * 0.95;
    const z = (rnd() - 0.5) * size * 0.95;
    const r = (0.3 + rnd() * 2.2) * k;
    const grd = g.createRadialGradient(X(x), Y(z), 0, X(x), Y(z), r);
    const lv = 70 + Math.floor(rnd() * 50);
    const gl = 80 + Math.floor(rnd() * 60);
    grd.addColorStop(0, `rgba(${lv},${gl},255,${0.2 + rnd() * 0.35})`);
    grd.addColorStop(1, `rgba(${lv},${gl},255,0)`);
    g.fillStyle = grd;
    g.fillRect(X(x) - r, Y(z) - r, 2 * r, 2 * r);
  }

  // Traces de pneus le long du trajet (plusieurs passages légèrement décalés), brillantes et sombres.
  const t = nav.traj;
  const p: Pose = { x: 0, z: 0, h: 0 };
  const track = 0.915;
  for (let pass = 0; pass < 9; pass++) {
    const jitter = (rnd() - 0.5) * 0.22;
    const alpha = 0.05 + rnd() * 0.09;
    g.strokeStyle = `rgba(55,60,255,${alpha})`;
    g.lineWidth = (0.13 + rnd() * 0.06) * k;
    for (const sd of [-1, 1]) {
      g.beginPath();
      let started = false;
      for (let s = 0; s <= t.total; s += 0.25) {
        poseAt(t, s, p);
        const off = sd * track + jitter;
        const x = p.x + Math.cos(p.h) * off;
        const z = p.z - Math.sin(p.h) * off;
        if (!started) {
          g.moveTo(X(x), Y(z));
          started = true;
        } else g.lineTo(X(x), Y(z));
      }
      g.stroke();
    }
  }
  // Usure accrue dans les virages serrés et marques circulaires des pivots sur place.
  for (const sg of t.segs) {
    if (sg.kind === SEG_ARC) {
      for (let r = 0; r < 4; r++) {
        g.strokeStyle = `rgba(40,45,255,${0.08 + rnd() * 0.12})`;
        g.lineWidth = (0.15 + rnd() * 0.1) * k;
        g.beginPath();
        for (let u = 0; u <= 1.0001; u += 0.1) {
          poseAt(t, sg.s0 + u * sg.len, p);
          const off = (rnd() < 0.5 ? -1 : 1) * track * (0.95 + rnd() * 0.1);
          const x = p.x + Math.cos(p.h) * off;
          const z = p.z - Math.sin(p.h) * off;
          if (u === 0) g.moveTo(X(x), Y(z));
          else g.lineTo(X(x), Y(z));
        }
        g.stroke();
      }
    } else if (sg.kind === SEG_PIVOT) {
      for (let r = 0; r < 6; r++) {
        g.strokeStyle = `rgba(35,40,255,${0.1 + rnd() * 0.16})`;
        g.lineWidth = (0.1 + rnd() * 0.12) * k;
        const a0 = rnd() * Math.PI * 2;
        g.beginPath();
        g.arc(X(sg.x), Y(sg.z), (track + (rnd() - 0.5) * 0.08) * k, a0, a0 + 0.8 + rnd() * 2.2);
        g.stroke();
      }
    }
  }

  // Poussière au pied des murs et dans les coins (plus dans les cellules hors trajet).
  g.globalCompositeOperation = 'lighten';
  const onPath = new Uint8Array(SIZE * SIZE);
  for (const s of t.segs) {
    const u = Math.floor((s.x + HALF_MAZE) / CELL);
    const v = Math.floor((HALF_MAZE - s.z) / CELL);
    if (u >= 0 && v >= 0 && u < SIZE && v < SIZE) onPath[idx(u, v)] = 1;
  }
  for (let cell = 0; cell < SIZE * SIZE; cell++) {
    const x0 = cx(cell) * CELL - HALF_MAZE + CELL / 2;
    const z0 = HALF_MAZE - cy(cell) * CELL - CELL / 2;
    const dusty = onPath[cell] ? 0.5 : 1.0;
    for (let d = 0; d < 4; d++) {
      if (!hasWall(maze, cell, d)) continue;
      const dxw = [0, 1, 0, -1][d];
      const dzw = [-1, 0, 1, 0][d];
      const wx = x0 + dxw * WALL_FACE;
      const wz = z0 + dzw * WALL_FACE;
      const n = 2 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) {
        const along = (rnd() - 0.5) * (CELL - 0.6);
        const px = wx + (dzw !== 0 ? along : 0) - dxw * rnd() * 0.25;
        const pz = wz + (dxw !== 0 ? along : 0) - dzw * rnd() * 0.25;
        const r = (0.12 + rnd() * 0.45) * k;
        const grd = g.createRadialGradient(X(px), Y(pz), 0, X(px), Y(pz), r);
        grd.addColorStop(0, `rgba(150,0,${Math.floor((90 + rnd() * 120) * dusty)},${0.35 + rnd() * 0.35})`);
        grd.addColorStop(1, 'rgba(128,0,0,0)');
        g.fillStyle = grd;
        g.beginPath();
        g.ellipse(X(px), Y(pz), dzw !== 0 ? r * 1.8 : r * 0.7, dxw !== 0 ? r * 1.8 : r * 0.7, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    if (!isCenter(cx(cell), cy(cell)) && openings(maze, cell) === 1 && rnd() < 0.8) {
      // cul-de-sac : plus de poussière
      const r = (0.6 + rnd() * 0.8) * k;
      const grd = g.createRadialGradient(X(x0), Y(z0), 0, X(x0), Y(z0), r);
      grd.addColorStop(0, `rgba(140,0,${Math.floor(60 + rnd() * 60)},0.4)`);
      grd.addColorStop(1, 'rgba(128,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(X(x0) - r, Y(z0) - r, 2 * r, 2 * r);
    }
  }

  // Jonctions des dalles tous les 4 cellules (sombres et plus mates).
  for (let i = 0; i <= SIZE; i += 4) {
    const v = i * CELL - HALF_MAZE;
    g.globalCompositeOperation = 'darken';
    g.strokeStyle = 'rgba(30,255,255,0.9)';
    g.lineWidth = Math.max(1.5, 0.05 * k);
    g.beginPath();
    g.moveTo(X(v), Y(-HALF_MAZE - 0.3));
    g.lineTo(X(v), Y(HALF_MAZE + 0.3));
    g.moveTo(X(-HALF_MAZE - 0.3), Y(v));
    g.lineTo(X(HALF_MAZE + 0.3), Y(v));
    g.stroke();
    g.globalCompositeOperation = 'lighten';
    g.strokeStyle = 'rgba(0,200,0,0.8)';
    g.lineWidth = Math.max(2, 0.09 * k);
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
  return c;
}

// ---------------------------------------------------------------------------
// Décals : placement déterministe (seed, cellule, face), jamais deux fois le même motif.
// ---------------------------------------------------------------------------

interface DecalSpec {
  m: THREE.Matrix4;
  variant: number;
  opacity: number;
  flip: number;
  crop: [number, number, number, number];
  tint: THREE.Color;
}

function buildDecals(maze: Maze, nav: NavPlan, seed: number, wallH: number, mat: THREE.MeshStandardMaterial): THREE.InstancedMesh {
  const specs: DecalSpec[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const turnCells = new Map<number, number>();
  for (const sg of nav.traj.segs) {
    if ((sg.kind === SEG_ARC || sg.kind === SEG_PIVOT) && sg.cell >= 0) turnCells.set(sg.cell, (turnCells.get(sg.cell) ?? 0) + (sg.kind === SEG_ARC ? 2 : 1));
  }
  const pick = (rnd: () => number, variants: number[]) => variants[Math.floor(rnd() * variants.length)];
  const makeCrop = (rnd: () => number): [number, number, number, number] => {
    const s = 0.72 + rnd() * 0.28;
    return [s, s, rnd() * (1 - s), rnd() * (1 - s)];
  };
  const floorTints = (v: number, rnd: () => number): THREE.Color => {
    // rayures et poussière claires sur le MDF noir ; pneus et frottements sombres
    if (v === 2 || v === 3 || v === 12) return new THREE.Color().setScalar(0.004 + rnd() * 0.01);
    if (v === 5 || v === 14) return new THREE.Color(0.2 + rnd() * 0.1, 0.19 + rnd() * 0.1, 0.17 + rnd() * 0.08);
    if (v === 4 || v === 11) return new THREE.Color(0.06 + rnd() * 0.05, 0.045 + rnd() * 0.04, 0.03);
    return new THREE.Color().setScalar(0.12 + rnd() * 0.18);
  };
  const wallTints = (v: number, rnd: () => number): THREE.Color => {
    if (v === 9) return new THREE.Color(0.45 + rnd() * 0.1, 0.3 + rnd() * 0.06, 0.16);
    if (v === 8) return new THREE.Color().setScalar(0.08 + rnd() * 0.08);
    if (v === 7) return new THREE.Color(0.42, 0.38, 0.33).multiplyScalar(0.8 + rnd() * 0.3);
    if (v === 3 || v === 2) return new THREE.Color().setScalar(0.03 + rnd() * 0.05);
    if (v === 15) return new THREE.Color().setHSL(rnd(), 0.6, 0.35);
    return new THREE.Color(0.35 + rnd() * 0.15, 0.33 + rnd() * 0.15, 0.3 + rnd() * 0.12);
  };

  // Sol : par cellule
  for (let cell = 0; cell < SIZE * SIZE; cell++) {
    const rnd = mulberry32(hash32(seed, cell, 0xf100));
    const x0 = cx(cell) * CELL - HALF_MAZE + CELL / 2;
    const z0 = HALF_MAZE - cy(cell) * CELL - CELL / 2;
    const wear = turnCells.get(cell) ?? 0;
    const n = (rnd() < 0.45 ? 1 : 0) + (wear ? 1 + Math.floor(rnd() * (1 + wear)) : 0);
    for (let i = 0; i < n; i++) {
      const variant = wear && i > 0 ? pick(rnd, [2, 3, 12, 13, 0]) : pick(rnd, [0, 1, 4, 5, 11, 13, 14, 15, 5, 0]);
      const s = 0.5 + rnd() * (variant === 2 || variant === 12 ? 1.6 : 1.1);
      pos.set(x0 + (rnd() - 0.5) * (CELL - 1.2), 0.004 + rnd() * 0.002, z0 + (rnd() - 0.5) * (CELL - 1.2));
      e.set(-Math.PI / 2, 0, rnd() * Math.PI * 2);
      q.setFromEuler(e);
      scl.set(s, s * (0.7 + rnd() * 0.6), 1);
      specs.push({
        m: new THREE.Matrix4().compose(pos, q, scl), variant, opacity: 0.35 + rnd() * 0.6,
        flip: rnd() < 0.5 ? 1 : 0, crop: makeCrop(rnd), tint: floorTints(variant, rnd),
      });
    }
  }
  // Murs : par cellule et par face intérieure
  for (let cell = 0; cell < SIZE * SIZE; cell++) {
    const x0 = cx(cell) * CELL - HALF_MAZE + CELL / 2;
    const z0 = HALF_MAZE - cy(cell) * CELL - CELL / 2;
    const wear = turnCells.get(cell) ?? 0;
    for (let d = 0; d < 4; d++) {
      if (!hasWall(maze, cell, d)) continue;
      const rnd = mulberry32(hash32(seed, cell, d, 0xa11));
      const p = (wear ? 0.75 : 0.42);
      let n = 0;
      while (n < 3 && rnd() < p * (n === 0 ? 1 : 0.45)) n++;
      const dxw = [0, 1, 0, -1][d];
      const dzw = [-1, 0, 1, 0][d];
      for (let i = 0; i < n; i++) {
        const low = rnd() < 0.55;
        const variant = low
          ? pick(rnd, wear ? [3, 2, 13, 0, 1, 11] : [0, 13, 11, 1, 6])
          : pick(rnd, [7, 8, 6, 10, 14, 15, 9, 0, 11]);
        const s = variant === 8 ? 0.45 + rnd() * 0.35 : 0.35 + rnd() * 0.9;
        const along = (rnd() - 0.5) * (CELL - 0.5 - s * 0.5);
        const height = low ? 0.08 + rnd() * 0.55 : 0.6 + rnd() * (wallH - 0.9);
        const off = WALL_FACE - 0.004;
        pos.set(x0 + dxw * off + (dzw !== 0 ? along : 0), Math.min(wallH - s * 0.3, height), z0 + dzw * off + (dxw !== 0 ? along : 0));
        // plan du décal face à la cellule
        e.set(0, Math.atan2(-dxw, -dzw), (rnd() - 0.5) * (variant === 8 ? 0.4 : Math.PI * 2));
        e.order = 'YXZ';
        q.setFromEuler(e);
        scl.set(s, s * (0.6 + rnd() * 0.7), 1);
        specs.push({
          m: new THREE.Matrix4().compose(pos, q, scl), variant, opacity: (variant === 9 ? 0.85 : 0.3) + rnd() * 0.5,
          flip: rnd() < 0.5 ? 1 : 0, crop: makeCrop(rnd), tint: wallTints(variant, rnd),
        });
      }
    }
  }
  const MAX = 600;
  if (specs.length > MAX) {
    const rnd = mulberry32(hash32(seed, 0x5e1));
    for (let i = specs.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [specs[i], specs[j]] = [specs[j], specs[i]];
    }
    specs.length = MAX;
  }
  const geo = new THREE.PlaneGeometry(1, 1);
  const aDecal = new Float32Array(specs.length * 4);
  const aCrop = new Float32Array(specs.length * 4);
  specs.forEach((s, i) => {
    aDecal.set([s.variant, s.opacity, s.flip, DECAL_ROUGHNESS[s.variant]], i * 4);
    aCrop.set(s.crop, i * 4);
  });
  geo.setAttribute('aDecal', new THREE.InstancedBufferAttribute(aDecal, 4));
  geo.setAttribute('aCrop', new THREE.InstancedBufferAttribute(aCrop, 4));
  const mesh = new THREE.InstancedMesh(geo, mat, specs.length);
  specs.forEach((s, i) => {
    mesh.setMatrixAt(i, s.m);
    mesh.setColorAt(i, s.tint);
  });
  mesh.renderOrder = 1;
  mesh.computeBoundingSphere();
  return mesh;
}
