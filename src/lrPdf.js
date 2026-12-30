// Reads the OP 541 PDF the Location Readiness Power App saves into the same
// sections the OP 541 Excel upload produces.
//
// The report has no Yes/No column. Each section ("OP 541 — Facility / Overall
// Facility") lists the questions the location marked No under "Items requiring
// corrective action", then the Yes ones under "Compliant items" in two columns,
// and prints its own totals (✓ 14 ✗ 12). Questions keep their form number, so
// one listed in neither place shows up as a gap in the numbering. Every section
// is checked against its printed totals, and whatever can't be settled is
// reported rather than guessed. If the report layout changes in the Power App,
// this has to change with it.
import {
  FACILITY_REVIEW_SECTIONS, WAREHOUSE_REVIEW_SECTIONS, VEHICLE_SECTIONS,
} from "./readinessForms";

const SECTION = /^OP 541\b[^A-Za-z]*(.+?)\s*\/\s*([^/✓✗]+?)\s*(?:[✓✗].*)?$/;
const ITEM = /^[^A-Za-z0-9"']*(\d{1,2})\.\s+(.*)$/;
// The first two are what the report prints today; the others are here so a
// block added for them later is read as what it says.
const BLOCKS = [
  [/^items requiring corrective action/i, "N"],
  [/^compliant items/i, "Y"],
  [/^(items marked )?(n\/a|not applicable)( items)?\b/i, "N/A"],
  [/^(items )?(not answered|unanswered)( items)?\b/i, ""],
];

const squash = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const slug = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Thrown with a message meant for the specialist. */
export class LrPdfError extends Error {}

function knownSections(unit) {
  if (/warehouse/i.test(unit)) return Object.values(WAREHOUSE_REVIEW_SECTIONS);
  if (/^facility/i.test(unit)) return Object.values(FACILITY_REVIEW_SECTIONS);
  return Object.values(VEHICLE_SECTIONS);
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

// One Yes / No / N/A block's lines -> [{ n, text }]. Items can sit in two
// columns, so each column is read down on its own.
function blockItems(lines) {
  const starts = lines.flatMap(l => cells(l)).filter(c => ITEM.test(c.text)).map(c => c.x);
  const second = Math.min(...starts.filter(x => x > Math.min(...starts) + 100));
  const out = [];
  [p => p.x < second - p.size * 1.5, p => p.x >= second - p.size * 1.5].forEach(inColumn => {
    let item = null;
    lines.forEach(line => {
      const text = joinParts(line.parts.filter(inColumn));
      if (!text) return;
      const start = text.match(ITEM);
      if (start && (!item || Number(start[1]) > item.n)) out.push(item = { n: Number(start[1]), text: start[2] });
      else if (item) item.text += ` ${text}`;
    });
  });
  return out;
}

// { title, blocks, counts } -> { items, unread } in form order. Every question
// this app knows is included even when its answer isn't settled, so the
// specialist can still answer it on site.
function readSection(section, known) {
  const questions = (known?.items || []).map((q, i) => ({ ...q, n: i + 1, squashed: squash(q.label) }));
  const byNumber = new Map();
  const unread = [];
  section.blocks.forEach(block => blockItems(block.lines).forEach(raw => {
    const [, before, policy = "", after = ""] = raw.text.match(/^(.*?)\s*(?:Policy Reference:\s*(\d[\d.]*)\s*(.*))?$/);
    const read = squash(before);
    // The number and wording should agree. If only the wording is known, the
    // form was renumbered; if neither, the question is new or reworded.
    const q = questions.find(q => q.n === raw.n && read.startsWith(q.squashed)) || questions.find(q => q.squashed === read);
    // Anything after a known question's own words is a note.
    let note = after;
    if (q && !policy && read.length > q.squashed.length) {
      let seen = 0, end = 0;
      while (seen < q.squashed.length) { if (/[a-z0-9]/i.test(before[end])) seen++; end++; }
      note = before.slice(end).replace(/^[^A-Za-z0-9]+/, "");
    }
    if (byNumber.has(raw.n)) { unread.push(`${before} (listed twice)`); return; }
    byNumber.set(raw.n, {
      id: q?.id || slug(before), policy: policy.replace(/\.$/, ""), text: q ? q.label : before,
      locAns: block.answer, locComment: note.replace(/^(note|comment)s?:\s*/i, "").trim(),
    });
  }));

  const tally = a => [...byNumber.values()].filter(i => i.locAns === a).length;
  const { yes, no, na, blank } = section.counts;
  if ((yes != null && yes !== tally("Y")) || (no != null && no !== tally("N"))) {
    unread.push(`the PDF's totals (${yes ?? "?"} Yes, ${no ?? "?"} No) don't match what was read (${tally("Y")} Yes, ${tally("N")} No)`);
  }

  // Questions listed under neither Yes nor No. The section's own N/A or
  // unanswered count settles them when it accounts for all of them.
  const listed = new Set([...byNumber.values()].map(i => i.id));
  const gaps = questions.filter(q => !byNumber.has(q.n) && !listed.has(q.id));
  const naLeft = (na || 0) - tally("N/A"), blankLeft = (blank || 0) - tally("");
  const settled = gaps.length === naLeft && blankLeft <= 0 ? "N/A" : gaps.length === blankLeft && naLeft <= 0 ? "" : null;
  gaps.forEach(q => {
    if (settled == null) unread.push(q.label);
    byNumber.set(q.n, { id: q.id, policy: /^\d/.test(q.id) ? q.id.replace(/[a-z]$/, "") : "", text: q.label, locAns: settled || "", locComment: "" });
  });
  return { items: [...byNumber].sort((a, b) => a[0] - b[0]).map(([, item]) => item), unread };
}

/**
 * pages: one array per page of { str, x, y, width, size }.
 * Returns { sections, vehicleInfo, info, unread }, where unread lists what
 * the specialist should check in the PDF.
 */
export function parseLrReport(pages) {
  const lines = pages.flatMap(pageLines);
  if (lines.length === 0) {
    throw new LrPdfError("This PDF has no readable text, so it's probably a scan or a photo. Use the PDF the Location Readiness app saved.");
  }
  const texts = lines.map(l => joinParts(l.parts));
  const other = texts.slice(0, 3).join(" ").match(/\b(OP 512|JC 427|OP 541T)\b/);
  if (other) throw new LrPdfError(`This is the location's ${other[1]}, not an OP 541. Only the OP 541 can be used here.`);
  const first = texts.findIndex(t => SECTION.test(t));
  if (first < 0) {
    throw new LrPdfError("This doesn't look like an OP 541 from the Location Readiness app. No OP 541 questions were found in it.");
  }

  // The header is a grid: each value sits under its label.
  const headCells = lines.slice(0, first).map(cells);
  const headLabel = /^(submitted|status|region approval|final approval|accreditation specialist|reporting period|location \(|city \/ state|sections needing|visit|on-?site)/i;
  const under = label => {
    for (let i = 0; i < headCells.length - 1; i++) {
      const cell = headCells[i].find(c => label.test(c.text));
      const value = cell && headCells[i + 1].find(c => Math.abs(c.x - cell.x) < 5)?.text;
      // An empty box leaves the next label underneath instead.
      if (value && !(headLabel.test(value) && !/\d/.test(value))) return value;
    }
    return "";
  };
  const dateIn = text => text.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/)?.[0] || "";
  const info = {
    lawson: texts.slice(0, first).join(" ").match(/Lawson #\s*(\d+)/)?.[1] || "",
    location: under(/^location \(/i),
    city: under(/^city \/ state/i),
    period: under(/^reporting period$/i),
    submitted: dateIn(under(/^submitted$/i)),
    rejected: /^rejected/i.test(under(/^status$/i)),
    // Only on reports for a specialist's visit, if the app prints them.
    visitDate: dateIn(under(/^(on-?site )?(visit date|date of (on-?site )?visit)$/i)),
    specialist: under(/^(visited by|visit (completed|done) by|on-?site specialist)$/i).replace(/^.*\d{4} by /, "")
      || under(/^accreditation specialist$/i),
    notes: "",
  };

  const units = []; // { name, driver, sections }
  let section = null;
  for (let i = first; i < lines.length; i++) {
    const text = texts[i];
    const start = text.match(SECTION);
    if (start) {
      const [, name, title] = start;
      let unit = units.filter(u => u.name === name).pop();
      // The same unit # twice is two vehicles: its sections start over.
      if (unit && unit.sections.some(s => s.title === title)) unit = null;
      if (!unit) units.push(unit = { name, driver: "", sections: [] });
      unit.sections.push(section = { unit, title, counts: {}, blocks: [] });
    }
    const answer = BLOCKS.find(([heading]) => heading.test(text));
    if (answer && !ITEM.test(text)) { section.blocks.push({ answer: answer[1], lines: [] }); continue; }
    if (section.blocks.length > 0) {
      if (/^((form|additional|location) )?(notes|comments)$/i.test(text)) { info.notes = texts.slice(i + 1).join("\n"); break; }
      section.blocks[section.blocks.length - 1].lines.push(lines[i]);
      continue;
    }
    const count = mark => { const m = text.match(mark); return m ? Number(m[1]) : undefined; };
    const found = { yes: count(/✓\s*(\d+)/), no: count(/✗\s*(\d+)/), na: count(/N\/A:?\s*(\d+)/), blank: count(/\?\s*(\d+)/) };
    Object.entries(found).forEach(([k, v]) => { if (v != null) section.counts[k] = v; });
    const driver = text.match(/^Driver:\s*([^✓✗]*)/i);
    if (driver) section.unit.driver = driver[1].trim();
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
  let answered = 0;
  const sections = units.flatMap(unit => {
    // "Unit # 4471" is also what the Excel upload calls a vehicle, and what
    // the rest of the app looks for.
    const known = knownSections(unit.name);
    const sheetLabel = unique(/^facility$/i.test(unit.name) ? "Facility Review" : unit.name, usedLabels, (l, n) => `${l} (${n})`);
    if (/^(unit|vehicle)/i.test(unit.name)) {
      vehicleInfo[sheetLabel] = { pstName: unit.driver, vehicleNum: unit.name.match(/unit\s*#?\s*([^)]+)/i)?.[1].trim() || "" };
    }
    const absent = known.filter(k => !unit.sections.some(s => squash(s.title) === squash(k.title)));
    absent.forEach(k => unread.push(`${sheetLabel}: the ${k.title} section isn't in the PDF`));
    const order = s => { const at = known.findIndex(k => squash(k.title) === squash(s.title)); return at < 0 ? known.length : at; };
    return [...unit.sections, ...absent.map(k => ({ title: k.title, counts: {}, blocks: [], absent: true }))]
      .sort((a, b) => order(a) - order(b))
      .map(s => {
        const read = readSection(s, known[order(s)]);
        if (!s.absent) read.unread.forEach(text => unread.push(`${sheetLabel} / ${s.title}: ${text}`));
        answered += read.items.filter(i => i.locAns).length;
        return {
          sheetLabel, label: s.title.toUpperCase(),
          items: read.items.map(({ id, ...item }) => ({
            // Named after the question, not its position, so a newer PDF with a
            // vehicle or question added can't shift answers onto the wrong row.
            key: unique(`lr-${slug(sheetLabel)}-${slug(id)}`, usedKeys, (k, n) => `${k}-${n}`), ...item,
          })),
        };
      });
  });
  if (answered === 0) throw new LrPdfError("The answers in this PDF couldn't be read.");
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
