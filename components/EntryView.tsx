"use client";

import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { DiagramCanvas } from "./DiagramCanvas";
import { External } from "./icons";
import { ago, bytes, type Entry } from "@/lib/workspace";
import { effectiveStatus, isCurrent } from "@/lib/status";
import { FORMAT_NAME, type Decision, type DiagramFormat } from "@/lib/types";
import { getCopy } from "@/lib/copy";
import { extractDiagram, splitDoc, type DiagramLang } from "@/lib/parse";
import { isGitHubKey, parseKey, repoRoot } from "@/lib/repoKey";

type Loaded = {
  text: string | null;
  lang: DiagramLang | null;
  source: string | null;
  path: string | null; // the diagram's own file, so D2 imports resolve beside it
  error?: string | null; // the diagram couldn't be loaded, e.g. a missing SVG
};

const LANG: Record<DiagramFormat, DiagramLang> = { d2: "d2", mmd: "mermaid", flow: "flowreel", svg: "svg" };

// GitHub decisions come from the browser's synced copy; local ones from the server, which reads the disk.
async function fromCopy(key: string): Promise<Loaded> {
  const k = parseKey(key)!;
  const f = (await getCopy(repoRoot(k.owner, k.repo)))?.files.find((x) => x.path === k.path);
  if (!f) throw new Error("This file isn't in the synced copy any more. Sync the repo.");
  const doc = splitDoc(f.text);
  if (!doc) throw new Error("Missing or invalid front matter");
  const { lang, source, text } = extractDiagram(doc.body);
  // the synced copy holds only the .md files, so an SVG the decision points at isn't there
  if (lang === "svg") return { text, lang, source: null, path: null, error: `The diagram ${source} is an SVG file, which isn't synced from GitHub repos yet.` };
  return { text, lang, source, path: null };
}

async function fetchEntry(e: Entry): Promise<Loaded> {
  if (isGitHubKey(e.key)) return fromCopy(e.key);
  const q = encodeURIComponent(e.key);
  if (e.kind === "decision") {
    const res = await fetch(`/api/decision?path=${q}`);
    const b = await res.json();
    if (!res.ok) throw new Error(b.error ?? "Could not read this decision");
    return { text: b.text, lang: b.lang, source: b.source, path: null, error: b.error ?? null };
  }
  const res = await fetch(`/api/source?path=${q}`);
  if (!res.ok) throw new Error("Could not read this file");
  return { text: null, lang: LANG[e.f.format], source: await res.text(), path: e.key };
}

// Keyed by path + modified time, so an edited file is fetched again and an unchanged one opens instantly.
const cache = new Map<string, Promise<Loaded>>();
const cacheKey = (e: Entry) => `${e.key}:${e.kind === "decision" ? e.d.mod : e.f.mod}`;
export function loadEntry(e: Entry): Promise<Loaded> {
  const k = cacheKey(e);
  let p = cache.get(k);
  if (!p) {
    p = fetchEntry(e);
    p.catch(() => cache.delete(k));
    cache.set(k, p);
  }
  return p;
}

function Links({ label, ids, all, onOpen }: { label: string; ids: string[]; all: Entry[]; onOpen: (key: string) => void }) {
  if (!ids.length) return null;
  return (
    <div className="links">
      <span className="label">{label}</span>
      {ids.map((id) => {
        const t = all.find((x) => x.kind === "decision" && x.d.id === id);
        return t && t.kind === "decision" ? (
          <button key={id} className="link-chip" onClick={() => onOpen(t.key)} onMouseEnter={() => loadEntry(t)}>
            <span className={"dot " + effectiveStatus(t.d)} /> {t.title}
          </button>
        ) : (
          <span key={id} className="link-chip broken" title="No decision has this id">{id} · missing</span>
        );
      })}
    </div>
  );
}

const STATUS_TEXT: Record<ReturnType<typeof effectiveStatus>, string> = {
  accepted: "Accepted",
  proposed: "Proposed",
  rejected: "Rejected",
  superseded: "Superseded",
};

export function EntryView({ entry, all, onOpen, onTag, onSystem }: { entry: Entry; all: Entry[]; onOpen: (key: string) => void; onTag: (t: string) => void; onSystem?: () => void }) {
  // The previous entry's body stays (dimmed) until the new one arrives, so the pane never flashes empty.
  const [data, setData] = useState<{ key: string; loaded: Loaded } | null>(null);
  const [fail, setFail] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const k = cacheKey(entry);

  useEffect(() => {
    let cancelled = false;
    setFail(null);
    loadEntry(entry).then(
      (loaded) => !cancelled && setData({ key: entry.key, loaded }),
      (e) => !cancelled && setFail(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(entry.key);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  const d: Decision | null = entry.kind === "decision" ? entry.d : null;
  const gh = parseKey(entry.key);
  const peers = all.filter((x) => x.projectRoot === entry.projectRoot);
  const status = d ? effectiveStatus(d) : null;
  // Other current decisions with the same tag, outside the links already shown above.
  const linked = new Set(d ? [d.id, ...d.realizes, ...d.detailedBy, ...d.supersedes, ...d.supersededBy] : []);
  const shared: [string, string[]][] = d
    ? entry.tags
        .map((t): [string, string[]] => [
          t,
          peers
            .filter((x): x is Entry & { kind: "decision" } => x.kind === "decision" && x.tags.includes(t) && !linked.has(x.d.id))
            .filter((x) => isCurrent(x.d))
            .slice(0, 6)
            .map((x) => x.d.id),
        ])
        .filter(([, ids]) => ids.length > 0)
    : [];
  const stale = !data || data.key !== entry.key;
  const body = data?.loaded;

  return (
    <article className="entry">
      <header className="entry-head fade-in" key={"head:" + entry.key}>
        <h1>{entry.title}</h1>
        <div className="meta">
          {d && status ? (
            <>
              <span className={"status " + status}><span className={"dot " + status} /> {STATUS_TEXT[status]}</span>
              <span className="muted">{d.level === "story" ? "Story" : "Detail"}</span>
              {d.system ? (
                <button className="meta-link" onClick={onSystem} title="Back to this project's systems">{d.system}</button>
              ) : (
                <span className="muted">Unsorted</span>
              )}
              <span className="muted">{d.date}</span>
            </>
          ) : entry.kind === "file" ? (
            <span className="muted">{FORMAT_NAME[entry.f.format]} file · changed {ago(entry.f.mod)} · {bytes(entry.f.size)}</span>
          ) : null}
          {entry.tags.map((t) => (
            <button key={t} className="tag" onClick={() => onTag(t)}>#{t}</button>
          ))}
        </div>
      </header>

      {d && d.realizes.length + d.detailedBy.length + d.supersedes.length + d.supersededBy.length + shared.length > 0 && (
        <div className="relations fade-in" key={"rel:" + entry.key}>
          <Links label="Part of story" ids={d.realizes} all={peers} onOpen={onOpen} />
          <Links label="Implementation details" ids={d.detailedBy} all={peers} onOpen={onOpen} />
          <Links label="Replaces" ids={d.supersedes} all={peers} onOpen={onOpen} />
          <Links label="Replaced by" ids={d.supersededBy} all={peers} onOpen={onOpen} />
          {shared.map(([t, ids]) => (
            <Links key={t} label={`Shares #${t} with`} ids={ids} all={peers} onOpen={onOpen} />
          ))}
        </div>
      )}

      {fail && <p className="error-text">{fail}</p>}

      {!body && !fail && (
        <div className="skeleton-stack" aria-label="Loading">
          <div className="skeleton" style={{ height: 280 }} />
          <div className="skeleton" style={{ height: 14, width: "60%" }} />
          <div className="skeleton" style={{ height: 14, width: "45%" }} />
        </div>
      )}

      {body && (
        <div className={"entry-body" + (stale ? " stale" : " fade-in")} key={"body:" + data!.key}>
          {body.lang && (
            <DiagramCanvas lang={body.lang} source={body.source} path={body.path} error={body.error} />
          )}
          {body.text && (
            <div className="prose">
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ table: (p) => <div className="table-wrap"><table {...p} /></div> }}>{body.text}</ReactMarkdown>
            </div>
          )}
          {!stale && d && !body.text && <p className="muted">No written reasoning in this decision.</p>}
        </div>
      )}

      <footer className="entry-foot">
        <code title={entry.key}>{entry.key}</code>
        <button className="btn" onClick={copy}>{copied ? "Copied" : "Copy path"}</button>
        {gh ? (
          <a className="btn" href={`https://github.com/${gh.owner}/${gh.repo}/blob/HEAD/${gh.path}`} target="_blank" rel="noreferrer"><External /> Open on GitHub</a>
        ) : (
          <a className="btn" href={`vscode://file${entry.key}`}><External /> Open in editor</a>
        )}
      </footer>
    </article>
  );
}
