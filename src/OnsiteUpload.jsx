import { useState, useMemo, useRef } from "react";
import { doc, setDoc } from "firebase/firestore";
import { db } from "./firebase";
import { T, Icon, metaField, btnPrimary, btnOutline } from "./theme";
import { TRENDS_COLLECTION, toIsoDate, siteLabel } from "./trendData";
import { LrPdfError } from "./lrPdf";
import { readLrReport } from "./readLrReport";
import { guessKinds, saysOnsite, countAnswers, onsiteVisitId, compareReports, buildOnsiteVisit } from "./onsiteVisits";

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
// from their OP 541 PDFs. Nothing is saved until the list has been reviewed.
// visits: [{ visitId, site, iso, specialist, compared }] already in Issue Trends.
export default function OnsiteUpload({ rosterByLawson, visits, specialists, onClose }) {
  const [rows, setRows] = useState([]);
  const [failed, setFailed] = useState([]);
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState(null);
  const input = useRef(null);
  const nextId = useRef(1);

  const patch = (id, change) => setRows(prev => prev.map(r => (r.id === id ? { ...r, ...change } : r)));

  // With two reports for one location, saying what one is settles the other.
  function setKind(row, kind) {
    setRows(prev => {
      const open = prev.filter(r => r.id !== row.id && !r.kind && r.report.info.lawson === row.report.info.lawson);
      const other = open.length === 1 ? open[0].id : null;
      return prev.map(r => (r.id === row.id ? { ...r, kind, kindSet: true }
        : r.id === other ? { ...r, kind: kind === "self" ? "visit" : "self", kindSet: true } : r));
    });
  }

  async function addFiles(files) {
    const list = [...files];
    const added = [], errors = [];
    setDone(null);
    for (const [i, file] of list.entries()) {
      setBusy(`Reading ${i + 1} of ${list.length}…`);
      try {
        const report = { ...(await readLrReport(file)), fileName: file.name };
        added.push({
          id: nextId.current++, report, kind: "", kindSet: false, include: null,
          date: toIsoDate(report.info.visitDate || report.info.submitted),
          specialist: report.info.specialist,
        });
      } catch (err) {
        if (!(err instanceof LrPdfError)) console.error("On-site PDF failed.", err);
        errors.push(`${file.name}: ${err.message}`);
      }
    }
    setFailed(errors);
    setRows(prev => {
      // Picking the same PDF again doesn't list it twice.
      const listed = new Set(prev.map(r => JSON.stringify(r.report)));
      const all = [...prev, ...added.filter(a => !listed.has(JSON.stringify(a.report)))];
      const kinds = guessKinds(all.map(r => r.report));
      return all.map((r, i) => (r.kindSet ? r : { ...r, kind: kinds[i] }));
    });
    setBusy("");
  }

  const today = toIsoDate(new Date().toLocaleDateString("en-US"));
  const selfRows = rows.filter(r => r.kind === "self");
  const checked = useMemo(() => rows.filter(r => r.kind !== "self").map(r => {
    const { info } = r.report;
    const known = rosterByLawson.get(info.lawson);
    const site = siteLabel({ lawson: info.lawson, city: info.city, location: info.location }, rosterByLawson);
    const visitId = onsiteVisitId(r.report, r.date);
    const selfs = selfRows.filter(s => s.report.info.lawson === info.lawson);
    const comparison = selfs.length === 1 ? compareReports(selfs[0].report, r.report) : null;
    const earlier = visits.find(v => v.visitId === visitId);
    const twin = visits.find(v => v.visitId !== visitId && v.site === site && v.iso === r.date);
    const repeated = rows.some(o => o.id !== r.id && o.kind === "visit" && onsiteVisitId(o.report, o.date) === visitId);

    const problems = [];
    if (!r.kind) problems.push("Choose whether this is the on-site visit or the location's self-audit.");
    if (!info.lawson) problems.push("No Lawson # was found in this PDF.");
    if (!r.date) problems.push("Enter the visit date.");
    else if (r.date > today) problems.push("The visit date is in the future.");
    if (!r.specialist.trim()) problems.push("Enter who did the visit.");
    if (repeated) problems.push("Two of these PDFs are for the same location and period. Remove one, or change one to the self-audit.");
    if (selfs.length > 1) problems.push("There's more than one self-audit for this location. Keep the one to compare.");

    const cautions = [];
    if (r.kind && !r.kindSet && !saysOnsite(r.report)) cautions.push("Nothing in this PDF says it's an on-site visit. Make sure it isn't the location's own self-audit.");
    if (twin) cautions.push(`Issue Trends already has a visit here on this date (${twin.specialist || "no specialist"}). Adding this one would count it twice.`);
    if (earlier) cautions.push("This visit was uploaded before. Saving replaces it.");
    if (earlier?.compared && !comparison) cautions.push("The earlier upload was compared with the self-audit. Add the self-audit PDF too, or that comparison will be removed.");
    if (!info.visitDate && r.date === toIsoDate(info.submitted)) cautions.push("The PDF doesn't show a visit date, so this is the date it was submitted. Change it if the visit was another day.");
    if (info.lawson && !known) cautions.push(`Lawson # ${info.lawson} isn't in Location Data, so there's no region or area manager.`);
    if (info.rejected) cautions.push("This report was rejected in the Location Readiness app.");
    return { ...r, known, site, visitId, selfRow: selfs.length === 1 ? selfs[0] : null, comparison, twin, problems, cautions, include: r.include ?? !twin };
  }), [rows, visits, rosterByLawson]);

  const unusedSelf = selfRows.filter(s => !checked.some(c => c.report.info.lawson === s.report.info.lawson));
  const ready = checked.filter(c => c.include && c.problems.length === 0);
  const blocked = checked.filter(c => c.include && c.problems.length > 0).length;

  async function save() {
    const saved = [], errors = [];
    for (const [i, c] of ready.entries()) {
      setBusy(`Saving ${i + 1} of ${ready.length}…`);
      try {
        const visit = buildOnsiteVisit({ report: c.report, selfReport: c.selfRow?.report, date: c.date, specialist: c.specialist, known: c.known });
        await setDoc(doc(db, TRENDS_COLLECTION, visit.visitId), visit);
        saved.push(c);
      } catch (err) {
        console.error("On-site visit save failed.", err);
        errors.push(`${c.site}: ${err?.message || err}`);
      }
    }
    // A self-audit stays only while a visit that still needs it does.
    const savedIds = new Set(saved.map(c => c.id));
    const left = checked.filter(c => !savedIds.has(c.id)).map(c => c.report.info.lawson);
    setRows(prev => prev.filter(r => !savedIds.has(r.id) && (r.kind !== "self" || left.includes(r.report.info.lawson))));
    setFailed(errors);
    setDone({ visits: saved.length, compared: saved.filter(c => c.comparison).length });
    setBusy("");
  }

  function close() {
    if (busy) return;
    if (rows.length > 0 && !window.confirm("The visits still listed haven't been saved. Close anyway?")) return;
    onClose();
  }

  const kindSelect = r => (
    <select aria-label={`Type of report for ${r.report.fileName}`} value={r.kind} onChange={e => setKind(r, e.target.value)} style={field}>
      {!r.kind && <option value="">Choose one…</option>}
      <option value="visit">On-site visit</option>
      <option value="self">Location's self-audit</option>
    </select>
  );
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
              Upload OP 541 PDFs from the Location Readiness app. To compare a visit with the location's answers, add the self-audit PDF too.
            </div>
          </div>
          <button onClick={close} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", color: T.gray600, padding: 4, lineHeight: 0, alignSelf: "flex-start" }}><Icon name="x" size={18} /></button>
        </div>

        <div style={{ padding: "14px 20px", overflowY: "auto" }}
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!busy) addFiles(e.dataTransfer.files); }}>
          <button onClick={() => input.current.click()} disabled={!!busy} style={{ ...btnOutline, opacity: busy ? 0.6 : 1 }}>
            {rows.length > 0 ? "Add more PDFs" : "Choose PDFs"}
          </button>
          <input ref={input} type="file" accept=".pdf,application/pdf" multiple style={{ display: "none" }}
            onChange={e => { const files = [...e.target.files]; e.target.value = ""; if (files.length) addFiles(files); }} />

          {done && done.visits > 0 && (
            <div role="status" style={{ marginTop: 12, padding: "10px 12px", borderRadius: T.radius, background: T.successBg, color: T.success, fontSize: 13, fontWeight: 600 }}>
              {plural(done.visits, "visit")} added to Issue Trends{done.compared > 0 ? `, ${done.compared} compared with a self-audit` : ""}.
            </div>
          )}
          {failed.map(text => <Note key={text} tone="error">{text}</Note>)}

          {checked.map(c => {
            const n = countAnswers(c.report);
            const comments = c.report.sections.flatMap(s => s.items).filter(i => i.locComment).length;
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
                  <label style={small}>Report type{kindSelect(c)}</label>
                  <label style={small}>Visit date<input type="date" value={c.date} max={today} onChange={e => patch(c.id, { date: e.target.value })} style={field} /></label>
                  <label style={small}>Visited by<input value={c.specialist} list="onsite-specialists" onChange={e => patch(c.id, { specialist: e.target.value })} style={field} /></label>
                </div>
                <div style={{ ...small, marginTop: 9 }}>
                  <strong style={{ color: T.ink }}>{plural(n.N, "issue")}</strong> · {n.Y} in compliance · {n["N/A"]} N/A{n[""] > 0 && ` · ${n[""]} not answered`} · {comments > 0 ? plural(comments, "comment") : "no comments in the PDF"}
                </div>
                <div style={small}>
                  {c.comparison ? `Compared with ${c.selfRow.report.fileName}: ${c.comparison.differences.length} of ${c.comparison.compared} answers differ.`
                    : c.selfRow ? "A self-audit was added, but none of its answers could be matched to this visit."
                    : "No self-audit added, so this visit won't show in Location vs Specialist."}
                </div>
                {c.problems.map(p => <Note key={p} tone="error">{p}</Note>)}
                {c.cautions.map(p => <Note key={p}>{p}</Note>)}
                {c.report.unread.length > 0 && (
                  <details style={{ ...small, marginTop: 6 }}>
                    <summary style={{ cursor: "pointer", color: T.warning, fontWeight: 600 }}>{plural(c.report.unread.length, "item")} to check in the PDF</summary>
                    <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{c.report.unread.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  </details>
                )}
              </div>
            );
          })}

          {selfRows.length > 0 && <div style={{ fontSize: 13, fontWeight: 700, color: T.ink, marginTop: 18 }}>Self-audits to compare with</div>}
          {selfRows.map(r => (
            <div key={r.id} style={{ ...card, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: T.ink }}>{siteLabel({ lawson: r.report.info.lawson, city: r.report.info.city }, rosterByLawson)}</div>
                {fileLine(r)}
                {unusedSelf.includes(r) && <Note>There's no on-site visit here for this location, so this won't be saved.</Note>}
              </div>
              <div style={{ width: 190 }}>{kindSelect(r)}</div>
              {removeButton(r)}
            </div>
          ))}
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
