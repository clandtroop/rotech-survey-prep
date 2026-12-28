// ─── Which OP 541 / OP 541T questions ask for a date ────────────────────────
// Those questions come from the uploaded workbook, so they can't carry `dates`
// the way the binder items do; they're recognized by wording instead. Each rule
// that matches adds its own date field, since one question often covers two
// documents ("OP 512 twice in the last 12 months & annual fire drill").
// Frequencies and the overdue rules are in ./checklistDates.js.
const RULES = [
  // Facility postings
  [/licenses, certificates/i,                        { id: "license",   freq: "expires" }],
  [/smoke alarms?.*(check|document)/i,               { id: "smoke",     freq: "weekly",  label: "Last smoke alarm check", either: true }],
  [/annual inspection of suppression/i,              { id: "suppress",  freq: "annual",  label: "Or suppression system inspection", either: true }],
  [/emergency lighting.*monthly/i,                   { id: "lighting",  freq: "monthly", label: "Last lighting check" }],
  [/fire extinguisher.*monthly|monthly fire extinguisher/i, { id: "extCheck", freq: "monthly", label: "Last extinguisher check" }],
  [/annual fire extinguisher|extinguisher recharge/i, { id: "extCharge", freq: "annual", label: "Last recharge" }],
  [/eye ?wash.*(updated|expir)/i,                    { id: "eyewash",   freq: "expires", label: "Eyewash expiration" }],
  // Equipment
  [/checked weekly.*FDA 025/i,                       { id: "fda025",    freq: "weekly",  label: "Last FDA 025 check" }],
  [/(analyzer|simulator) calibrated/i,               { id: "cal",       freq: "recorded", label: "Last calibration" }],
  [/inventory forms.*FDA 011/i,                      { id: "inventory", freq: "recorded", label: "Latest inventory" }],
  [/pressure gauge with current/i,                   { id: "pgauge",    freq: "annual",  label: "Last certified" }],
  [/vacuum gauge with current/i,                     { id: "vgauge",    freq: "annual",  label: "Last certified" }],
  [/thermometer with current/i,                      { id: "thermo",    freq: "annual",  label: "Last certified" }],
  [/certificate of analysis/i,                       { id: "coa",       freq: "expires" }],
  [/annual label inventory/i,                        { id: "labels",    freq: "annual" }],
  [/master label log/i,                              { id: "labelLog",  freq: "recorded" }],
  // Documentation
  [/patient perception of care/i,                    { id: "patient",   freq: "quarterly", label: "Latest report" }],
  [/referral source perception/i,                    { id: "referral",  freq: "annual",  label: "Latest report" }],
  [/tableau/i,                                       { id: "metrics",   freq: "monthly", label: "Last reviewed" }],
  [/EMR audits/i,                                    { id: "emr",       freq: "semiannual" }],
  [/OSHA 300A/i,                                     { id: "osha",      freq: "annual",  label: "300A last completed" }],
  [/OP 512/i,                                        { id: "op512",     freq: "semiannual", label: "OP 512 — two most recent" }],
  [/annual fire drill/i,                             { id: "drill",     freq: "annual",  label: "Fire drill" }],
  [/RM 1240/i,                                       { id: "rm1240",    freq: "asNeeded", label: "RM 1240 last updated" }],
  [/emergency preparedness plan/i,                   { id: "epp",       freq: "annual" }],
  [/morning meeting.*OP 843/i,                       { id: "op843",     freq: "recorded", label: "Latest OP 843" }],
  [/monthly safety meeting/i,                        { id: "safety",    freq: "monthly", label: "Last safety meeting" }],
  [/safety matters/i,                                { id: "news",      freq: "quarterly", label: "Last newsletter reviewed" }],
  [/surveillance log/i,                              { id: "op519",     freq: "recorded" }],
  [/OP 583/i,                                        { id: "op583",     freq: "asNeeded" }],
  [/OP 556/i,                                        { id: "op556",     freq: "asNeeded" }],
  [/RM 1232/i,                                       { id: "rm1232",    freq: "recorded", label: "RM 1232 last updated" }],
  [/OP 763/i,                                        { id: "op763",     freq: "recorded" }],
  // Vehicles
  [/daily (vehicle )?inspection/i,                   { id: "daily",     freq: "recorded", label: "Latest inspection" }],
  [/^(current )?vehicle registration/i,              { id: "vreg",      freq: "expires", label: "Registration expires" }],
  [/vehicle insurance|registration (&|and) insurance/i, { id: "vins", freq: "expires", label: "Insurance expires" }],
  [/hazardous materials registration/i,              { id: "hazmat",    freq: "expires", label: "Expires" }],
  [/annual DOT inspection/i,                         { id: "dot",       freq: "annual",  label: "Last inspection" }],
  [/medical card/i,                                  { id: "medcard",   freq: "expires", label: "Expires" }],
  [/CDL license/i,                                   { id: "cdl",       freq: "expires", label: "Expires" }],
  [/certification of LOX scale/i,                    { id: "scale",     freq: "annual",  label: "Last certified" }],
];

const cache = new Map();
// The question as an item the date helpers understand.
export function op541DateItem(item) {
  const text = String(item.text || "").replace(/\s+/g, " ").trim();
  if (!cache.has(text)) cache.set(text, { text, dates: RULES.filter(([re]) => re.test(text)).map(([, spec]) => spec) });
  return cache.get(text);
}
