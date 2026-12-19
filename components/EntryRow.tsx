import { loadEntry } from "./EntryView";
import { type Entry } from "@/lib/workspace";
import { effectiveStatus } from "@/lib/status";
import { FORMAT_NAME } from "@/lib/types";

// One clickable line for a decision or diagram file: status dot, title, one line of context.
export function EntryRow({ entry, sub, selected, nested, aside, onOpen }: {
  entry: Entry;
  sub: string;
  selected?: boolean;
  nested?: boolean;
  aside?: string;
  onOpen: (key: string) => void;
}) {
  const st = entry.kind === "decision" ? effectiveStatus(entry.d) : null;
  return (
    <button
      data-key={entry.key}
      className={"row" + (nested ? " nested" : "") + (selected ? " on" : "") + (st === "rejected" || st === "superseded" ? " past" : "")}
      onClick={() => onOpen(entry.key)}
      onMouseEnter={() => loadEntry(entry)} // start loading on hover so the click feels instant
    >
      <span className={"dot " + (st ?? "file")} title={st ?? "diagram file"} />
      <span className="row-main">
        <span className="row-title">{entry.title}</span>
        <span className="row-sub">{sub}</span>
      </span>
      {aside && <span className="row-date">{aside}</span>}
    </button>
  );
}

// "Story", "Detail · proposed", "D2 file" …
export function describe(e: Entry): string {
  if (e.kind === "file") return `${FORMAT_NAME[e.f.format]} file`;
  const st = effectiveStatus(e.d);
  return (e.d.level === "story" ? "Story" : "Detail") + (st === "accepted" ? "" : ` · ${st}`);
}
