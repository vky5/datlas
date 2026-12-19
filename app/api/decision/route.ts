import { promises as fs } from "node:fs";
import path from "node:path";
import { HttpError, fail, resolveDecisionFile, resolveInHome, localOnly } from "@/lib/server";
import { extractDiagram, splitDoc } from "@/lib/parse";

// One decision: its written reasoning plus the diagram source. The browser renders the diagram.
export async function GET(request: Request) {
  const off = localOnly();
  if (off) return off;
  try {
    const file = await resolveDecisionFile(new URL(request.url).searchParams.get("path"));
    const doc = splitDoc(await fs.readFile(file, "utf8"));
    if (!doc) return Response.json({ error: "Missing or invalid front matter" }, { status: 422 });
    const { lang, source, text } = extractDiagram(doc.body);
    if (lang === "svg" && source) {
      // ![](diagram.svg): read the file it points at, relative to the decision, as text for the browser
      try {
        const svg = await resolveInHome(path.resolve(path.dirname(file), source));
        if (path.extname(svg).toLowerCase() !== ".svg") throw new HttpError(400, "Not an SVG");
        return Response.json({ text, lang, source: await fs.readFile(svg, "utf8") });
      } catch (e) {
        const why = e instanceof HttpError && e.status === 403 ? "is outside your home directory" : "doesn't exist";
        return Response.json({ text, lang, source: null, error: `The diagram ${source} ${why}.` });
      }
    }
    return Response.json({ text, lang, source });
  } catch (e) {
    return fail(e);
  }
}
