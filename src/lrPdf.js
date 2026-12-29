// Reads an OP 541 PDF saved by the Location Readiness Power App into the same
// sections the OP 541 Excel upload produces.
//
// The app builds the PDF from one HTML report: a title, a location line, then
// per unit (Facility Review, Offsite Warehouse, each Vehicle) a heading and a
// table of [policy #, question, answer] rows under section bands. PDF text has
// no table in it, only positioned words, so the three columns are found from
// where text starts, wrapped question lines are put back together, and each
// answer goes to the question it sits beside. An answer may line up with the
// first line of a wrapped question or with its middle, depending on what made
// the PDF. If the report layout changes in the Power App (the "REPORT HTML"
// block), this has to change with it.
import {
  FACILITY_REVIEW_SECTIONS, WAREHOUSE_REVIEW_SECTIONS, VEHICLE_SECTIONS,
} from "./readinessForms";

const ANSWERS = { yes: "Y", no: "N", "n/a": "N/A", "not answered": "" };
// Brackets are optional: some fonts lose punctuation in the PDF text.
const UNIT = /^(Facility Review|Offsite Warehouse|Vehicle \d+)(?:\s*\(?\s*Unit ([^)]+?)\s*\)?)?$/i;

const squash = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const slug = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Thrown with a message meant for the specialist. */
export class LrPdfError extends Error {}

function knownSections(unitLabel) {
  if (/^vehicle/i.test(unitLabel)) return Object.values(VEHICLE_SECTIONS);
  if (/^offsite/i.test(unitLabel)) return Object.values(WAREHOUSE_REVIEW_SECTIONS);
  return Object.values(FACILITY_REVIEW_SECTIONS);
}

// Words that share a baseline, left to right.
function pageLines(items) {
  const lines = [];
  items.filter(i => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x).forEach(i => {
    const line = lines.find(l => Math.abs(l.y - i.y) < i.size * 0.3);
    if (line) line.parts.push(i); else lines.push({ y: i.y, parts: [i] });
  });
  lines.forEach(l => l.parts.sort((a, b) => a.x - b.x));
  return lines;
}

// Some PDF writers emit whole phrases, others single letters: only a visible
// gap between two pieces counts as a space.
function joinParts(parts) {
  let out = "", end = null;
  parts.forEach(p => {
    if (end != null && p.x - end > p.size * 0.12) out += " ";
    out += p.str;
    end = p.x + p.width;
  });
  // Fonts without a text mapping for a character give a control or
  // private-use code instead (seen for brackets and dashes).
  return out.replace(/[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff\ufffd]/g, " ").replace(/\s+/g, " ").trim();
}

// The pieces of a line that a wide gap separates: table cells, mostly.
function cells(line) {
  const out = [];
  line.parts.forEach((p, i) => {
    const prev = line.parts[i - 1];
    if (!prev || p.x - (prev.x + prev.width) > p.size * 0.45) out.push([]);
    out[out.length - 1].push(p);
  });
  return out.map(parts => ({ x: parts[0].x, text: joinParts(parts) }));
}

function mostCommonX(xs) {
  const counts = new Map();
  xs.forEach(x => { const k = Math.round(x / 2); counts.set(k, (counts.get(k) || 0) + 1); });
  const best = [...counts].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] * 2 : null;
}

// One unit's lines -> { sections, unread }. Tables size their columns
// separately, so the columns are worked out per unit.
function parseUnit(unit) {
  const known = knownSections(unit.label);
  const titles = new Map(known.map(s => [squash(s.title), s.title]));
  const questions = known.flatMap(s => s.items).map(q => ({ ...q, squashed: squash(q.label) }));
  const lineCells = unit.lines.map(cells);
  const allCells = lineCells.flat();
  const answerX = mostCommonX(allCells.filter(c => c.text.toLowerCase() in ANSWERS).map(c => c.x));
  if (answerX == null) return { sections: [], unread: questions.map(q => q.label) };
  // From the policy #s and headings, so a page header or footer set further
  // out doesn't count as the table's edge.
  const left = mostCommonX(allCells.filter(c => titles.has(squash(c.text)) || /^\d+(\.\d+)+[a-z]?$/.test(c.text)).map(c => c.x))
    ?? Math.min(...allCells.map(c => c.x));
  const size = unit.lines[0].parts[0].size;
  const labelX = mostCommonX(allCells.filter(c => c.x > left + size && c.x < answerX - 4).map(c => c.x)) ?? left;

  // Sort every line's words into the three columns.
  const bands = [];  // section headings: { at, label }
  const labels = []; // question text: { at, page, y, text }
  const side = [];   // policy #s and answers: { page, y, kind, text }
  unit.lines.forEach((line, at) => {
    if (line.parts[0].x < left - size) return; // page header or footer
    const text = joinParts(line.parts);
    if (line.parts[0].x < left + size) {
      const title = titles.get(squash(text));
      // Or a heading this app doesn't know yet (a section added to the form).
      const looksLikeHeading = lineCells[at].length === 1 && /^[A-Z]/.test(text) && !/^Page \d/.test(text);
      if (title || looksLikeHeading) { bands.push({ at, label: title || text }); return; }
    }
    const column = (from, to) => joinParts(line.parts.filter(p => p.x >= from - 4 && p.x < to - 4));
    const { page, y } = line;
    const code = column(-Infinity, labelX), label = column(labelX, answerX), answer = column(answerX, Infinity);
    if (code) side.push({ page, y, kind: "code", text: code });
    if (label) labels.push({ at, page, y, text: label });
    // "Not answered" can wrap, even onto the next page: "Not" alone settles it.
    if (answer && !/^answered$/i.test(answer)) side.push({ page, y, kind: "answer", text: /^not$/i.test(answer) ? "Not answered" : answer });
  });

  // Put wrapped questions back together. This app's own question list settles
  // where one ends; for a question it doesn't know, wrapped lines sit closer
  // together than rows do.
  const gap = i => (labels[i].page === labels[i - 1].page ? labels[i - 1].y - labels[i].y : Infinity);
  const tightest = Math.min(...labels.slice(1).map((_, i) => gap(i + 1)));
  const rows = [];
  labels.forEach((line, i) => {
    const row = rows[rows.length - 1];
    const headingBetween = row && bands.some(b => b.at > labels[i - 1].at && b.at < line.at);
    if (row && !headingBetween) {
      const joined = squash(row.text + line.text);
      const continues = questions.some(q => q.squashed.startsWith(joined));
      const complete = questions.some(q => q.squashed === squash(row.text));
      if (continues || (!complete && gap(i) < tightest * 1.1)) {
        row.text += ` ${line.text}`;
        row.lines.push(line);
        return;
      }
    }
    rows.push({ at: line.at, text: line.text, lines: [line], code: "", answer: "" });
  });

  // Each policy # and answer belongs to the row it sits beside.
  const distance = (row, s) => {
    const ys = row.lines.filter(l => l.page === s.page).map(l => l.y);
    if (ys.length === 0) return Infinity;
    if (s.y <= Math.max(...ys) && s.y >= Math.min(...ys)) return 0;
    return Math.min(...ys.map(y => Math.abs(y - s.y)));
  };
  side.forEach(s => {
    let best = null, bestDistance = size * 2;
    rows.forEach(row => { const d = distance(row, s); if (d < bestDistance) { best = row; bestDistance = d; } });
    if (best) best[s.kind] += (s.kind === "answer" && best.answer ? " " : "") + s.text;
  });

  const sections = [], unread = [], seen = new Set();
  rows.forEach(row => {
    // Prefer this app's wording for a question it knows, so a lost bracket or
    // space doesn't make it look like a different question.
    const text = squash(row.text);
    const match = questions.find(q => q.squashed === text && q.id === row.code)
      || questions.find(q => q.squashed === text)
      || questions.find(q => q.id === row.code && text.startsWith(q.squashed));
    const label = match ? match.label : row.text;
    // By policy # too: a question reworded in the Power App is still there.
    seen.add(match ? match.id : row.code);
    const answer = row.answer.toLowerCase();
    // Without a readable answer it's reported, never guessed.
    if (!(answer in ANSWERS)) { if (match || row.code) unread.push(label); return; }
    const heading = bands.filter(b => b.at < row.at).pop();
    const current = sections[sections.length - 1];
    const section = current && current.heading === heading ? current : { heading, label: heading ? heading.label : "", items: [] };
    if (section !== current) sections.push(section);
    section.items.push({ code: match ? match.id : row.code, text: label, locAns: ANSWERS[answer] });
  });
  questions.forEach(q => { if (!seen.has(q.id)) unread.push(q.label); });
  return { sections, unread };
}

/**
 * pages: one array per page of { str, x, y, width, size }.
 * Returns { sections, vehicleInfo, info, unread }, where unread lists the
 * questions that were missing or whose answer couldn't be read.
 */
export function parseLrReport(pages) {
  const lines = pages.flatMap((items, page) => pageLines(items).map(l => ({ ...l, page })));
  if (lines.length === 0) {
    throw new LrPdfError("This PDF has no readable text, so it's probably a scan or a photo. Use the PDF the Location Readiness app saved.");
  }
  const texts = lines.map(l => joinParts(l.parts));
  const other = texts.slice(0, 5).map(t => t.match(/^(OP 512|JC 427)\b/)).find(Boolean);
  if (other) throw new LrPdfError(`This is the location's ${other[1]}, not an OP 541. Only the OP 541 is compared on this tab.`);

  const firstUnit = texts.findIndex(t => UNIT.test(t));
  const head = texts.slice(0, Math.max(firstUnit, 0)).join(" ");
  if (firstUnit < 0 || !/OP 541\b/.test(head)) {
    throw new LrPdfError("This doesn't look like an OP 541 from the Location Readiness app. No OP 541 questions were found in it.");
  }
  const info = {
    lawson: head.match(/Lawson #\s*(\d+)/)?.[1] || "",
    submitted: head.match(/Submitted (\d{1,2}\/\d{1,2}\/\d{4})/)?.[1] || "",
    rejected: /Status:\s*Rejected/.test(head),
    notes: "",
  };

  const units = [];
  for (let i = firstUnit; i < lines.length; i++) {
    const match = texts[i].match(UNIT);
    if (match) { units.push({ label: match[1], number: (match[2] || "").trim(), driver: "", lines: [] }); continue; }
    if (texts[i] === "Notes") { info.notes = texts.slice(i + 1).join("\n"); break; }
    const unit = units[units.length - 1];
    const driver = unit.lines.length === 0 && texts[i].match(/^Driver:\s*(.*?)\s*·?\s*Unit #:\s*(.*)$/i);
    if (driver) { unit.driver = driver[1]; unit.number = unit.number || driver[2].trim(); continue; }
    unit.lines.push(lines[i]);
  }

  const vehicleInfo = {};
  const usedLabels = new Set(), usedKeys = new Set();
  const unread = [];
  const unique = (name, used, join) => {
    let out = name;
    for (let n = 2; used.has(out); n++) out = join(name, n);
    used.add(out);
    return out;
  };
  const sections = units.filter(u => u.lines.length > 0).flatMap(unit => {
    // "Unit # 4471" is what the Excel upload calls a vehicle, and what the
    // rest of the app looks for.
    const sheetLabel = unique(unit.number ? `Unit # ${unit.number}` : unit.label, usedLabels, (l, n) => `${l} (${n})`);
    if (/^vehicle/i.test(unit.label)) vehicleInfo[sheetLabel] = { pstName: unit.driver, vehicleNum: unit.number };

    const parsed = parseUnit(unit);
    parsed.unread.forEach(text => unread.push(`${sheetLabel}: ${text}`));
    return parsed.sections.map(s => ({
      sheetLabel, label: s.label.toUpperCase(),
      items: s.items.map(i => ({
        // Named after the question, not its position, so a newer PDF with a
        // vehicle or question added can't shift answers onto the wrong row.
        key: unique(`lr-${slug(sheetLabel)}-${slug(i.code || i.text)}`, usedKeys, (k, n) => `${k}-${n}`),
        // The letter on "2.4.13a" is the Power App's own; the policy is 2.4.13.
        policy: /^\d/.test(i.code) ? i.code.replace(/[a-z]$/, "") : "",
        text: i.text, locAns: i.locAns, locComment: "",
      })),
    }));
  });
  const count = sections.reduce((n, s) => n + s.items.length, 0);
  if (unread.length >= count) throw new LrPdfError("Most of the answers in this PDF couldn't be read.");
  return { sections, vehicleInfo, info, unread };
}

/** Text and positions of every page. `pdfjs` is passed in so it can load on demand. */
export async function readPdfPages(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  try {
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent();
      pages.push(items.filter(i => i.str).map(i => ({
        str: i.str, x: i.transform[4], y: i.transform[5], width: i.width,
        size: Math.hypot(i.transform[2], i.transform[3]) || i.height || 10,
      })));
    }
    return pages;
  } finally {
    await doc.destroy();
  }
}
