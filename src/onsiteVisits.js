// Turns OP 541 PDFs from the Location Readiness app into Issue Trends visits,
// for on-site visits recorded there instead of in this app. Saved in the same
// shape "Finalize Visit" writes, so every Issue Trends view counts them alike.
import { summarizeSelfAudit } from "./selfAudit";
import { toIsoDate } from "./trendData";

const STATES = { Y: "yes", N: "no", "N/A": "na" };
const ONSITE = /on[-\s]?site|visit|specialist/i;
export const saysOnsite = report => ONSITE.test(report.info.period);
const slug = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Both kinds of report look the same. The reporting period is what tells them
// apart. Two reports for one location with neither marked as the visit are
// left "" for the person uploading to sort out, since a self-audit saved as a
// visit would put the location's own answers in the trend data.
export function guessKinds(reports) {
  return reports.map(r => {
    if (saysOnsite(r)) return "visit";
    const others = reports.filter(o => o !== r && o.info.lawson === r.info.lawson);
    if (others.length === 0) return "visit";
    return others.some(saysOnsite) ? "self" : "";
  });
}

export function countAnswers(report) {
  const out = { Y: 0, N: 0, "N/A": 0, "": 0 };
  report.sections.forEach(sec => sec.items.forEach(item => { out[item.locAns] += 1; }));
  return out;
}

// One visit per location and reporting period, which is what the Location
// Readiness app keeps, so uploading a corrected report replaces the first one.
export function onsiteVisitId(report, date) {
  return `onsite_${report.info.lawson}_${slug(report.info.period) || toIsoDate(date)}`;
}

// The location's answers against the visit's, or null with nothing to compare.
// Questions are matched by unit and wording, not by position.
export function compareReports(selfReport, visit) {
  if (!selfReport) return null;
  const states = {}, notes = {};
  visit.sections.forEach(sec => sec.items.forEach(item => {
    states[item.key] = STATES[item.locAns] || null;
    notes[item.key] = item.locComment || "";
  }));
  return summarizeSelfAudit("OP 541", selfReport.fileName, selfReport.sections, states, notes);
}

export function buildOnsiteVisit({ report, selfReport, date, specialist, known }) {
  const [y, m, d] = toIsoDate(date).split("-").map(Number);
  const visitId = onsiteVisitId(report, date);
  const base = {
    visitId,
    lawson: report.info.lawson,
    location: known?.name || report.info.location || "Unknown",
    city: (known && [known.city, known.state].filter(Boolean).join(", ")) || report.info.city || "",
    date: `${m}/${d}/${y}`, // how the visit form stores it
    specialist: specialist.trim(),
    region: known?.region || "",
    areaCode: known?.areaCode || "",
    areaManager: known?.areaManager || "Unassigned",
  };
  const records = report.sections.flatMap(sec => sec.items.filter(item => item.locAns === "N").map(item => ({
    ...base, section: `OP 541 — ${sec.sheetLabel}`, formRef: "OP 541",
    itemText: item.text, comment: item.locComment || "", visitType: "op541",
  })));
  if (records.length === 0) {
    records.push({ ...base, section: "_summary", formRef: "", itemText: "_clean", comment: "", visitType: "summary" });
  }
  return {
    visitId,
    finalizedAt: new Date().toISOString(),
    source: "location-readiness-pdf",
    fileName: report.fileName,
    records,
    selfAudit: { ...base, forms: [compareReports(selfReport, report)].filter(Boolean) },
  };
}
