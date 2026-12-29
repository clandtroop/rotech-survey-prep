// Issue Trends → Location vs Specialist: how each location's own OP 541 /
// OP 541T answers compare with what the specialist found on the visit. The
// numbers come from the selfAudit block saved when a visit is finalized.
import { useState } from "react";
import { T, BRAND, Icon, cardStyle } from "./theme";
import { GAP_LABELS, isMissed, differencePlace } from "./selfAudit";

const LOCATION_COLOR = "#c77700"; // checked against BRAND for colour-blind separation
const TOP_QUESTIONS = 8;

const GAP_STYLE = {
  large: { background: T.errorBg, color: T.error },
  some:  { background: T.warningBg, color: "#8a5200" },
  close: { background: T.successBg, color: T.success },
};
const ANSWER = {
  yes: { label: "Yes", background: T.successBg, color: T.success },
  no:  { label: "No",  background: T.errorBg,   color: T.error },
  na:  { label: "N/A", background: T.gray100,   color: T.gray700 },
};

const pct = v => (v == null ? "—" : `${Math.round(v * 100)}%`);
const plural = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

function GapPill({ gap }) {
  return <span style={{ ...GAP_STYLE[gap], display: "inline-block", fontSize: 12, fontWeight: 700, borderRadius: T.radiusPill, padding: "2px 10px", whiteSpace: "nowrap" }}>{GAP_LABELS[gap]}</span>;
}

function Answer({ value }) {
  const { label, ...style } = ANSWER[value] || ANSWER.na;
  return <span style={{ ...style, display: "inline-block", minWidth: 42, textAlign: "center", fontSize: 12.5, fontWeight: 700, borderRadius: 6, padding: "2px 6px" }}>{label}</span>;
}

function Tile({ label, value, sub }) {
  return (
    <div style={{ ...cardStyle(), padding: "14px 16px" }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: T.gray700 }}>{label}</div>
      <div style={{ fontSize: 30, fontWeight: 700, color: T.ink, lineHeight: 1.15 }}>{value}</div>
      <div style={{ fontSize: 12.5, color: T.gray600 }}>{sub}</div>
    </div>
  );
}

function Card({ title, subtitle, children }) {
  return (
    <section style={cardStyle(BRAND)}>
      <div style={{ padding: "13px 18px", borderBottom: `1px solid ${T.gray100}` }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0, color: T.ink }}>{title}</h2>
        {subtitle && <div style={{ fontSize: 12.5, color: T.gray600, marginTop: 2 }}>{subtitle}</div>}
      </div>
      {children}
    </section>
  );
}

function Bars({ rows }) {
  if (rows.length === 0) return <div style={{ padding: 18, fontSize: 13, color: T.gray600 }}>The locations didn't miss any issues.</div>;
  return rows.map(([label, n], i) => (
    <div key={label} style={{ padding: "9px 18px", borderTop: i ? `1px solid ${T.gray100}` : "none" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13, lineHeight: 1.4 }}>
        <span style={{ minWidth: 0 }}>{label}</span><b style={{ fontVariantNumeric: "tabular-nums" }}>{n}</b>
      </div>
      <div style={{ height: 8, background: T.blue50, marginTop: 5, borderRadius: "0 4px 4px 0" }}>
        <div style={{ width: `${(n / rows[0][1]) * 100}%`, height: "100%", background: BRAND, borderRadius: "0 4px 4px 0" }} />
      </div>
    </div>
  ));
}

// Shared scale for every row: starts at the 10% step below the lowest score,
// so close scores stay readable without one bad visit falling off the chart.
function scoreScale(locations) {
  const scores = locations.flatMap(l => [l.locationScore, l.specialistScore]).filter(v => v != null);
  const lowest = Math.floor(Math.min(0.9, ...scores) * 10) * 10;
  const step = 100 - lowest > 50 ? 25 : 10;
  const first = step === 25 ? Math.floor(lowest / 25) * 25 : lowest;
  const ticks = [];
  for (let t = first; t <= 100; t += step) ticks.push(t);
  // Room for a dot sitting on either edge.
  return { ticks, at: v => 3 + ((v - first) / (100 - first)) * 94 };
}

function ScorePlot({ loc, scale }) {
  const own = loc.locationScore == null ? null : scale.at(loc.locationScore * 100);
  const spec = scale.at(loc.specialistScore * 100);
  const label = `Location's own score ${pct(loc.locationScore)}, specialist's score ${pct(loc.specialistScore)}`;
  const dot = (left, color) => <span style={{ position: "absolute", left: `${left}%`, top: 8, width: 16, height: 16, marginLeft: -8, borderRadius: "50%", background: color, border: `2px solid ${T.white}`, boxSizing: "border-box" }} />;
  return (
    <div role="img" aria-label={label} title={label} style={{ position: "relative", height: 32 }}>
      {scale.ticks.map(t => <span key={t} style={{ position: "absolute", left: `${scale.at(t)}%`, top: -8, bottom: -8, borderLeft: `1px solid ${T.gray200}` }} />)}
      {own != null && <span style={{ position: "absolute", top: 14, height: 4, left: `${Math.min(own, spec)}%`, width: `${Math.abs(own - spec)}%`, background: T.gray300 }} />}
      {own != null && dot(own, LOCATION_COLOR)}
      {dot(spec, BRAND)}
    </div>
  );
}

function Detail({ loc, onBack }) {
  const [show, setShow] = useState("all");
  const missed = loc.differences.filter(isMissed);
  const resolved = loc.differences.filter(d => !isMissed(d));
  const shown = show === "missed" ? missed : show === "resolved" ? resolved : loc.differences;
  const manyForms = new Set(loc.differences.map(d => d.form)).size > 1;
  const groups = new Map();
  shown.forEach(d => {
    const place = `${manyForms ? `${d.form} — ` : ""}${differencePlace(d)}`;
    if (!groups.has(place)) groups.set(place, []);
    groups.get(place).push(d);
  });
  return (
    <>
      <button onClick={onBack} style={{ display: "inline-flex", alignItems: "center", gap: 4, border: "none", background: "none", color: BRAND, fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer", padding: "4px 0 10px" }}>
        <Icon name="chevron-left" size={15} /> All locations
      </button>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0, color: T.ink }}>{loc.site}</h2>
          <div style={{ fontSize: 13, color: T.gray600, marginTop: 2 }}>
            {[loc.areaManager !== "Unassigned" && loc.areaManager, loc.date && `Visited ${loc.date}`, loc.specialist].filter(Boolean).join(" · ")}
          </div>
        </div>
        <GapPill gap={loc.gap} />
      </div>
      <div className="sa-tiles">
        <Tile label="Location's own score" value={pct(loc.locationScore)} sub="in compliance" />
        <Tile label="Specialist's score" value={pct(loc.specialistScore)} sub="in compliance" />
        <Tile label="Issues the location missed" value={loc.missed} sub="Location said Yes or N/A, specialist found No" />
        <Tile label="Marked No, found in compliance" value={loc.resolved} sub="May have been fixed before the visit" />
      </div>
      <Card title={`${loc.different} of ${plural(loc.compared, "answer")} ${loc.different === 1 ? "was" : "were"} different`}
        subtitle={`The other ${loc.compared - loc.different} matched and aren't listed.`}>
        {loc.different > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "12px 18px" }}>
            {[["all", "All", loc.different], ["missed", "Missed by location", missed.length], ["resolved", "Found in compliance", resolved.length]].map(([id, label, n]) => (
              <button key={id} onClick={() => setShow(id)} aria-pressed={show === id} style={{
                padding: "6px 13px", fontSize: 12.5, fontWeight: 600, fontFamily: "inherit", cursor: "pointer", borderRadius: T.radiusPill,
                border: `1px solid ${show === id ? BRAND : T.gray300}`, background: show === id ? BRAND : T.white, color: show === id ? T.white : T.gray700,
              }}>{label} {n}</button>
            ))}
          </div>
        )}
        <div style={{ overflowX: "auto" }}>
          {shown.length > 0 && (
            <table style={{ width: "100%", minWidth: 620, borderCollapse: "collapse", fontSize: 13.5 }}>
              <thead>
                <tr>{["Question", "Location", "Specialist", "Specialist comment"].map(h => <th key={h} style={{ ...cell, color: T.gray600, fontSize: 12.5, fontWeight: 600 }}>{h}</th>)}</tr>
              </thead>
              {[...groups].map(([place, items]) => (
                <tbody key={place}>
                  <tr><th colSpan={4} scope="rowgroup" style={{ ...cell, background: T.gray50, fontWeight: 700 }}>{place} · {items.length}</th></tr>
                  {items.map((d, i) => (
                    <tr key={i}>
                      <td style={{ ...cell, width: "46%" }}>{d.policy && <span style={{ color: T.gray500, marginRight: 8 }}>{d.policy}</span>}{d.text}</td>
                      <td style={cell}><Answer value={d.location} /></td>
                      <td style={cell}><Answer value={d.specialist} /></td>
                      <td style={{ ...cell, color: d.comment ? T.gray700 : T.gray500 }}>{d.comment || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          )}
          {shown.length === 0 && loc.different > 0 && <div style={{ padding: 18, fontSize: 13, color: T.gray600 }}>None for this visit.</div>}
        </div>
      </Card>
    </>
  );
}
const cell = { textAlign: "left", verticalAlign: "top", padding: "9px 18px", borderTop: `1px solid ${T.gray100}`, lineHeight: 1.45 };

const STYLES = `
  .sa-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
  .sa-grid { display: grid; grid-template-columns: minmax(0, 1.95fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  .sa-side { display: grid; gap: 16px; min-width: 0; }
  .sa-row { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1.7fr) 70px 84px 100px; gap: 14px; align-items: center; width: 100%; box-sizing: border-box; padding: 0 18px; text-align: left; font-family: inherit; }
  button.sa-row { border: 0; border-top: 1px solid ${T.gray100}; background: ${T.white}; min-height: 48px; cursor: pointer; color: inherit; font-size: 13.5px; }
  button.sa-row:hover { background: ${T.blue50}; }
  button.sa-row:focus-visible { outline: 3px solid rgba(0,83,161,.45); outline-offset: -3px; }
  @media (max-width: 1080px) { .sa-grid { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 760px) {
    .sa-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .sa-row { grid-template-columns: minmax(0, 1fr) 62px 100px; gap: 4px 10px; }
    button.sa-row { padding-top: 8px; padding-bottom: 8px; }
    .sa-row .sa-plot { grid-column: 1 / -1; order: 9; }
    .sa-row .sa-date { display: none; }
  }
`;

// rollup: rollupComparisons() over the visits in the current filters.
// visitedSites: how many locations those filters cover, compared or not.
export default function SelfAuditView({ rollup, visitedSites, ignoredFilters }) {
  const [openId, setOpenId] = useState("");
  const { locations, areas, questions, groups, compared, different, missed, large } = rollup;
  const open = locations.find(l => l.visitId === openId);

  if (locations.length === 0) return (
    <div style={{ ...cardStyle(BRAND), padding: "36px 24px", textAlign: "center" }}>
      <div style={{ fontSize: 16, fontWeight: 700, color: T.ink, marginBottom: 6 }}>No comparisons in this slice yet</div>
      <div style={{ fontSize: 13.5, color: T.gray600, maxWidth: 520, margin: "0 auto", lineHeight: 1.55 }}>
        A visit shows here once it's finalized with the location's OP 541 or OP 541T uploaded.
        For visits finalized before this was added, load the visit and finalize it again.
      </div>
    </div>
  );

  const scale = scoreScale(locations);
  const without = visitedSites - locations.length;
  const goto = id => { setOpenId(id); document.querySelector(".sa-top")?.scrollIntoView({ block: "start" }); };

  return (
    <div className="sa-top" style={{ scrollMarginTop: 12 }}>
      <style>{STYLES}</style>
      {open ? <Detail key={open.visitId} loc={open} onBack={() => goto("")} /> : (
        <>
          {ignoredFilters && <div style={{ fontSize: 12.5, color: "#8a5200", background: T.warningBg, borderRadius: T.radius, padding: "8px 12px", marginBottom: 12 }}>Search and Section don't apply to this view. The other filters do.</div>}
          <div className="sa-tiles">
            <Tile label="Locations compared" value={`${locations.length} of ${visitedSites}`} sub={without > 0 ? `${without} visited with no comparison saved` : "every location visited"} />
            <Tile label="Answers that matched" value={pct((compared - different) / compared)} sub={`${(compared - different).toLocaleString("en-US")} of ${plural(compared, "answer")}`} />
            <Tile label="Issues the locations missed" value={missed.toLocaleString("en-US")} sub="Location said Yes or N/A, specialist found No" />
            <Tile label="Locations with a large gap" value={large.length} sub={large.length && missed ? `${Math.round(large.reduce((n, l) => n + l.missed, 0) / missed * 100)}% of all missed issues` : "15% or more of answers differed"} />
          </div>
          <div className="sa-grid">
            <Card title="Area summary by location" subtitle="Percent of items in compliance, from each location's latest visit. Select a location to see which answers were different.">
              <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px", padding: "10px 18px 4px", fontSize: 13, color: T.gray700 }}>
                {[["Location's own score", LOCATION_COLOR], ["Specialist's score", BRAND]].map(([label, color]) => (
                  <span key={label}><span style={{ display: "inline-block", width: 12, height: 12, borderRadius: "50%", background: color, marginRight: 6, verticalAlign: -1 }} />{label}</span>
                ))}
              </div>
              <div className="sa-row" style={{ alignItems: "end", padding: "8px 18px", fontSize: 12.5, fontWeight: 600, color: T.gray600 }}>
                <span>Location</span>
                <span className="sa-plot" style={{ position: "relative", height: 17, fontWeight: 400 }}>
                  {scale.ticks.map(t => <span key={t} style={{ position: "absolute", left: `${scale.at(t)}%`, transform: t === 100 ? "translateX(-75%)" : "translateX(-50%)" }}>{t}%</span>)}
                </span>
                <span style={{ textAlign: "right" }}>Different answers</span><span className="sa-date">Visited</span><span>Result</span>
              </div>
              {areas.map(a => (
                <div key={a.label}>
                  <div className="sa-row" style={{ background: T.gray50, borderTop: `1px solid ${T.gray200}`, padding: "8px 18px", fontSize: 13.5, fontWeight: 700 }}>
                    <span>{a.label}</span>
                    <span className="sa-plot" style={{ fontWeight: 400, fontSize: 12.5, color: T.gray600 }}>
                      {[a.managers, plural(a.locations.length, "location"), `${(a.different / a.locations.length).toFixed(1)} different on average`].filter(Boolean).join(" · ")}
                    </span>
                    <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{a.different}</span><span className="sa-date" /><span />
                  </div>
                  {a.locations.map(l => (
                    <button key={l.visitId} className="sa-row" onClick={() => goto(l.visitId)}>
                      <span style={{ fontWeight: 600, color: BRAND }}>{l.site}</span>
                      <span className="sa-plot"><ScorePlot loc={l} scale={scale} /></span>
                      <b style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{l.different}</b>
                      <span className="sa-date" style={{ color: T.gray600, fontSize: 12.5 }}>{l.date || "—"}</span>
                      <span><GapPill gap={l.gap} /></span>
                    </button>
                  ))}
                </div>
              ))}
            </Card>
            <div className="sa-side">
              <Card title="Most often missed" subtitle="Number of locations that said Yes or N/A when the specialist found No"><Bars rows={questions.slice(0, TOP_QUESTIONS)} /></Card>
              <Card title="Missed issues by section" subtitle="All locations compared"><Bars rows={groups} /></Card>
              <Card title="What the results mean">
                {[["large", "15% or more of answers differed"], ["some", "5% to under 15%"], ["close", "under 5%"]].map(([gap, text]) => (
                  <div key={gap} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 18px", fontSize: 13, color: T.gray700 }}><GapPill gap={gap} />{text}</div>
                ))}
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
