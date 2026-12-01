// Hand Hygiene UI: the observation card on each patient visit tab, and the
// company-wide Hand Hygiene tracker (reference tab) with the corporate export.
// Rules and storage live in handHygiene.js.
import { useEffect, useMemo, useState } from "react";
import { T, cardStyle, Icon, metaLabel, metaField, btnPrimary, btnOutline, BRAND } from "./theme";
import {
  HH_FORMS, HH_FACTORS, HH_JOB_TITLES, HH_VISIT_TYPES, HH_EQUIPMENT,
  deriveHH, suggestFactors, suggestOtherText, clinicianFor, hhItemKeys,
  fetchHandHygiene, flattenObservations, isObservationComplete, exportHandHygieneXlsx, summarizeHandHygiene,
} from "./handHygiene";
import { downloadHandHygienePdf } from "./handHygienePdf";

const RESULT = {
  Y:  { label: "Practiced per policy", bg: T.successBg, fg: T.success, border: T.successBorder },
  N:  { label: "Not practiced per policy", bg: T.errorBg, fg: T.error, border: T.errorBorder },
  "": { label: "Pending — answer the hand gel items", bg: T.gray100, fg: T.gray600, border: T.gray300 },
};

function Seg({ value, options, onChange, ariaLabel }) {
  return (
    <div role="group" aria-label={ariaLabel} style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
      {options.map(([v, label]) => {
        const on = value === v;
        return (
          <button key={v} type="button" aria-pressed={on} onClick={() => onChange(on ? "" : v)} style={{
            padding: "6px 12px", fontSize: 13, fontWeight: 600, borderRadius: T.radius, cursor: "pointer", fontFamily: "inherit",
            border: `1.5px solid ${on ? T.blue600 : T.gray300}`, background: on ? T.blue50 : T.white, color: on ? T.blue600 : T.gray600,
          }}>{label}</button>
        );
      })}
    </div>
  );
}

// ─── CARD ON EACH PATIENT VISIT TAB ─────────────────────────────────────────
export function HandHygieneCard({ formId, sections, states, comments, card = {}, onChange }) {
  const derived = deriveHH(sections, formId, states);
  const hh = card.hhOverride || derived;
  const r = RESULT[hh] || RESULT[""];
  const suggested = suggestFactors(sections, formId, states, comments);
  const factors = Array.isArray(card.factors) ? card.factors : [];
  const pendingSuggestions = suggested.filter(f => !factors.includes(f));
  const autoClinician = clinicianFor(card.jobTitle, sections, formId, states);
  const defaultJob = HH_FORMS[formId].defaultJob || (autoClinician === "Y" ? "RT" : "");
  const visitType = HH_VISIT_TYPES.find(v => v.id === card.visitType) || HH_VISIT_TYPES[0];
  const patientContact = card.patientContact || visitType.patientContact;
  const gelCount = hhItemKeys(sections, formId).gel.length;

  const set = (field, value) => onChange({ ...card, [field]: value });
  const toggleFactor = id => set("factors", factors.includes(id) ? factors.filter(f => f !== id) : [...factors, id]);
  function applySuggestions() {
    const next = { ...card, factors: [...new Set([...factors, ...suggested])] };
    if (suggested.includes("other") && !card.otherFactor) next.otherFactor = suggestOtherText(sections, formId, comments);
    onChange(next);
  }

  const missing = [];
  if (!hh) missing.push("hand gel items");
  if (hh === "N" && !factors.length) missing.push("contributing factor");
  if (!card.education) missing.push("education provided");

  return (
    <div style={{ marginTop: 18, padding: "18px 20px", background: T.white, border: `1px solid ${T.gray200}`, borderLeft: `5px solid ${T.teal}`, borderRadius: T.radiusCard, boxShadow: T.shadowSoft }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: T.tealDeep, display: "flex", alignItems: "center", gap: 7 }}>
            <Icon name="droplet" size={17} /> Hand Hygiene Observation
          </div>
          <div style={{ fontSize: 12.5, color: T.gray500, marginTop: 3 }}>
            Feeds the company Hand Hygiene tracker and the corporate data sheet.
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <span style={{ display: "inline-block", padding: "5px 12px", borderRadius: T.radiusPill, fontSize: 12.5, fontWeight: 700, background: r.bg, color: r.fg, border: `1px solid ${r.border}` }}>
            {hh ? `${hh} — ${r.label}` : r.label}
          </span>
          <div style={{ fontSize: 11.5, color: T.gray500, marginTop: 5 }}>
            {card.hhOverride ? "Set manually" : `From the ${gelCount} hand gel items above`}
            {" · "}
            <select aria-label="Hand hygiene result" value={card.hhOverride || ""} onChange={e => set("hhOverride", e.target.value)}
              style={{ fontSize: 11.5, border: `1px solid ${T.gray300}`, borderRadius: 5, padding: "1px 4px", fontFamily: "inherit", color: T.gray700 }}>
              <option value="">Auto</option>
              <option value="Y">Override: Y</option>
              <option value="N">Override: N</option>
            </select>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 14 }}>
        <div style={{ flex: "1 1 200px" }}>
          <label htmlFor={`hh-emp-${formId}`} style={metaLabel}>Employee observed</label>
          <input id={`hh-emp-${formId}`} value={card.employeeName || ""} onChange={e => set("employeeName", e.target.value)}
            placeholder="Name" style={{ ...metaField, fontSize: 13.5 }} />
        </div>
        <div style={{ flex: "1 1 150px" }}>
          <label htmlFor={`hh-job-${formId}`} style={metaLabel}>Job title</label>
          <select id={`hh-job-${formId}`} value={card.jobTitle || ""} onChange={e => set("jobTitle", e.target.value)} style={{ ...metaField, fontSize: 13.5 }}>
            <option value="">{defaultJob ? `${defaultJob} (default)` : "Select…"}</option>
            {HH_JOB_TITLES.map(j => <option key={j} value={j}>{j}</option>)}
          </select>
        </div>
        <div style={{ flex: "1 1 120px" }}>
          <div style={metaLabel}>Clinician?</div>
          <div style={{ fontSize: 14, fontWeight: 700, color: autoClinician ? T.ink : T.warning, paddingTop: 8 }}>
            {autoClinician === "Y" ? "Yes" : autoClinician === "N" ? "No" : "Pick a job title"}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 14 }}>
        <div style={{ flex: "1 1 220px" }}>
          <label htmlFor={`hh-type-${formId}`} style={metaLabel}>What was observed</label>
          <select id={`hh-type-${formId}`} value={card.visitType || "home"} onChange={e => set("visitType", e.target.value)} style={{ ...metaField, fontSize: 13.5 }}>
            {HH_VISIT_TYPES.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        </div>
        {visitType.id !== "home" && (
          <div style={{ flex: "1 1 160px" }}>
            <label htmlFor={`hh-eq-${formId}`} style={metaLabel}>Equipment</label>
            <select id={`hh-eq-${formId}`} value={card.equipment || ""} onChange={e => set("equipment", e.target.value)} style={{ ...metaField, fontSize: 13.5 }}>
              <option value="">Select…</option>
              {HH_EQUIPMENT.map(x => <option key={x} value={x}>{x}</option>)}
            </select>
          </div>
        )}
        <div style={{ flex: "1 1 180px" }}>
          <div style={metaLabel}>Patient contact?</div>
          <Seg ariaLabel="Patient contact" value={patientContact} onChange={v => set("patientContact", v)} options={[["Y", "Yes"], ["N", "No"]]} />
        </div>
      </div>

      {hh === "N" && (
        <div style={{ marginBottom: 14, padding: "12px 14px", background: T.warningBg, borderRadius: T.radius, border: `1px solid ${T.gray200}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            <div style={{ ...metaLabel, marginBottom: 0 }}>Contributing factors (check all that apply)</div>
            {pendingSuggestions.length > 0 && (
              <button type="button" onClick={applySuggestions} style={{ ...btnOutline, padding: "4px 10px", fontSize: 12 }}>
                Apply {pendingSuggestions.length} suggested from your comments
              </button>
            )}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 18px" }}>
            {HH_FACTORS.map(f => {
              const hint = suggested.includes(f.id) && !factors.includes(f.id);
              return (
                <label key={f.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13.5, color: T.ink, cursor: "pointer", minWidth: 230 }}>
                  <input type="checkbox" checked={factors.includes(f.id)} onChange={() => toggleFactor(f.id)} />
                  {f.label}
                  {hint && <span style={{ fontSize: 11, fontWeight: 700, color: T.warning }}>suggested</span>}
                </label>
              );
            })}
          </div>
          {factors.includes("other") && (
            <input value={card.otherFactor || ""} onChange={e => set("otherFactor", e.target.value)} aria-label="Other contributing factor"
              placeholder="Describe the other factor (e.g. expired hand gel)" style={{ ...metaField, fontSize: 13, marginTop: 8 }} />
          )}
        </div>
      )}

      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
        <div>
          <div style={metaLabel}>Employee education provided?</div>
          <Seg ariaLabel="Employee education provided" value={card.education || ""} onChange={v => set("education", v)} options={[["Y", "Yes"], ["N", "No"]]} />
        </div>
        <div style={{ flex: "1 1 240px" }}>
          <input value={card.educationNote || ""} onChange={e => set("educationNote", e.target.value)} aria-label="Education note"
            placeholder="What was covered (optional)" style={{ ...metaField, fontSize: 13 }} />
        </div>
      </div>

      {missing.length > 0 && (
        <div style={{ marginTop: 12, fontSize: 12.5, color: T.warning, fontWeight: 600 }}>
          Still needed for the corporate sheet: {missing.join(", ")}.
        </div>
      )}
    </div>
  );
}

// ─── COMPANY-WIDE TRACKER ───────────────────────────────────────────────────
const STATUS = {
  complete: { label: "Has data",        dot: T.success, bg: T.successBg },
  partial:  { label: "Missing fields",  dot: T.warning, bg: T.warningBg },
  none:     { label: "No data",         dot: T.error,   bg: T.errorBg },
};

function requestEmail(loc, specialist) {
  const subject = `Hand hygiene observation needed — ${loc.city}, ${loc.state} (${loc.lawson})`;
  const body = [
    `Hi,`,
    ``,
    `We're pulling together hand hygiene data for the upcoming survey, and ${loc.city} doesn't have an observation on file yet. Without one, the location shows as a gap in the survey group's data, which the surveyor will ask about.`,
    ``,
    `This can be a quick virtual visit. Any of these work: an equipment setup in the office (PAP, neb, wheelchair or walker), a tank exchange, or a mock setup with an employee. I just need to watch the hand gel steps and note the employee's job title.`,
    ``,
    `Can you let me know a day and time this week that works for a short video call?`,
    ``,
    `Thank you,`,
    specialist || "",
  ].join("\n");
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function HandHygieneTracker({ locations, onSyncMine, specialistName }) {
  const [docs, setDocs] = useState(null);
  const [error, setError] = useState("");
  const [region, setRegion] = useState("");
  const [hco, setHco] = useState("");
  const [am, setAm] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [since, setSince] = useState("");
  const [open, setOpen] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState("");

  async function load() {
    setError("");
    try { setDocs(await fetchHandHygiene()); }
    catch (e) { setError(e?.code === "permission-denied" ? "The cloud database refused the read — the handHygiene rule in firestore.rules needs to be published in the Firebase console." : (e?.message || "Could not load hand hygiene data.")); setDocs([]); }
  }
  useEffect(() => { load(); }, []);

  async function syncMine() {
    setSyncing(true); setSyncMsg("");
    try { const n = await onSyncMine(); setSyncMsg(`Synced ${n} of your saved visit${n === 1 ? "" : "s"}.`); await load(); }
    catch (e) { setSyncMsg(`Sync failed: ${e?.message || e}`); }
    finally { setSyncing(false); }
  }

  const allObs = useMemo(() => flattenObservations(docs || []).filter(o => !since || String(o.isoDate) >= since), [docs, since]);
  const regions = useMemo(() => [...new Set(locations.map(l => l.region).filter(Boolean))].sort(), [locations]);
  const hcos = useMemo(() => [...new Set(locations.filter(l => !region || l.region === region).map(l => l.hco).filter(Boolean))].sort(), [locations, region]);
  const ams = useMemo(() => [...new Set(locations.filter(l => !region || l.region === region).map(l => l.areaManager).filter(Boolean))].sort(), [locations, region]);

  const scoped = useMemo(() => locations.filter(l =>
    (!region || l.region === region) && (!hco || String(l.hco || "") === hco) && (!am || l.areaManager === am)), [locations, region, hco, am]);

  const rows = useMemo(() => {
    const byLawson = new Map();
    allObs.forEach(o => { const k = String(o.lawson); if (!byLawson.has(k)) byLawson.set(k, []); byLawson.get(k).push(o); });
    return scoped.map(loc => {
      const obs = byLawson.get(String(loc.lawson)) || [];
      const st = !obs.length ? "none" : obs.every(isObservationComplete) ? "complete" : "partial";
      return { loc, obs, status: st };
    }).sort((a, b) => (a.loc.region + a.loc.state + a.loc.city).localeCompare(b.loc.region + b.loc.state + b.loc.city));
  }, [scoped, allObs]);

  const visible = rows.filter(r => (!status || r.status === status) &&
    (!q.trim() || [r.loc.city, r.loc.state, r.loc.lawson, r.loc.name, r.loc.areaManager].some(v => String(v || "").toLowerCase().includes(q.toLowerCase()))));

  const scopedObs = rows.flatMap(r => r.obs);
  const yes = scopedObs.filter(o => o.hh === "Y").length, no = scopedObs.filter(o => o.hh === "N").length;
  const pct = yes + no ? Math.round((yes / (yes + no)) * 1000) / 10 : null;
  const counts = { complete: 0, partial: 0, none: 0 };
  rows.forEach(r => { counts[r.status]++; });
  const factorCounts = HH_FACTORS.map(f => [f, scopedObs.filter(o => o.hh === "N" && (o.factors || []).includes(f.id)).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);

  const scopeTitle = [region && `Region ${region.replace(/^R/, "")}`, hco && `HCO ${hco}`, am].filter(Boolean).join(" · ") || "All Locations";
  function doExport() {
    exportHandHygieneXlsx({ locations: scoped, observations: scopedObs, title: scopeTitle.replace(/ · /g, " ") });
  }
  const [pdfBusy, setPdfBusy] = useState(false);
  async function doPdf() {
    setPdfBusy(true);
    try { await downloadHandHygienePdf({ locations: scoped, observations: scopedObs, scopeLabel: scopeTitle, preparedBy: specialistName }); }
    catch (e) { alert(`Couldn't build the PDF: ${e?.message || e}`); }
    finally { setPdfBusy(false); }
  }

  // Region view: every region side by side, honoring the HCO / area manager
  // filters but not the region filter (it's how you pick one).
  const regionSummary = useMemo(() => {
    const locs = locations.filter(l => (!hco || String(l.hco || "") === hco) && (!am || l.areaManager === am));
    return summarizeHandHygiene(locs, allObs).byRegion.filter(r => r.key !== "—");
  }, [locations, allObs, hco, am]);

  const sel = { fontSize: 13, padding: "7px 9px", border: `1.5px solid ${T.gray300}`, borderRadius: T.radius, fontFamily: "inherit", color: T.ink, background: T.white };
  const tile = (label, value, color, onClick, active) => (
    <button type="button" onClick={onClick} style={{ ...cardStyle(), flex: "1 1 150px", padding: "14px 16px", textAlign: "left", cursor: onClick ? "pointer" : "default", outline: active ? `2px solid ${color}` : "none", fontFamily: "inherit" }}>
      <div style={{ fontSize: 24, fontWeight: 800, color }}>{value}</div>
      <div style={{ fontSize: 12.5, color: T.gray600, fontWeight: 600 }}>{label}</div>
    </button>
  );

  return (
    <div style={{ padding: "16px 24px 60px", maxWidth: 1200, margin: "0 auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 700, color: BRAND, display: "flex", alignItems: "center", gap: 8 }}><Icon name="droplet" size={19} /> Hand Hygiene</div>
          <div style={{ fontSize: 12.5, color: T.gray500, marginTop: 3, maxWidth: 640 }}>
            Every location needs at least one hand hygiene observation for the survey. Observations come from the PST, PAP Setup and Ventilator tabs on saved visits, across all specialists.
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" onClick={syncMine} disabled={syncing} style={btnOutline}>{syncing ? "Syncing…" : "Sync my saved visits"}</button>
          <button type="button" onClick={doExport} disabled={!docs} style={{ ...btnOutline, display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="file-spreadsheet" size={15} /> Export corporate sheet
          </button>
          <button type="button" onClick={doPdf} disabled={!docs || pdfBusy} style={{ ...btnPrimary, display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="file-text" size={15} /> {pdfBusy ? "Building PDF…" : "Export PDF report"}
          </button>
        </div>
      </div>
      {syncMsg && <div style={{ fontSize: 12.5, color: T.gray700, marginBottom: 10 }}>{syncMsg}</div>}
      {error && <div style={{ padding: "10px 14px", background: T.errorBg, color: T.error, borderRadius: T.radius, fontSize: 13, marginBottom: 12 }}>{error}</div>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        <select aria-label="Region" value={region} onChange={e => { setRegion(e.target.value); setHco(""); setAm(""); }} style={sel}>
          <option value="">All regions</option>{regions.map(r => <option key={r} value={r}>{r}</option>)}
        </select>
        <select aria-label="HCO / survey group" value={hco} onChange={e => setHco(e.target.value)} style={sel}>
          <option value="">All HCOs</option>{hcos.map(h => <option key={h} value={h}>HCO {h}</option>)}
        </select>
        <select aria-label="Area manager" value={am} onChange={e => setAm(e.target.value)} style={sel}>
          <option value="">All area managers</option>{ams.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: T.gray600 }}>
          Observed since <input type="date" value={since} onChange={e => setSince(e.target.value)} style={sel} />
        </label>
        <input aria-label="Search locations" value={q} onChange={e => setQ(e.target.value)} placeholder="Search city, Lawson #, manager…" style={{ ...sel, flex: "1 1 200px" }} />
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        {tile("Compliance", pct === null ? "—" : `${pct}%`, pct === null ? T.gray500 : pct >= 90 ? T.success : pct >= 70 ? T.warning : T.error)}
        {tile(`Observations (${yes} Y / ${no} N)`, yes + no, T.blue600)}
        {tile("Locations with data", counts.complete, T.success, () => setStatus(status === "complete" ? "" : "complete"), status === "complete")}
        {tile("Missing fields", counts.partial, T.warning, () => setStatus(status === "partial" ? "" : "partial"), status === "partial")}
        {tile("No data", counts.none, T.error, () => setStatus(status === "none" ? "" : "none"), status === "none")}
      </div>
      {regionSummary.length > 1 && (
        <div style={{ ...cardStyle(), padding: "14px 16px", marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", color: T.tealDeep }}>COMPLIANCE BY REGION</div>
            <div style={{ fontSize: 11.5, color: T.gray600 }}>Bar = % practiced per policy · dashed line = 90% · click a region to filter</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {regionSummary.map(r => {
              const active = region === r.key;
              const color = r.pct === null ? T.gray300 : r.pct >= 90 ? T.success : r.pct >= 70 ? T.warning : T.error;
              return (
                <button key={r.key} type="button" aria-pressed={active} onClick={() => { setRegion(active ? "" : r.key); setHco(""); setAm(""); }}
                  style={{ display: "grid", gridTemplateColumns: "46px minmax(120px, 1fr) 130px 120px", alignItems: "center", gap: 10, padding: "4px 6px", border: "none", borderRadius: T.radius, background: active ? T.blue50 : "transparent", cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
                  <span style={{ fontWeight: 800, color: T.ink, fontSize: 14 }}>{r.key}</span>
                  <span style={{ position: "relative", height: 16, background: T.gray100, borderRadius: 4, overflow: "hidden" }}>
                    <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${r.pct || 0}%`, background: color, borderRadius: 4 }} />
                    <span aria-hidden="true" style={{ position: "absolute", left: "90%", top: -2, bottom: -2, borderLeft: `2px dashed ${T.ink}` }} />
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: T.ink }}>{r.pct === null ? "No observations" : `${r.pct}%`} <span style={{ fontWeight: 400, color: T.gray600 }}>({r.yes}/{r.yes + r.no})</span></span>
                  <span style={{ fontSize: 12.5, color: r.noData ? T.error : T.success }}>{r.withData}/{r.locations} locations</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {factorCounts.length > 0 && (
        <div style={{ fontSize: 12.5, color: T.gray700, marginBottom: 14 }}>
          <strong>Top contributing factors:</strong> {factorCounts.slice(0, 4).map(([f, n]) => `${f.label} (${n})`).join(" · ")}
        </div>
      )}
      {!hcos.length && (
        <div style={{ fontSize: 12, color: T.gray500, marginBottom: 12 }}>
          Tip: add each location's HCO # in the Location Roster to filter and export by survey group.
        </div>
      )}

      {docs === null ? <div style={{ color: T.gray500, fontSize: 13 }}>Loading…</div> : (
        <div style={{ ...cardStyle(), overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: T.gray50, color: T.gray600, textAlign: "left" }}>
                {["", "Location", "Region / Area", "HCO", "Obs.", "Results", "Last observed", ""].map((h, i) => <th key={i} style={{ padding: "9px 10px", fontWeight: 700, fontSize: 11.5, textTransform: "uppercase", letterSpacing: "0.05em" }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {visible.map(({ loc, obs, status: st }) => {
                const s = STATUS[st];
                const isOpen = open === loc.lawson;
                return [
                  <tr key={loc.lawson} style={{ borderTop: `1px solid ${T.gray200}`, cursor: obs.length ? "pointer" : "default", background: isOpen ? T.blue50 : undefined }}
                    onClick={() => obs.length && setOpen(isOpen ? null : loc.lawson)}>
                    <td style={{ padding: "9px 10px" }}><span title={s.label} style={{ display: "inline-block", width: 11, height: 11, borderRadius: 99, background: s.dot }} /></td>
                    <td style={{ padding: "9px 10px" }}><div style={{ fontWeight: 600, color: T.ink }}>{loc.city}, {loc.state}</div><div style={{ fontSize: 11.5, color: T.gray500 }}>{loc.name} · {loc.lawson}</div></td>
                    <td style={{ padding: "9px 10px", color: T.gray700 }}>{loc.region} · {loc.areaCode}<div style={{ fontSize: 11.5, color: T.gray500 }}>{loc.areaManager}</div></td>
                    <td style={{ padding: "9px 10px", color: T.gray700 }}>{loc.hco || "—"}</td>
                    <td style={{ padding: "9px 10px", fontWeight: 700 }}>{obs.length || "—"}</td>
                    <td style={{ padding: "9px 10px" }}>
                      {obs.map((o, i) => <span key={i} title={o.form} style={{ display: "inline-block", marginRight: 4, padding: "1px 7px", borderRadius: 99, fontSize: 11.5, fontWeight: 700, background: o.hh === "Y" ? T.successBg : o.hh === "N" ? T.errorBg : T.gray100, color: o.hh === "Y" ? T.success : o.hh === "N" ? T.error : T.gray600 }}>{o.hh || "?"}</span>)}
                      {st === "none" && <span style={{ color: T.error, fontWeight: 700, fontSize: 12 }}>NO DATA</span>}
                    </td>
                    <td style={{ padding: "9px 10px", color: T.gray700 }}>{obs[0]?.date || "—"}</td>
                    <td style={{ padding: "9px 10px", textAlign: "right" }} onClick={e => e.stopPropagation()}>
                      {st === "none" && <a href={requestEmail(loc, specialistName)} style={{ fontSize: 12, fontWeight: 600, color: T.blue600, display: "inline-flex", alignItems: "center", gap: 4 }}><Icon name="mail" size={13} /> Request virtual visit</a>}
                    </td>
                  </tr>,
                  isOpen && (
                    <tr key={loc.lawson + "-d"} style={{ background: T.blue50 }}>
                      <td colSpan={8} style={{ padding: "4px 14px 12px 40px" }}>
                        {obs.map((o, i) => (
                          <div key={i} style={{ padding: "8px 0", borderTop: i ? `1px solid ${T.blueBorder}` : "none", fontSize: 12.5, color: T.gray700, lineHeight: 1.5 }}>
                            <strong style={{ color: T.ink }}>{o.date} · {o.form}</strong> — {o.jobTitle || "job title?"}{o.employeeName ? ` (${o.employeeName})` : ""}, clinician {o.clinician || "?"}, patient contact {o.patientContact || "?"}, {HH_VISIT_TYPES.find(v => v.id === o.visitType)?.label || ""} · HH <strong>{o.hh || "?"}</strong>
                            {o.hh === "N" && <> · factors: {(o.factors || []).map(id => HH_FACTORS.find(f => f.id === id)?.label).filter(Boolean).join(", ") || <span style={{ color: T.warning }}>none selected</span>}{o.otherFactor ? ` (${o.otherFactor})` : ""}</>}
                            {" · "}education {o.education || <span style={{ color: T.warning }}>?</span>}
                            <div style={{ color: T.gray500 }}>{o.specialist}{o.notes ? ` — ${o.notes}` : ""}</div>
                          </div>
                        ))}
                      </td>
                    </tr>
                  ),
                ];
              })}
              {!visible.length && <tr><td colSpan={8} style={{ padding: 20, textAlign: "center", color: T.gray500 }}>No locations match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
