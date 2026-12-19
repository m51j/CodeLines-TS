import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import type { Language } from "../domain/languages";
import { analyzeLines, inspectComments } from "../domain/lines";
import type { Lines } from "../shared/contracts";

// Resolve from this module, never PATH, the project being scanned or its cwd.
function executable() {
  const dir = import.meta.dirname;
  const base =
    path.basename(path.dirname(dir)) === "app.asar"
      ? path.dirname(path.dirname(dir))
      : path.resolve(
          dir,
          path.basename(dir) === "dist" ? ".." : "../..",
          "artifacts",
        );
  return path.join(
    base,
    "native",
    process.platform === "win32" ? "codelines-tokei.exe" : "codelines-tokei",
  );
}

export interface Analysis {
  lines: Lines;
  engine: "Tokei" | "CodeLines" | "Fallback";
}

const notebookSchema = z.object({
  cells: z.array(
    z.object({
      cell_type: z.enum(["code", "markdown", "raw"]),
      source: z.union([z.string(), z.array(z.string())]),
    }),
  ),
  metadata: z
    .object({
      kernelspec: z.object({ language: z.string().optional() }).optional(),
      language_info: z.object({ name: z.string().optional() }).optional(),
    })
    .optional(),
});
function physical(text: string) {
  let total = Number(!!text && !text.endsWith("\n"));
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1))
    total++;
  return total;
}
// Omit outputs, support either notebook source representation and make
// optional metadata explicit for Tokei's notebook parser.
function notebookInput(text: string) {
  const { cells, metadata } = notebookSchema.parse(JSON.parse(text));
  const language =
    metadata?.kernelspec?.language ?? metadata?.language_info?.name ?? "python";
  const normalized = cells.map((c) => ({
    cell_type: c.cell_type === "raw" ? "markdown" : c.cell_type,
    source: [
      (typeof c.source === "string" ? c.source : c.source.join("")).replace(
        /\r(?!\n)/g,
        "\n",
      ),
    ],
  }));
  return {
    input: JSON.stringify({
      cells: normalized,
      metadata: { kernelspec: { language }, language_info: {} },
    }),
    expected: normalized.reduce((sum, c) => sum + physical(c.source[0]), 0),
  };
}

// Each scanner reader or analyzer worker owns a single lazy, sequential pipe.
// On worker termination the pipe closes, so Rust exits on EOF even on cancel.
export class Tokei {
  private child?: ChildProcessWithoutNullStreams;
  private reply?: (line?: string) => void;
  private failures = 0;
  private retryAfter = 0;
  constructor(
    private readonly binary = executable(),
    private readonly timeoutMs = 30000,
  ) {}

  close() {
    const child = this.child;
    this.child = undefined;
    child?.kill();
    this.reply?.();
  }

  // Fail only the current file. Retry on the next file, with a cooldown
  // after repeated failures so a missing binary cannot cause a spawn loop.
  private disconnect() {
    if (++this.failures >= 3) this.retryAfter = Date.now() + 30000;
    this.close();
  }

  private start() {
    const child = spawn(this.binary, [], {
      windowsHide: true,
      env: { ...process.env, RAYON_NUM_THREADS: "1" },
    });
    this.child = child;
    const fail = () => {
      if (this.child !== child) return;
      this.disconnect();
    };
    child.once("error", fail);
    child.once("exit", fail);
    child.stdin.on("error", fail);
    child.stdout.on("error", fail);
    child.stderr.on("error", fail);
    child.stderr.resume();
    const reader = createInterface({ input: child.stdout });
    reader.on("error", fail);
    reader.on("line", (line) => {
      if (this.child === child) this.reply?.(line);
    });
    return child;
  }

  private async request(id: string, text: string) {
    if (Date.now() < this.retryAfter) return;
    if (this.reply) throw new Error("Tokei reader already busy");
    const child = this.child ?? this.start();
    const line = await new Promise<string | undefined>((resolve) => {
      const timeout = setTimeout(() => this.disconnect(), this.timeoutMs);
      this.reply = (line) => {
        clearTimeout(timeout);
        this.reply = undefined;
        resolve(line);
      };
      child.stdin.write(id + " " + Buffer.byteLength(text) + "\n");
      child.stdin.write(text);
    });
    if (!line) return;
    if (!/^\d+ \d+ \d+$/.test(line)) {
      if (line !== "error") this.disconnect();
      return;
    }
    this.failures = 0;
    this.retryAfter = 0;
    const [codeLines, commentLines, blankLines] = line.split(" ").map(Number);
    return { codeLines, commentLines, blankLines };
  }

  async analyze(text: string, language: Language): Promise<Analysis> {
    const local = () => analyzeLines(text, language);
    const id = language.tokei;
    if (
      !id ||
      language.category === "DocumentationText" ||
      language.category === "Resource"
    ) {
      return { lines: local(), engine: "CodeLines" };
    }
    // Tokei uses LF boundaries. Tokenization still sees the original text.
    const notebook = id === "Jupyter";
    let input = text.replace(/\r(?!\n)/g, "\n"),
      expected = 0;
    if (notebook) {
      try {
        ({ input, expected } = notebookInput(input));
      } catch {
        return { lines: local(), engine: "Fallback" };
      }
    } else expected = physical(input);
    const inspection = notebook ? undefined : inspectComments(input, language);
    if (inspection?.extra) return { lines: local(), engine: "CodeLines" };
    const counts = await this.request(id, inspection?.input ?? input).catch(
      () => {
        this.disconnect();
        return undefined;
      },
    );
    if (counts) {
      const physicalLines =
        counts.codeLines + counts.commentLines + counts.blankLines;
      // Embedded languages are folded into the parent once. Notebooks report
      // cell lines, not the JSON container's serialization.
      if (physicalLines === expected) {
        const mixedLines = Math.min(
          inspection?.mixedLines ?? 0,
          counts.codeLines,
        );
        return {
          engine: "Tokei",
          lines: { ...counts, physicalLines, mixedLines, contentLines: 0 },
        };
      }
    }
    return { lines: local(), engine: "Fallback" };
  }
}
