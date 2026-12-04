import React, { useMemo, useRef, useState } from "react";
import Maze3D from "./components/Maze3D.jsx";
import { RichAlgoBarChart, SemiDonutGauge } from "./components/DashboardCharts.jsx";

function downloadFile(filename, content) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const fileInputRef = useRef(null);
  const [step, setStep] = useState(1); // 1: Import & IEEE, 2: 3D Maze, 3: Dashboard KPIs
  const [file, setFile] = useState(null);
  const [size, setSize] = useState("0");
  const [turnCost, setTurnCost] = useState("2.0");
  const [exploration, setExploration] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);

  const runAnalysis = async (expFlag = exploration) => {
    if (!file) {
      setError("Veuillez d'abord sélectionner une image (.png/.jpg) ou un labyrinthe (.num/.txt).");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("size", size);
      form.append("forward_cost", "1.0");
      form.append("turn_cost", turnCost);
      form.append("exploration", String(expFlag));

      const res = await fetch("/api/analyze", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || "Erreur lors de l'analyse.");
      setData(json);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleExploration = () => {
    setExploration((prev) => !prev);
  };

  // Active view data swaps instantly between with_exploration and without_exploration
  const viewData = useMemo(() => {
    if (!data) return null;
    const modeSlice = exploration ? data.with_exploration : data.without_exploration;
    return { ...data, ...modeSlice };
  }, [data, exploration]);

  // Compute KPI metrics for Step 3
  const astarBench = viewData?.benchmarks?.find((b) => b.id === "astar");
  const speedRatioPct =
    viewData && astarBench?.speed_steps > 0
      ? Math.min(100, Math.round((viewData.fastest_path.total_steps / astarBench.speed_steps) * 100))
      : 0;
  const explorePct =
    viewData && astarBench
      ? Math.min(100, Math.round(((viewData.exploration_enabled ? astarBench.cells_explored : viewData.size * viewData.size) / (viewData.size * viewData.size)) * 100))
      : 0;
  const turnSaved = viewData ? viewData.shortest_path.turns_90 - viewData.fastest_path.turns_90 : 0;

  return (
    <div className="container">
      <div className="header">
        <div>
          <h1>Micromouse Studio</h1>
          <p>Pipeline pas à pas conforme aux règles IEEE Micromouse • Visualisation 3D &amp; Dashboard KPIs</p>
        </div>
        <span className="badge badge-blue">Norme IEEE • Open Colors</span>
      </div>

      {/* 3-Step Navigation */}
      <div className="stepper">
        <button className={`step-btn ${step === 1 ? "active" : ""}`} onClick={() => setStep(1)}>
          <span className="step-num">1</span> Import &amp; Validation IEEE
        </button>
        <button className={`step-btn ${step === 2 ? "active" : ""}`} onClick={() => setStep(2)} disabled={!data}>
          <span className="step-num">2</span> Labyrinthe 3D Interactif
        </button>
        <button className={`step-btn ${step === 3 ? "active" : ""}`} onClick={() => setStep(3)} disabled={!data}>
          <span className="step-num">3</span> Dashboard &amp; KPIs Modernes
        </button>
      </div>

      {/* STEP 1: Import, IEEE 2020 Validation & Export */}
      {step === 1 && (
        <>
          <div className="card">
            <div
              className="upload-zone"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files?.[0]) setFile(e.dataTransfer.files[0]);
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.bmp,.num,.txt"
                style={{ display: "none" }}
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <div style={{ fontSize: "1.05rem", fontWeight: 600 }}>
                {file
                  ? `Fichier sélectionné : ${file.name}`
                  : "Cliquez ici ou glissez une photo (.png, .jpg) ou un labyrinthe (.num, .txt)"}
              </div>
              <div style={{ fontSize: "0.85rem", color: "#868e96", marginTop: 4 }}>
                Le système convertit l'image, vérifie les règles IEEE et prépare la simulation 3D.
              </div>
            </div>

            <div className="controls-row">
              <label className="field">
                Taille de grille (images)
                <select value={size} onChange={(e) => setSize(e.target.value)}>
                  <option value="0">Détection automatique (16×16 / 32×32)</option>
                  <option value="16">16×16 (Classic IEEE)</option>
                  <option value="32">32×32 (Half-Size)</option>
                </select>
              </label>

              <label className="field">
                Pénalité virage 90°
                <select value={turnCost} onChange={(e) => setTurnCost(e.target.value)}>
                  <option value="2.0">Standard (2× ligne droite)</option>
                  <option value="3.0">Élevée (3× — privilégie lignes droites)</option>
                  <option value="1.0">Faible (1×)</option>
                </select>
              </label>

              <button className="btn btn-primary" onClick={() => runAnalysis(exploration)} disabled={loading}>
                {loading ? "Analyse en cours..." : "Analyser & Préparer"}
              </button>

              {data && (
                <button className="btn btn-teal" onClick={() => setStep(2)}>
                  Voir en 3D →
                </button>
              )}
            </div>

            {error && <div className="error-box">{error}</div>}
          </div>

          {data && (
            <div className="split-grid">
              <div className="card" style={{ marginBottom: 0 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 6 }}>
                  <h3 style={{ margin: 0 }}>Conformité {data.ieee_report.standard || "Règles IEEE"}</h3>
                  <span className={`badge ${data.ieee_report.compliant ? "badge-teal" : "badge-yellow"}`}>
                    {data.ieee_report.passed_count} / {data.ieee_report.total_checks} règles
                  </span>
                </div>
                <div className="ieee-list">
                  {data.ieee_report.checks.map((c) => (
                    <div key={c.rule} className="ieee-item">
                      <span>{c.rule}</span>
                      <span className={`badge ${c.passed ? "badge-teal" : "badge-yellow"}`}>
                        {c.passed ? "✔ " : "⚠ "}{c.detail}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="controls-row" style={{ marginTop: 18 }}>
                  <button className="btn btn-teal" onClick={() => downloadFile(`${data.maze_name}.num`, data.num_content)}>
                    Télécharger .num (mms)
                  </button>
                  <button className="btn btn-outline" onClick={() => downloadFile(`${data.maze_name}.txt`, data.txt_content)}>
                    Télécharger .txt (mms)
                  </button>
                </div>
              </div>

              <div className="card" style={{ marginBottom: 0 }}>
                <h3 style={{ marginTop: 0 }}>Vérification Visuelle des Murs</h3>
                {data.debug_image ? (
                  <div className="canvas-wrap">
                    <img src={data.debug_image} alt="Détection des murs" style={{ maxWidth: "100%", maxHeight: 300, borderRadius: 6 }} />
                  </div>
                ) : (
                  <p style={{ color: "#868e96" }}>
                    Fichier importé directement au format {data.size}×{data.size} (.num / .txt). Passez à l'étape 2 pour le visualiser en 3D.
                  </p>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* STEP 2: Dynamic 3D Interactive Maze */}
      {step === 2 && viewData && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
            <div>
              <h3 style={{ margin: 0 }}>Simulation 3D Interactive (Couleurs IEEE Sec. 4.2)</h3>
              <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#868e96" }}>
                Maintenez le clic gauche pour tourner la caméra, molette pour zoomer.
              </p>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`pill ${exploration ? "active-yellow" : "active-blue"}`}
                onClick={toggleExploration}
              >
                {exploration ? "Exploration : ON" : "Exploration : OFF"}
              </button>
              <button className="btn btn-teal" onClick={() => setStep(3)}>
                Ouvrir le Dashboard KPIs →
              </button>
            </div>
          </div>
          <Maze3D data={viewData} />
        </div>
      )}

      {/* STEP 3: Modern KPIs & Comparative Dashboard */}
      {step === 3 && viewData && (
        <>
          <div className="controls-row" style={{ marginTop: 0, marginBottom: 14, justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ fontWeight: 600, fontSize: "0.9rem", color: "#495057" }}>Affichage des KPIs :</span>
              <button
                type="button"
                className={`pill ${exploration ? "active-yellow" : "active-blue"}`}
                onClick={toggleExploration}
              >
                {exploration ? "Mode : Exploration IEEE (ON)" : "Mode : Connaissance totale (OFF)"}
              </button>
            </div>
            <button
              className="btn btn-outline"
              onClick={() => downloadFile(`${viewData.maze_name}_benchmark_complet.csv`, viewData.csv_content)}
            >
              Exporter CSV (2 modes inclus)
            </button>
          </div>

          <div className="kpi-grid">
            <SemiDonutGauge
              title={`Conformité ${viewData.ieee_report.standard || "IEEE"}`}
              value={viewData.ieee_report.score_pct}
              color={viewData.ieee_report.compliant ? "#12b886" : "#fcc419"}
              subtitle={`${viewData.ieee_report.passed_count}/${viewData.ieee_report.total_checks} règles respectées`}
            />
            <SemiDonutGauge
              title="Efficacité Speed Run IEEE"
              value={speedRatioPct}
              color="#228be6"
              subtitle="Ratio vs optimum théorique"
            />
            <SemiDonutGauge
              title={viewData.exploration_enabled ? "Exploration A* / Flood Fill" : "Couverture Carte"}
              value={explorePct}
              color="#7950f2"
              subtitle={
                viewData.exploration_enabled
                  ? `${astarBench?.cells_explored || 0} / ${viewData.size * viewData.size} cases visitées`
                  : "Connaissance totale (100%)"
              }
            />
            <div className="kpi-card teal" style={{ display: "flex", flexDirection: "column", justifyContent: "center" }}>
              <div className="kpi-title">Plus Court vs Plus Rapide</div>
              <div className="kpi-value">
                {viewData.shortest_path.total_steps} vs {viewData.fastest_path.total_steps} pas
              </div>
              <div className="kpi-sub">
                {turnSaved > 0
                  ? `✔ ${turnSaved} virage(s) économisé(s) grâce à A* pondéré.`
                  : "✔ Chemin le plus court déjà optimal en virages."}
              </div>
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>
              Comparaison des Algorithmes ({exploration ? "Mode Exploration IEEE" : "Mode Connaissance totale"})
            </h3>
            <RichAlgoBarChart benchmarks={viewData.benchmarks} />
          </div>
        </>
      )}
    </div>
  );
}
