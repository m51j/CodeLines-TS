import { describe, it, expect, afterEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  classify,
  countingEngine,
  languages,
  registeredLanguage,
} from "../src/domain/languages";
import { analyzeLines, inspectComments } from "../src/domain/lines";
import { defaults } from "../src/domain/defaults";
import { snapshot } from "../src/domain/metrics";
import { Tokei } from "../src/services/tokei";
import { scanProject, tokenCount, analyzeFile } from "../src/services/scanner";
import { parseSettings } from "../src/services/persistence";
import { analysisCsv } from "../src/services/exports";

describe("hybrid analysis", () => {
  const engine = new Tokei();
  const count = (f: string, s: string) =>
    engine.analyze(s, classify(f, "AllText", s)!);
  afterEach(() => engine.close());

  it("restarts after a crash and after a stalled request without retrying the bad file", async () => {
    const reader = new Tokei(undefined, 2000);
    const scan = () =>
      reader.analyze("const ok = true;", classify("x.ts", "SourceOnly")!);
    try {
      expect((await scan()).engine).toBe("Tokei");
      const first = reader["child"]!;
      const exited = once(first, "exit");
      first.kill();
      await exited;
      expect((await scan()).engine).toBe("Tokei");
      const second = reader["child"]!;
      expect(second.pid).not.toBe(first.pid);
      vi.spyOn(second.stdin, "write").mockReturnValue(true);
      expect((await scan()).engine).toBe("Fallback");
      expect((await scan()).engine).toBe("Tokei");
    } finally {
      reader.close();
      vi.restoreAllMocks();
    }
  });

  it("backs off on repeated launch failures then probes again", async () => {
    const t = new Tokei(path.resolve("missing-tool-test.exe"));
    const start = vi.spyOn(t as unknown as { start: () => void }, "start");
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    try {
      for (let i = 0; i < 6; i++)
        expect(
          (await t.analyze("x", classify("a.ts", "SourceOnly")!)).engine,
        ).toBe("Fallback");
      expect(start).toHaveBeenCalledTimes(3);
      now.mockReturnValue(31001);
      await t.analyze("x", classify("a.ts", "SourceOnly")!);
      expect(start).toHaveBeenCalledTimes(4);
    } finally {
      t.close();
      vi.restoreAllMocks();
    }
  });

  it("keeps URLs, globs and quoted markers on Tokei while recognizing real extra comments", async () => {
    for (const [f, s] of [
      ["a.json", '{"url":"https://example.org/*"}'],
      ["a.mk", "url=https://example.org\nfiles=$(wildcard src/*.cpp)"],
      ["Makefile", "URL=https://host/path"],
      ["a.svelte", '<a href="https://example.org">Link</a>'],
    ])
      expect(await count(f, s)).toMatchObject({
        engine: "Tokei",
        lines: { mixedLines: 0, commentLines: 0 },
      });
    expect(
      await count("a.svelte", "<script>\n// test\nlet x=0; // note\n</script>"),
    ).toMatchObject({
      engine: "Tokei",
      lines: { mixedLines: 1, commentLines: 1 },
    });
    expect(await count("data.json", '// note\n{"x":1}')).toMatchObject({
      engine: "CodeLines",
      lines: { commentLines: 1 },
    });
  });

  it("isolates regex syntax from blanks, comments and ordinary division", async () => {
    const literal = String.raw`const decode = (s: string) => s.replace(/\\(["\\])/g, "$1");`;
    for (const f of ["a.ts", "a.tsx", "a.js", "a.jsx"]) {
      const input =
        literal + "\n\n// comment\nconst result = 10 / 2; // ratio\n";
      expect(await count(f, input)).toMatchObject({
        engine: "Tokei",
        lines: {
          physicalLines: 4,
          codeLines: 2,
          blankLines: 1,
          commentLines: 1,
          mixedLines: 1,
        },
      });
    }
  });

  it("retains mixed counts across runs without comment delimiters", () => {
    for (const [f, s] of [
      ["a.rs", "/* start\nignored\n/* nested */\nmore\n*/ fn f() {}\n// eof"],
      [
        "a.ts",
        "const t = `\ntext\n// inside\n`; // tail\n/* start\n...\n*/ obj();",
      ],
      ["a.py", '# one\nx = "# data"\ny=2 # note'],
      ["a.lua", "--[[ a\nb\n]] local n=2 -- note"],
    ]) {
      const l = classify(f, "SourceOnly")!;
      expect(inspectComments(s, l).mixedLines, f).toBe(
        analyzeLines(s, l).mixedLines,
      );
    }
  });

  it("resolves every registered native parser in the packaged protocol", async () => {
    const checked = new Set<string>();
    for (const group of languages) {
      const paths = [
        ...group.extensions.map((e) => "test" + e),
        ...group.names,
      ];
      for (const file of paths) {
        const language = registeredLanguage(file)!;
        const id = language.tokei;
        if (
          !id ||
          checked.has(id) ||
          language.category === "DocumentationText" ||
          language.category === "Resource"
        )
          continue;
        const input = id === "Jupyter" ? '{"cells":[]}' : "hello\n";
        const result = await engine.analyze(input, language);
        expect(result.engine, file).toBe("Tokei");
        expect(result.lines.physicalLines, file).toBe(id === "Jupyter" ? 0 : 1);
        checked.add(id);
      }
    }
    expect(checked.size).toBe(316);
  });

  it("keeps established categories and selects the parser for each file", () => {
    for (const [file, id] of [
      ["a.tsx", "Tsx"],
      ["a.v", "Verilog"],
      ["a.py", "Python"],
      ["a.cpp", "Cpp"],
      ["a.c", "C"],
      ["A.ABAP", "Abap"],
      ["a.agda", "Agda"],
      ["a.raku", "Raku"],
      ["a.ipynb", "Jupyter"],
      ["a.blade.php", "Blade"],
      ["SConstruct", "Scons"],
      ["a.cs.st", "Smalltalk"],
      ["a.vim", "VimScript"],
      ["a.cfm", "ColdFusion"],
    ])
      expect(classify(file, "SourceOnly")?.tokei, file).toBe(id);
    expect(classify("main.tscn", "SourceOnly")).toBeNull();
    expect(classify("Nuget.config", "SourceOnly")).toBeNull();
    expect(classify("project.godot", "SourceAndConfiguration")?.name).toBe(
      "Godot Resource",
    );
    expect(classify("a.asciidoc", "SourceAndConfiguration")).toBeNull();
  });

  it("parses nested, embedded and quoted delimiters on one reusable pipe", async () => {
    expect(
      await count(
        "nested.rs",
        "/* outer\n/* inner */\nstill comment\n*/\nfn main() {} // mixed\n",
      ),
    ).toMatchObject({
      engine: "Tokei",
      lines: { codeLines: 1, commentLines: 4, mixedLines: 1, physicalLines: 5 },
    });
    expect(
      await count(
        "template.ts",
        "const s = \`hello\n// literal\nend\`; // tail\n",
      ),
    ).toMatchObject({
      engine: "Tokei",
      lines: { codeLines: 3, commentLines: 0, mixedLines: 1 },
    });
    expect(
      await count("view.html", "<script>\n// hello\nlet x=1;\n</script>\n"),
    ).toMatchObject({
      engine: "Tokei",
      lines: { codeLines: 3, commentLines: 1, physicalLines: 4 },
    });
    expect(
      await count("a.d", "/+ a\n/+ b +/\nc\n+/\nvoid main() {}"),
    ).toMatchObject({
      engine: "Tokei",
      lines: { codeLines: 1, commentLines: 4 },
    });
    expect(await count("a.ts", "// نص\r\rconst x = 5; // 🌍\r")).toMatchObject({
      engine: "Tokei",
      lines: {
        physicalLines: 3,
        blankLines: 1,
        mixedLines: 1,
        codeLines: 1,
        commentLines: 1,
      },
    });
    expect(await count("empty.ts", "")).toMatchObject({
      engine: "Tokei",
      lines: { physicalLines: 0 },
    });
    expect(await count("a.ts", "x".repeat(200000) + "\n")).toMatchObject({
      engine: "Tokei",
      lines: { physicalLines: 1 },
    });
  });

  it("counts notebook cell sources once and excludes outputs", async () => {
    const notebook = JSON.stringify({
      cells: [
        {
          cell_type: "code",
          source: ["# hello\n", "print(42)\n"],
          outputs: ["not code"],
        },
        { cell_type: "markdown", source: "Description\n" },
      ],
    });
    expect(await count("a.ipynb", notebook)).toMatchObject({
      engine: "Tokei",
      lines: { physicalLines: 3, codeLines: 1, commentLines: 2 },
    });
    expect((await count("bad.ipynb", "{")).engine).toBe("Fallback");
  });

  it("keeps complementary rules and documentation content", async () => {
    expect(await count("a.nim", "#[\ninner\n]#\n")).toMatchObject({
      engine: "CodeLines",
      lines: { commentLines: 3 },
    });
    expect(await count("a.gdshaderinc", "// header\nint a;\n")).toMatchObject({
      engine: "CodeLines",
      lines: { codeLines: 1, commentLines: 1 },
    });
    expect(await count("a.md", "# intro\n\nbody")).toMatchObject({
      engine: "CodeLines",
      lines: { contentLines: 2, blankLines: 1 },
    });
  });

  it("persists native and local results, retaining files and warnings on launch failure", async () => {
    const rootPath = await fs.mkdtemp(
      path.join(os.tmpdir(), "codelines-hybrid-"),
    );
    const project = {
      rootPath,
      id: randomUUID(),
      name: "hybrid",
      excludePatterns: [],
      isEnabled: true,
    };
    const settings = defaults(),
      options = settings.scanOptions;
    const missing = new Tokei(path.join(rootPath, "missing.exe"));
    try {
      const source = "/* a\n/* b */\nc\n*/\nfn main() {} // اختبار\n";
      await fs.writeFile(
        path.join(rootPath, "main.rs"),
        Buffer.from("\ufeff" + source, "utf16le"),
      );
      await fs.writeFile(path.join(rootPath, "main.prisma"), "// schema\n");
      const p = await scanProject(project, options);
      expect(p.countingEngine).toBe(countingEngine);
      expect(p.warnings).toEqual([]);
      expect(p.files.map((f) => f.engine)).toEqual(["CodeLines", "Tokei"]);
      expect(p.files[1].tokens).toBe(
        tokenCount(source, options.tokenizerEncoding),
      );
      expect(p.commentLines).toBe(5);
      settings.projects = [project];
      settings.lastSnapshot = snapshot(
        [p],
        options.countingScope,
        options.tokenizerEncoding,
      );
      const restored = parseSettings(
        JSON.parse(JSON.stringify(settings)),
      ).lastSnapshot!;
      expect(restored.projects[0].countingEngine).toBe(countingEngine);
      expect(analysisCsv(restored)).toContain('"Tokei"');
      const fallback = await scanProject(
        project,
        options,
        undefined,
        undefined,
        (f, l, o) => analyzeFile(f, l, o, missing),
        1,
      );
      expect(fallback.fileCount).toBe(2);
      expect(fallback.countingEngine).toBe(p.countingEngine);
      expect(fallback.warnings).toHaveLength(1);
      expect(fallback.files[1].engine).toBe("Fallback");
      expect(fallback.totalTokens).toBe(p.totalTokens);
    } finally {
      missing.close();
      await fs.rm(rootPath, { recursive: true, force: true });
    }
  });
});
