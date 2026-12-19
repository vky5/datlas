import YAML from "yaml";
import type { Decision, Problem } from "./types";

// Turns decision files' text into decisions and problems. No Node APIs: the server uses it for local folders,
// the browser for GitHub repos. Reading the files is the caller's job.

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const FENCE = /```(d2|mermaid|mmd|flowreel)[^\n]*\n([\s\S]*?)\n```/;
const SVG_IMAGE = /!\[[^\]]*\]\(\s*<?([^)\s>]+\.svg)>?\s*\)/i; // ![](diagram.svg)
const LEVELS = ["story", "detail"] as const;
const STATUSES = ["proposed", "accepted", "rejected"] as const;

export type Project = { root: string; name: string };

export function splitDoc(raw: string): { meta: Record<string, unknown>; body: string } | null {
  const m = raw.match(FRONT);
  if (!m) return null;
  try {
    const meta = YAML.parse(m[1]);
    return { meta: meta && typeof meta === "object" ? meta : {}, body: m[2] };
  } catch {
    return null;
  }
}

export type DiagramLang = "d2" | "mermaid" | "flowreel" | "svg";

// Pulls the diagram out of the body; the rest is the written reasoning. The first d2/mermaid/flowreel block wins.
// With none, an SVG image like ![](diagram.svg) is the diagram: `source` is then its path, relative to the decision.
export function extractDiagram(body: string): { lang: DiagramLang | null; source: string | null; text: string } {
  const m = body.match(FENCE) ?? body.match(SVG_IMAGE);
  if (!m) return { lang: null, source: null, text: body.trim() };
  const text = body
    .replace(m[0], "")
    .replace(/^##\s+Diagram\s*$/im, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (m[0].startsWith("!")) return { lang: "svg", source: m[1], text };
  const lang = m[1] === "d2" ? "d2" : m[1] === "flowreel" ? "flowreel" : "mermaid";
  return { lang, source: m[2], text };
}

const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : v == null || v === "" ? [] : [String(v)]);
// Accepts "YYYY-MM-DD" or "YYYY-MM-DD HH:MM" (a time orders decisions made on the same day).
const dateStr = (v: unknown) =>
  v instanceof Date ? v.toISOString().slice(0, 16).replace("T", " ").replace(/ 00:00$/, "") : v == null ? "" : String(v).trim().replace("T", " ").slice(0, 16);

// One decision file's text. `file` is its key (a disk path, or later a GitHub one); `mod` orders edits.
export function parseDecision(raw: string, file: string, mod: number, proj: Project, problems: Problem[]): Decision | null {
  const bad = (message: string, severity: Problem["severity"] = "error") =>
    problems.push({ path: file, project: proj.name, severity, message });
  const doc = splitDoc(raw);
  if (!doc) {
    bad("Missing or invalid front matter (needs a --- block at the top)");
    return null;
  }
  const m = doc.meta;
  const id = m.id == null ? "" : String(m.id);
  if (!id) {
    bad("Missing id");
    return null;
  }
  const level = String(m.level ?? "");
  const status = String(m.status ?? "");
  const date = dateStr(m.date);
  if (!LEVELS.includes(level as never)) bad(`${id}: level must be story or detail, got "${level}"`);
  if (!STATUSES.includes(status as never)) bad(`${id}: status must be proposed, accepted or rejected, got "${status}"`);
  if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(date)) bad(`${id}: date must be YYYY-MM-DD or YYYY-MM-DD HH:MM, got "${date}"`);
  if (!m.title) bad(`${id}: missing title`, "warning");
  const system = m.system == null ? "" : String(m.system).trim().toLowerCase().replace(/\s+/g, "-").replace(/^\/+|\/+$/g, "");
  if (!system) bad(`${id}: no system, so it shows under Unsorted. Add a line like "system: processors".`, "warning");
  else if (system.split("/").length > 2) bad(`${id}: system "${system}" has more than one "/"; only one sub-level is shown`, "warning");
  const tags = list(m.tags).map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (tags.length === 0) bad(`${id}: no tags, so it appears in no timeline`, "warning");
  const realizes = list(m.realizes);
  if (level === "story" && realizes.length) bad(`${id}: a story should not realize anything; only details point up`, "warning");
  if (level === "detail" && realizes.length === 0) bad(`${id}: detail does not say which story it realizes`, "warning");
  return {
    id,
    title: m.title ? String(m.title) : id,
    level: LEVELS.includes(level as never) ? (level as Decision["level"]) : "story",
    system: system.split("/").slice(0, 2).join("/"),
    status: STATUSES.includes(status as never) ? (status as Decision["status"]) : "proposed",
    date,
    tags,
    realizes,
    supersedes: list(m.supersedes),
    supersededBy: [],
    detailedBy: [],
    mod,
    path: file,
    projectRoot: proj.root,
    project: proj.name,
  };
}

const baseName = (p: string) => p.slice(Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\")) + 1);

// Likely typo of the same feature. Tags that differ only in numbers (v1/v2, phase1/phase2) are distinct on purpose.
function close(a: string, b: string) {
  if (a.replace(/\d+/g, "") === b.replace(/\d+/g, "")) return false;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 2) return false;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length] <= 2;
}

// Cross-file checks and computed links, within one project.
export function analyze(decisions: Decision[], problems: Problem[]) {
  const byProject = new Map<string, Decision[]>();
  for (const d of decisions) byProject.set(d.projectRoot, [...(byProject.get(d.projectRoot) ?? []), d]);
  for (const items of byProject.values()) {
    const byId = new Map<string, Decision>();
    for (const d of items) {
      if (byId.has(d.id)) problems.push({ path: d.path, project: d.project, severity: "error", message: `Duplicate id ${d.id} (also in ${baseName(byId.get(d.id)!.path)})` });
      else byId.set(d.id, d);
    }
    for (const d of items) {
      for (const ref of d.supersedes) {
        const t = byId.get(ref);
        if (!t) problems.push({ path: d.path, project: d.project, severity: "error", message: `${d.id}: supersedes unknown id ${ref}` });
        else if (ref === d.id) problems.push({ path: d.path, project: d.project, severity: "error", message: `${d.id}: supersedes itself` });
        else t.supersededBy.push(d.id);
      }
      for (const ref of d.realizes) {
        const t = byId.get(ref);
        if (!t) problems.push({ path: d.path, project: d.project, severity: "error", message: `${d.id}: realizes unknown id ${ref}` });
        else {
          if (t.level !== "story") problems.push({ path: d.path, project: d.project, severity: "warning", message: `${d.id}: realizes ${ref}, which is not a story` });
          t.detailedBy.push(d.id);
        }
      }
    }
    // A replaces B replaces A would make the graph and "replaced by" meaningless.
    const seen = new Set<string>();
    for (const start of items) {
      const chain = [start.id];
      let cur = start;
      while (cur.supersedes.length && !seen.has(cur.id)) {
        const next = byId.get(cur.supersedes[0]);
        if (!next) break;
        if (chain.includes(next.id)) {
          problems.push({ path: start.path, project: start.project, severity: "error", message: `Replacement loop: ${[...chain, next.id].join(" → ")}` });
          break;
        }
        chain.push(next.id);
        cur = next;
      }
      chain.forEach((id) => seen.add(id));
    }

    const systems = [...new Set(items.map((d) => d.system).filter(Boolean))];
    for (let i = 0; i < systems.length; i++)
      for (let j = i + 1; j < systems.length; j++)
        if (close(systems[i], systems[j])) {
          const first = items.find((d) => d.system === systems[j])!;
          problems.push({ path: first.path, project: first.project, severity: "warning", message: `Systems "${systems[i]}" and "${systems[j]}" look like the same thing` });
        }

    const tags = [...new Set(items.flatMap((d) => d.tags))];
    for (let i = 0; i < tags.length; i++)
      for (let j = i + 1; j < tags.length; j++)
        if (close(tags[i], tags[j])) {
          const first = items.find((d) => d.tags.includes(tags[j]))!;
          problems.push({ path: first.path, project: first.project, severity: "warning", message: `Tags "${tags[i]}" and "${tags[j]}" look like the same feature` });
        }
  }
}
