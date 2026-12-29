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

// ── Rollups for the Location vs Specialist view in Issue Trends ──────────────

// Share of answers that differed: 15%+ is a large gap, under 5% a close match.
export const GAP_LARGE = 0.15;
export const GAP_SOME = 0.05;
export const GAP_LABELS = { large: "Large gap", some: "Some gap", close: "Close match" };

const VEHICLE_SHEET = /^(unit\s*#|vehicle)/i;
const tidy = text => String(text || "").replace(/\s+/g, " ").trim();

function titleCase(text) {
  const t = tidy(text);
  return t && t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s/(&-])[a-z]/g, m => m.toUpperCase()) : t;
}

export function isMissed(difference) {
  return difference.result === "missed" || difference.result === "missed_na";
}

// Every vehicle is one group in the totals; its unit # shows in the detail.
export function differenceGroup(d) {
  if (VEHICLE_SHEET.test(d.sheet)) return "Vehicles";
  return titleCase(d.section) || titleCase(d.sheet) || "Other";
}

export function differencePlace(d) {
  return [titleCase(d.sheet), titleCase(d.section)].filter(Boolean).join(" / ") || "Other";
}

// One visit's saved selfAudit -> the numbers the view shows, or null when the
// visit had no location answers to compare. A location's own score leaves out
// what it marked N/A, since it never claimed those were in compliance.
export function summarizeComparison(selfAudit) {
  const forms = (selfAudit?.forms || []).filter(f => f.compared > 0);
  if (forms.length === 0) return null;
  const sum = key => forms.reduce((n, f) => n + (f[key] || 0), 0);
  const compared = sum("compared");
  const missed = sum("missed") + sum("missedNa");
  const resolved = sum("resolved");
  const claimed = compared - sum("missedNa");
  const different = missed + resolved;
  const share = different / compared;
  return {
    compared, missed, resolved, different, share,
    locationScore: claimed > 0 ? (sum("matchedYes") + sum("missed")) / claimed : null,
    specialistScore: (sum("matchedYes") + resolved) / compared,
    gap: share >= GAP_LARGE ? "large" : share >= GAP_SOME ? "some" : "close",
    differences: forms.flatMap(f => (f.differences || []).map(d => ({ ...d, form: f.form }))),
  };
}

// rows: [{ site, iso, region, areaCode, areaManager, ...summarizeComparison() }]
// A location visited more than once in the slice counts once, by its latest
// visit, so an old gap that was since closed doesn't keep dragging it down.
export function rollupComparisons(rows) {
  const latest = new Map();
  rows.forEach(r => {
    const prev = latest.get(r.site);
    if (!prev || r.iso > prev.iso || (r.iso === prev.iso && r.finalizedAt > prev.finalizedAt)) latest.set(r.site, r);
  });
  const locations = [...latest.values()].sort((a, b) => b.share - a.share || a.site.localeCompare(b.site));
  const total = key => locations.reduce((n, l) => n + l[key], 0);

  const areas = new Map();
  locations.forEach(l => {
    const label = [l.region, l.areaCode].filter(Boolean).join("-") || "No area";
    if (!areas.has(label)) areas.set(label, { label, managers: new Set(), different: 0, locations: [] });
    const a = areas.get(label);
    if (l.areaManager && l.areaManager !== "Unassigned") a.managers.add(l.areaManager);
    a.different += l.different;
    a.locations.push(l);
  });

  const questions = new Map(); // question -> locations that missed it
  const groups = new Map();
  locations.forEach(l => l.differences.filter(isMissed).forEach(d => {
    const text = tidy(d.text);
    if (!questions.has(text)) questions.set(text, new Set());
    questions.get(text).add(l.site);
    const g = differenceGroup(d);
    groups.set(g, (groups.get(g) || 0) + 1);
  }));
  const ranked = entries => entries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  return {
    locations,
    areas: [...areas.values()]
      .map(a => ({ ...a, managers: [...a.managers].join(", ") }))
      .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true })),
    questions: ranked([...questions].map(([q, sites]) => [q, sites.size])),
    groups: ranked([...groups]),
    compared: total("compared"), different: total("different"),
    missed: total("missed"), resolved: total("resolved"),
    large: locations.filter(l => l.gap === "large"),
  };
}
