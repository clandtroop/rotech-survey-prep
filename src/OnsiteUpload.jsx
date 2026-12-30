import { useState, useMemo, useRef } from "react";
import { doc, setDoc } from "firebase/firestore";
import { db } from "./firebase";
import { T, Icon, metaField, btnPrimary, btnOutline } from "./theme";
import { TRENDS_COLLECTION, toIsoDate, siteLabel } from "./trendData";
import { parseOnsiteFile, OnsiteFileError, countOnsite, compareOnsite, onsiteVisitId, buildOnsiteVisit } from "./onsiteVisits";

const field = { ...metaField, fontSize: 13, padding: "7px 9px" };
const small = { fontSize: 12, color: T.gray600, lineHeight: 1.5 };
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Note({ tone = "warning", children }) {
  const bad = tone === "error";
  return (
    <div style={{ display: "flex", gap: 7, fontSize: 12, lineHeight: 1.45, color: bad ? T.error : T.warning, marginTop: 6 }}>
      <Icon name="alert-circle" size={13} style={{ flexShrink: 0, marginTop: 2 }} /><span>{children}</span>
    </div>
  );
}

// Adds on-site visits recorded in the Location Readiness app to Issue Trends
// from its Excel export, one file per visit. Nothing is saved until the list has been reviewed.
// visits: [{ visitId, site, iso, specialist }] already in Issue Trends.
export default function OnsiteUpload({ rosterByLawson, visits, specialists, onClose }) {
  const [rows, setRows] = useState([]);
  const [failed, setFailed] = useState([]);
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState(null);
  const input = useRef(null);
  const nextId = useRef(1);

  const patch = (id, change) => setRows(prev => prev.map(r => (r.id === id ? { ...r, ...change } : r)));

  async function addFiles(files) {
    const list = [...files];
    const added = [], errors = [];
    setDone(null);
    for (const [i, file] of list.entries()) {
      setBusy(`Reading ${i + 1} of ${list.length}…`);
      try {
        const report = { ...parseOnsiteFile(new Uint8Array(await file.arrayBuffer())), fileName: file.name };
        added.push({ id: nextId.current++, report, include: null, date: toIsoDate(report.info.date), specialist: report.info.specialist });
      } catch (err) {
        if (!(err instanceof OnsiteFileError)) console.error("On-site file failed.", err);
        errors.push(`${file.name}: ${err.message}`);
      }
    }
    setFailed(errors);
    setRows(prev => {
      // Picking the same file again doesn't list it twice.
      const listed = new Set(prev.map(r => JSON.stringify(r.report)));
      return [...prev, ...added.filter(a => !listed.has(JSON.stringify(a.report)))];
    });
    setBusy("");
  }

  const today = toIsoDate(new Date().toLocaleDateString("en-US"));
  const checked = useMemo(() => rows.map(r => {
    const { info } = r.report;
    const known = rosterByLawson.get(info.lawson);
    const site = known ? siteLabel({ lawson: info.lawson }, rosterByLawson) : `${info.location || "Unknown location"} (${info.lawson || "no Lawson #"})`;
    const visitId = onsiteVisitId(r.report, r.date);
    const comparison = compareOnsite(r.report);
    const twin = visits.find(v => v.visitId !== visitId && v.lawson === info.lawson && v.iso === r.date);

    const problems = [];
    if (!info.lawson) problems.push("No Lawson # was found in this file.");
    if (!r.date) problems.push("Enter the visit date.");
    else if (r.date > today) problems.push("The visit date is in the future.");
    if (!r.specialist.trim()) problems.push("Enter who did the visit.");
    if (rows.some(o => o.id !== r.id && onsiteVisitId(o.report, o.date) === visitId)) {
      problems.push("Another file here is for the same location and date. Remove one.");
    }

    const cautions = [];
    if (twin) cautions.push(`Issue Trends already has a visit here on this date (${twin.specialist || "no specialist"}). Adding this one would count it twice.`);
    if (visits.some(v => v.visitId === visitId)) cautions.push("This visit was uploaded before. Saving replaces it.");
    if (info.lawson && !known) cautions.push(`Lawson # ${info.lawson} isn't in Location Data, so there's no region or area manager.`);
    return { ...r, known, site, visitId, comparison, problems, cautions, include: r.include ?? !twin };
  }), [rows, visits, rosterByLawson, today]);

  const ready = checked.filter(c => c.include && c.problems.length === 0);
  const blocked = checked.filter(c => c.include && c.problems.length > 0).length;

  async function save() {
    const saved = [], errors = [];
    for (const [i, c] of ready.entries()) {
      setBusy(`Saving ${i + 1} of ${ready.length}…`);
      try {
        const visit = buildOnsiteVisit({ report: c.report, date: c.date, specialist: c.specialist, known: c.known });
        await setDoc(doc(db, TRENDS_COLLECTION, visit.visitId), visit);
        saved.push(c);
      } catch (err) {
        console.error("On-site visit save failed.", err);
        errors.push(`${c.site}: ${err?.message || err}`);
      }
    }
    const savedIds = new Set(saved.map(c => c.id));
    setRows(prev => prev.filter(r => !savedIds.has(r.id)));
    setFailed(errors);
    setDone(saved.length);
    setBusy("");
  }

  function close() {
    if (busy) return;
    if (rows.length > 0 && !window.confirm("The visits still listed haven't been saved. Close anyway?")) return;
    onClose();
  }

  const removeButton = r => (
    <button onClick={() => setRows(prev => prev.filter(o => o.id !== r.id))} aria-label={`Remove ${r.report.fileName}`}
      style={{ background: "none", border: "none", cursor: "pointer", color: T.gray500, padding: 4, lineHeight: 0 }}><Icon name="x" size={16} /></button>
  );
  const fileLine = r => <div style={{ ...small, overflowWrap: "anywhere" }}>{r.report.fileName}{r.report.info.period && ` · ${r.report.info.period}`}</div>;
  const card = { border: `1px solid ${T.gray200}`, borderRadius: T.radius, padding: "12px 14px", marginTop: 10 };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(19,25,34,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 1200 }}>
      <div role="dialog" aria-modal="true" aria-label="Add on-site visits"
        style={{ background: T.white, borderRadius: T.radiusCard, width: "100%", maxWidth: 780, maxHeight: "100%", display: "flex", flexDirection: "column", boxShadow: "0 16px 40px rgba(19,25,34,.3)" }}>
        <div style={{ padding: "16px 20px 12px", borderBottom: `1px solid ${T.gray200}`, display: "flex", justifyContent: "space-between", gap: 12 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: T.ink }}>Add on-site visits</div>
            <div style={{ ...small, marginTop: 3 }}>
              Upload the Excel files the Location Readiness app exports, one for each visit. You can pick several at once.
            </div>
          </div>
          <button onClick={close} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", color: T.gray600, padding: 4, lineHeight: 0, alignSelf: "flex-start" }}><Icon name="x" size={18} /></button>
        </div>

        <div style={{ padding: "14px 20px", overflowY: "auto" }}
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!busy) addFiles(e.dataTransfer.files); }}>
          <button onClick={() => input.current.click()} disabled={!!busy} style={{ ...btnOutline, opacity: busy ? 0.6 : 1 }}>
            {rows.length > 0 ? "Add more files" : "Choose files"}
          </button>
          <input ref={input} type="file" accept=".xls,.xlsx" multiple style={{ display: "none" }}
            onChange={e => { const files = [...e.target.files]; e.target.value = ""; if (files.length) addFiles(files); }} />

          {done > 0 && (
            <div role="status" style={{ marginTop: 12, padding: "10px 12px", borderRadius: T.radius, background: T.successBg, color: T.success, fontSize: 13, fontWeight: 600 }}>
              {plural(done, "visit")} added to Issue Trends.
            </div>
          )}
          {failed.map(text => <Note key={text} tone="error">{text}</Note>)}

          {checked.map(c => {
            const n = countOnsite(c.report);
            return (
              <div key={c.id} style={{ ...card, opacity: c.include ? 1 : 0.75 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                  <label style={{ display: "flex", gap: 9, alignItems: "flex-start", cursor: "pointer", minWidth: 0 }}>
                    <input type="checkbox" checked={c.include} onChange={e => patch(c.id, { include: e.target.checked })} style={{ marginTop: 3 }} />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ fontSize: 14, fontWeight: 700, color: T.ink }}>{c.site}</span>
                      {fileLine(c)}
                    </span>
                  </label>
                  {removeButton(c)}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, marginTop: 10 }}>
                  <label style={small}>Visit date<input type="date" value={c.date} max={today} onChange={e => patch(c.id, { date: e.target.value })} style={field} /></label>
                  <label style={small}>Visited by<input value={c.specialist} list="onsite-specialists" onChange={e => patch(c.id, { specialist: e.target.value })} style={field} /></label>
                </div>
                <div style={{ ...small, marginTop: 9 }}>
                  <strong style={{ color: T.ink }}>{plural(n.no, "issue")}</strong> · {n.yes} in compliance · {n.na} N/A{n[""] > 0 && ` · ${n[""]} not answered on site`}
                </div>
                <div style={small}>
                  {c.comparison ? `${c.comparison.differences.length} of ${c.comparison.compared} answers differ from the location's.`
                    : "The location's answers are blank, so this visit won't show in Location vs Specialist."}
                </div>
                {c.report.otherForms > 0 && <div style={small}>{plural(c.report.otherForms, "question")} from other forms skipped.</div>}
                {c.problems.map(p => <Note key={p} tone="error">{p}</Note>)}
                {c.cautions.map(p => <Note key={p}>{p}</Note>)}
                {c.report.unread.length > 0 && (
                  <details style={{ ...small, marginTop: 6 }}>
                    <summary style={{ cursor: "pointer", color: T.warning, fontWeight: 600 }}>{plural(c.report.unread.length, "item")} with an answer that isn't Yes, No or N/A</summary>
                    <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{c.report.unread.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  </details>
                )}
              </div>
            );
          })}

          <datalist id="onsite-specialists">{specialists.map(s => <option key={s} value={s} />)}</datalist>
        </div>

        <div style={{ padding: "12px 20px", borderTop: `1px solid ${T.gray200}`, display: "flex", gap: 10, alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap" }}>
          <div role="status" style={{ ...small, marginRight: "auto" }}>{busy || (blocked > 0 ? `${plural(blocked, "visit")} still ${blocked === 1 ? "needs" : "need"} something fixed` : "")}</div>
          <button onClick={close} disabled={!!busy} style={btnOutline}>{rows.length > 0 ? "Cancel" : "Close"}</button>
          <button onClick={save} disabled={!!busy || ready.length === 0} style={{ ...btnPrimary, opacity: busy || ready.length === 0 ? 0.5 : 1 }}>
            Add {ready.length > 0 ? plural(ready.length, "visit") : "visits"}
          </button>
        </div>
      </div>
    </div>
  );
}
