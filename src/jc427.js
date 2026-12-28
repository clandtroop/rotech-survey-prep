// ─── JC 427 rules shared by the tab, the Excel export and the visual report ──
// Everything here is plain data in, plain data out (no React, no DOM), so the
// JC 427 tab in App.jsx, the write-back export and JC427Report.jsx all judge
// a date or read a comment exactly the same way.

export const JC427_CATEGORY_ORDER = [
  "Onboarding Documents", "Training", "Performance Review", "Medical Record",
  "Non-Clinical Competency Assessments", "Clinical Competency Assessments",
  // The transfill version of the form (see ./transfillPersonnel.js). No
  // category is shared, so one list orders both.
  "Personnel File", "Medical File", "FDA File",
];

// ── Date rules ──────────────────────────────────────────────────────────────
// These match the conditional formatting in the bundled JC 427 spreadsheet
// (public/JC427_Template.xlsx), which is built from the official Rotech form,
// so the app, the report and the exported file always agree on a color:
//
//   FDA 019 + every competency row   red    if older than TODAY()-1095
//                                    yellow if between TODAY()-1095 and TODAY()-730
//                                    green  if newer than TODAY()-730
//   Annual N95 Mask Fit Testing      red    if older than TODAY()-365
//                                    green  otherwise (the sheet has no yellow band)
//   N95 exemption (HR approval)      never expires; see the N95 section below
//
// Day counts, not calendar years, because that is what the sheet's formulas
// compare against. The app used to apply a 3-year / 6-month rule to every
// date, N95 included, so a two-year-old fit test showed green in the app and
// red in the spreadsheet.
//
// Two places where the bundled template deliberately differs from the
// corporate 2026.08.25 form it was built from, both at Rotech's direction:
//   • The corporate form lost the yellow band on the competency rows (only
//     FDA 019 kept it). The expiring-soon flag is kept here, and restored in
//     the template.
//   • The corporate form colors the exemption date red after a year (it
//     shares the fit-test row's rule). Exemptions don't expire, so the
//     template's exemption row follows the N95 rules below instead.
const TRANSFILL_ANNUAL = { validDays: 365, warnDays: 0, summary: "annual; flagged once more than a year old" };
export const JC427_DATE_RULES = {
  default:       { validDays: 1095, warnDays: 365, summary: "valid 3 years; flagged in the final 12 months" },
  n95_fit_test:  { validDays: 365,  warnDays: 0,   summary: "annual; flagged once more than a year old" },
  n95_exemption: { validDays: null, warnDays: 0,   summary: "does not expire; replaced by a later N95 fit test" },
  // Transfill form: these four FDA competencies are colored on a one-year rule
  // with no yellow band; its other dated records use the default.
  tf_fda002: TRANSFILL_ANNUAL, tf_fda004: TRANSFILL_ANNUAL, tf_fda022: TRANSFILL_ANNUAL, tf_fda024: TRANSFILL_ANNUAL,
};
export function jc427DateRule(itemId) {
  return JC427_DATE_RULES[itemId] || JC427_DATE_RULES.default;
}

const DAY_MS = 86400000;
// Whole-day number (days since the Unix epoch) for a calendar date. Built from
// UTC so a daylight-saving change can never make two dates 23 or 25 hours apart.
const dayNumber = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
const todayNumber = (today = new Date()) => dayNumber(today.getFullYear(), today.getMonth() + 1, today.getDate());

// "MM/DD/YYYY" (how every date in this app is stored) -> { y, m, d } or null.
export function parseUsDate(us) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(us || "").trim());
  if (!m) return null;
  const mo = +m[1], d = +m[2], y = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

function usDateFromDayNumber(n) {
  const dt = new Date(n * DAY_MS);
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${mm}/${dd}/${dt.getUTCFullYear()}`;
}

// Excel stores a date as a serial day count from 1899-12-30. Writing that
// number (rather than the text "03/14/2023") is what lets the template's own
// date comparisons, and therefore its colors, actually work.
const EXCEL_EPOCH_OFFSET = 25569; // serial number of 1970-01-01
export function excelSerialFromUsDate(us) {
  const p = parseUsDate(us);
  return p ? dayNumber(p.y, p.m, p.d) + EXCEL_EPOCH_OFFSET : null;
}

// Full picture for one dated answer, on its own: null when there's no usable
// date, otherwise { status: "red"|"yellow"|"green", expires: "MM/DD/YYYY",
// daysLeft } where daysLeft is negative once it has expired. A rule with no
// validDays never expires: always green, with expires and daysLeft null.
// Use jc427ItemDateInfo (below) for an employee's answer, so the N95 fit test
// and exemption are judged together.
export function jc427DateInfo(usDate, itemId, today = new Date()) {
  const p = parseUsDate(usDate);
  if (!p) return null;
  const { validDays, warnDays } = jc427DateRule(itemId);
  if (validDays == null) return { status: "green", expires: null, daysLeft: null };
  const entered = dayNumber(p.y, p.m, p.d);
  const now = todayNumber(today);
  const age = now - entered;
  const status = age > validDays ? "red"
    : (warnDays > 0 && age >= validDays - warnDays) ? "yellow"
    : "green";
  const expiresDay = entered + validDays;
  return { status, expires: usDateFromDayNumber(expiresDay), daysLeft: expiresDay - now };
}

// Wording used on follow-up checklist items, the After Visit Email and trend
// records. Kept generic (no dates) so trend records for the same item group
// together across visits.
export function jc427FindingSuffix(status) {
  if (status === "red") return "EXPIRED";
  if (status === "yellow") return "Expires within 12 months";
  return "";
}

// ── Per-employee answers and comments ───────────────────────────────────────
// Answers, dates and comments are all keyed item|sheet|column, one value per
// employee per item.
export const jc427SlotId = slot => `${slot.sheetName}|${slot.col}`;
export const jc427Key = (itemId, slot) => `${itemId}|${jc427SlotId(slot)}`;

// ── N95 fit testing and exemptions ──────────────────────────────────────────
// An employee who doesn't pass the medical evaluation, or can't wear a
// respirator for another reason, can get an HR-approved exemption from N95 fit
// testing. Per Rotech, the exemption does not expire. It stops applying only
// if the employee is later fit tested and approved for an N95; after that,
// being exempt again (they change their mind, or a qualifying event) takes a
// new exemption. So one employee's two dates are judged together:
//
//   exemption on or after the fit test (or no fit test)
//       exemption: current, never expires
//       fit test:  "exempt": not flagged, however old it is
//   fit test after the exemption
//       exemption: "superseded": shown, not a finding
//       fit test:  its normal annual rule
//
// Same-day dates count as exempt: the exemption follows a failed evaluation
// or fit attempt, not the other way round.
const JC427_N95_FIT_TEST = "n95_fit_test";
const JC427_N95_EXEMPTION = "n95_exemption";

function n95Dates(slot, dates) {
  const read = id => {
    const us = String(dates?.[jc427Key(id, slot)] || "").trim();
    const p = parseUsDate(us);
    return { us, day: p ? dayNumber(p.y, p.m, p.d) : null };
  };
  const fit = read(JC427_N95_FIT_TEST), ex = read(JC427_N95_EXEMPTION);
  const exempt = ex.day != null && (fit.day == null || ex.day >= fit.day);
  return { fit, ex, exempt };
}

// Date status for one employee's answer to one item: null when there's no
// usable date, otherwise jc427DateInfo's { status, expires, daysLeft } with
// two extra statuses for the N95 pair, neither of which is a finding:
//   "exempt"     — a fit test covered by a current exemption (+ exemptSince)
//   "superseded" — an exemption replaced by a later fit test (+ supersededBy)
export function jc427ItemDateInfo(itemId, slot, dates, today = new Date()) {
  const info = jc427DateInfo(dates?.[jc427Key(itemId, slot)], itemId, today);
  if (!info) return null;
  if (itemId === JC427_N95_FIT_TEST || itemId === JC427_N95_EXEMPTION) {
    const n95 = n95Dates(slot, dates);
    if (itemId === JC427_N95_FIT_TEST && n95.exempt) return { ...info, status: "exempt", exemptSince: n95.ex.us };
    if (itemId === JC427_N95_EXEMPTION && !n95.exempt) return { ...info, status: "superseded", supersededBy: n95.fit.us };
  }
  return info;
}

export function getJC427ItemStatus(itemId, slot, dates) {
  return jc427ItemDateInfo(itemId, slot, dates)?.status ?? null;
}

// The only date statuses that are findings (follow-up items, trend records,
// "needs attention" counts): expired, or in the expiring-soon window.
export const isJC427DateFinding = status => status === "red" || status === "yellow";

// Comments used to be keyed by item id alone and shared by every employee, so
// typing a note on one person's card put it on everyone's. Visits saved before
// the switch still hold those shared comments; this moves each one onto the
// employees it most likely described (anyone with a "No", expired or expiring
// answer on that item) or, if nobody has one, onto every employee so nothing
// is lost and the specialist can trim it.
//
// The `${itemId}|migrated` marker is what makes this run once per item. The
// cloud merge (mergeVisitForWrite) keeps keys the other copy still has, so the
// old shared key can come back from Firestore on a later load; the marker
// tells this function it has already been handled and should just be dropped.
// A marker key has two "|" segments, so it can never collide with an
// employee key (three segments) and is never read as a comment.
const MIGRATED = "migrated";
const isBlank = v => v === undefined || v === null || String(v).trim() === "";

export function migrateJC427Comments(comments, slots = [], items = [], answers = {}, dates = {}) {
  if (!comments || typeof comments !== "object") return {};
  const legacyIds = Object.keys(comments).filter(k => !k.includes("|"));
  if (legacyIds.length === 0) return comments;

  const out = { ...comments };
  legacyIds.forEach(itemId => {
    const text = String(out[itemId] ?? "").trim();
    const marker = `${itemId}|${MIGRATED}`;
    if (out[marker] || !text) { delete out[itemId]; return; }
    // No employees on the visit yet: nowhere to put it, so leave it alone
    // rather than drop it. It moves the first time a load sees an employee.
    if (slots.length === 0) return;

    const item = items.find(it => it.id === itemId);
    const flagged = !item ? [] : slots.filter(s => {
      const k = jc427Key(itemId, s);
      if (item.answerType === "yn") return answers[k] === "no";
      return isJC427DateFinding(getJC427ItemStatus(itemId, s, dates));
    });
    (flagged.length ? flagged : slots).forEach(s => {
      const k = jc427Key(itemId, s);
      if (isBlank(out[k])) out[k] = text;
    });
    out[marker] = "1";
    delete out[itemId];
  });
  return out;
}

export const jc427Comment = (comments, itemId, slot) => String(comments?.[jc427Key(itemId, slot)] ?? "").trim();

// ── Report data ─────────────────────────────────────────────────────────────
// One cell per (item, employee), classified into five report states:
//   ok    — Y, or a date that is current
//   warn  — a date in its expiring-soon window
//   bad   — N, or an expired date
//   na    — N/A, or a dated item left blank (the sheet says "blank if NA")
//   blank — a Y/N item nobody answered yet
export const JC427_CELL_STATES = ["ok", "warn", "bad", "na", "blank"];

export function employeeLabel(slot, index) {
  return String(slot?.name || "").trim() || `Employee ${index + 1}`;
}

function classifyCell(item, slot, answers, dates, today) {
  const key = jc427Key(item.id, slot);
  if (item.answerType === "yn") {
    const v = answers[key];
    if (v === "yes") return { state: "ok", label: "Y", detail: "Complete" };
    if (v === "no") return { state: "bad", label: "N", detail: "Missing" };
    if (v === "na") return { state: "na", label: "N/A", detail: "Not applicable" };
    return { state: "blank", label: "", detail: "Not answered" };
  }
  const date = String(dates[key] || "").trim();
  const info = jc427ItemDateInfo(item.id, slot, dates, today);
  if (!info) return { state: "na", label: "", detail: "No date (N/A)" };
  if (info.status === "exempt") return { state: "na", label: date, date, detail: `Exempt: N95 exemption approved ${info.exemptSince}`, ...info };
  if (info.status === "superseded") return { state: "na", label: date, date, detail: `No longer applies: fit tested ${info.supersededBy}`, ...info };
  if (info.status === "red") return { state: "bad", label: date, date, detail: `Expired ${info.expires}`, ...info };
  if (info.status === "yellow") return { state: "warn", label: date, date, detail: `Expires ${info.expires}`, ...info };
  if (!info.expires) return { state: "ok", label: date, date, detail: "Current (does not expire)", ...info };
  return { state: "ok", label: date, date, detail: `Current until ${info.expires}`, ...info };
}

const emptyCounts = () => ({ ok: 0, warn: 0, bad: 0, na: 0, blank: 0 });

export function buildJC427ReportData({ slots = [], items = [], answers = {}, dates = {}, comments = {} }, today = new Date()) {
  const orderedItems = JC427_CATEGORY_ORDER.flatMap(cat => items.filter(it => it.category === cat));

  const employees = slots.map((slot, index) => {
    const counts = emptyCounts();
    const cells = {};
    const findings = [];
    const notes = [];
    let missing = 0, expired = 0;
    orderedItems.forEach(item => {
      const cell = classifyCell(item, slot, answers, dates, today);
      cell.comment = jc427Comment(comments, item.id, slot);
      cells[item.id] = cell;
      counts[cell.state]++;
      if (cell.state === "bad") {
        if (item.answerType === "yn") missing++; else expired++;
      }
      if (cell.state === "bad" || cell.state === "warn") findings.push({ item, cell });
      else if (cell.comment) notes.push({ item, cell });
    });
    return {
      slot, index, name: employeeLabel(slot, index),
      jobTitle: String(slot.jobTitle || "").trim(), hireDate: String(slot.hireDate || "").trim(),
      cells, counts, findings, notes, missing, expired, expiring: counts.warn,
    };
  });

  const categories = JC427_CATEGORY_ORDER
    .map(cat => {
      const catItems = orderedItems.filter(it => it.category === cat);
      const counts = emptyCounts();
      catItems.forEach(item => employees.forEach(emp => { counts[emp.cells[item.id].state]++; }));
      return { cat, items: catItems, counts };
    })
    .filter(c => c.items.length > 0);

  const expirations = employees
    .flatMap(emp => emp.findings
      .filter(f => f.item.answerType === "date")
      .map(f => ({ employee: emp, item: f.item, cell: f.cell })))
    .sort((a, b) => a.cell.daysLeft - b.cell.daysLeft);

  const totals = {
    employees: employees.length,
    missing: employees.reduce((n, e) => n + e.missing, 0),
    expired: employees.reduce((n, e) => n + e.expired, 0),
    expiring: employees.reduce((n, e) => n + e.expiring, 0),
    unanswered: employees.reduce((n, e) => n + e.counts.blank, 0),
    clearEmployees: employees.filter(e => e.findings.length === 0).length,
  };

  return { items: orderedItems, employees, categories, expirations, totals };
}
