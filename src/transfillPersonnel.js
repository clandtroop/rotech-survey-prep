// ─── Transfill personnel records (the transfill version of JC 427) ──────────
// Transfill employees are reviewed against the "Personnel Records" tab of the
// OP 541T instead of the JC 427. It has its own tab in the app, separate from
// the OP 541T questions, and works without an OP 541T upload; an upload only
// adds the employee names the location already listed.
//
// The records use the JC 427 shape (answers, dates and comments keyed
// item id|sheet|column), so the JC 427 card layout, report, findings and Excel
// export all work on them unchanged. Date rules are in ./jc427.js.
// Plain data in, plain data out: no React, no DOM.

import { migrateJC427Comments } from "./jc427";

// The two employee pages of the form, cut from the blank OP 541T with its
// date colors made consistent across every employee column.
export const TRANSFILL_PERSONNEL_TEMPLATE_PATH = "/rotech-survey-prep/JC427T_Template.xlsx";
const MAIN = "Personnel Records";
const EXTRA = "Additional Personnel Records";
export const TRANSFILL_PERSONNEL_SHEETS = [MAIN, EXTRA];
export const TRANSFILL_PERSONNEL_COLS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; // C–L
export const TRANSFILL_PERSONNEL_CAPACITY = TRANSFILL_PERSONNEL_SHEETS.length * TRANSFILL_PERSONNEL_COLS.length;

// Where the template keeps its header and employee fields (0-based).
export const TRANSFILL_PERSONNEL_META = {
  employeeNameRow: 4, jobTitleRow: 6, hireDateRow: 7, commentsCol: 13,
  employeeCols: TRANSFILL_PERSONNEL_COLS, sheetNames: TRANSFILL_PERSONNEL_SHEETS,
  headerCells: {
    location: { rowIdx: 1, col: 1 }, city: { rowIdx: 2, col: 1 },
    date: { rowIdx: 1, col: 13 }, reviewer: { rowIdx: 2, col: 13 },
  },
};

const OKAY_TO_HIRE_HELP = `Must have a copy of "Okay to hire" email.  Check LCM and AM email, if email cannot be located: 
Check ICIMs
- Search by Requisition the employee was hired under
- Email (May have to go to "More")
- Shares (These are emails that have been sent to hiring managers)
- Look for "Cleared for hire" or "Welcome" email - print email for employee file
If email cannot be located in ICIMs, answer "N".`;

// rows: [row on Personnel Records, row on Additional Personnel Records], as
// Excel numbers them. `comment` is what the form already prints in that row's
// Comments column; the export keeps it above the specialist's own notes.
const item = (id, category, answerType, text, rows, extra = {}) => ({
  id, key: id, category, answerType, text, ...extra,
  rowIdxBySheet: Object.fromEntries(TRANSFILL_PERSONNEL_SHEETS
    .map((sheet, i) => [sheet, rows[i]]).filter(([, row]) => row).map(([sheet, row]) => [sheet, row - 1])),
});
const file = (...a) => item(a[0], "Personnel File", "yn", ...a.slice(1));
const fda = (...a) => item(a[0], "FDA File", "date", ...a.slice(1));

export const TRANSFILL_PERSONNEL_ITEMS = [
  file("tf_okay_to_hire", `"Okay to Hire" Email`, [10, 10], { comment: OKAY_TO_HIRE_HELP }),
  file("tf_job_description", "Job Description", [11, 11], { note: "Print from ICIMS", comment: "Print from ICIMs" }),
  file("tf_general_orientation", "General Orientation (HR 548)", [12, 12]),
  file("tf_hazard_communication", "Hazard Communication Program Training Record (RM 1234)", [13, 13], { note: "With PPE Hazard Assessment (RM 1238) attached" }),
  file("tf_mandatory_annual", "Mandatory Annual In-Services (SE 800)", [14, 14]),
  file("tf_drivers_license", "Driver's License", [15, 15]),
  file("tf_performance_review", "Employee Performance Review", [16, 16]),
  file("tf_policy_acknowledgment", "Policy Acknowledgment / Computer Password Confidentiality", [17, 17], { note: "Print from ICIMS", comment: "Print from ICIMs" }),
  item("tf_medical_certificate", "Medical File", "yn", "Medical Certificate", [19, 19], { note: "CDL only. Verify the driver has a current medical card", comment: "Verify CDL driver has current medical card" }),
  fda("tf_fda002", "High Pressure Transfilling (FDA 002)", [21, 21]),
  fda("tf_fda004", "Liquid Oxygen Delivery (FDA 004)", [22, 22]),
  fda("tf_fda022", "Hand Held Analyzer (FDA 022)", [23, 23]),
  fda("tf_fda024", "Paramagnetic Oxygen Analyzer (FDA 024)", [24, 24]),
  fda("tf_se855", "Warehouse Equipment Cleaning (SE 855)", [25, 26], { note: "Docebo certificate and SE 855" }),
  fda("tf_fda018", "Oxygen Safety Employee Training (FDA 018)", [26, 27]),
  fda("tf_fda021", "Employee Orientation for Medical Oxygen Manufacturing (FDA 021)", [27, 28]),
  fda("tf_repair_concentrator", "Repair Tech Assessment for Concentrators", [28, 29], { note: "Docebo certificate only", comment: "Docebo Certificate Only" }),
  fda("tf_repair_poc", "Repair Tech Assessment for Portable Oxygen Concentrators", [29, 30], { note: "Docebo certificate only", comment: "Docebo Certificate Only" }),
  fda("tf_se826", "Employee Orientation for DOT Policies (SE 826)", [30, 31], { note: "CDL drivers only" }),
];

// The current form dropped this row from its main page but still prints it on
// the additional page. It isn't asked, but a date saved against it on an
// earlier visit keeps showing.
const RETIRED_ITEM = fda("tf_se801", "Oxygen Analyzer (SE 801)", [null, 25], { note: "Repair facilities only" });

// How older visits' item text (copied from the uploaded workbook) maps to the
// ids above. They were numbered by position, and the form has since lost a
// row, so the text is the only safe match. Tested in order.
const OLD_TEXT = [
  [/okay to hire/i, "tf_okay_to_hire"], [/^job description/i, "tf_job_description"], [/HR 548/i, "tf_general_orientation"],
  [/RM 1234|hazard communication/i, "tf_hazard_communication"], [/SE 800/i, "tf_mandatory_annual"], [/driver'?s license/i, "tf_drivers_license"],
  [/performance review/i, "tf_performance_review"], [/policy acknowledg/i, "tf_policy_acknowledgment"], [/medical certificate/i, "tf_medical_certificate"],
  [/FDA 002/i, "tf_fda002"], [/FDA 004/i, "tf_fda004"], [/FDA 022/i, "tf_fda022"], [/FDA 024/i, "tf_fda024"],
  [/SE 801/i, "tf_se801"], [/SE 855/i, "tf_se855"], [/FDA 018/i, "tf_fda018"], [/FDA 021/i, "tf_fda021"],
  [/repair tech.*portable/i, "tf_repair_poc"], [/repair tech/i, "tf_repair_concentrator"], [/SE 826/i, "tf_se826"],
];

const isBlank = v => v === undefined || v === null || v === "";
const clean = s => String(s ?? "").trim();
const slotId = s => `${s.sheetName}|${s.col}`;

export const isPersonnelSheet = name => TRANSFILL_PERSONNEL_SHEETS.includes(clean(name));

// The personnel fields of a saved visit or draft, in the current shape. Data
// already in that shape passes straight through.
export function transfillPersonnelOf(saved) {
  const { personnelSlots, personnelItems, personnelAnswers, personnelDates, personnelComments } = saved || {};
  // The real workbook's second page is named with a trailing space.
  const slots = (personnelSlots || []).map(s => ({ ...s, sheetName: clean(s.sheetName) }));

  const idOf = {};
  const guidance = {};
  (personnelItems || []).forEach(it => {
    if (it.id) return;
    const hit = OLD_TEXT.find(([re]) => re.test(it.text || ""));
    if (hit) { idOf[it.key] = hit[1]; guidance[it.key] = clean(it.comment); }
  });
  const convert = map => {
    const out = {};
    const entries = Object.entries(map || {});
    entries.forEach(([k, v]) => { if (!k.startsWith("personnel-")) out[k] = v; });
    entries.forEach(([k, v]) => {
      const [oldId, sheet, col] = k.split("|");
      const id = idOf[oldId];
      if (!id) return;
      const next = sheet === undefined ? id : `${id}|${clean(sheet)}|${col}`;
      if (isBlank(out[next])) out[next] = v;
    });
    return out;
  };

  const answers = convert(personnelAnswers);
  const dates = convert(personnelDates);
  // Old comments were shared by every employee and started out holding the
  // form's own printed guidance, which is not a note about anyone.
  const oldComments = Object.fromEntries(Object.entries(personnelComments || {})
    .filter(([k, v]) => !(k in guidance && clean(v) === guidance[k])));
  const hasRetired = Object.entries(dates).some(([k, v]) => k.startsWith("tf_se801|") && !isBlank(v));
  const items = hasRetired ? [...TRANSFILL_PERSONNEL_ITEMS, RETIRED_ITEM] : TRANSFILL_PERSONNEL_ITEMS;
  return { slots, items, answers, dates, comments: migrateJC427Comments(convert(oldComments), slots, items, answers, dates) };
}

// The first unused employee column, or null when both pages are full.
export function nextTransfillSlot(slots) {
  const used = new Set(slots.map(slotId));
  for (const sheetName of TRANSFILL_PERSONNEL_SHEETS)
    for (const col of TRANSFILL_PERSONNEL_COLS)
      if (!used.has(`${sheetName}|${col}`)) return { sheetName, col, name: "", jobTitle: "", hireDate: "" };
  return null;
}

// Employee names on an uploaded OP 541T's personnel pages. Names only: the
// specialist enters everything else from the files on site.
export function employeeNamesOn(rows) {
  const row = rows[TRANSFILL_PERSONNEL_META.employeeNameRow] || [];
  return TRANSFILL_PERSONNEL_COLS.map(col => clean(row[col])).filter(Boolean);
}

// Adds uploaded names to the employees already on the visit. Someone already
// there (same name) is left alone, and nobody's column is reused, so
// uploading again never touches answers. `left` counts names with no room.
export function addEmployeeNames(slots, names) {
  const out = [...slots];
  const norm = n => clean(n).toLowerCase().replace(/\s+/g, " ");
  const have = new Set(out.map(s => norm(s.name)));
  let left = 0;
  names.forEach(name => {
    if (have.has(norm(name))) return;
    const slot = nextTransfillSlot(out);
    if (!slot) { left++; return; }
    out.push({ ...slot, name });
    have.add(norm(name));
  });
  return { slots: out, left };
}
