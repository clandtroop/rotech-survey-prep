// Location self-audit vs. specialist findings (OP 541 / OP 541T).
// The one place that decides whether two answers differ, so the visit tabs,
// the report, the follow-up tracker and Issue Trends can't drift apart.

function locationAnswer(value) {
  const v = String(value || "").trim().toUpperCase();
  if (v === "Y" || v === "YES") return "yes";
  if (v === "N" || v === "NO") return "no";
  if (v === "N/A" || v === "NA") return "na";
  return ""; // left blank, or not a Y / N / N/A answer
}

// "missed"    — specialist found a problem the location marked Yes
// "missed_na" — specialist found a problem the location marked N/A
// "resolved"  — location marked No, specialist found it in compliance
// "match"     — both said Yes or both said No
// ""          — nothing to compare: either side is blank, the specialist
//               marked N/A, or N/A turned out to be in compliance
export function compareAnswers(locAns, state) {
  const loc = locationAnswer(locAns);
  if (!loc || (state !== "yes" && state !== "no")) return "";
  if (loc === "na") return state === "no" ? "missed_na" : "";
  if (loc === state) return "match";
  return state === "no" ? "missed" : "resolved";
}

export function isMismatch(locAns, state) {
  const result = compareAnswers(locAns, state);
  return result !== "" && result !== "match";
}

// Wording for a finding (specialist answered No) that the location didn't
// report, or "" if it did. FollowUpEmail recognizes the word "Mismatch" when
// it reads the tracker back, so keep it.
export function mismatchNote(locAns) {
  const result = compareAnswers(locAns, "no");
  if (result === "missed") return "Mismatch — location self-audit marked compliant";
  if (result === "missed_na") return "Mismatch — location self-audit marked N/A";
  return "";
}

// What gets saved with a finalized visit for one form, or null when there was
// no location answer to compare. Only the differences are listed; matches are
// kept as counts to keep the visit document small.
export function summarizeSelfAudit(form, fileName, sections, states, notes) {
  const out = { form, fileName: fileName || "", compared: 0, matchedYes: 0, matchedNo: 0, missed: 0, missedNa: 0, resolved: 0, differences: [] };
  (sections || []).forEach(sec => sec.items.forEach(item => {
    const state = states[item.key];
    const result = compareAnswers(item.locAns, state);
    if (!result) return;
    out.compared++;
    if (result === "match") {
      if (state === "yes") out.matchedYes++; else out.matchedNo++;
      return;
    }
    if (result === "missed") out.missed++;
    else if (result === "missed_na") out.missedNa++;
    else out.resolved++;
    out.differences.push({
      result,
      sheet: sec.sheetLabel || "",
      section: sec.label || "",
      policy: item.policy || "",
      text: item.text || "",
      location: locationAnswer(item.locAns),
      specialist: state,
      comment: notes[item.key] || "",
    });
  }));
  return out.compared > 0 ? out : null;
}
