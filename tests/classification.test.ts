import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { classify } from "../src/domain/languages";
import { defaults } from "../src/domain/defaults";
import { scanProject } from "../src/services/scanner";
import { parseSettings } from "../src/services/persistence";
import { snapshot } from "../src/domain/metrics";

const excluded = [
  ["deps.d", "obj.o: a.h b.h\n"],
  ["cargo.d", "C:\\work\\build.exe: C:\\work\\src\\main.rs\n"],
  ["part.inc", "unknown"],
  ["test.cls", "unknown"],
  ["unknown.pp", "text"],
  ["firmware.hex", ":00000001FF"],
  ["firmware.ihex", ":00000001FF"],
  ["icon.svg", "<svg/>"],
  ["strings.po", 'msgid "text"'],
  ["titles.srt", "1\n00:00:01,000 --> 00:00:03,000\nHello"],
  ["requirements.in", "django"],
  ["Makefile.in", "all: build"],
  ["data.in", "1234"],
  ["unknown.tpl", "hello"],
  ["package.cls", "\\ProvidesClass{book}"],
];
it.each(excluded)("keeps %s out of default source totals", (file, content) => {
  expect(classify(file, "SourceOnly", content)).toBeNull();
  expect(classify(file, "AllText", content)).toBeTruthy();
});
it.each([
  ["hello.d", "module app;\nimport std.stdio;", "D"],
  ["test.inc", "<?php // welcome", "PHP"],
  ["common.inc", "procedure DoIt;", "Pascal"],
  ["cpu.inc", "%define WIDTH 10", "Assembly"],
  ["data.inc", 'SRC_URI = "file://source"', "Bitbake"],
  ["a.cls", "public with sharing class Demo {}", "Apex"],
  ["a.cls", "VERSION 1.0 CLASS", "Visual Basic"],
  ["library.pp", "unit Engine;", "Pascal"],
  ["site.pp", "class webserver { }", "Puppet"],
  ["configure.in", "AC_INIT([tool],[1])", "Autoconf"],
  ["page.tpl", "<html></html>", "HTML"],
  ["view.tpl", "{% if ready %}", "Jinja"],
  ["defs.tpl", "template definitions;", "Pan"],
])("requires source evidence in %s for %s", (file, content, name) => {
  expect(classify(file, "SourceOnly")).toBeNull();
  expect(classify(file, "SourceOnly", content)?.name).toBe(name);
});
it("resolves scope before tokenization and preserves resource counts across reload", async () => {
  const rootPath = await fs.mkdtemp(
    path.join(os.tmpdir(), "codelines-scopes-"),
  );
  const project = {
    id: randomUUID(),
    rootPath,
    name: "scope",
    excludePatterns: [],
    isEnabled: true,
  };
  try {
    for (const [f, text] of excluded)
      await fs.writeFile(path.join(rootPath, f), text);
    await fs.writeFile(
      path.join(rootPath, "module.d"),
      Buffer.from("\ufeffmodule test;\n", "utf16le"),
    );
    await fs.writeFile(path.join(rootPath, "test.inc"), "<?php\n// comment\n");
    const settings = defaults();
    settings.projects = [project];
    const options = settings.scanOptions;
    const source = await scanProject(project, options);
    expect(source.files.map((f) => f.language)).toEqual(["D", "PHP"]);
    expect(source.commentLines).toBe(1);
    const config = await scanProject(project, {
      ...options,
      countingScope: "SourceAndConfiguration",
    });
    expect(config.files.map((f) => f.relativePath)).toEqual([
      "Makefile.in",
      "module.d",
      "requirements.in",
      "test.inc",
    ]);
    const all = await scanProject(project, {
      ...options,
      countingScope: "AllText",
    });
    expect(all.fileCount).toBe(excluded.length + 2);
    expect(all.warnings).toEqual([]);
    expect(
      all.files.find((f) => f.relativePath === "package.cls")?.language,
    ).toBe("LaTeX");
    const result = parseSettings({
      ...settings,
      lastSnapshot: snapshot([all], "AllText", options.tokenizerEncoding),
    });
    expect(
      result.lastSnapshot?.projects[0].files.find(
        (f) => f.relativePath === "icon.svg",
      ),
    ).toMatchObject({
      category: "Resource",
      language: "SVG",
      lines: { codeLines: 0, contentLines: 1 },
    });
  } finally {
    await fs.rm(rootPath, { recursive: true, force: true });
  }
});
