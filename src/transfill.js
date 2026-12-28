// Transfill locations: the OP 840T binders, and which binders a visit shows.
//
// OP 840T Transfill Location Binder Guide, published 12/23/2026. `freq` is the
// pill the guide prints on items with no date to capture; dated items get
// theirs from the frequency (see checklistDates.js).

export const SITE_TYPES = [
  { id: "regular",   label: "Regular location" },
  { id: "transfill", label: "Transfill" },
  { id: "both",      label: "Both" },
];

// Visits saved before the site type existed have none, and were all regular.
export const siteTypeOf = meta => meta?.siteType || "regular";

export function showsSection(sec, meta) {
  const type = siteTypeOf(meta);
  return type === "both" || (type === "transfill") === !!sec.transfill;
}

const REF = "OP 840T Transfill Location Binder Guide";

// These must stay AFTER the original entries in SECTIONS: answers are stored
// by section and item position, so inserting ahead of an existing binder would
// shift every saved visit's answers. For the same reason, add new items to the
// end of a binder rather than the middle.
export const TRANSFILL_SECTIONS = [
  {
    id: "tfSite", transfill: true, label: "Transfill — Site Inspection Binder", ref: `Binder 1 · ${REF}`,
    items: [
      { group: "Licenses & Regulatory Postings", policy: "1.1.4", dates: ["expires"], text: "All city, state and federal licenses, certificates and permits to operate", note: "Must be posted, with a copy placed in the binder." },
      { policy: "1.1.14", dates: ["expires"], text: "Certificates of insurance (property and liability)" },
      { policy: "1.1.4", freq: "Keep current", text: "OP 201 Field Management Organizational Chart or Transfill Chain of Command" },
      { policy: "2.4.8", dates: ["annual"], text: "OSHA 300A Summary of Work-Related Injuries and Illnesses (RM 1212)", note: "Completed every January, posted Feb 1 – Apr 30." },
    ],
  },
  {
    id: "tfInservice", transfill: true, label: "Transfill — In-Service Binder", ref: `Binder 2 · ${REF}`,
    items: [
      { group: "OP 520 In-Service Attendance Records", policy: "1.1.21", dates: ["monthly"], text: "OP 520 — Monthly safety meeting" },
      { policy: "1.1.21", dates: ["quarterly"], text: "OP 520 — \"Safety Matters\" newsletter reviewed with staff" },
      { policy: "1.1.21", dates: ["annual"], text: "OP 520 — Annual policy review" },
      { policy: "1.1.21", freq: "As needed", text: "OP 520 — Other matters or concerns the staff needs education on" },
    ],
  },
  {
    id: "tfFacility", transfill: true, label: "Transfill — Facility / Emergency Binder", ref: `Binder 3 · ${REF}`,
    items: [
      { group: "Tab 1 · Facility", policy: "2.2.1", dates: ["semiannual"], text: "OP 512 Facility Safety Inspection — twice in the last 12 months" },
      { policy: "2.2.1", dates: ["annual"], text: "Annual fire drill documented on OP 512, with participating employees on OP 520" },
      { policy: "1.1.22", dates: ["semiannual"], text: "OP 541T Transfill Location Readiness Tool" },
      { policy: "2.3.1", dates: ["semiannual"], text: "OP 542 Infectious Disease Trending Report" },
      { policy: "2.3.1", freq: "Ongoing", text: "OP 519 Infection Control Targeted Surveillance Log", note: "Saved on the SCS computer desktop." },
      { policy: "2.3.1", dates: ["annual"], text: "OP 752 Influenza Vaccination Data Collection" },
      { policy: "2.3.1", dates: ["quarterly"], text: "\"Don't Bug Me\" newsletter", note: "Keep a copy with the OP 520 In-Service Attendance Record." },
      { group: "Tab 2 · Emergency Preparedness", policy: "2.2.2", dates: ["annual"], text: "OP 525T Emergency Preparedness Plan (EPP) — completed and printed, all pages" },
      { policy: "2.2.2", freq: "As needed", text: "OP 857T Emergency Documentation & Recovery", note: "Only if the Emergency Plan was activated." },
      { policy: "2.4.13", dates: ["asNeeded"], text: "RM 1240 Emergency Action & Fire Prevention Plan", note: "Update for SCS change, location move or construction." },
      { policy: "2.4.13", dates: ["weekly"], text: "FDA 001 Equipment Maintenance Log — smoke alarm checks (weekly)" },
      { policy: "2.2.1", dates: ["monthly"], text: "FDA 001 Equipment Maintenance Log — emergency lighting and lighted exit sign checks (monthly, as applicable)" },
      { policy: "2.4.13", dates: ["annual"], text: "Annual inspection report of automatic fire alarm and suppression systems (as applicable)" },
      { group: "Tab 3 · Oxygen Analyzer Calibration", policy: "2.2.4", dates: ["weekly"], text: "FDA 025 — check of self-calibrating analyzers (Maxtec MaxO2+)", note: "The current log can be posted by the station; once completed, it is filed in the binder." },
      { policy: "2.2.4", dates: [{ freq: "asNeeded", label: "Last calibration" }], text: "Calibration records for other oxygen analyzers per manufacturer guidelines", note: "The current log can be posted by the station; once completed, it is filed in the binder." },
      { group: "Tab 4 · Warehouse Inventory", policy: "2.5.17", freq: "Ongoing", text: "FDA 011 Warehouse Inventory — cylinders (complete and accurate)", note: "Due to volume, logs are kept in a file cabinet once zeroed out, not in the binder." },
      { policy: "2.5.17", freq: "Ongoing", text: "FDA 034 HCV Production & Distribution Log (complete and accurate)", note: "Due to volume, logs are kept in a file cabinet once zeroed out, not in the binder." },
    ],
  },
  {
    id: "tfSds", transfill: true, label: "Transfill — SDS / Hazardous Materials Binder", ref: `Binder 4 · ${REF}`,
    items: [
      { policy: "2.2.3", freq: "Keep current", text: "RM 1232 Hazardous Chemical Inventory List" },
      { policy: "2.2.3", freq: "Keep current", text: "RM 1233 Site Specific Information Sheet" },
      { policy: "2.2.3", freq: "At hire", text: "RM 1234 Hazard Communication Program Training Record — each employee", note: "Original in employee file; copy kept here." },
      { policy: "2.2.3", freq: "At hire", text: "RM 1238 PPE Hazard Assessment Form — each employee", note: "Original in employee file; copy kept here." },
      { policy: "2.2.3", freq: "Keep current", text: "SDS for each hazardous chemical stored or utilized at the location, alphabetized", note: "Must include the Rotech O2 SDS: FDA 035 (Gas) and FDA 036 (Liquid), as applicable." },
      { policy: "2.2.3", freq: "As needed", text: "Inactive SDS sheets moved to the \"Inactive\" section at the back of the binder and kept for 30 years" },
    ],
  },
];

// Transfill sites from the accreditation team's 12/28/2026 location list.
// Area managers are spelled the way the roster already spells them, since the
// Issue Trends dashboard groups by that text.
const row = (lawson, name, city, state, region, areaCode, areaManager) =>
  ({ lawson, name, city, state, region, areaCode, areaManager, siteType: "transfill" });
export const TRANSFILL_LOCATIONS = [
  row("164710", "Rotech Home Medical Care", "Roanoke", "VA", "R2", "A2", "Buddy Volinski"),
  row("130710", "CPO 2", "Mifflinburg", "PA", "R2", "A3", "Dawn Ragukas"),
  row("136710", "Cambria Medical Supply", "Carrolltown", "PA", "R2", "A6", "Lee Harris"),
  row("17110", "Home Medical Systems", "Columbia", "SC", "R3", "A3", "Aleksandr Povarich"),
  row("21410", "Select Home Health Care", "Blairsville", "GA", "R3", "A5", "Justin Holloway"),
  row("106910", "IHS Acquisition XXVII", "Tazewell", "TN", "R3", "A5", "Justin Holloway"),
  row("9980", "Rotech", "Orlando", "FL", "R5", "A3", "Denise Nance"),
  row("125110", "Respiratory Medical Equipment of GA", "Valdosta", "GA", "R5", "A4", "Amber Fulghum"),
  row("624710", "Professional Respiratory Home Health", "San Marcos", "TX", "R6", "A1", "Jeffrey Ford"),
  row("164910", "VitalCare Health Services", "Reno", "NV", "R6", "A2", "Debbie Stroud"),
  row("63010", "Roswell Home Medical", "Albuquerque", "NM", "R6", "A3", "Michael Herrera"),
  row("640610", "Intensive Home Care Services", "El Paso", "TX", "R6", "A3", "Michael Herrera"),
  row("44810", "Gate City Medical Equipment", "Venus", "TX", "R6", "A9", "Wendy Oxner"),
  row("74010", "Firstcare", "Pratt", "KS", "R7", "A3", "Rebecca Green"),
  row("656910", "Camden Medical Supply", "Mayflower", "AR", "R7", "A3", "Rebecca Green"),
  row("63310", "Value Care", "Kirksville", "MO", "R7", "A4", "Michele Smith"),
  row("603310", "Preferential Home Health Care", "Kennett", "MO", "R7", "A4", "Michele Smith"),
  row("105010", "Gladwin Area Home Care", "Midland", "MI", "R7", "A5", "OPEN (R7-A5)"),
  row("124910", "Professional Breathing Associates", "Escanaba", "MI", "R7", "A5", "OPEN (R7-A5)"),
  row("99810", "Responsive Home Health Care", "Kokomo", "IN", "R7", "A6", "Matt Eastburn"),
  row("84110", "Care Medical Supplies", "Arlington Heights", "IL", "R7", "A7", "Jeffrey 'Jeff' Trotman"),
  row("603810", "Community Home Oxygen", "Helena", "MT", "R8", "A3", "Lisa Durgain"),
  row("640710", "Respitech Home Health Care", "Casper", "WY", "R8", "A3", "Lisa Durgain"),
  row("640810", "Community Home Oxygen", "Billings", "MT", "R8", "A3", "Lisa Durgain"),
  row("681510", "Regency Medical Equipment", "Phoenix", "AZ", "R8", "A4", "Brian Duffell"),
  row("652310", "Roth Medical", "Denver", "CO", "R8", "A6", "OPEN (R8-A6)"),
  row("609910", "G & G Medical", "Grand Junction", "CO", "R8", "A7", "Joetta Bryant"),
];
