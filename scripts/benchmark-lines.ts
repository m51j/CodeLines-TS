// Run with tsx after building. Use an unchanged source directory for both runs.
import path from "node:path";
import fs from "node:fs/promises";
import { defaults } from "../src/domain/defaults";
import { classify } from "../src/domain/languages";
import { Tokei } from "../src/services/tokei";
import { AnalyzerPool } from "../src/services/pool";
import { scanProject, decode } from "../src/services/scanner";

const rootPath = path.resolve(process.argv[2] ?? "src");
const options = defaults().scanOptions;
const project = {
  id: "bench",
  name: "source",
  rootPath,
  isEnabled: true,
  excludePatterns: [],
};
const pool = new AnalyzerPool(
  path.resolve(import.meta.dirname, "../dist/analyzer.cjs"),
  4,
);
const engine = new Tokei();
async function measure(task: () => Promise<void>) {
  const samples: number[] = [];
  for (let i = 0; i < 11; i++) {
    const start = performance.now();
    await task();
    samples.push(+(performance.now() - start).toFixed(2));
  }
  const sorted = samples.slice(2).sort((a, b) => a - b);
  return {
    medianMs: sorted[4],
    warmup: samples.slice(0, 2),
    samplesMs: samples.slice(2),
  };
}
try {
  const scan = () =>
    scanProject(
      project,
      options,
      undefined,
      undefined,
      pool.analyze,
      pool.size,
    );
  const initial = await scan();
  if (!initial.fileCount || initial.warnings.length)
    throw Error(JSON.stringify(initial.warnings));
  const files = await Promise.all(
    initial.files.map(async (f) => {
      const text = decode(
        await fs.readFile(path.join(rootPath, f.relativePath)),
      );
      return {
        text,
        language: classify(f.relativePath, options.countingScope, text)!,
      };
    }),
  );
  const lineOnly = await measure(async () => {
    let lines = 0;
    for (const f of files) {
      const result = await engine.analyze(f.text, f.language);
      if (result.engine === "Fallback") throw Error("Unexpected fallback");
      lines += result.lines.physicalLines;
    }
    if (lines !== initial.physicalLines) throw Error("Line totals changed");
  });
  const fullScan = await measure(async () => {
    const r = await scan();
    if (
      r.warnings.length ||
      r.fileCount !== initial.fileCount ||
      r.totalTokens !== initial.totalTokens ||
      r.physicalLines !== initial.physicalLines
    )
      throw Error("Unstable scan");
  });
  const {
    fileCount,
    totalBytes,
    totalTokens,
    physicalLines,
    codeLines,
    commentLines,
    blankLines,
    mixedLines,
  } = initial;
  console.log(
    JSON.stringify(
      {
        node: process.version,
        fileCount,
        totalBytes,
        totalTokens,
        physicalLines,
        codeLines,
        commentLines,
        blankLines,
        mixedLines,
        lineOnly,
        fullScan,
      },
      null,
      2,
    ),
  );
} finally {
  engine.close();
  await pool.close();
}
