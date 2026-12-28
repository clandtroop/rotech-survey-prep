// ─── OP 541T workbook → questions ───────────────────────────────────────────
// Reads the Facility and Vehicle tabs of an uploaded OP 541T. The personnel
// tabs are never read here: those records have their own tab in the app (see
// ./transfillPersonnel.js), so nothing from them can show up as a question.

import { isPersonnelSheet } from "./transfillPersonnel";

// A heading on the vehicle tabs that isn't in all capitals like the others, so
// it used to come through as a question on every vehicle.
const TMV_HEADING = /^TRUCK MOUNTED VESSELS/i;

const ANSWERS = ["Y", "N", "NA", "N/A"];
const clean = v => String(v ?? "").trim();

export const isVehicleSheetName = name => /^Vehicle/i.test(clean(name));

// sheets: [{ name, rows }] with rows as arrays of cell values, in file order.
//
// Answers are stored against `op541t-<n>`, n counting questions through the
// whole file. The TMV heading still uses up a number so that answers saved
// before it was recognized stay on the right questions.
export function parseOp541t(sheets) {
  const sections = [];
  const skippedSheets = [];
  let n = 0;

  sheets.forEach(({ name: sheetName, rows }) => {
    if (clean(sheetName) === "Formula" || isPersonnelSheet(sheetName)) return;
    const isVehicle = isVehicleSheetName(sheetName);

    // Vehicle: description A, location B, on-site C, comments D, under row 7.
    // Facility: policy A, description B, location C, on-site D, comments E,
    // under row 6.
    const [hRow, cDesc, cLoc, cOnSite, cComments] = isVehicle ? [6, 0, 1, 2, 3] : [5, 1, 2, 3, 4];
    if (hRow >= rows.length) { skippedSheets.push(sheetName); return; }

    let sheetLabel = clean(sheetName).replace(/_/g, " ");
    if (isVehicle) {
      const unit = clean(rows[4]?.[3]); // D5, beside the UNIT NUMBER label
      if (unit) sheetLabel = `Unit # ${unit}`;
    }

    let cur = null;
    const startSection = label => { cur = { sheetLabel, label, items: [] }; sections.push(cur); };

    for (let i = hRow + 1; i < rows.length; i++) {
      const row = rows[i] || [];
      const desc = clean(row[cDesc]);
      const policy = isVehicle ? "" : clean(row[0]);
      const locAns = clean(row[cLoc]).toUpperCase();

      // Facility headings (Warehouse Area, Repair Area…) sit in the policy
      // column with nothing beside them.
      if (!desc) {
        if (!isVehicle && policy && !/^\d/.test(policy) && !locAns) startSection(policy.replace(/\s+/g, " "));
        continue;
      }
      if (desc.toUpperCase() === "TOTAL" || desc.startsWith("=")) continue;
      if (isVehicle && TMV_HEADING.test(desc)) { n++; startSection(desc); continue; }

      const allCaps = desc === desc.toUpperCase() && desc.length > 2 && !/^\d/.test(desc) && !ANSWERS.includes(desc);
      if (allCaps && !/^\d+\.\d+/.test(policy)) { startSection(desc); continue; }

      if (!cur) startSection("");
      if (locAns.startsWith("=")) continue;
      cur.items.push({
        key: `op541t-${n++}`, policy, text: desc,
        locAns: ANSWERS.includes(locAns) ? locAns : "",
        locComment: clean(row[cComments]),
        // Where the export writes this question's answer back.
        rowIdx: i, sheetName, cOnSite, cComments,
      });
    }
  });

  return { sections: sections.filter(s => s.items.length > 0), skippedSheets };
}

// Questions saved on a visit before the TMV heading was recognized: turn that
// "question" back into the heading over the ones below it.
export function repairOp541tSections(sections) {
  return (sections || []).flatMap(sec => {
    const at = sec.items.findIndex(it => TMV_HEADING.test(it.text) && isVehicleSheetName(it.sheetName));
    if (at < 0) return [sec];
    return [
      { ...sec, items: sec.items.slice(0, at) },
      { ...sec, label: sec.items[at].text, items: sec.items.slice(at + 1) },
    ].filter(s => s.items.length > 0);
  });
}

// The workbook tabs behind the questions, each with its own sections: Facility
// first, then one entry per vehicle.
export function op541tSheets(sections) {
  const out = [];
  (sections || []).forEach(sec => {
    const name = sec.items[0]?.sheetName || sec.sheetLabel;
    let sheet = out.find(s => s.name === name);
    if (!sheet) {
      const isVehicle = isVehicleSheetName(name) || /^(Vehicle|Unit)/.test(sec.sheetLabel);
      const own = clean(name).replace(/_/g, " ");
      sheet = { name, isVehicle, label: sec.sheetLabel, title: own === sec.sheetLabel ? own : `${own} · ${sec.sheetLabel}`, sections: [] };
      out.push(sheet);
    }
    sheet.sections.push(sec);
  });
  return out;
}
