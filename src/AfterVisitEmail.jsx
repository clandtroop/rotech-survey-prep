import { useState } from "react";
import { T, cardStyle, Icon, metaLabel, metaField, btnPrimary, btnOutline } from "./theme";
import { siteTypeOf } from "./transfill";
import { saysOutdated } from "./checklistDates";
import {
  clean, esc, paragraphsHtml, outdatedBoxHtml, infoGridHtml, signatureHtml, EmailOutputCard,
  findingText, TextBlock, FindingRow, CustomRow, AddCustomButton, PickerCategory, AddCategoryRow,
  linkBtn, smallBtn, checkbox,
} from "./emailKit";

// ─── AFTER VISIT EMAIL ───────────────────────────────────────────────────────
// The email the location manager receives right after the on-site visit: a
// short greeting, what is attached, the handful of findings the specialist
// wants treated as top priorities, and the Follow-Up Teams call date.
//
// Its input is the visit that is open in the app. Every "Issue" finding is
// offered in a picker, grouped by area, and NOTHING starts ticked: the full
// list already travels in the attached reports, so the email carries only what
// the specialist deliberately chooses to call out. Each ticked finding starts
// from its checklist wording plus the visit comment and can be rewritten —
// checklist text reads as a requirement ("…current and complete"), and the
// email wants a finding.
//
// Unlike the Follow-Up Call email, this one saves its draft: the picks, rewritten
// wording, custom items and paragraph edits live on the visit document
// (visit.afterVisitEmail) so they survive leaving the screen, reopening the
// visit, or picking it up on another device. Like the other emails it is never
// sent by the application — it goes to Outlook by copy and paste.
//
// Above the priorities the email repeats the Survey Prep Report's Total
// Compliant / Total Issues tiles and its Follow-Up Checklist reminder; below
// them it carries the checklist link, and the screen nags until that link has
// been generated for the visit (it lives in followUpChecklists/<visitId>).
//
// Grouping: checklist binders collapse into one "Binders" category shown last,
// as a single paragraph pointing at the binder guide/report by default (the
// template's convention) or as individual items. OP 541 / 541T findings group
// under their section header (OVERALL FACILITY, WAREHOUSE SPACE, …), vehicle
// sheets by unit, patient-visit forms by form, and personnel by file type.
// The finding list itself is built in App.jsx (buildAfterVisitFindings), next
// to the checklist data it reads.
// ─────────────────────────────────────────────────────────────────────────────

export const BINDERS = "Binders";

// The Survey Prep Report carries the findings; the two guides are references
// for organising the binders and the warehouse.
const ATTACHMENTS = [
  { key: "reports",        label: "Survey Prep Report" },
  { key: "binderGuide",    label: "OP 840 Location Binder Guide" },
  { key: "warehouseGuide", label: "Warehouse Organization Guide" },
];
const DEFAULT_ATTACH = { reports: true, binderGuide: true, warehouseGuide: true };

// A virtual prep visit covers the same ground as an on-site one, split across a
// week of Teams calls. The split is the same at every location, so the email can
// name the session rather than make the specialist type it, and the manager can
// see where they are in the week.
//
// PST and clinician ride-alongs are deliberately absent: they cannot be observed
// over Teams. Arranging and completing them is the location manager's own
// responsibility, which is what the reminder this email can carry is for.
export const SESSIONS = [
  "Vehicles / Warehouse & Facility Review",
  "Personnel Record Review",
  "EMR Audit Review",
  "Binders & Documentation Review",
];
const MIN_SESSIONS = 3;

// The EMR audit is run outside the app, so that session has no findings in the
// visit to pick from — its category is offered empty, to be typed into. Held as
// an index so renaming the session above keeps the two in step.
//
// Typed items reach the manager in this email only: they are not visit findings,
// so they do not appear on the Follow-Up Checklist, in the tracker, or in the
// Follow-Up Call email's corrected count. That is deliberate for now — EMR is
// closed out outside the app too — and is what to revisit when the audit moves
// into it.
const TYPED_SESSION = 2;

const asObj = v => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

// What one email's priority block is made of. An on-site visit has a single
// bucket; a virtual prep visit has one per session, which is what lets a later
// session count what the earlier ones already sent.
function normalizeBucket(raw) {
  const x = asObj(raw);
  return {
    picked: asObj(x.picked),
    edits: asObj(x.edits),
    custom: Array.isArray(x.custom) ? x.custom : [],
    customCategories: Array.isArray(x.customCategories) ? x.customCategories : [],
    binderMode: x.binderMode === "list" ? "list" : "paragraph",
    binderParagraph: !!x.binderParagraph,
    // A week's sessions fall on different days, but the visit record carries
    // only one date. Blank falls back to the visit's.
    date: typeof x.date === "string" ? x.date : "",
  };
}

export const ONSITE = "onsite";
const clampSession = (n, count) => Math.min(Math.max(Math.round(Number(n)) || 1, 1), count);

// The stored draft is whatever the visit document carried — possibly nothing,
// possibly written by an older build — so every read goes through here.
function normalizeDraft(raw) {
  const x = asObj(raw);
  const sessionCount = Math.min(Math.max(Math.round(Number(x.sessionCount)) || SESSIONS.length, MIN_SESSIONS), SESSIONS.length);
  const visitType = x.visitType === "virtual" ? "virtual" : ONSITE;

  // A draft written before virtual prep visits existed kept one set of picks at
  // the top level. That is the on-site bucket, so an existing visit keeps its
  // email exactly as it was.
  const rawBuckets = asObj(x.buckets);
  const legacy = Object.keys(rawBuckets).length === 0 ? x : null;
  const buckets = {};
  for (const key of [ONSITE, ...SESSIONS.map((_, i) => String(i + 1))])
    buckets[key] = normalizeBucket(rawBuckets[key] ?? (key === ONSITE ? legacy : null));

  return {
    visitType,
    sessionCount,
    session: clampSession(x.session, sessionCount),
    // Defaults on for a virtual visit: the ride-alongs are the one part of the
    // prep this format cannot cover, so saying nothing is the riskier default.
    clinicianReminder: typeof x.clinicianReminder === "boolean" ? x.clinicianReminder : true,
    buckets,
    // Only the current attachment keys: a draft from the first release also
    // carries "binderReport", which no longer exists.
    attach: Object.fromEntries(Object.keys(DEFAULT_ATTACH).map(k =>
      [k, typeof asObj(x.attach)[k] === "boolean" ? x.attach[k] : DEFAULT_ATTACH[k]])),
    text: asObj(x.text),
  };
}

// Which bucket a given draft state is editing.
const bucketKeyOf = d => (d.visitType === "virtual" ? String(d.session) : ONSITE);
const activeBucket = d => d.buckets[bucketKeyOf(d)];

const isOutdated = f => saysOutdated(findingText(f));
const itemText = (f, b) => (Object.prototype.hasOwnProperty.call(b.edits, f.id) ? b.edits[f.id] : findingText(f));

// "the Glen Burnie team" rather than "the Rotech team": most locations share a
// trading name, so the city is what tells them apart (the same reason Issue
// Trends identifies sites by City, ST).
function teamName(meta) {
  return clean(meta.city).split(",")[0].trim() || clean(meta.location);
}

// Written separately from the rest because it is the one default that depends
// on the other sessions' picks, which are not known until the draft is read.
const defaultPriorSessions = n =>
  `${n} item${n === 1 ? "" : "s"} from our earlier sessions this week ${n === 1 ? "is" : "are"} still outstanding. ` +
  "Please keep working through those alongside the items above.";

// Which binder guide the location organizes against. Transfills have their own.
function binderGuideName(meta) {
  const type = siteTypeOf(meta);
  return type === "transfill" ? "OP 840T Transfill Location Binder Guide"
    : type === "both" ? "OP 840 and OP 840T Location Binder Guides" : "OP 840 Location Binder Guide";
}

function defaultTexts(meta, d, followUpDisplay, bindersOutdated) {
  const guide = binderGuideName(meta);
  const { attach } = d;
  const virtual = d.visitType === "virtual";
  const isLast = !virtual || d.session >= d.sessionCount;
  const team = teamName(meta);
  // Each attachment sentence reads naturally whichever others are ticked —
  // no "also" on the first one, and no two "I have also attached" in a row.
  const warehouseLead = attach.binderGuide
    ? "The Warehouse Organization Guide is attached as well."
    : `I have ${attach.reports ? "also " : ""}attached the Warehouse Organization Guide.`;
  const binderRefs = attach.reports && attach.binderGuide
    ? `Please refer to the attached Survey Prep Report for specific findings and corrections needed, and use the ${guide} as a reference when organizing your binders.`
    : attach.reports
      ? "Please refer to the attached Survey Prep Report for specific findings and corrections needed."
      : attach.binderGuide
        ? `Please use the attached ${guide} as a reference when organizing your binders.`
        : `Please review each binder against the ${guide} and correct the missing items prior to our Follow-Up Call.`;
  // A virtual prep visit is the same prep work delivered over a week of calls,
  // so only the wording that would be untrue changes — "our visit" when there
  // are four of them, a report that is still being added to, and a call banner
  // that has nothing to announce until the last session.
  const greeting = !virtual
    ? `It was great meeting you and the ${team ? `${team} ` : ""}team — I appreciate everyone's receptiveness during our visit.`
    : isLast
      ? `It was great working with you and the ${team ? `${team} ` : ""}team across our virtual visits this week — I appreciate everyone's receptiveness throughout.`
      : "It was great meeting with you on our virtual visit — I appreciate your receptiveness during our call. We have the rest of our calls scheduled for later this week, but I wanted to provide you with a list of items to begin working on while we continue our virtual visits.";

  return {
    salutation: "Hello,",
    greeting,
    reports: virtual && !isLast
      ? "Attached you will find the Survey Prep Report as it stands after today's session. Please ensure that it is thoroughly reviewed and that corrective action is taken on every area of non-compliance."
      : `Attached you will find the Survey Prep Report completed during our ${virtual ? "virtual visits" : "visit"}. Please ensure that it is thoroughly reviewed and that corrective action is taken on every area of non-compliance prior to our Follow-Up Call.`,
    binderGuide: `I have ${attach.reports ? "also " : ""}attached the ${guide} for reference as you organize your binders.`,
    warehouseGuide: `${warehouseLead} Please review this with your team and ensure you are utilizing your space efficiently while remaining compliant with the standards outlined.`,
    priorityIntro: "The following items require your immediate attention and should be treated as top priorities:",
    outdated: "Some of the documents we reviewed are outdated. Please add the most recent documentation for each one and have it ready to show me during our Follow-Up Call.",
    binders: `Each binder reviewed has missing ${bindersOutdated ? "or outdated items. Please add the most recent documentation wherever a document is out of date." : "items."} ${binderRefs}`,
    checklistNote: "Use this checklist to mark items off as you correct them before our Follow-Up Call.",
    clinicianReminder: "Your PST and Clinician visits are the location's responsibility. If they have not been completed yet, please get them scheduled and completed — they need to be done before your survey window opens.",
    encouragement: "I know this is a lot to work through, and I have full confidence in your team's ability to get these items corrected. Addressing these findings proactively is what separates a well-prepared location from one that is caught off guard — and you have the opportunity to be in a great position before your survey.",
    followup: isLast ? followUpDisplay || "" : "",
    followupNote: "A calendar invite has already been sent. Please have Teams available on your phone, as I will want to do a walkthrough of the location, warehouse, and vehicle, as well as review any updated documentation at that time.",
    closing: "Please don't hesitate to reach out with any questions as you work through these items. I'm happy to support you along the way.",
  };
}

// Findings in their arrival order, then the specialist's own categories, with
// Binders always last — that is where the template puts it.
function groupCategories(findings, b, lead = []) {
  const order = [];
  const byName = {};
  const ensure = name => {
    if (!byName[name]) { byName[name] = { name, findings: [], custom: [] }; order.push(name); }
    return byName[name];
  };
  // A session that is typed rather than picked leads, so it is not buried under
  // the categories this session is not about.
  lead.forEach(ensure);
  findings.forEach(f => ensure(f.category).findings.push(f));
  b.customCategories.forEach(ensure);
  b.custom.forEach(c => ensure(c.category).custom.push(c));
  const names = order.filter(n => n !== BINDERS);
  if (byName[BINDERS]) names.push(BINDERS);
  return names.map(n => byName[n]);
}

function buildBlocks(categories, b, txt) {
  const blocks = [];
  for (const cat of categories) {
    if (cat.name === BINDERS && b.binderMode === "paragraph") {
      if (b.binderParagraph && clean(txt("binders"))) blocks.push({ name: BINDERS, type: "prose", text: txt("binders") });
      continue;
    }
    const items = [
      ...cat.findings.filter(f => b.picked[f.id]).map(f => itemText(f, b)),
      ...cat.custom.map(c => c.text),
    ].filter(t => clean(t));
    if (items.length) blocks.push({ name: cat.name, type: "list", items });
  }
  return blocks;
}

// How many lines a block list puts in front of the manager — a prose block
// (the Binders paragraph) counts as one.
const countListed = blocks => blocks.reduce((n, b) => n + (b.type === "list" ? b.items.length : 1), 0);

// What the earlier sessions of this week already sent. Nothing is verified
// corrected until the follow-up call, so everything raised earlier in the week
// is still outstanding — which is exactly what this counts.
function priorSessionCount(d, findings, txt) {
  if (d.visitType !== "virtual") return 0;
  let n = 0;
  for (let i = 1; i < d.session; i++) {
    const b = d.buckets[String(i)];
    if (!b) continue;
    const lead = i === TYPED_SESSION + 1 ? [SESSIONS[TYPED_SESSION]] : [];
    n += countListed(buildBlocks(groupCategories(findings, b, lead), b, txt));
  }
  return n;
}

// ─── the email ───────────────────────────────────────────────────────────────
// The After Visit Email template, with every style inlined so it survives the
// paste into Outlook. Section order and colours follow the template exactly.

function buildEmailHtml({ meta, blocks, txt, attach, signature, totals, checklistUrl, session, anyOutdated }) {
  const P = html => `<p style="font-size:14.5px;color:#24303d;margin:0 0 16px;">${html}</p>`;
  const paras = text => paragraphsHtml(text).map(P).join("");
  const lawson = clean(meta.lawson);

  const infoGrid = infoGridHtml([
    [`Location${lawson && lawson !== "other" ? ` (Lawson # ${lawson})` : ""}`, meta.location],
    ["City / State", meta.city],
    ["Accreditation Specialist", meta.specialist],
    [session.virtual ? "Session Date" : "Visit Date", session.date || meta.date],
  ]);

  const intro = [
    txt("salutation"), txt("greeting"),
    attach.reports && txt("reports"), attach.binderGuide && txt("binderGuide"), attach.warehouseGuide && txt("warehouseGuide"),
  ].filter(Boolean).map(paras).join("");

  // The Survey Prep Report's own summary tiles and reminder, repeated so the
  // email opens on the same numbers the attached report does. Left out when
  // nothing on the visit has been answered yet.
  const totalsHtml = totals && (totals.compliant || totals.issues) ? `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:20px;">
    <tr>
      <td width="50%" align="center" valign="top" style="background:#e7f4ec;border-bottom:2px solid #1d7a4d;padding:10px 12px;">
        <div style="font-size:26px;font-weight:700;line-height:1.2;color:#1d7a4d;">${totals.compliant}</div>
        <div style="font-size:11px;color:#1d7a4d;margin-top:1px;">Total Compliant</div>
      </td>
      <td width="50%" align="center" valign="top" style="background:#fbeae7;border-bottom:2px solid #c0392b;padding:10px 12px;">
        <div style="font-size:26px;font-weight:700;line-height:1.2;color:#c0392b;">${totals.issues}</div>
        <div style="font-size:11px;color:#c0392b;margin-top:1px;">Total Issues</div>
      </td>
    </tr>
  </table>
  <div style="font-size:12px;color:#5d6773;font-style:italic;margin-top:8px;">Friendly reminder: please refer back to the Follow-Up Checklist regularly and mark items off as they're completed.</div>` : "";

  const checklistHtml = clean(checklistUrl) ? `
  <div style="background:#f7f9fc;border:1px solid #dde3ea;border-radius:8px;padding:14px 20px;margin:20px 0;font-size:13.5px;">
    <div style="font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#143a63;margin-bottom:4px;">Your Follow-Up Checklist</div>
    <a href="${esc(checklistUrl)}" style="color:#143a63;font-weight:700;word-break:break-all;">${esc(checklistUrl)}</a>
    ${clean(txt("checklistNote")) ? `<div style="color:#6b7686;margin-top:4px;">${esc(txt("checklistNote"))}</div>` : ""}
  </div>` : "";

  const blockHtml = (b, last) => {
    const label = `<div style="font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#143a63;margin-bottom:8px;">${esc(b.name)}</div>`;
    const body = b.type === "prose"
      ? paragraphsHtml(b.text).map(p => `<p style="font-size:13.5px;color:#24303d;background:#f7f8fa;border:1px solid #dde3ea;border-radius:6px;padding:10px 14px;margin:0;">${p}</p>`).join("")
      : b.items.map((t, i) => `<div style="border-left:3px solid #d9534f;background:#fbeaea;border-radius:0 4px 4px 0;padding:8px 12px;margin-bottom:${i === b.items.length - 1 ? 0 : 6}px;font-size:13.5px;color:#24303d;">${esc(clean(t) ? t.trim() : "").replace(/\n/g, "<br>")}</div>`).join("");
    return `<div style="margin-bottom:${last ? 0 : 18}px;">${label}${body}</div>`;
  };

  const priority = blocks.length ? `
  <div style="background:#ffffff;border:1px solid #dde3ea;border-radius:8px;margin:20px 0;overflow:hidden;">
    <div style="background:#fdf3dc;border-bottom:1px solid #f0d68a;padding:14px 20px;font-size:14.5px;font-weight:700;color:#6b4a10;"><span style="margin-right:6px;">&#9888;&#65039;</span>${esc(txt("priorityIntro"))}</div>
    <div style="padding:18px 20px 20px;">${blocks.map((b, i) => blockHtml(b, i === blocks.length - 1)).join("")}</div>
  </div>` : "";

  const outdatedHtml = anyOutdated ? outdatedBoxHtml(txt("outdated")) : "";

  // Nothing is verified corrected until the follow-up call, so everything the
  // earlier sessions raised is still outstanding — said once, as a count, so
  // this email stays the current session's action list rather than the week's.
  const priorHtml = session.priorCount > 0 && clean(txt("priorSessions")) ? `
  <div style="background:#f7f9fc;border:1px solid #dde3ea;border-radius:8px;padding:12px 18px;margin:20px 0;font-size:13.5px;color:#24303d;">
    ${esc(txt("priorSessions"))}
  </div>` : "";

  // The one part of the prep a virtual visit cannot do: the ride-alongs are
  // the manager's to arrange, so the email asks rather than assumes.
  const clinicianHtml = session.clinicianReminder && clean(txt("clinicianReminder")) ? `
  <div style="background:#eef4fb;border-left:4px solid #0053a1;border-radius:0 8px 8px 0;padding:14px 20px;margin:20px 0;">
    <div style="font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#00468a;margin-bottom:3px;">PST &amp; Clinician Visits</div>
    <div style="font-size:14px;color:#24303d;">${esc(txt("clinicianReminder"))}</div>
  </div>` : "";

  const followup = clean(txt("followup"));
  // Without a follow-up banner between them, the encouragement and closing
  // share one card so the stack has no orphaned borders.
  const encouragement = `
  <div style="background:#ffffff;border:1px solid #dde3ea;border-radius:${followup ? "8px" : "8px 8px 0 0"};padding:24px 28px 8px;${blocks.length || outdatedHtml || checklistHtml || priorHtml || clinicianHtml ? "" : "margin-top:20px;"}">
    ${paras(txt("encouragement"))}
    ${followup ? "" : paras(txt("closing"))}
  </div>`;

  const followupHtml = followup ? `
  <div style="background:#fdf3dc;border:1px solid #f0d68a;border-radius:8px;padding:14px 20px;margin:20px 0;">
    <div style="font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#b3781a;margin-bottom:2px;">Follow-Up Teams Call Scheduled</div>
    <div style="font-size:15px;font-weight:700;color:#6b4a10;">${esc(followup)}</div>
  </div>
  <div style="background:#ffffff;border:1px solid #dde3ea;border-top:none;padding:24px 28px 8px;">
    ${paras(txt("followupNote"))}
    ${paras(txt("closing"))}
  </div>` : "";

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${esc(meta.location || "Location")} — ${session.virtual ? `Virtual Prep Visit, session ${session.number}` : "After Visit Follow-Up"}</title></head>
<body style="margin:0;padding:32px 16px;background:#eef1f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;line-height:1.55;color:#24303d;">
<div id="report" style="max-width:760px;margin:0 auto;">
  <div style="background:#143a63;color:#ffffff;border-radius:10px 10px 0 0;padding:22px 28px;">
    <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#b9cbe0;margin-bottom:4px;">Accreditation Survey Prep</div>
    <div style="font-size:26px;font-weight:700;">${session.virtual ? "Virtual Prep Visit" : "After Visit Follow-Up"}</div>
    ${session.virtual ? `<div style="font-size:13.5px;color:#b9cbe0;margin-top:6px;">Session ${session.number} of ${session.count} &middot; ${esc(session.name)}</div>` : ""}
  </div>

  ${infoGrid}

  <div style="background:#ffffff;border:1px solid #dde3ea;border-top:none;padding:24px 28px 8px;">
    ${intro}
  </div>
  ${totalsHtml}
  ${priority}
  ${outdatedHtml}
  ${priorHtml}
  ${checklistHtml}
  ${clinicianHtml}
  ${encouragement}
  ${followupHtml}
  ${signatureHtml({ name: meta.specialist, phone: signature.phone, email: signature.email })}

  <div style="text-align:center;color:#6b7686;font-size:11.5px;margin-top:22px;">Rotech Healthcare &middot; Accreditation Survey Prep</div>
</div>
</body></html>`;
}

// ─── screen ──────────────────────────────────────────────────────────────────
// The picker's rows, text blocks and category headers come from emailKit,
// shared with the Follow-Up Call email.

function Segmented({ value, options, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label}
      style={{ display: "inline-flex", border: `1.5px solid ${T.gray300}`, borderRadius: T.radius, overflow: "hidden" }}>
      {options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          style={{
            padding: "5px 12px", fontSize: 12.5, fontWeight: 600, border: "none", cursor: "pointer", fontFamily: "inherit",
            background: value === v ? T.blue600 : T.white, color: value === v ? T.white : T.gray700,
          }}>
          {text}
        </button>
      ))}
    </div>
  );
}

// Whether this visit's Follow-Up Checklist exists, and the one-click way to
// make it when it doesn't. The email's checklist box is only as good as the
// checklist behind it, so the reminder shows at the top of the screen and
// again beside the Copy button.
function ChecklistNotice({ checklist, onOpenChecklist, compact }) {
  if (!checklist) return null;
  const { status, url, busy, onGenerate } = checklist;
  const box = (tone, children, action) => {
    const [bg, fg, br] = {
      ok:   [T.successBg, T.success, T.successBorder],
      warn: [T.warningBg, T.warning, "#f0d68a"],
      info: [T.blue50, T.blue800, "#c5d9ef"],
    }[tone];
    return (
      <div role={tone === "warn" ? "alert" : "status"}
        style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap",
          background: bg, color: fg, border: `1px solid ${br}`, borderRadius: T.radius, padding: "10px 14px",
          fontSize: 13, marginBottom: compact ? 12 : 16 }}>
        <div style={{ flex: "1 1 320px", minWidth: 0 }}>{children}</div>
        {action}
      </div>
    );
  };
  const generate = label => (
    <button onClick={onGenerate} disabled={busy}
      style={{ ...btnPrimary, opacity: busy ? 0.6 : 1, cursor: busy ? "default" : "pointer" }}>
      {busy ? "Generating…" : label}
    </button>
  );

  switch (status) {
    case "exists":
      return compact ? null : box("ok",
        <><b>Follow-Up Checklist link included</b> in the email, after the priority items.
          <span style={{ display: "block", wordBreak: "break-all", color: T.gray600, marginTop: 2 }}>{url}</span></>);
    case "stale":
      return box("warn",
        <><b>The Follow-Up Checklist is out of date.</b> It was generated before this visit's findings last changed, so it
          doesn't list everything. Update it before sending — the link stays the same.</>,
        generate("Update checklist"));
    case "missing":
      return box("warn",
        <><b>The Follow-Up Checklist link hasn't been generated for this visit yet.</b> Generate it before sending so the
          location gets the link in this email.</>,
        generate("Generate checklist link"));
    case "error":
      return box("warn",
        <><b>Couldn't check for this visit's Follow-Up Checklist</b> — no connection? Generate the link to be sure it
          exists and is included in this email.</>,
        generate("Generate checklist link"));
    case "unsaved":
      return box("warn",
        <><b>Save this visit before generating its Follow-Up Checklist link.</b> Use Save Progress on the checklist, then
          come back here to generate the link.</>,
        <button onClick={onOpenChecklist} style={btnOutline}>Go to Checklist</button>);
    case "checking":
      return compact ? null : box("info", "Checking for this visit's Follow-Up Checklist…");
    default:
      return null;
  }
}

export default function AfterVisitEmail({ visit, draft, setDraft, signature, setSignature, checklist, totals, onOpenChecklist, onOpenDashboard }) {
  // place: "City, ST (Lawson)", worked out by the app from the roster.
  const { meta = {}, place = "", findings = [], followUpDisplay = "", hasVisit } = visit;
  // Transfills have no patient visits, so the PST & Clinician reminder never applies.
  const canRemindClinicians = siteTypeOf(meta) !== "transfill";
  const d = normalizeDraft(draft);
  const b = activeBucket(d);
  const virtual = d.visitType === "virtual";
  const isLast = !virtual || d.session >= d.sessionCount;
  const has = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);

  // The earlier sessions' count depends on their picks, which need the Binders
  // paragraph text to resolve — so the defaults are read once without it, the
  // count is taken, and only then does the prior-sessions line get its number.
  const baseDefaults = defaultTexts(meta, d, followUpDisplay, findings.some(f => f.category === BINDERS && isOutdated(f)));
  const priorCount = priorSessionCount(d, findings, k => (has(d.text, k) ? d.text[k] : baseDefaults[k]));
  const defaults = { ...baseDefaults, priorSessions: defaultPriorSessions(priorCount) };
  const txt = k => (has(d.text, k) ? d.text[k] : defaults[k]);

  // Null on every session but the EMR one, and on on-site visits.
  const typedCategory = virtual && d.session === TYPED_SESSION + 1 ? SESSIONS[TYPED_SESSION] : null;
  const categories = groupCategories(findings, b, typedCategory ? [typedCategory] : []);
  const blocks = buildBlocks(categories, b, txt);
  // Any outdated document on the visit, ticked or not: the attached report lists them all.
  const anyOutdated = findings.some(isOutdated);
  const checklistUrl = checklist && (checklist.status === "exists" || checklist.status === "stale") ? checklist.url : "";
  const session = {
    virtual, number: d.session, count: d.sessionCount, name: SESSIONS[d.session - 1] || "",
    date: b.date, priorCount, clinicianReminder: virtual && canRemindClinicians && d.clinicianReminder,
  };
  const html = buildEmailHtml({ meta, blocks, txt, attach: d.attach, signature, totals, checklistUrl, session, anyOutdated });
  const listedCount = countListed(blocks);

  const [collapsed, setCollapsed] = useState({});
  const [focusId, setFocusId] = useState(null);
  const [newCategory, setNewCategory] = useState("");

  // Every write goes through the normalised shape, so a draft saved by an older
  // build (or none at all) is upgraded on its first edit.
  const update = fn => setDraft(prev => fn(normalizeDraft(prev)));
  const without = (obj, k) => { const o = { ...obj }; delete o[k]; return o; };
  // Picks, rewordings and custom items belong to the session being composed;
  // attachments, wording and the session settings belong to the draft.
  const updateBucket = fn => update(x => {
    const key = bucketKeyOf(x);
    return { ...x, buckets: { ...x.buckets, [key]: fn(x.buckets[key]) } };
  });

  const togglePick = id => updateBucket(x => ({ ...x, picked: x.picked[id] ? without(x.picked, id) : { ...x.picked, [id]: true } }));
  const setPicks = (ids, on) => updateBucket(x => {
    const picked = { ...x.picked };
    ids.forEach(id => { if (on) picked[id] = true; else delete picked[id]; });
    return { ...x, picked };
  });
  const setEdit = (f, value) => updateBucket(x => ({
    ...x, edits: value === findingText(f) ? without(x.edits, f.id) : { ...x.edits, [f.id]: value },
  }));
  const resetEdit = id => updateBucket(x => ({ ...x, edits: without(x.edits, id) }));
  // An edit that lands back on the default drops the override, so the text
  // keeps following the attachments and visit details from then on.
  const setText = (k, value) => update(x => ({
    ...x, text: value === defaults[k] ? without(x.text, k) : { ...x.text, [k]: value },
  }));
  const resetText = k => update(x => ({ ...x, text: without(x.text, k) }));
  const setAttach = (k, on) => update(x => ({ ...x, attach: { ...x.attach, [k]: on } }));

  const addCustom = category => {
    const id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    setFocusId(id);
    setCollapsed(c => ({ ...c, [category]: false }));
    updateBucket(x => ({ ...x, custom: [...x.custom, { id, category, text: "" }] }));
  };
  const setCustom = (id, text) => updateBucket(x => ({ ...x, custom: x.custom.map(c => (c.id === id ? { ...c, text } : c)) }));
  const removeCustom = id => updateBucket(x => ({ ...x, custom: x.custom.filter(c => c.id !== id) }));

  const existingNames = categories.map(c => c.name.toLowerCase());
  const trimmedNew = clean(newCategory);
  const canAddCategory = trimmedNew && !existingNames.includes(trimmedNew.toLowerCase());
  const addCategory = () => {
    if (!canAddCategory) return;
    updateBucket(x => ({ ...x, customCategories: [...x.customCategories, trimmedNew] }));
    addCustom(trimmedNew);
    setNewCategory("");
  };
  const removeCategory = name => updateBucket(x => ({
    ...x,
    customCategories: x.customCategories.filter(n => n !== name),
    custom: x.custom.filter(c => c.category !== name),
  }));

  const note = (tone, children) => {
    const [bg, fg] = { warn: [T.warningBg, T.warning], info: [T.blue50, T.blue800] }[tone];
    return <div style={{ background: bg, color: fg, borderRadius: T.radius, padding: "10px 14px", fontSize: 13, marginTop: 12 }}>{children}</div>;
  };

  // A virtual prep visit is one visit record worked across a week of calls, so
  // the session lives on the draft rather than being a separate visit: one
  // report, one checklist, one tracker, and the follow-up call closes it out
  // exactly as it does after an on-site visit.
  const sessionControls = !hasVisit ? null : (
    <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${T.gray200}`,
      display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" }}>
      <div>
        <div style={metaLabel}>This visit was</div>
        <Segmented label="Visit type" value={d.visitType}
          options={[[ONSITE, "On-site"], ["virtual", "Virtual prep"]]}
          onChange={v => update(x => ({ ...x, visitType: v }))} />
      </div>
      {virtual && (
        <>
          <div style={{ flex: "1 1 260px", minWidth: 0 }}>
            <label htmlFor="av-session" style={metaLabel}>This email covers</label>
            <select id="av-session" style={metaField} value={d.session}
              onChange={e => update(x => ({ ...x, session: Number(e.target.value) }))}>
              {SESSIONS.slice(0, d.sessionCount).map((name, i) => (
                <option key={name} value={i + 1}>{`${i + 1}. ${name}`}</option>
              ))}
            </select>
          </div>
          <div style={{ width: 150 }}>
            <label htmlFor="av-session-count" style={metaLabel}>Calls this week</label>
            <select id="av-session-count" style={metaField} value={d.sessionCount}
              onChange={e => update(x => ({ ...x, sessionCount: Number(e.target.value) }))}>
              {[MIN_SESSIONS, SESSIONS.length].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div style={{ width: 180 }}>
            <label htmlFor="av-session-date" style={metaLabel}>Session date</label>
            <input id="av-session-date" style={metaField} value={b.date}
              placeholder={meta.date ? `${meta.date} (the visit's)` : "e.g. 11/19/26"}
              onChange={e => updateBucket(x => ({ ...x, date: e.target.value }))} />
          </div>
        </>
      )}
    </div>
  );

  const header = (
    <div style={{ ...cardStyle(T.blue600), padding: "20px 22px", marginBottom: 16 }}>
      <h2 style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 4px", fontSize: 19, color: T.ink }}>
        <Icon name="send" size={18} style={{ color: T.blue600 }} />
        After Visit Email
      </h2>
      <p style={{ margin: 0, fontSize: 14, color: T.gray600 }}>
        Choose which findings from the open visit to call out as top priorities. The email is composed here for you to paste into
        Outlook — nothing is sent. Your picks and edits are saved with the visit{virtual ? ", per session" : ""}.
      </p>
      {sessionControls}
    </div>
  );

  if (!hasVisit) {
    return (
      <div style={{ maxWidth: 980, margin: "0 auto", padding: "0 16px 64px" }}>
        {header}
        <div style={{ ...cardStyle(), padding: "40px 24px", textAlign: "center" }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: T.ink, marginBottom: 6 }}>No visit is open</div>
          <div style={{ fontSize: 13.5, color: T.gray600, maxWidth: 420, margin: "0 auto 18px" }}>
            The after-visit email is built from the visit you have open. Load a saved visit from the Dashboard, or fill in the checklist first.
          </div>
          <div style={{ display: "flex", gap: 9, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={onOpenDashboard} style={btnOutline}>Go to Dashboard</button>
            <button onClick={onOpenChecklist} style={btnOutline}>Go to Checklist</button>
          </div>
        </div>
      </div>
    );
  }

  const renderCategory = cat => {
    const isBinders = cat.name === BINDERS;
    const isTyped = cat.name === typedCategory;
    const paragraphMode = isBinders && b.binderMode === "paragraph";
    const ids = cat.findings.map(f => f.id);
    const pickedHere = ids.filter(id => b.picked[id]).length;
    const isCustomCategory = b.customCategories.includes(cat.name) && cat.findings.length === 0;
    const open = !collapsed[cat.name];
    const added = cat.custom.filter(c => clean(c.text)).length;
    const countLabel = paragraphMode
      ? (b.binderParagraph ? "paragraph included" : "paragraph not included")
      : isTyped
        ? `${added} added`
        : `${pickedHere + added} of ${cat.findings.length + cat.custom.length} in email`;

    const actions = (
      <>
        {isBinders && (
          <Segmented label="How binder findings appear" value={b.binderMode}
            options={[["paragraph", "Paragraph"], ["list", "List items"]]}
            onChange={v => updateBucket(x => ({ ...x, binderMode: v }))} />
        )}
        {!paragraphMode && ids.length > 1 && (
          <>
            <button onClick={() => setPicks(ids, true)} style={smallBtn}>All</button>
            <button onClick={() => setPicks(ids, false)} style={smallBtn}>None</button>
          </>
        )}
        {isCustomCategory && (
          <button onClick={() => removeCategory(cat.name)} style={{ ...smallBtn, color: T.error, borderColor: T.errorBorder }}>Remove category</button>
        )}
      </>
    );

    return (
      <PickerCategory key={cat.name} name={cat.name} countLabel={countLabel} open={open}
        onToggle={() => setCollapsed(c => ({ ...c, [cat.name]: open }))} actions={actions}>
            {paragraphMode ? (
              <>
                <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13.5, color: T.ink, cursor: "pointer", padding: "4px 10px" }}>
                  <input type="checkbox" checked={b.binderParagraph} style={{ ...checkbox, marginTop: 0 }}
                    onChange={e => updateBucket(x => ({ ...x, binderParagraph: e.target.checked }))} />
                  Include the Binders paragraph
                </label>
                {b.binderParagraph && (
                  <div style={{ padding: "0 10px 0 36px" }}>
                    <TextBlock id="av-binders" label="Binders paragraph" value={txt("binders")} rows={3}
                      overridden={has(d.text, "binders")} onChange={v => setText("binders", v)} onReset={() => resetText("binders")} />
                  </div>
                )}
                {cat.findings.length > 0 && (
                  <details style={{ padding: "4px 10px 0 36px", fontSize: 13 }}>
                    <summary style={{ cursor: "pointer", color: T.gray600 }}>Show the {cat.findings.length} binder finding{cat.findings.length === 1 ? "" : "s"} (for reference — switch to List items to pick them)</summary>
                    <ul style={{ margin: "6px 0 0", paddingLeft: 18, color: T.gray700 }}>
                      {cat.findings.map(f => (
                        <li key={f.id} style={{ marginBottom: 3 }}>
                          {f.text}{f.comment && <span style={{ color: T.gray500 }}> — {f.comment}</span>}
                          {f.source && <span style={{ color: T.gray500 }}> · {f.source}</span>}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            ) : (
              <>
                {cat.findings.map(f => (
                  <FindingRow key={f.id} f={f} checked={!!b.picked[f.id]} value={itemText(f, b)} edited={has(b.edits, f.id)}
                    onToggle={() => togglePick(f.id)} onEdit={v => setEdit(f, v)} onReset={() => resetEdit(f.id)} />
                ))}
                {isTyped && cat.custom.length === 0 && (
                  <div style={{ padding: "4px 10px 8px", fontSize: 12.5, color: T.gray600 }}>
                    The EMR audit is reviewed outside the app, so there are no findings here to pick from — add each one below.
                    They go in this email only, not onto the Follow-Up Checklist or into the tracker.
                  </div>
                )}
                {cat.custom.map(c => (
                  <CustomRow key={c.id} item={c} autoFocus={c.id === focusId}
                    onChange={v => setCustom(c.id, v)} onRemove={() => removeCustom(c.id)} />
                ))}
                <AddCustomButton onClick={() => addCustom(cat.name)} />
              </>
            )}
      </PickerCategory>
    );
  };

  const followupOverridden = has(d.text, "followup");

  const textBlock = (k, label, rows = 3, hint) => (
    <TextBlock key={k} id={`av-text-${k}`} label={label} value={txt(k)} rows={rows}
      overridden={has(d.text, k)} onChange={v => setText(k, v)} onReset={() => resetText(k)} hint={hint} />
  );

  return (
    <div style={{ maxWidth: 980, margin: "0 auto", padding: "0 16px 64px" }}>
      {header}
      <ChecklistNotice checklist={checklist} onOpenChecklist={onOpenChecklist} />

      {/* 1 — what goes in the priorities block */}
      <div style={{ ...cardStyle(), padding: "20px 22px", marginBottom: 16 }}>
        <h3 style={{ margin: "0 0 4px", fontSize: 15.5, color: T.ink }}>1 &nbsp;Pick the priority items</h3>
        <p style={{ margin: 0, fontSize: 13, color: T.gray600 }}>
          <b>{meta.location || meta.lawson || meta.city ? place || meta.location : "This visit"}</b> — {findings.length} finding{findings.length === 1 ? "" : "s"} marked Issue.
          {" "}Nothing is listed in the email until you tick it; each ticked item can be reworded.
          {" "}<b style={{ color: listedCount ? T.blue600 : T.gray600 }}>{listedCount} in the email.</b>
          {virtual && <>{" "}Picks are kept per session, so switching sessions above leaves this one as you left it.</>}
        </p>
        {virtual && priorCount > 0 && note("info",
          <><b>{priorCount} item{priorCount === 1 ? "" : "s"} already went out in session{d.session > 2 ? "s" : ""} 1{d.session > 2 ? `–${d.session - 1}` : ""}.</b>{" "}
            This email counts {priorCount === 1 ? "it" : "them"} as still outstanding rather than listing {priorCount === 1 ? "it" : "them"} again.</>)}
        {!meta.location && note("warn", <><b>This visit has no location yet.</b> Fill in the Lawson # on the checklist so the email header is complete.</>)}
        {findings.length === 0 && note("info", <>No findings on this visit are marked <b>Issue</b>. You can still add a category and custom items below.</>)}

        <div style={{ marginTop: 14 }}>
          {categories.map(renderCategory)}
          <AddCategoryRow value={newCategory} onChange={setNewCategory} onAdd={addCategory} canAdd={!!canAddCategory} />
        </div>
      </div>

      {/* 2 — attachments, wording, signature */}
      <div style={{ ...cardStyle(), padding: "20px 22px", marginBottom: 16 }}>
        <h3 style={{ margin: "0 0 12px", fontSize: 15.5, color: T.ink }}>2 &nbsp;Greeting, attachments and call details</h3>

        {/* The opening is written here, not in Outlook: editing pasted HTML
            there is what knocks the formatting out of shape. */}
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 18 }}>
          <TextBlock id="av-text-salutation" label="Salutation" multiline={false} value={txt("salutation")}
            placeholder="e.g. Good afternoon Sarah," overridden={has(d.text, "salutation")}
            onChange={v => setText("salutation", v)} onReset={() => resetText("salutation")}
            hint={`Add the manager's name, e.g. "Good afternoon Sarah,". Clear it to start straight with the greeting.`} />
          {textBlock("greeting", "Greeting", 3,
            has(d.text, "greeting") ? undefined : "Uses the visit's city so it reads naturally when the location is just \"Rotech\".")}
        </div>

        <div style={metaLabel}>Attached to this email</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: "6px 16px", marginBottom: 6 }}>
          {ATTACHMENTS.map(a => (
            <label key={a.key} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5, color: T.ink, cursor: "pointer" }}>
              <input type="checkbox" checked={!!d.attach[a.key]} onChange={e => setAttach(a.key, e.target.checked)} style={{ ...checkbox, marginTop: 0 }} />
              {a.key === "binderGuide" ? binderGuideName(meta) : a.label}
            </label>
          ))}
        </div>
        <div style={{ fontSize: 12, color: T.gray500, marginBottom: 16 }}>
          The opening paragraphs and the Binders paragraph mention only what's ticked. Attach the files to the Outlook message yourself.
        </div>

        {virtual && canRemindClinicians && (
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13.5, color: T.ink, cursor: "pointer", marginBottom: 16 }}>
            <input type="checkbox" checked={d.clinicianReminder} style={checkbox}
              onChange={e => update(x => ({ ...x, clinicianReminder: e.target.checked }))} />
            <span>
              Remind them about <b>PST &amp; Clinician visits</b>
              <span style={{ display: "block", fontSize: 12, color: T.gray500 }}>
                These can&apos;t be observed over Teams, so the email asks the manager to get them scheduled and completed — they stay the location&apos;s responsibility.
              </span>
            </span>
          </label>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12 }}>
          {isLast ? (
            <div style={{ gridColumn: "span 2", minWidth: 0 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                <label htmlFor="av-followup" style={metaLabel}>Follow-Up Teams call</label>
                {followupOverridden && <button onClick={() => resetText("followup")} style={linkBtn}>Use the visit&apos;s date</button>}
              </div>
              <input id="av-followup" style={metaField} value={txt("followup")} placeholder="e.g. Friday, November 13, 2026 · 2:00 PM EST"
                onChange={e => setText("followup", e.target.value)} />
              <div style={{ fontSize: 12, color: T.gray500, marginTop: 4 }}>
                {followUpDisplay
                  ? "Prefilled from the visit's Follow-Up Teams Call. Clear it to leave the call banner out."
                  : "No follow-up call is set on this visit. Type one here, or leave it blank to leave the call banner out."}
              </div>
            </div>
          ) : (
            /* Sessions before the last have no call to announce — the week is
               still running, and the follow-up is scheduled once it ends. */
            <div style={{ gridColumn: "span 2", minWidth: 0 }}>
              <div style={metaLabel}>Follow-Up Teams call</div>
              <div style={{ fontSize: 12.5, color: T.gray600 }}>
                The call banner appears on session {d.sessionCount}&apos;s email, once the week&apos;s reviews are done.
              </div>
            </div>
          )}
          <div>
            <label htmlFor="av-sig-phone" style={metaLabel}>Your cell</label>
            <input id="av-sig-phone" style={metaField} placeholder="(000) 000-0000" value={signature.phone}
              onChange={e => setSignature({ ...signature, phone: e.target.value })} />
          </div>
          <div>
            <label htmlFor="av-sig-email" style={metaLabel}>Your email</label>
            <input id="av-sig-email" style={metaField} placeholder="you@rotech.com" value={signature.email}
              onChange={e => setSignature({ ...signature, email: e.target.value })} />
          </div>
        </div>
        <div style={{ fontSize: 12, color: T.gray500, marginTop: 4 }}>Cell and email are remembered on this device for both emails.</div>

        <details style={{ marginTop: 16 }}>
          <summary style={{ cursor: "pointer", fontSize: 13.5, fontWeight: 700, color: T.blue600 }}>Edit the rest of the email's wording</summary>
          <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 12 }}>
            {[
              ["reports", "Survey Prep Report paragraph", d.attach.reports],
              ["binderGuide", `${binderGuideName(meta)} paragraph`, d.attach.binderGuide],
              ["warehouseGuide", "Warehouse Organization Guide paragraph", d.attach.warehouseGuide],
              ["priorityIntro", "Priorities lead-in", blocks.length > 0],
              ["outdated", "Outdated documents note", anyOutdated],
              ["priorSessions", "Earlier sessions note", virtual && priorCount > 0],
              ["checklistNote", "Follow-Up Checklist note", !!checklistUrl],
              ["clinicianReminder", "PST & Clinician reminder", virtual && canRemindClinicians && d.clinicianReminder],
              ["encouragement", "Encouragement", true],
              ["followupNote", "Follow-up call note", !!clean(txt("followup"))],
              ["closing", "Closing", true],
            ].filter(([, , shown]) => shown).map(([k, label]) => textBlock(k, label, ["priorityIntro", "checklistNote", "priorSessions", "clinicianReminder"].includes(k) ? 2 : 3))}
            <div style={{ fontSize: 12, color: T.gray500 }}>Leave a blank line to start a new paragraph.</div>
          </div>
        </details>
      </div>

      {/* 3 — hand off to Outlook */}
      <EmailOutputCard step="3" html={html} title="After visit email preview">
        <ChecklistNotice checklist={checklist} onOpenChecklist={onOpenChecklist} compact />
        {listedCount === 0 && (
          <div style={{ background: T.warningBg, color: T.warning, borderRadius: T.radius, padding: "9px 13px", fontSize: 13, marginBottom: 12 }}>
            No items are ticked, so the priorities block is left out of the email.
          </div>
        )}
      </EmailOutputCard>
    </div>
  );
}
