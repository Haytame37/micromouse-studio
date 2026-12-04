import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

const PATH_COLORS = {
  astar: 0x12b886,      // Open Color Teal 6
  dijkstra: 0x7950f2,   // Open Color Violet 6
  bfs: 0x228be6,        // Open Color Blue 6
  flood_fill: 0xf08c00  // Open Color Yellow 7
};

export default function Maze3D({ data }) {
  const mountRef = useRef(null);
  const sceneCtxRef = useRef(null);

  const [selectedAlgo, setSelectedAlgo] = useState("astar");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(5);
  const [stepIdx, setStepIdx] = useState(0);
  const [topView, setTopView] = useState(false);

  // Exploration IEEE limits (stop when numRuns completed OR maxExploreSec reached -> auto Fast Run)
  const [numRuns, setNumRuns] = useState(1);
  const [maxExploreSec, setMaxExploreSec] = useState(20);
  const [exploreElapsedSec, setExploreElapsedSec] = useState(0);
  const [timedOutNoGoal, setTimedOutNoGoal] = useState(false);

  const activeBench = data?.benchmarks?.find((b) => b.id === selectedAlgo) || data?.benchmarks?.[0];

  // Build unified animation timeline: [numRuns * Exploration] + [Fast Run (Speed Run)]
  const timeline = useMemo(() => {
    if (!activeBench || !data) return [];
    const frames = [];
    const search = activeBench.search_path || [];
    const speedPath = activeBench.path || [];
    const goalSet = new Set((data.goals || []).map(([gx, gy]) => `${gx}_${gy}`));
    let reachedGoalOnce = false;

    if (search.length > 0) {
      const runs = Math.max(1, Math.min(5, numRuns));
      for (let r = 1; r <= runs; r++) {
        search.forEach((pt, i) => {
          if (goalSet.has(`${pt[0]}_${pt[1]}`)) reachedGoalOnce = true;
          frames.push({
            pt,
            phase: "exploration",
            runNum: r,
            totalRuns: runs,
            reachedGoalOnce,
            phaseIdx: i,
            phaseTotal: Math.max(0, search.length - 1)
          });
        });
      }
    }
    speedPath.forEach((pt, i) => {
      frames.push({ pt, phase: "speed", reachedGoalOnce: true, phaseIdx: i, phaseTotal: Math.max(0, speedPath.length - 1) });
    });
    return frames;
  }, [activeBench, numRuns, data]);

  const firstSpeedIdx = useMemo(
    () => timeline.findIndex((f) => f.phase === "speed"),
    [timeline]
  );

  useEffect(() => {
    setStepIdx(0);
    setPlaying(false);
    setExploreElapsedSec(0);
    setTimedOutNoGoal(false);
  }, [data, selectedAlgo, numRuns]);

  // Build Three.js 3D scene
  useEffect(() => {
    if (!data || !mountRef.current) return;
    const container = mountRef.current;
    const width = container.clientWidth || 760;
    const height = 460;
    const size = data.size;
    const half = size / 2;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf1f3f5);

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 500);
    camera.position.set(0, size * 1.05, size * 0.95);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = size <= 16;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxDistance = size * 3;
    controls.target.set(0, 0, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.75);
    dirLight.position.set(size * 0.7, size * 1.4, size * 0.6);
    dirLight.castShadow = true;
    scene.add(dirLight);

    // IEEE Floor
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(size + 0.4, 0.2, size + 0.4),
      new THREE.MeshStandardMaterial({ color: 0x212529, roughness: 0.9 })
    );
    floor.position.y = -0.1;
    floor.receiveShadow = true;
    scene.add(floor);

    const toWorld = (gx, gy) => [gx - half + 0.5, half - 0.5 - gy];

    // Start (Blue) & IEEE 2x2 Goal (Teal)
    const [sx, sz] = toWorld(0, 0);
    const startPad = new THREE.Mesh(
      new THREE.PlaneGeometry(0.88, 0.88),
      new THREE.MeshBasicMaterial({ color: 0x228be6, transparent: true, opacity: 0.55 })
    );
    startPad.rotation.x = -Math.PI / 2;
    startPad.position.set(sx, 0.02, sz);
    scene.add(startPad);

    data.goals.forEach(([gx, gy]) => {
      const [wx, wz] = toWorld(gx, gy);
      const goalPad = new THREE.Mesh(
        new THREE.PlaneGeometry(0.9, 0.9),
        new THREE.MeshBasicMaterial({ color: 0x12b886, transparent: true, opacity: 0.6 })
      );
      goalPad.rotation.x = -Math.PI / 2;
      goalPad.position.set(wx, 0.02, wz);
      scene.add(goalPad);
    });

    // InstancedMesh for IEEE White Walls + Red Tops
    const wallH = 0.52;
    const wallT = 0.1;
    const drawn = new Set();
    const segments = [];
    data.cells.forEach(([x, y, n, e, s, w]) => {
      const [cx, cz] = toWorld(x, y);
      [
        [n, cx, cz - 0.5, true, `h_${x}_${y + 1}`],
        [s, cx, cz + 0.5, true, `h_${x}_${y}`],
        [e, cx + 0.5, cz, false, `v_${x + 1}_${y}`],
        [w, cx - 0.5, cz, false, `v_${x}_${y}`]
      ].forEach(([present, wx, wz, horiz, key]) => {
        if (present && !drawn.has(key)) {
          drawn.add(key);
          segments.push({ wx, wz, horiz });
        }
      });
    });

    if (segments.length > 0) {
      const wallInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1.0 + wallT, wallH, wallT),
        new THREE.MeshStandardMaterial({ color: 0xf8f9fa, roughness: 0.6 }),
        segments.length
      );
      const capInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1.0 + wallT, 0.05, wallT + 0.01),
        new THREE.MeshStandardMaterial({ color: 0xfa5252, roughness: 0.5 }),
        segments.length
      );
      const dummy = new THREE.Object3D();
      segments.forEach((seg, i) => {
        dummy.rotation.set(0, seg.horiz ? 0 : Math.PI / 2, 0);
        dummy.position.set(seg.wx, wallH / 2, seg.wz);
        dummy.updateMatrix();
        wallInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(seg.wx, wallH + 0.025, seg.wz);
        dummy.updateMatrix();
        capInst.setMatrixAt(i, dummy.matrix);
      });
      wallInst.instanceMatrix.needsUpdate = true;
      capInst.instanceMatrix.needsUpdate = true;
      scene.add(wallInst);
      scene.add(capInst);
    }

    // InstancedMesh for Exploration Floor Tiles (up to size*size cells)
    const exploreInst = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.84, 0.84),
      new THREE.MeshBasicMaterial({ color: 0xfcc419, transparent: true, opacity: 0.36 }),
      size * size
    );
    exploreInst.count = 0;
    scene.add(exploreInst);

    // 3D Micromouse Robot
    const mouseGroup = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.22, 0.58),
      new THREE.MeshStandardMaterial({ color: 0x228be6, metalness: 0.2, roughness: 0.4 })
    );
    body.position.y = 0.14;
    mouseGroup.add(body);

    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.16, 0.24, 12),
      new THREE.MeshStandardMaterial({ color: 0xfcc419 })
    );
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, 0.16, -0.36);
    mouseGroup.add(nose);
    mouseGroup.position.set(sx, 0, sz);
    scene.add(mouseGroup);

    const trailGroup = new THREE.Group();
    scene.add(trailGroup);

    sceneCtxRef.current = { scene, camera, controls, renderer, mouseGroup, trailGroup, exploreInst, toWorld };

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 760;
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
    };
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", onResize);
      controls.dispose();
      renderer.dispose();
    };
  }, [data]);

  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx || !data) return;
    const size = data.size;
    ctx.camera.position.set(0, topView ? size * 1.45 : size * 1.05, topView ? 0.01 : size * 0.95);
    ctx.controls.target.set(0, 0, 0);
    ctx.controls.update();
  }, [topView, data]);

  useEffect(() => {
    if (!playing || timeline.length === 0) return;
    const intervalMs = Math.max(25, Math.round(450 / speed));
    const timer = setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= timeline.length - 1) {
          setPlaying(false);
          return prev;
        }
        const cur = timeline[prev];
        if (cur?.phase === "exploration") {
          const nextSec = exploreElapsedSec + intervalMs / 1000;
          setExploreElapsedSec(nextSec);
          if (nextSec >= maxExploreSec) {
            if (cur.reachedGoalOnce && firstSpeedIdx >= 0) {
              return firstSpeedIdx;
            }
            setTimedOutNoGoal(true);
            setPlaying(false);
            return prev;
          }
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [playing, speed, timeline, exploreElapsedSec, maxExploreSec, firstSpeedIdx]);

  // Update mouse pose, explored tiles, and path trails
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx || timeline.length === 0) return;
    const idx = Math.min(stepIdx, timeline.length - 1);
    const frame = timeline[idx];
    const [gx, gy] = frame.pt;
    const [wx, wz] = ctx.toWorld(gx, gy);
    ctx.mouseGroup.position.set(wx, 0, wz);

    if (idx > 0 && timeline[idx - 1].phase === frame.phase) {
      const [px, py] = timeline[idx - 1].pt;
      const dx = gx - px;
      const dy = gy - py;
      if (dy === 1) ctx.mouseGroup.rotation.y = 0;
      else if (dx === 1) ctx.mouseGroup.rotation.y = -Math.PI / 2;
      else if (dy === -1) ctx.mouseGroup.rotation.y = Math.PI;
      else if (dx === -1) ctx.mouseGroup.rotation.y = Math.PI / 2;
    } else {
      ctx.mouseGroup.rotation.y = 0;
    }

    // Light up explored tiles up to current frame
    const seen = new Set();
    const dummy = new THREE.Object3D();
    dummy.rotation.set(-Math.PI / 2, 0, 0);
    let tileCount = 0;
    for (let i = 0; i <= idx; i++) {
      if (timeline[i].phase === "exploration") {
        const [ex, ey] = timeline[i].pt;
        const key = `${ex}_${ey}`;
        if (!seen.has(key)) {
          seen.add(key);
          const [tx, tz] = ctx.toWorld(ex, ey);
          dummy.position.set(tx, 0.012, tz);
          dummy.updateMatrix();
          ctx.exploreInst.setMatrixAt(tileCount++, dummy.matrix);
        }
      }
    }
    ctx.exploreInst.count = tileCount;
    ctx.exploreInst.instanceMatrix.needsUpdate = true;

    // Draw exploration trail (Yellow) and speed-run trail (Algo color)
    ctx.trailGroup.clear();
    const expPts = [];
    const spdPts = [];
    for (let i = 0; i <= idx; i++) {
      const [rx, rz] = ctx.toWorld(timeline[i].pt[0], timeline[i].pt[1]);
      const v = new THREE.Vector3(rx, timeline[i].phase === "exploration" ? 0.04 : 0.08, rz);
      if (timeline[i].phase === "exploration") expPts.push(v);
      else spdPts.push(v);
    }
    if (expPts.length > 1) {
      ctx.trailGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(expPts),
          new THREE.LineBasicMaterial({ color: 0xfcc419 })
        )
      );
    }
    if (spdPts.length > 1) {
      ctx.trailGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(spdPts),
          new THREE.LineBasicMaterial({ color: PATH_COLORS[selectedAlgo] || 0x12b886 })
        )
      );
    }
  }, [stepIdx, timeline, selectedAlgo]);

  const liveExploredCount = useMemo(() => {
    const seen = new Set();
    const limit = Math.min(stepIdx, timeline.length - 1);
    for (let i = 0; i <= limit; i++) {
      if (timeline[i].phase === "exploration") {
        seen.add(`${timeline[i].pt[0]}_${timeline[i].pt[1]}`);
      }
    }
    return seen.size;
  }, [stepIdx, timeline]);

  const curFrame = timeline[Math.min(stepIdx, Math.max(0, timeline.length - 1))];

  return (
    <div>
      <div className="controls-row" style={{ marginTop: 0, marginBottom: 12, justifyContent: "space-between" }}>
        <div className="pill-group" style={{ marginBottom: 0 }}>
          {data.benchmarks.map((b) => (
            <button
              key={b.id}
              className={`pill ${selectedAlgo === b.id ? "active-blue" : ""}`}
              onClick={() => setSelectedAlgo(b.id)}
            >
              {b.label}
            </button>
          ))}
        </div>
        <button className="btn btn-outline" onClick={() => setTopView(!topView)}>
          {topView ? "Vue 3D Perspective" : "Vue du Dessus"}
        </button>
      </div>

      <div ref={mountRef} style={{ width: "100%", height: 460, borderRadius: 12, overflow: "hidden", border: "1px solid #dee2e6" }} />

      <div className="controls-row" style={{ justifyContent: "space-between", marginTop: 12 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button className="btn btn-primary" onClick={() => setPlaying(!playing)}>
            {playing ? "⏸ Pause" : "▶ Lecture"}
          </button>
          <button className="btn btn-outline" onClick={() => { setPlaying(false); setStepIdx(0); setExploreElapsedSec(0); setTimedOutNoGoal(false); }}>
            ↺ Début
          </button>
          <button className="btn btn-outline" onClick={() => { setPlaying(false); setStepIdx((s) => Math.min(timeline.length - 1, s + 1)); }}>
            ⏭ +1 Pas
          </button>
        </div>

        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          {data.exploration_enabled && (
            <>
              <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#495057" }}>
                Runs (1–5) :
                <input
                  type="number"
                  min="1"
                  max="5"
                  value={numRuns}
                  onChange={(e) => setNumRuns(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
                  style={{ width: 52, marginLeft: 5, padding: "4px 6px", borderRadius: 6, border: "1px solid #dee2e6" }}
                />
              </label>
              <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#495057" }}>
                Temps max (s) :
                <input
                  type="number"
                  min="3"
                  max="600"
                  value={maxExploreSec}
                  onChange={(e) => setMaxExploreSec(Math.max(3, Number(e.target.value) || 20))}
                  style={{ width: 58, marginLeft: 5, padding: "4px 6px", borderRadius: 6, border: "1px solid #dee2e6" }}
                />
              </label>
            </>
          )}
          {timedOutNoGoal ? (
            <span className="badge badge-red">
              ⏱ Temps max atteint ({liveExploredCount} cases explorées — centre non atteint)
            </span>
          ) : curFrame && (
            <span className={`badge ${curFrame.phase === "exploration" ? "badge-yellow" : "badge-teal"}`}>
              {curFrame.phase === "exploration"
                ? `Exploration Run ${curFrame.runNum}/${curFrame.totalRuns} • ${liveExploredCount} cases (${exploreElapsedSec.toFixed(1)}s/${maxExploreSec}s)`
                : `Fast Run : ${curFrame.phaseIdx}/${curFrame.phaseTotal} pas (${liveExploredCount} cases explorées)`}
            </span>
          )}
          <label style={{ fontSize: "0.86rem", fontWeight: 600, color: "#495057" }}>
            Vitesse ({speed}×)
            <input
              type="range"
              min="1"
              max="10"
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              style={{ marginLeft: 8, verticalAlign: "middle" }}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
