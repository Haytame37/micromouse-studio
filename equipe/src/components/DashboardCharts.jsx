import React from "react";

/**
 * Modern SVG Semi-Donut Gauge (180deg arc) using Open Colors.
 */
export function SemiDonutGauge({ title, value, max = 100, unit = "%", subtitle, color = "#228be6" }) {
  const pct = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  const r = 68;
  const cx = 90;
  const cy = 84;
  const circumference = Math.PI * r;
  const dashOffset = circumference * (1 - pct);

  return (
    <div className="gauge-card">
      <div className="kpi-title">{title}</div>
      <svg viewBox="0 0 180 105" className="gauge-svg">
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="#e9ecef"
          strokeWidth="16"
          strokeLinecap="round"
        />
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke={color}
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: "stroke-dashoffset 0.5s ease" }}
        />
        <text x={cx} y={cy - 12} textAnchor="middle" fontSize="24" fontWeight="700" fill="#212529">
          {value}{unit}
        </text>
      </svg>
      <div className="kpi-sub" style={{ textAlign: "center" }}>{subtitle}</div>
    </div>
  );
}

/**
 * 1 full-width row per algorithm displaying the 4 key mms-inspired metrics:
 * Score MMS (/2000), Pas totaux, Virages 90°, and Best Run (pas).
 */
export function RichAlgoBarChart({ benchmarks }) {
  const maxSteps = Math.max(...benchmarks.map((b) => b.total_steps), 1);
  const maxTurns = Math.max(...benchmarks.map((b) => b.turns_90), 1);
  const maxBest = Math.max(...benchmarks.map((b) => b.speed_steps), 1);

  return (
    <div>
      <div className="legend-row" style={{ flexWrap: "wrap" }}>
        <span><i style={{ background: "#12b886" }} /> Score MMS (/2000)</span>
        <span><i style={{ background: "#228be6" }} /> Pas totaux</span>
        <span><i style={{ background: "#fcc419" }} /> Virages 90°</span>
        <span><i style={{ background: "#7950f2" }} /> Best Run (pas)</span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {benchmarks.map((b) => (
          <div
            key={b.id}
            style={{
              border: "1px solid #e9ecef",
              borderRadius: 10,
              padding: "12px 16px",
              background: "#f8f9fa"
            }}
          >
            <div className="grouped-title" style={{ marginBottom: 10 }}>
              <span>{b.label} <span style={{ fontWeight: 400, color: "#868e96", fontSize: "0.84rem" }}>— {b.role}</span></span>
              <span className="badge badge-blue" style={{ padding: "2px 10px", fontSize: "0.75rem" }}>{b.mode}</span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {[
                { val: b.mms_score ?? 0, max: 2000, color: "#12b886", label: "Score MMS", suffix: "/2000" },
                { val: b.total_steps, max: maxSteps, color: "#228be6", label: "Pas totaux", suffix: "" },
                { val: b.turns_90, max: maxTurns, color: "#fcc419", label: "Virages 90°", suffix: "" },
                { val: b.speed_steps, max: maxBest, color: "#7950f2", label: "Best Run", suffix: " pas" }
              ].map((m) => (
                <div key={m.label} className="mini-bar-row" style={{ marginBottom: 0 }}>
                  <span className="mini-bar-name" style={{ width: 92 }}>{m.label}</span>
                  <div className="bar-track" style={{ flex: 1 }}>
                    <div
                      className="bar-fill"
                      style={{
                        width: `${Math.max(4, Math.round((m.val / m.max) * 100))}%`,
                        backgroundColor: m.color
                      }}
                    />
                  </div>
                  <span className="mini-bar-val" style={{ width: 76 }}>{m.val}{m.suffix}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
