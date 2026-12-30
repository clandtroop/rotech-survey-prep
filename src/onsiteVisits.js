// Turns the Excel file the Location Readiness app exports into an Issue Trends
// visit, for on-site visits recorded there instead of in this app. One file is
// one visit, with the location's answers and the on-site ones side by side.
// Saved in the same shape "Finalize Visit" writes, so every view counts it.
import * as XLSX from "xlsx";
import { summarizeSelfAudit } from "./selfAudit";
import { toIsoDate } from "./trendData";
import { FACILITY_REVIEW_SECTIONS, WAREHOUSE_REVIEW_SECTIONS, VEHICLE_SECTIONS } from "./readinessForms";

/** Thrown with a message meant for the person uploading. */
export class OnsiteFileError extends Error {}

const squash = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const clean = s => String(s ?? "").replace(/\s+/g, " ").trim();

// "yes" | "no" | "na" | "" (blank) | null (something else)
function answerOf(value) {
  const v = clean(value).toUpperCase();
  if (!v) return "";
  if (v === "Y" || v === "YES") return "yes";
  if (v === "N" || v === "NO") return "no";
  return v === "N/A" || v === "NA" ? "na" : null;
}

const COLUMNS = {
  policy: /^policy/, text: /^(question|item$)/, location: /^location( answer)?$/,
  onsite: /^on-?\s?site( visit| answer)?$/, comment: /^(on-?\s?site )?comments?$/, key: /^item key$/,
};
const HEADER = {
  lawson: /^lawson( #| number)?$/, location: /^location name$/, date: /^visit date$/, period: /^reporting period$/,
  specialist: /^(visited by|specialist|on-?\s?site specialist|accreditation specialist)$/, unit: /^unit( #| number)?$/,
};

function findColumns(row) {
  const names = row.map(c => clean(c).toLowerCase());
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, re]) => [k, names.findIndex(n => re.test(n))]));
  return at.text >= 0 && at.location >= 0 && at.onsite >= 0 ? at : null;
}

function knownItems(sheetName) {
  const sections = /warehouse/i.test(sheetName) ? WAREHOUSE_REVIEW_SECTIONS
    : /^facility/i.test(sheetName) ? FACILITY_REVIEW_SECTIONS : VEHICLE_SECTIONS;
  return new Map(Object.values(sections).flatMap(sec => sec.items.map(item => [squash(item.label), sec.title.toUpperCase()])));
}

/** data: the file's bytes. Returns { info, sections, otherForms, unread }. */
export function parseOnsiteFile(data) {
  let wb;
  try { wb = XLSX.read(data, { type: "array" }); } catch { throw new OnsiteFileError("This file couldn't be opened as an Excel file."); }
  const info = { lawson: "", location: "", date: "", period: "", specialist: "" };
  const sections = [], unread = [], usedKeys = new Set();
  let found = false, otherForms = 0;

  wb.SheetNames.forEach(name => {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "", raw: false, dateNF: "yyyy-mm-dd" });
    const top = rows.findIndex(findColumns);
    if (top < 0) return;
    found = true;
    const col = findColumns(rows[top]);

    let unit = "";
    rows.slice(0, top).forEach(row => row.forEach((cell, i) => {
      const label = clean(cell).toLowerCase().replace(/:$/, "");
      const field = Object.keys(HEADER).find(k => HEADER[k].test(label));
      if (!field) return;
      const value = clean(row.slice(i + 1).find(c => clean(c)));
      if (field === "unit") unit = value;
      else if (!value || info[field]) return;
      else info[field] = field === "lawson" ? value.replace(/\D/g, "") : value;
    }));

    const known = knownItems(name);
    const sheetLabel = /^facility/i.test(name) ? "Facility Review" : unit ? `Unit # ${unit}` : name;
    let heading = "";
    rows.slice(top + 1).forEach((row, i) => {
      const text = clean(row[col.text]);
      if (!text) return;
      const key = col.key >= 0 ? clean(row[col.key]) : "";
      const location = answerOf(row[col.location]), onsite = answerOf(row[col.onsite]);
      const home = known.get(squash(text));
      if (!key && !home && !location && !onsite) { heading = text; return; }
      // The export can list other forms' questions in between, so the item key
      // decides what is OP 541. Headings can't be trusted for the same reason:
      // a question this app knows goes in its own section whatever is above it.
      if (key ? !/^op\s?541\|/i.test(key) : !home) { otherForms += 1; return; }
      if (location === null || onsite === null) unread.push(`${sheetLabel}: ${text}`);
      const label = home || heading.toUpperCase();
      let section = sections.find(s => s.sheet === name && s.label === label);
      if (!section) sections.push(section = { sheet: name, sheetLabel, label, items: [] });
      let id = `${name}|${key || squash(text)}`;
      if (usedKeys.has(id)) id += `|${i}`;
      usedKeys.add(id);
      section.items.push({
        key: id, policy: clean(row[col.policy]), text,
        locAns: { yes: "Y", no: "N", na: "N/A" }[location] || "", onsite: onsite || "", comment: clean(row[col.comment]),
      });
    });
  });

  if (!found) throw new OnsiteFileError("This isn't the Location Readiness export. It needs a sheet with Question, Location and On-Site Visit columns.");
  const items = sections.flatMap(s => s.items);
  if (items.length === 0) throw new OnsiteFileError("No OP 541 questions were found in this file.");
  if (!items.some(i => i.onsite)) throw new OnsiteFileError("The On-Site Visit column is empty, so there's no visit to add.");
  return { info, sections, otherForms, unread };
}

export function countOnsite(report) {
  const out = { yes: 0, no: 0, na: 0, "": 0 };
  report.sections.forEach(sec => sec.items.forEach(item => { out[item.onsite] += 1; }));
  return out;
}

export function compareOnsite(report) {
  const items = report.sections.flatMap(sec => sec.items);
  return summarizeSelfAudit("OP 541", report.fileName, report.sections,
    Object.fromEntries(items.map(i => [i.key, i.onsite])), Object.fromEntries(items.map(i => [i.key, i.comment])));
}

// One per location and visit date, so uploading a corrected file replaces the
// first one instead of adding a second visit.
export function onsiteVisitId(report, date) {
  return `onsite_${report.info.lawson}_${toIsoDate(date)}`;
}

export function buildOnsiteVisit({ report, date, specialist, known }) {
  const [y, m, d] = toIsoDate(date).split("-").map(Number);
  const base = {
    visitId: onsiteVisitId(report, date),
    lawson: report.info.lawson,
    location: known?.name || report.info.location || "Unknown",
    city: known ? [known.city, known.state].filter(Boolean).join(", ") : "",
    date: `${m}/${d}/${y}`, // how the visit form stores it
    specialist: specialist.trim(),
    region: known?.region || "",
    areaCode: known?.areaCode || "",
    areaManager: known?.areaManager || "Unassigned",
  };
  const records = report.sections.flatMap(sec => sec.items.filter(item => item.onsite === "no").map(item => ({
    ...base, section: `OP 541 — ${sec.sheetLabel}`, formRef: "OP 541",
    itemText: item.text, comment: item.comment, visitType: "op541",
  })));
  if (records.length === 0) {
    records.push({ ...base, section: "_summary", formRef: "", itemText: "_clean", comment: "", visitType: "summary" });
  }
  return {
    visitId: base.visitId,
    finalizedAt: new Date().toISOString(),
    source: "location-readiness-export",
    fileName: report.fileName,
    records,
    selfAudit: { ...base, forms: [compareOnsite(report)].filter(Boolean) },
  };
}
