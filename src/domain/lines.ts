import type { Lines } from "../shared/contracts";
import type { Language } from "./languages";
export function analyzeLines(text: string, language: Language): Lines {
  const lines = text.length ? text.split(/\r\n|\r|\n/) : [];
  if (/[\r\n]$/.test(text)) lines.pop();
  return walk(lines, language);
}

interface Inspection {
  offset: number;
  extra: boolean;
  masks: [number, number][];
}

// Only opener, closer and template delimiter lines can affect the mixed
// count. Carry lexical state across skipped runs without splitting the file.
function* candidates(text: string, language: Language, state: Inspection) {
  const markers = [...language.comments, ...language.blocks.flat()];
  if (usesTemplates(language)) markers.push("`");
  if (isScript(language)) markers.push("/");
  if (!markers.length) return;
  const pattern = new RegExp(
    [...new Set(markers)]
      .map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|"),
    "g",
  );
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    state.offset =
      match.index === 0 ? 0 : text.lastIndexOf("\n", match.index - 1) + 1;
    const end = text.indexOf("\n", match.index);
    yield text.slice(state.offset, end < 0 ? undefined : end);
    if (end < 0) break;
    pattern.lastIndex = end + 1;
  }
}

const isScript = (language: Language) =>
  language.name === "JavaScript" || language.name === "TypeScript";
const usesTemplates = (language: Language) =>
  isScript(language) ||
  ["Vue", "Svelte", "Astro", "Go"].includes(language.name);

export function inspectComments(text: string, language: Language) {
  const state: Inspection = { offset: 0, extra: false, masks: [] };
  const { mixedLines } = walk(
    candidates(text, language, state),
    language,
    state,
  );
  // Quotes or escaped slashes in a regex can leak into Tokei's string state.
  // Mask just the literal, preserving the remainder and all line boundaries.
  let input = text;
  if (state.masks.length) {
    const pieces: string[] = [];
    let start = 0;
    for (const [a, b] of state.masks) {
      pieces.push(text.slice(start, a), "0");
      start = b;
    }
    pieces.push(text.slice(start));
    input = pieces.join("");
  }
  return { input, mixedLines, extra: state.extra };
}

// A slash in an expression-start position can open a JavaScript regex.
function regexEnd(line: string, start: number) {
  let prev = start - 1;
  while (prev >= 0 && /\s/.test(line[prev])) prev--;
  if (
    prev >= 0 &&
    !"=(:,!&|?;{[".includes(line[prev]) &&
    !/\b(?:return|throw|case|yield)$/.test(
      line.slice(Math.max(0, prev - 7), prev + 1),
    )
  )
    return -1;
  let inClass = false;
  for (let i = start + 1; i < line.length; i++) {
    const token = line[i];
    if (token === "\\") i++;
    else if (token === "[") inClass = true;
    else if (token === "]") inClass = false;
    else if (token === "/" && !inClass) return i + 1;
  }
  return -1;
}

function walk(
  lines: Iterable<string>,
  language: Language,
  inspect?: Inspection,
): Lines {
  const v: Lines = {
    physicalLines: 0,
    blankLines: 0,
    codeLines: 0,
    commentLines: 0,
    mixedLines: 0,
    contentLines: 0,
  };
  let active: string | null = null,
    opener = "",
    depth = 0;
  const templates = usesTemplates(language),
    script = isScript(language);
  let template = false;
  for (const line of lines) {
    v.physicalLines++;
    if (
      language.category === "DocumentationText" ||
      language.category === "Resource"
    ) {
      if (!line.trim()) v.blankLines++;
      else v.contentLines++;
      continue;
    }
    if (!line.trim() && active === null) {
      v.blankLines++;
      continue;
    }
    let code = template,
      comment = false,
      quote: string | null = template ? "`" : null,
      escaped = false;
    for (let i = 0; i < line.length;) {
      if (active !== null) {
        comment = true;
        if (line.startsWith(active, i)) {
          i += active.length;
          if (--depth === 0) active = null;
        } else if (opener && line.startsWith(opener, i)) {
          depth++;
          i += opener.length;
        } else i++;
        continue;
      }
      const ch = line[i];
      if (quote !== null) {
        code = true;
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === quote) quote = null;
        i++;
        continue;
      }
      // Comment markers are matched before quotes so a marker that is itself a
      // quote character (Visual Basic's ') starts a comment, and the longest
      // marker wins so a block opener (Lua's --[[) beats its line prefix (--).
      const lineMarker = language.comments.find(
          (m) =>
            line.startsWith(m, i) &&
            (m !== "REM " || i === 0 || /\s/.test(line[i - 1])),
        ),
        block = language.blocks.find((b) => line.startsWith(b[0], i));
      if (block && (!lineMarker || block[0].length > lineMarker.length)) {
        if (inspect && language.extraMarkers?.includes(block[0]))
          inspect.extra = true;
        comment = true;
        active = block[1];
        depth = 1;
        opener =
          language.nested ||
          language.nestedBlocks?.some(([s]) => s === block[0])
            ? block[0]
            : "";
        i += block[0].length;
        continue;
      }
      if (lineMarker) {
        if (inspect && language.extraMarkers?.includes(lineMarker))
          inspect.extra = true;
        comment = true;
        break;
      }
      if (script && ch === "/") {
        const end = regexEnd(line, i);
        if (end > i) {
          if (inspect && /['"`/]/.test(line.slice(i + 1, end - 1)))
            inspect.masks.push([inspect.offset + i, inspect.offset + end]);
          i = end;
          code = true;
          continue;
        }
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        code = true;
        quote = ch;
        i++;
        continue;
      }
      if (ch.trim()) code = true;
      i++;
    }
    template = templates && quote === "`";
    if (code) {
      v.codeLines++;
      if (comment) v.mixedLines++;
    } else if (comment) v.commentLines++;
    else if (!line.trim()) v.blankLines++;
    else v.codeLines++;
  }
  return v;
}
