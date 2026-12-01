// Hand Hygiene PDF report: a summary cover (direction A from the mockups)
// followed by the location-level detail (direction B), in the Rotech
// Accreditation palette. When the export spans more than one region the
// cover carries the region view: compliance % per region as a bar chart.
import { importChunk } from "./chunkRecovery";
import { HH_FACTORS, summarizeHandHygiene } from "./handHygiene";

const NAVY = [22, 50, 79], TEAL = [31, 111, 139], AMBER = [224, 164, 88], AMBER_TINT = [244, 227, 200];
const CREAM = [247, 246, 242], RED = [199, 59, 82], INK2 = [60, 79, 99], LINE = [220, 227, 233];
const MIST = [234, 239, 243], GRAY = [148, 157, 162], RED_TINT = [251, 238, 240], WHITE = [255, 255, 255];

const fmtDate = iso => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return new Date(Number(y), Number(m) - 1, Number(d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
const pctText = p => (p === null || p === undefined ? "—" : `${p}%`);

async function loadLogo() {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}rotech-logo.jpg`);
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = fail; r.readAsDataURL(blob); });
    const dims = await new Promise(ok => { const i = new Image(); i.onload = () => ok({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => ok(null); i.src = dataUrl; });
    return dims ? { dataUrl, ...dims } : null;
  } catch { return null; }
}

export async function downloadHandHygienePdf({ locations, observations, scopeLabel, preparedBy }) {
  const [{ jsPDF }, { default: autoTable }] = await importChunk(() => Promise.all([import("jspdf"), import("jspdf-autotable")]));
  const S = summarizeHandHygiene(locations, observations);
  const logo = await loadLogo();
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const M = 42;
  const today = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  const text = (str, x, y, { size = 10, bold = false, color = NAVY, align = "left", maxW } = {}) => {
    doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size); doc.setTextColor(...color);
    doc.text(maxW ? doc.splitTextToSize(String(str), maxW) : String(str), x, y, { align });
  };
  const card = (x, y, w, h, fill = WHITE) => {
    doc.setFillColor(...fill); doc.setDrawColor(...LINE); doc.setLineWidth(0.75);
    doc.roundedRect(x, y, w, h, 7, 7, "FD");
  };
  const bar = (x, y, w, frac, color) => {
    doc.setFillColor(...MIST); doc.roundedRect(x, y, w, 7, 3.5, 3.5, "F");
    if (frac > 0) { doc.setFillColor(...color); doc.roundedRect(x, y, Math.max(7, w * Math.min(1, frac)), 7, 3.5, 3.5, "F"); }
  };

  // ── COVER ──────────────────────────────────────────────────────────────
  doc.setFillColor(...CREAM); doc.rect(0, 0, W, H, "F");
  doc.setFillColor(...WHITE); doc.rect(0, 0, W, 58, "F");
  doc.setDrawColor(...LINE); doc.line(0, 58, W, 58);
  if (logo) { const h = 26; doc.addImage(logo.dataUrl, "JPEG", M, 16, (logo.w / logo.h) * h, h); }
  else text("ROTECH HEALTHCARE", M, 34, { size: 12, bold: true });
  text("Accreditation · Hand Hygiene Data Collection", W - M, 26, { size: 9, color: INK2, align: "right" });
  text(`Prepared ${today}${preparedBy ? ` · ${preparedBy}` : ""}`, W - M, 39, { size: 9, color: INK2, align: "right" });

  let y = 80;
  doc.setFillColor(...AMBER); doc.rect(M, y, 70, 4.5, "F");
  y += 18; text(String(scopeLabel || "All locations").toUpperCase(), M, y, { size: 9, bold: true, color: TEAL });
  y += 24; text("Hand hygiene observations", M, y, { size: 24, bold: true });
  y += 18; text(`${S.locations} locations${S.firstDate ? ` · observed ${fmtDate(S.firstDate)} – ${fmtDate(S.lastDate)}` : ""}`, M, y, { size: 11, color: INK2 });

  // KPI cards
  y += 16;
  const kw = (W - 2 * M - 3 * 9) / 4, kh = 70;
  const kpis = [
    [pctText(S.pct), "Compliance", `${S.yes} of ${S.yes + S.no} observations`, S.pct !== null && S.pct < 90 ? RED : TEAL],
    [String(S.obs), "Observations", S.byForm.map(f => `${f.obs} ${f.label}`).join(" · ") || "None yet", NAVY],
    [`${S.withData} / ${S.locations}`, "Locations with data", `${S.locations ? Math.round((S.withData / S.locations) * 100) : 0}% of locations`, TEAL],
    [String(S.locations - S.withData), "No data yet", "Virtual visits needed", S.locations - S.withData ? RED : TEAL],
  ];
  kpis.forEach(([big, label, sub, color], i) => {
    const x = M + i * (kw + 9);
    card(x, y, kw, kh);
    text(big, x + 11, y + 27, { size: 21, bold: true, color });
    text(label, x + 11, y + 45, { size: 9.5, bold: true });
    text(sub, x + 11, y + 58, { size: 8.5, color: INK2, maxW: kw - 20 });
  });
  y += kh + 12;

  // Key finding callout
  const top = [...S.moments].sort((a, b) => b.count - a.count)[0];
  if (S.no && top?.count) {
    const msg = top.count === S.no
      ? `Every one of the ${S.no} non-compliant observations missed hand gel ${top.label.toLowerCase()}.`
      : `${top.count} of ${S.no} non-compliant observations missed hand gel ${top.label.toLowerCase()}.`;
    doc.setFillColor(...AMBER_TINT); doc.roundedRect(M, y, W - 2 * M, 34, 7, 7, "F");
    text(msg, M + 12, y + 21, { size: 10.5, bold: true, maxW: W - 2 * M - 24 });
    y += 46;
  }

  // Where missed + contributing factors
  const cw = (W - 2 * M - 9) / 2;
  const listCard = (x, title, items, total, colorFor) => {
    const ch = 26 + items.length * 24;
    card(x, y, cw, ch);
    text(title, x + 11, y + 17, { size: 8.5, bold: true, color: TEAL });
    items.forEach((it, i) => {
      const yy = y + 34 + i * 24;
      text(it.label, x + 11, yy, { size: 9, maxW: cw - 50 });
      text(String(it.count), x + cw - 11, yy, { size: 9, bold: true, align: "right" });
      bar(x + 11, yy + 5, cw - 22, total ? it.count / total : 0, colorFor(it, i));
    });
    return ch;
  };
  const factorItems = S.factors.filter(f => f.count || f.id === "none");
  const h1 = listCard(M, `WHERE IT WAS MISSED · ${S.no} NON-COMPLIANT`, S.moments, S.no, (_, i) => (i === 0 ? NAVY : TEAL));
  const h2 = listCard(M + cw + 9, "CONTRIBUTING FACTORS", factorItems, S.no, it => (it.id === "none" ? GRAY : it.id === "other" ? TEAL : NAVY));
  y += Math.max(h1, h2) + 12;

  // Region view (more than one region) or area table (one region)
  if (S.byRegion.length > 1) {
    const rows = S.byRegion;
    const ch = 40 + rows.length * 26;
    card(M, y, W - 2 * M, ch);
    text("COMPLIANCE BY REGION", M + 11, y + 17, { size: 8.5, bold: true, color: TEAL });
    text("bar = % of observations practiced per policy · coverage = locations with at least one observation", W - M - 11, y + 17, { size: 7.5, color: INK2, align: "right" });
    const labelW = 40, valW = 150, bx = M + 11 + labelW, bw = W - 2 * M - 22 - labelW - valW;
    rows.forEach((r, i) => {
      const yy = y + 38 + i * 26;
      text(r.key, M + 11, yy + 6, { size: 10, bold: true });
      doc.setFillColor(...MIST); doc.rect(bx, yy - 3, bw, 12, "F");
      if (r.pct) { doc.setFillColor(...(r.pct >= 90 ? TEAL : r.pct >= 70 ? AMBER : RED)); doc.rect(bx, yy - 3, bw * (r.pct / 100), 12, "F"); }
      text(`${pctText(r.pct)}  (${r.yes}/${r.yes + r.no})`, bx + bw + 8, yy + 6, { size: 9.5, bold: true });
      text(`coverage ${r.withData}/${r.locations}`, W - M - 11, yy + 6, { size: 8.5, color: INK2, align: "right" });
    });
    // 90% reference line
    doc.setDrawColor(...NAVY); doc.setLineDashPattern([2, 2], 0); doc.setLineWidth(0.75);
    doc.line(bx + bw * 0.9, y + 28, bx + bw * 0.9, y + ch - 10);
    doc.setLineDashPattern([], 0);
    text("90%", bx + bw * 0.9, y + 28, { size: 7, color: NAVY, align: "center" });
    y += ch + 12;
  } else {
    autoTable(doc, {
      startY: y, margin: { left: M, right: M },
      head: [["Area · Manager", "With data", "Obs.", "Compliance", "No data"]],
      body: S.byArea.map(a => [a.key.split(" · ").slice(1).join(" · "), `${a.withData} / ${a.locations}`, a.obs, pctText(a.pct), a.noData]),
      theme: "plain", styles: { font: "helvetica", fontSize: 9, textColor: NAVY, cellPadding: 3.5, lineColor: LINE, lineWidth: { bottom: 0.5 } },
      headStyles: { textColor: INK2, fontStyle: "bold", fillColor: WHITE, lineWidth: { bottom: 0.75 } },
      bodyStyles: { fillColor: WHITE },
      columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right", fontStyle: "bold" }, 4: { halign: "right" } },
      didParseCell: d => { if (d.section === "body" && ((d.column.index === 3 && String(d.cell.raw) === "0%") || (d.column.index === 4 && Number(d.cell.raw) > 0))) d.cell.styles.textColor = RED; },
    });
    y = doc.lastAutoTable.finalY + 12;
  }

  // By form
  if (S.byForm.length && y < H - 90) {
    const fw = (W - 2 * M - 9 * (S.byForm.length - 1)) / S.byForm.length;
    S.byForm.forEach((f, i) => {
      const x = M + i * (fw + 9);
      card(x, y, fw, 34);
      text(`${f.label} · ${f.yes} of ${f.obs} (${pctText(f.pct)})`, x + 10, y + 21, { size: 9.5, bold: true, maxW: fw - 20 });
    });
  }
  text(`Source: Survey Prep app · Hand Hygiene tab${S.educationRecorded < S.obs ? ` · Education recorded for ${S.educationRecorded} of ${S.obs} observations` : ""}`, M, H - 24, { size: 8, color: INK2 });

  // ── LOCATION DETAIL ────────────────────────────────────────────────────
  doc.addPage();
  text(String(scopeLabel || "All locations").toUpperCase() + " · LOCATION DETAIL", M, 46, { size: 9, bold: true, color: TEAL });
  text("Hand hygiene observations by location", M, 68, { size: 18, bold: true });
  doc.setDrawColor(...NAVY); doc.setLineWidth(1.5); doc.line(M, 78, W - M, 78);

  const factorLabel = o => (o.factors || []).map(id => (id === "gloves" ? "Gloves" : id === "other" ? (o.otherFactor ? `Other: ${o.otherFactor}` : "Other") : HH_FACTORS.find(f => f.id === id)?.label)).join(", ");
  const byLawson = new Map();
  observations.forEach(o => { const k = String(o.lawson); if (!byLawson.has(k)) byLawson.set(k, []); byLawson.get(k).push(o); });
  const area = l => `${l.region || "—"} · ${l.areaCode || "—"} · ${l.areaManager || "Unassigned"}`;
  const sorted = [...locations].sort((a, b) => (area(a) + a.state + a.city).localeCompare(area(b) + b.state + b.city));
  const body = [];
  const areaStats = new Map(S.byArea.map(a => [a.key, a]));
  let lastArea = null;
  sorted.forEach(l => {
    const ak = area(l);
    if (ak !== lastArea) {
      lastArea = ak;
      const a = areaStats.get(ak);
      body.push([{ content: `${ak}   —   ${a.withData} of ${a.locations} with data · ${a.obs} obs · ${pctText(a.pct)} compliant`, colSpan: 9, styles: { fillColor: MIST, fontStyle: "bold", textColor: NAVY, fontSize: 9 } }]);
    }
    const loc = `${l.city}, ${l.state}`;
    const obs = (byLawson.get(String(l.lawson)) || []).sort((a, b) => String(a.isoDate).localeCompare(String(b.isoDate)));
    if (!obs.length) {
      body.push([{ content: loc, styles: { fontStyle: "bold", fillColor: RED_TINT } }, { content: "NO DATA · virtual visit needed", colSpan: 8, styles: { textColor: RED, fontStyle: "bold", fillColor: RED_TINT } }]);
      return;
    }
    obs.forEach(o => body.push([
      { content: loc, styles: { fontStyle: "bold" } },
      o.isoDate ? o.isoDate.slice(5).split("-").map(Number).join("/") : (o.date || ""),
      o.form || "", o.jobTitle || "?", o.clinician || "?", o.patientContact || "",
      { content: o.hh || "?", styles: { fontStyle: "bold", textColor: o.hh === "Y" ? TEAL : RED } },
      factorLabel(o) || (o.hh === "N" ? "—" : ""),
      o.education || "—",
    ]));
  });
  autoTable(doc, {
    startY: 88, margin: { left: M, right: M, top: 50, bottom: 40 },
    head: [["Location", "Date", "Form", "Job", "Clin.", "Pt", "HH", "Contributing factor", "Ed."]],
    body,
    theme: "plain",
    styles: { font: "helvetica", fontSize: 8.5, textColor: NAVY, cellPadding: { top: 3, bottom: 3, left: 4, right: 4 }, lineColor: MIST, lineWidth: { bottom: 0.5 } },
    headStyles: { textColor: INK2, fontStyle: "bold", lineColor: LINE, lineWidth: { bottom: 0.75 } },
    columnStyles: { 0: { cellWidth: 118 }, 1: { cellWidth: 34 }, 2: { cellWidth: 78 }, 3: { cellWidth: 34 }, 4: { cellWidth: 30 }, 5: { cellWidth: 22 }, 6: { cellWidth: 24 }, 8: { cellWidth: 26 } },
  });
  const tail = doc.lastAutoTable.finalY + 14;
  if (tail < H - 60) {
    doc.setFillColor(...AMBER_TINT); doc.roundedRect(M, tail, W - 2 * M, 24, 6, 6, "F");
    text(`Totals · ${S.locations} locations · ${S.withData} with data · ${S.locations - S.withData} NO DATA · ${S.obs} observations · ${S.yes} Y / ${S.no} N · ${pctText(S.pct)} compliance`, M + 10, tail + 15.5, { size: 9, bold: true });
  }

  // Page footers
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    text(`Hand Hygiene Report · ${p} of ${pages}`, W - M, H - 24, { size: 8, color: INK2, align: "right" });
  }
  const safe = String(scopeLabel || "All").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  doc.save(`Hand_Hygiene_Report_${safe}_${new Date().toISOString().slice(0, 10)}.pdf`);
}
