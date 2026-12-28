// Dates captured against checklist items that recur (or expire), and whether
// each one is current AS OF THE VISIT DATE — not today, so reopening an old
// visit doesn't turn its findings overdue after the fact.
//
// An item opts in with `dates`: a list of frequency names, or
// { id, label, freq } when it tracks more than one thing (OP 512 + fire drill).
// Values live on the visit in one flat map, `itemDates`, keyed
// `${sectionIndex}-${itemIndex}|${specId}|${slot}` — flat so that
// mergeVisitForWrite can merge two devices' copies key by key.
//
// Entering an outdated date marks the item N (see autoAnswer); the specialist
// can still change the answer.
import { toIsoDate } from "./trendData";

// slots: how many dates are asked for.
export const FREQ = {
  weekly:     { pill: "Weekly",       label: "Last completed",      slots: 1 },
  monthly:    { pill: "Monthly",      label: "Last completed",      slots: 1 },
  quarterly:  { pill: "Quarterly",    label: "Last completed",      slots: 1 },
  semiannual: { pill: "Semi-annual",  label: "Two most recent",     slots: 2 },
  annual:     { pill: "Annual",       label: "Last completed",      slots: 1 },
  expires:    { pill: "Keep current", label: "Earliest expiration", slots: 1 },
  // Recorded only: no fixed interval to judge them by.
  asNeeded:   { pill: "As needed",    label: "Last updated",        slots: 1 },
  recorded:   { pill: "Keep current", label: "Latest entry",        slots: 1 },
};
const EXPIRING_SOON_DAYS = 30;

// What the location is told about a document that is past due. It travels with
// the finding into the report, tracker, checklist and both emails.
export const OUTDATED_NOTE = "Please add the most recent documentation.";
// Does a finding's text say a document is outdated? The follow-up tracker comes
// back as plain text, and one exported before OUTDATED_NOTE only has the flag.
export const saysOutdated = text => String(text || "").includes(OUTDATED_NOTE)
  || /\((Overdue|Expired|Only one in the last 12 months)\)|— EXPIRED/.test(String(text || ""));

export function dateSpecs(item) {
  return (item.dates || []).map((d, i) => {
    const spec = typeof d === "string" ? { freq: d } : d;
    return { id: spec.id || String(i), label: spec.label || FREQ[spec.freq].label, freq: spec.freq, slots: FREQ[spec.freq].slots, either: !!spec.either };
  });
}

export const itemDateKey = (itemKey, spec, slot) => `${itemKey}|${spec.id}|${slot}`;

const dayNumber = iso => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
const monthNumber = iso => { const [y, m] = iso.split("-").map(Number); return y * 12 + (m - 1); };
const showDate = iso => { const [y, m, d] = iso.split("-").map(Number); return `${m}/${d}/${y}`; };

export function visitIsoDate(visitDate) {
  return toIsoDate(visitDate) || toIsoDate(new Date());
}

// { level: "none" | "ok" | "soon" | "bad", text, outdated? }
//
// Months and longer are counted by calendar month, so something done any day
// in January is good through the end of the following January — which is how
// the forms are scheduled ("completed January and July").
export function dateStatus(spec, values, visitDate) {
  const dates = [...new Set(values.filter(Boolean))].sort().reverse();
  if (!dates.length) return { level: "none", text: "" };
  const ref = visitIsoDate(visitDate);

  if (spec.freq === "expires") {
    const left = dayNumber(dates[0]) - dayNumber(ref);
    if (left < 0) return { level: "bad", text: "Expired", outdated: true };
    if (left <= EXPIRING_SOON_DAYS) return { level: "soon", text: "Expires within 30 days" };
    return { level: "ok", text: "Current" };
  }

  if (dates[0] > ref) return { level: "bad", text: "Date is after the visit date" };
  const months = monthNumber(ref) - monthNumber(dates[0]);
  const overdue = { level: "bad", text: "Overdue", outdated: true };
  const ok = { level: "ok", text: "Current" };
  switch (spec.freq) {
    case "weekly":    return dayNumber(ref) - dayNumber(dates[0]) > 7 ? overdue : ok;
    case "monthly":   return months > 1 ? overdue : ok;
    case "quarterly": return Math.floor(monthNumber(ref) / 3) - Math.floor(monthNumber(dates[0]) / 3) > 1 ? overdue : ok;
    case "annual":    return months > 12 ? overdue : ok;
    case "semiannual": {
      const recent = dates.filter(d => monthNumber(ref) - monthNumber(d) <= 12).length;
      if (recent >= 2) return ok;
      return recent === 1 ? { level: "bad", text: "Only one in the last 12 months", outdated: true } : overdue;
    }
    default: return { level: "ok", text: "" }; // asNeeded, recorded
  }
}

// Everything the UI and the reports need about one item's dates.
export function itemDateInfo(item, itemKey, itemDates, visitDate) {
  const rows = dateSpecs(item).map(spec => {
    const values = Array.from({ length: spec.slots }, (_, n) => itemDates?.[itemDateKey(itemKey, spec, n)] || "");
    return { spec, values, status: dateStatus(spec, values, visitDate) };
  });
  // "Smoke alarm checks OR suppression inspection": one that's current is enough.
  const either = rows.filter(r => r.spec.either);
  if (either.some(r => r.status.level === "ok" || r.status.level === "soon"))
    either.forEach(r => { if (r.status.outdated) r.status = { level: "ok", text: "" }; });
  const filled = rows.filter(r => r.status.level !== "none");
  return {
    rows,
    flagged: filled.some(r => r.status.level === "bad"),
    outdated: filled.some(r => r.status.outdated),
    // "Last completed: 7/8/2025 (Overdue. Please add the most recent
    // documentation.)" — carried into reports, the
    // follow-up tracker, checklists and emails alongside the comment.
    text: filled.map(({ spec, values, status }) => {
      const list = values.filter(Boolean).sort().reverse().map(showDate).join(", ");
      const flag = status.level === "bad" || status.level === "soon" ? ` (${status.text}${status.outdated ? `. ${OUTDATED_NOTE}` : ""})` : "";
      return `${spec.label}: ${list}${flag}`;
    }).join("; "),
  };
}

// ── Answering N for an outdated document ────────────────────────────────────
// What the item was answered before a date marked it N, kept in itemDates so it
// survives a reload. "off" rather than blank: a blank never overwrites another
// device's copy when a visit is merged.
export const autoKey = itemKey => `${itemKey}|auto`;
export const isAutoMarked = (itemKey, itemDates) => ["yes", "pending"].includes(itemDates?.[autoKey(itemKey)]);

// The answer an item should have once its dates change, and the marker to store
// with it, or null to leave the answer alone. A date that turns out current
// (a typo fixed, the second OP 512 date added) puts the earlier answer back,
// unless a comment was written: then the N is the specialist's own.
export function autoAnswer(item, itemKey, itemDates, visitDate, state, comment) {
  const info = itemDateInfo(item, itemKey, itemDates, visitDate);
  // A year still being typed reads as 0002, 0020, 0202.
  if (info.rows.some(r => r.values.some(v => v && v < "2000"))) return null;
  if (info.outdated) return state === "no" || state === "na" ? null : { state: "no", marker: state === "yes" ? "yes" : "pending" };
  if (!isAutoMarked(itemKey, itemDates)) return null;
  const restore = state === "no" && !String(comment || "").trim();
  return { state: restore ? (itemDates[autoKey(itemKey)] === "yes" ? "yes" : null) : state, marker: "off" };
}
