// Hand Hygiene data collection.
//
// Corporate asks every survey group for one row of hand hygiene data per home
// visit observed (PST, PAP and Ventilator visits, in person or virtual), per
// location. The patient visit tabs already score every "hand gel" checklist
// item, so the yes/no for "hand hygiene practiced per policy" falls out of
// answers the specialist has already given; the card on each tab (see
// HandHygiene.jsx) adds the handful of fields corporate's sheet asks for that
// the checklists don't: who was observed, whether they're a clinician,
// patient contact, contributing factors and education.
//
// Observations are written to their own company-wide collection (one doc per
// visit) rather than read out of inProgressVisits, because firestore.rules
// keeps each specialist's visits private to them — the tracker has to see
// everyone's data for every location.
import { showsSection } from "./transfill";
import * as XLSX from "xlsx";
import { db, auth } from "./firebase";
import { doc, setDoc, deleteDoc, getDocs, collection } from "firebase/firestore";
import { toIsoDate } from "./trendData";

export const HAND_HYGIENE_COLLECTION = "handHygiene";

// The four patient visit tabs, by SECTIONS id.
export const HH_FORMS = {
  pstSetup:       { label: "PST Visit — Setup",       short: "PST Setup",       defaultJob: "PST" },
  pstMaintenance: { label: "PST Visit — Maintenance", short: "PST Maintenance", defaultJob: "PST" },
  clinician:      { label: "PAP Setup",               short: "PAP Setup",       defaultJob: "" },
  vent:           { label: "Ventilator Home Visit",   short: "Ventilator",      defaultJob: "RT" },
};
export const HH_FORM_IDS = Object.keys(HH_FORMS);

// Corporate's seven contributing-factor columns, in sheet order.
export const HH_FACTORS = [
  { id: "noGel",      label: "No hand gel present" },
  { id: "empty",      label: "Hand gel container empty" },
  { id: "gloves",     label: "Improper use of gloves" },
  { id: "forgot",     label: "Distracted or forgot" },
  { id: "notNeeded",  label: "Perception that hand gel was not needed" },
  { id: "trips",      label: "Frequent trips between home/vehicle" },
  { id: "other",      label: "Other contributing factor(s)" },
];

export const HH_JOB_TITLES = ["PST", "CST", "RT", "LPN/RN", "LCM", "Other"];
const CLINICIAN_TITLES = new Set(["RT", "LPN/RN"]);

// What was observed. Corporate accepts virtual visits and office stand-ins
// (equipment setup in the office, a tank exchange, a mock setup with an
// employee) when no home visit was possible.
export const HH_VISIT_TYPES = [
  { id: "home",     label: "In-home visit",               patientContact: "Y" },
  { id: "office",   label: "Equipment setup in office",   patientContact: "Y" },
  { id: "tank",     label: "Tank exchange",               patientContact: "Y" },
  { id: "mock",     label: "Mock setup with employee",    patientContact: "N" },
  { id: "virtual",  label: "Virtual (video) visit",       patientContact: "Y" },
];
export const HH_EQUIPMENT = ["Oxygen", "PAP", "Nebulizer", "Ventilator", "Wheelchair", "Walker", "Other"];

export function emptyHandHygiene() {
  const o = {};
  HH_FORM_IDS.forEach(id => { o[id] = {}; });
  return o;
}

// The checklist items that ARE hand hygiene, found by wording so a form
// revision that inserts or reorders items can't silently point this at the
// wrong question. "…hand gel… on the vehicle" is a supplies check, not a hand
// hygiene act, so it's kept apart: a No there suggests "No hand gel present".
const isHandGelItem   = text => /hand gel/i.test(text) && !/on the vehicle/i.test(text);
const isVehicleSupply = text => /hand gel/i.test(text) &&  /on the vehicle/i.test(text);

// Which hand hygiene moment a hand gel item is, by its wording — so a
// non-compliant observation records WHERE it was missed.
export const HH_MOMENTS = [
  { id: "start",   label: "Before entering the home / start of visit", re: /prior to entering|start of/i },
  { id: "between", label: "Between clean and dirty / after handling the mask", re: /between|after handling/i },
  { id: "end",     label: "End of visit", re: /completion|end of visit/i },
];
export function momentOf(text) {
  return HH_MOMENTS.find(m => m.re.test(text || ""))?.id || "other";
}

export function hhItemKeys(sections, formId) {
  const si = sections.findIndex(s => s.id === formId);
  if (si < 0) return { si, gel: [], vehicle: [], credentials: null };
  const items = sections[si].items;
  const keyOf = ii => `${si}-${ii}`;
  return {
    si,
    gel: items.map((it, ii) => isHandGelItem(it.text) ? keyOf(ii) : null).filter(Boolean),
    vehicle: items.map((it, ii) => isVehicleSupply(it.text) ? keyOf(ii) : null).filter(Boolean),
    credentials: (() => { const ii = items.findIndex(it => /credentials used/i.test(it.text)); return ii < 0 ? null : keyOf(ii); })(),
  };
}

// Was anything on this tab actually observed? A tab answered entirely "No"
// with an "unable to complete" note (e.g. "No PST to observe at the location")
// is not an observation; any "yes" — or a filled-in hand hygiene card — is.
export function tabObserved(sections, formId, states, card) {
  const si = sections.findIndex(s => s.id === formId);
  if (si < 0) return false;
  const anyYes = sections[si].items.some((_, ii) => states?.[`${si}-${ii}`] === "yes");
  return anyYes || Boolean(card?.jobTitle || card?.employeeName || card?.hhOverride);
}

// "Y" when every hand gel item answered is Yes (N/A ignored), "N" when any is
// No, "" while they're still unanswered.
export function deriveHH(sections, formId, states) {
  const { gel } = hhItemKeys(sections, formId);
  const answers = gel.map(k => states?.[k]).filter(v => v === "yes" || v === "no");
  if (answers.includes("no")) return "N";
  const unanswered = gel.some(k => !states?.[k]);
  if (!answers.length || unanswered) return "";
  return "Y";
}

// Contributing factors the specialist's own comments point at. Only ever a
// suggestion — the card shows them for one-tap confirmation.
const FACTOR_PATTERNS = [
  ["gloves",    /\bglove/i],
  ["empty",     /\bempty\b/i],
  ["noGel",     /\b(no|without|out of|did not have|didn'?t have)\b[^.]{0,20}hand gel\b(?![^.]{0,15}\b(used|applied|use)\b)|\bno gel\b/i],
  ["forgot",    /\bforg[eo]t|distract/i],
  ["notNeeded", /not (needed|necessary|required)|didn'?t think/i],
  ["trips",     /\btrips?\b|back and forth|in and out/i],
  ["other",     /\bexpired?\b/i],
];
export function suggestFactors(sections, formId, states, comments) {
  const { gel, vehicle } = hhItemKeys(sections, formId);
  const text = [...gel, ...vehicle].map(k => comments?.[k] || "").join(" \n ");
  const out = new Set();
  FACTOR_PATTERNS.forEach(([id, re]) => { if (re.test(text)) out.add(id); });
  if (vehicle.some(k => states?.[k] === "no") && /gel/i.test(vehicle.map(k => comments?.[k] || "").join(" "))) out.add("noGel");
  return [...out];
}
export function suggestOtherText(sections, formId, comments) {
  const { gel, vehicle } = hhItemKeys(sections, formId);
  return [...gel, ...vehicle].some(k => /\bexpired?\b/i.test(comments?.[k] || "")) ? "Expired hand gel" : "";
}

export function clinicianFor(jobTitle, sections, formId, states) {
  if (jobTitle) return CLINICIAN_TITLES.has(jobTitle) ? "Y" : "N";
  if (formId === "vent") return "Y";
  if (formId === "pstSetup" || formId === "pstMaintenance") return "N";
  const { credentials } = hhItemKeys(sections, formId);
  const c = credentials ? states?.[credentials] : null;
  return c === "yes" ? "Y" : c === "na" ? "N" : "";
}

// One record per observed tab — the row corporate's sheet wants.
export function observationsFromVisit(visit, sections, rosterByLawson) {
  const states = visit.states || {}, comments = visit.comments || {};
  const cards = visit.handHygiene || {};
  const lawson = String(visit.meta?.lawson || "").trim();
  const loc = rosterByLawson?.get(lawson);
  const out = [];
  HH_FORM_IDS.forEach(formId => {
    const card = cards[formId] || {};
    // A transfill visit hides the patient forms, so leftover answers don't count.
    if (!showsSection(sections.find(s => s.id === formId), visit.meta)) return;
    if (!tabObserved(sections, formId, states, card)) return;
    const derived = deriveHH(sections, formId, states);
    const hh = card.hhOverride || derived;
    const { gel } = hhItemKeys(sections, formId);
    const si = sections.findIndex(s => s.id === formId);
    const missed = [...new Set(gel.filter(k => states[k] === "no")
      .map(k => momentOf(sections[si].items[Number(k.split("-")[1])]?.text)))];
    // An unset job title falls back to what the form implies: PST forms are a
    // PST, the Vent form an RT, and a PAP Setup signed with credentials an RT.
    const clinician = clinicianFor(card.jobTitle, sections, formId, states);
    const jobTitle = card.jobTitle || HH_FORMS[formId].defaultJob || (clinician === "Y" ? "RT" : "");
    const visitType = HH_VISIT_TYPES.find(v => v.id === card.visitType) || HH_VISIT_TYPES[0];
    out.push({
      formId,
      form: HH_FORMS[formId].short,
      employeeName: card.employeeName || "",
      jobTitle,
      clinician,
      patientContact: card.patientContact || visitType.patientContact,
      visitType: visitType.id,
      equipment: card.equipment || "",
      hh,
      hhSource: card.hhOverride ? "override" : "checklist",
      missed,
      factors: hh === "N" ? (Array.isArray(card.factors) ? card.factors : []) : [],
      otherFactor: hh === "N" ? (card.otherFactor || "") : "",
      education: card.education || "",
      educationNote: card.educationNote || "",
      notes: gel.map(k => comments[k]).filter(Boolean).join(" | "),
      lawson,
      city: loc?.city || visit.meta?.city || "",
      state: loc?.state || "",
      region: loc?.region || "",
    });
  });
  return out;
}

export function isObservationComplete(o) {
  if (!o.jobTitle || !o.clinician || !o.patientContact || !o.hh || !o.education) return false;
  if (o.hh === "N" && !(o.factors || []).length) return false;
  return true;
}

// Company-wide write: one doc per visit, replaced whole on each save so a
// tab un-observed on a later save drops out. A visit with nothing observed
// still writes (empty list) so stale rows from an earlier save are cleared.
export async function writeHandHygiene(visit, sections, rosterByLawson) {
  if (!visit?.id || !auth.currentUser) return;
  const observations = observationsFromVisit(visit, sections, rosterByLawson);
  await setDoc(doc(db, HAND_HYGIENE_COLLECTION, visit.id), {
    visitId: visit.id,
    ownerUid: auth.currentUser.uid,
    specialist: visit.meta?.specialist || auth.currentUser.displayName || "",
    lawson: String(visit.meta?.lawson || "").trim(),
    date: visit.meta?.date || "",
    isoDate: toIsoDate(visit.meta?.date),
    updatedAt: new Date().toISOString(),
    observations,
  });
}
export async function deleteHandHygiene(visitId) {
  await deleteDoc(doc(db, HAND_HYGIENE_COLLECTION, visitId));
}
export async function fetchHandHygiene() {
  const snap = await getDocs(collection(db, HAND_HYGIENE_COLLECTION));
  return snap.docs.map(d => d.data());
}

// Flatten visit docs into rows, newest first, each carrying its visit's date
// and specialist.
export function flattenObservations(docs) {
  return docs
    .flatMap(d => (d.observations || []).map(o => ({ ...o, visitId: d.visitId, date: d.date, isoDate: d.isoDate, specialist: d.specialist, lawson: o.lawson || d.lawson })))
    .sort((a, b) => String(b.isoDate).localeCompare(String(a.isoDate)));
}

// ─── EXPORT ─────────────────────────────────────────────────────────────────
// Rebuilds corporate's HAND HYGIENE DATA COLLECTION layout: HCO, City ST,
// then the 13 question columns, one row per observation under its location
// (extra visits get extra rows, as the request asks), NO DATA rows for
// locations with nothing yet, and a live compliance % at the top.
export function exportHandHygieneXlsx({ locations, observations, title, includeReference = true }) {
  const byLawson = new Map();
  observations.forEach(o => {
    if (!byLawson.has(o.lawson)) byLawson.set(o.lawson, []);
    byLawson.get(o.lawson).push(o);
  });
  const sortedLocs = [...locations].sort((a, b) =>
    String(a.hco || "").localeCompare(String(b.hco || "")) ||
    String(a.state || "").localeCompare(String(b.state || "")) ||
    String(a.city || "").localeCompare(String(b.city || "")));

  const head = ["HCO", "City, ST", "Job title of employee observed", "Was employee observed a clinician?",
    "Patient contact during observation?", "Hand hygiene practiced per policy?",
    ...HH_FACTORS.map(f => f.label), "Employee education provided?"];
  const ref = includeReference ? ["Visit date", "Visit type", "Form", "Employee", "Specialist", "Notes"] : [];

  const aoa = [];
  aoa.push(["HAND HYGIENE DATA COLLECTION" + (title ? ` — ${title}` : "")]);
  aoa.push(["Compliance", null, "Observations"]);
  aoa.push([null, null, null]);
  aoa.push([...head, ...ref]);
  const firstData = aoa.length + 1; // 1-based Excel row
  let noData = 0;
  sortedLocs.forEach(loc => {
    const cityST = `${String(loc.city || "").toUpperCase()} ${loc.state || ""}`.trim();
    const rows = (byLawson.get(String(loc.lawson)) || []).sort((a, b) => String(a.isoDate).localeCompare(String(b.isoDate)));
    if (!rows.length) {
      noData++;
      aoa.push([loc.hco || "", cityST, "NO DATA", ...Array(head.length - 3).fill(""), ...(includeReference ? ["", "", "", "", "", `Lawson ${loc.lawson} — no hand hygiene observation recorded`] : [])]);
      return;
    }
    rows.forEach(o => {
      const factors = new Set(o.factors || []);
      aoa.push([
        loc.hco || "", cityST, o.jobTitle || "", o.clinician || "", o.patientContact || "", o.hh || "",
        ...HH_FACTORS.map(f => factors.has(f.id) ? "X" : ""),
        o.education || "",
        ...(includeReference ? [
          o.date || "",
          (HH_VISIT_TYPES.find(v => v.id === o.visitType)?.label || "") + (o.equipment ? ` (${o.equipment})` : ""),
          o.form || "", o.employeeName || "", o.specialist || "",
          [o.otherFactor && `Other: ${o.otherFactor}`, o.educationNote && `Education: ${o.educationNote}`, o.notes].filter(Boolean).join(" | "),
        ] : []),
      ]);
    });
  });
  const lastData = aoa.length;
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const hhCol = "F";
  const range = `${hhCol}${firstData}:${hhCol}${lastData}`;
  ws["A3"] = { t: "n", f: `IFERROR(COUNTIF(${range},"Y")/(COUNTIF(${range},"Y")+COUNTIF(${range},"N")),0)`, z: "0.0%" };
  ws["D2"] = { t: "n", f: `COUNTIF(${range},"Y")+COUNTIF(${range},"N")` };
  ws["E2"] = { t: "s", v: `${noData} location${noData === 1 ? "" : "s"} with NO DATA` };
  ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: head.length - 1 } }];
  ws["!cols"] = [{ wch: 10 }, { wch: 24 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 10 },
    ...HH_FACTORS.map(() => ({ wch: 9 })), { wch: 10 },
    ...(includeReference ? [{ wch: 11 }, { wch: 24 }, { wch: 16 }, { wch: 18 }, { wch: 18 }, { wch: 70 }] : [])];
  ws["!rows"] = [undefined, undefined, undefined, { hpt: 90 }];
  ws["!freeze"] = { xSplit: 2, ySplit: 4 };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Hand Hygiene Data");
  const stamp = new Date().toISOString().slice(0, 10);
  const safe = String(title || "All").replace(/[^A-Za-z0-9]+/g, "_");
  XLSX.writeFile(wb, `Hand_Hygiene_Data_${safe}_${stamp}.xlsx`);
}

// ─── SUMMARY ────────────────────────────────────────────────────────────────
// One set of numbers for the tracker, the region view and the PDF, so they
// can never disagree.
const pctOf = (y, n) => (y + n ? Math.round((y / (y + n)) * 1000) / 10 : null);
export function summarizeHandHygiene(locations, observations) {
  const byLawson = new Map();
  observations.forEach(o => { const k = String(o.lawson); if (!byLawson.has(k)) byLawson.set(k, []); byLawson.get(k).push(o); });
  const inScope = observations.filter(o => locations.some(l => String(l.lawson) === String(o.lawson)));
  const yes = inScope.filter(o => o.hh === "Y").length;
  const no = inScope.filter(o => o.hh === "N").length;
  const nonCompliant = inScope.filter(o => o.hh === "N");
  const group = keyOf => {
    const m = new Map();
    locations.forEach(l => {
      const k = keyOf(l);
      if (!m.has(k)) m.set(k, { key: k, locations: 0, withData: 0, yes: 0, no: 0, obs: 0 });
      const g = m.get(k), obs = byLawson.get(String(l.lawson)) || [];
      g.locations++; if (obs.length) g.withData++;
      g.obs += obs.length; g.yes += obs.filter(o => o.hh === "Y").length; g.no += obs.filter(o => o.hh === "N").length;
    });
    return [...m.values()].map(g => ({ ...g, noData: g.locations - g.withData, pct: pctOf(g.yes, g.no), coverage: g.locations ? Math.round((g.withData / g.locations) * 100) : 0 }))
      .sort((a, b) => String(a.key).localeCompare(String(b.key)));
  };
  const dates = inScope.map(o => o.isoDate).filter(Boolean).sort();
  return {
    locations: locations.length,
    withData: locations.filter(l => (byLawson.get(String(l.lawson)) || []).length).length,
    obs: inScope.length, yes, no, pct: pctOf(yes, no),
    firstDate: dates[0] || "", lastDate: dates[dates.length - 1] || "",
    moments: HH_MOMENTS.map(m => ({ ...m, count: nonCompliant.filter(o => (o.missed || []).includes(m.id)).length })),
    factors: [...HH_FACTORS.map(f => ({ ...f, count: nonCompliant.filter(o => (o.factors || []).includes(f.id)).length })),
      { id: "none", label: "Not recorded yet", count: nonCompliant.filter(o => !(o.factors || []).length).length }],
    byForm: Object.entries(HH_FORMS).map(([id, f]) => {
      const os = inScope.filter(o => o.formId === id);
      const y = os.filter(o => o.hh === "Y").length, n = os.filter(o => o.hh === "N").length;
      return { id, label: f.short, obs: os.length, yes: y, no: n, pct: pctOf(y, n) };
    }).filter(f => f.obs),
    byRegion: group(l => l.region || "—"),
    byArea: group(l => `${l.region || "—"} · ${l.areaCode || "—"} · ${l.areaManager || "Unassigned"}`),
    educationRecorded: inScope.filter(o => o.education).length,
  };
}
