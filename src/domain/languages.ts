import type { Category, Scope } from "../shared/contracts";
import catalog from "./tokei.generated.json";
export const countingEngine = `Tokei ${catalog.version} + CodeLines v2`;
export interface Language {
  name: string;
  category: Category;
  extensions: string[];
  names: string[];
  comments: string[];
  blocks: [string, string][];
  tokei?: string;
  extraMarkers?: string[];
  nested?: boolean;
  nestedBlocks?: [string, string][];
}
const language = (
  name: string,
  category: Category,
  extensions: string[],
  comments: string[] = [],
  blocks: [string, string][] = [],
  names: string[] = [],
): Language => ({ name, category, extensions, comments, blocks, names });
const source = (
  n: string,
  e: string[],
  c: string[] = [],
  b: [string, string][] = [],
  f: string[] = [],
) => language(n, "SourceCode", e, c, b, f);
const config = (
  n: string,
  e: string[],
  c: string[] = [],
  b: [string, string][] = [],
) => language(n, "Configuration", e, c, b);
const text = (n: string, e: string[]) => language(n, "DocumentationText", e);
const cblock: [string, string][] = [["/*", "*/"]];
const xmlblock: [string, string][] = [["<!--", "-->"]];
// Keep CodeLines display names, scope and fallback rules for existing files.
const builtins: Language[] = [
  source("C#", [".cs", ".csx", ".cake"], ["//"], cblock),
  source("XAML", [".xaml", ".axaml"], [], xmlblock),
  source("Razor", [".razor", ".cshtml"], ["//"], [["@*", "*@"], ...xmlblock]),
  source("TypeScript", [".ts", ".tsx", ".mts", ".cts"], ["//"], cblock),
  source("JavaScript", [".js", ".jsx", ".mjs", ".cjs"], ["//"], cblock),
  source("HTML", [".html", ".htm", ".xhtml"], [], xmlblock),
  source(
    "CSS",
    [".css", ".scss", ".sass", ".less", ".styl", ".pcss"],
    ["//"],
    cblock,
  ),
  source("SQL", [".sql", ".psql", ".pgsql", ".plsql", ".ddl"], ["--"], cblock),
  source("Dart", [".dart"], ["//"], cblock),
  source(
    "C/C++",
    [
      ".c",
      ".cc",
      ".cpp",
      ".cxx",
      ".h",
      ".hh",
      ".hpp",
      ".hxx",
      ".inl",
      ".ipp",
      ".tpp",
      ".ixx",
      ".cppm",
      ".ino",
      ".cu",
      ".cuh",
    ],
    ["//"],
    cblock,
  ),
  source("Python", [".py", ".pyw", ".pyi", ".pyx", ".pxd"], ["#"]),
  source("Rust", [".rs"], ["//"], cblock),
  source("Java", [".java"], ["//"], cblock),
  source("Kotlin", [".kt", ".kts"], ["//"], cblock),
  source("Swift", [".swift"], ["//"], cblock),
  source("Objective-C", [".m", ".mm"], ["//"], cblock),
  source("PowerShell", [".ps1", ".psm1", ".psd1"], ["#"], [["<#", "#>"]]),
  source("Batch", [".bat", ".cmd"], ["REM ", "::"]),
  source("Shell", [".sh", ".bash", ".zsh", ".fish", ".ksh", ".csh"], ["#"]),
  source("Go", [".go"], ["//"], cblock),
  source("PHP", [".php", ".phtml"], ["//", "#"], cblock),
  source(
    "Ruby",
    [".rb", ".rake", ".gemspec", ".ru"],
    ["#"],
    [],
    ["Rakefile", "Gemfile", "Vagrantfile", "Podfile", "Fastfile", "Brewfile"],
  ),
  source("F#", [".fs", ".fsx", ".fsi"], ["//"], [["(*", "*)"]]),
  source("Visual Basic", [".vb", ".vbs", ".bas"], ["'"]),
  source("Lua", [".lua", ".luau"], ["--"], [["--[[", "]]"]]),
  source("R", [".r"], ["#"]),
  source("Vue", [".vue"], ["//"], [...cblock, ...xmlblock]),
  source("Svelte", [".svelte"], ["//"], [...cblock, ...xmlblock]),
  source("Astro", [".astro"], ["//"], [...cblock, ...xmlblock]),
  source(
    "Build Script",
    [".gradle", ".mk", ".dockerfile", ".just"],
    ["#", "//"],
    cblock,
    [
      "Makefile",
      "GNUmakefile",
      "Dockerfile",
      "Containerfile",
      "Jenkinsfile",
      "Justfile",
      "meson.build",
    ],
  ),
  source("CMake", [".cmake"], ["#"], [["#[[", "]]"]], ["CMakeLists.txt"]),
  source("Starlark", [".bzl", ".bazel", ".star"], ["#"]),
  // Game engines and shaders
  source("GDScript", [".gd"], ["#"]),
  source("Godot Shader", [".gdshader", ".gdshaderinc"], ["//"], cblock),
  source(
    "GLSL",
    [
      ".glsl",
      ".vert",
      ".frag",
      ".geom",
      ".comp",
      ".tesc",
      ".tese",
      ".vsh",
      ".fsh",
    ],
    ["//"],
    cblock,
  ),
  source(
    "HLSL",
    [".hlsl", ".hlsli", ".fx", ".fxh", ".cginc", ".compute", ".usf", ".ush"],
    ["//"],
    cblock,
  ),
  source("ShaderLab", [".shader"], ["//"], cblock),
  source("WGSL", [".wgsl"], ["//"], cblock),
  source("Metal", [".metal"], ["//"], cblock),
  source("GameMaker", [".gml"], ["//"], cblock),
  source("Ren'Py", [".rpy"], ["#"]),
  source("Haxe", [".hx"], ["//"], cblock),
  source("ActionScript", [".as"], ["//"], cblock),
  source("Squirrel", [".nut"], ["//", "#"], cblock),
  source("Wren", [".wren"], ["//"], cblock),
  source("Fennel", [".fnl"], [";"]),
  // General purpose
  source("Scala", [".scala", ".sc", ".sbt"], ["//"], cblock),
  source("Groovy", [".groovy", ".gvy"], ["//"], cblock),
  source("Perl", [".pl", ".pm"], ["#"]),
  source("Haskell", [".hs", ".lhs"], ["--"], [["{-", "-}"]]),
  source("Elm", [".elm"], ["--"], [["{-", "-}"]]),
  source("PureScript", [".purs"], ["--"], [["{-", "-}"]]),
  source("Lean", [".lean"], ["--"], [["/-", "-/"]]),
  source("OCaml", [".ml", ".mli"], [], [["(*", "*)"]]),
  source("Elixir", [".ex", ".exs"], ["#"]),
  source("Erlang", [".erl", ".hrl"], ["%"]),
  source("Gleam", [".gleam"], ["//"]),
  source("Clojure", [".clj", ".cljs", ".cljc", ".edn"], [";"]),
  source("Lisp", [".lisp", ".lsp", ".el"], [";"], [["#|", "|#"]]),
  source("Scheme", [".scm", ".ss", ".rkt"], [";"], [["#|", "|#"]]),
  source("Zig", [".zig", ".zon"], ["//"]),
  source("Odin", [".odin"], ["//"], cblock),
  source("Nim", [".nim", ".nims", ".nimble"], ["#"], [["#[", "]#"]]),
  source("Crystal", [".cr"], ["#"]),
  source("Julia", [".jl"], ["#"], [["#=", "=#"]]),
  source("Vala", [".vala", ".vapi"], ["//"], cblock),
  source("Fortran", [".f", ".for", ".f90", ".f95", ".f03", ".f08"], ["!"]),
  source(
    "Pascal",
    [".pas", ".dpr", ".dpk", ".lpr"],
    ["//"],
    [
      ["{", "}"],
      ["(*", "*)"],
    ],
  ),
  source("Ada", [".adb", ".ads", ".ada"], ["--"]),
  source("COBOL", [".cob", ".cbl", ".cpy"], ["*>"]),
  source("Tcl", [".tcl"], ["#"]),
  source("AWK", [".awk"], ["#"]),
  source("CoffeeScript", [".coffee"], ["#"], [["###", "###"]]),
  source("QML", [".qml"], ["//"], cblock),
  source("Solidity", [".sol"], ["//"], cblock),
  source("Nix", [".nix"], ["#"], cblock),
  source("AutoHotkey", [".ahk"], [";"], cblock),
  source("AutoIt", [".au3"], [";"], [["#cs", "#ce"]]),
  source("Inno Setup", [".iss"], [";", "//"]),
  source("NSIS", [".nsi", ".nsh"], [";", "#"], cblock),
  source("Gherkin", [".feature"], ["#"]),
  // Hardware, embedded and low level
  source("Assembly", [".asm", ".s", ".nasm"], [";", "//"], cblock),
  source("Verilog", [".v", ".vh", ".sv", ".svh"], ["//"], cblock),
  source("VHDL", [".vhd", ".vhdl"], ["--"]),
  source(
    "Structured Text",
    [".st", ".iecst"],
    ["//"],
    [["(*", "*)"], ...cblock],
  ),
  source("Linker Script", [".ld", ".lds"], [], cblock),
  source("Device Tree", [".dts", ".dtsi"], ["//"], cblock),
  source("Resource Script", [".rc", ".rc2"], ["//"], cblock),
  source("WebAssembly", [".wat", ".wast"], [";;"], [["(;", ";)"]]),
  // Schemas and infrastructure
  source("Protocol Buffers", [".proto"], ["//"], cblock),
  source("Thrift", [".thrift"], ["//", "#"], cblock),
  source("GraphQL", [".graphql", ".gql"], ["#"]),
  source("Prisma", [".prisma"], ["//"]),
  source("Terraform", [".tf", ".tfvars", ".hcl"], ["#", "//"], cblock),
  source("Bicep", [".bicep"], ["//"], cblock),
  // Templates
  source("ERB", [".erb"], [], [["<%#", "%>"], ...xmlblock]),
  source("EJS", [".ejs"], [], [["<%#", "%>"], ...xmlblock]),
  source("JSP", [".jsp", ".jspx"], [], [["<%--", "--%>"], ...xmlblock]),
  source("Jinja", [".jinja", ".jinja2", ".j2"], [], [["{#", "#}"]]),
  source("Twig", [".twig"], [], [["{#", "#}"]]),
  source(
    "Handlebars",
    [".hbs", ".handlebars", ".mustache"],
    [],
    [["{{!--", "--}}"], ["{{!", "}}"], ...xmlblock],
  ),
  source(
    "Liquid",
    [".liquid"],
    [],
    [["{% comment %}", "{% endcomment %}"], ...xmlblock],
  ),
  source("Pug", [".pug", ".jade"], ["//"]),
  source("Vyper", [".vy", ".vyi"], ["#"]),
  source("Apex Trigger", [".trigger"], ["//"], cblock),
  config(
    "JSON",
    [
      ".json",
      ".jsonc",
      ".json5",
      ".webmanifest",
      ".code-workspace",
      ".asmdef",
      ".uproject",
      ".uplugin",
    ],
    ["//"],
    cblock,
  ),
  config(
    "XML",
    [
      ".xml",
      ".config",
      ".props",
      ".targets",
      ".csproj",
      ".fsproj",
      ".vbproj",
      ".vcxproj",
      ".sqlproj",
      ".shproj",
      ".projitems",
      ".pubxml",
      ".nuspec",
      ".ruleset",
      ".resx",
      ".xsd",
      ".xsl",
      ".xslt",
      ".plist",
      ".wxs",
      ".wxi",
    ],
    [],
    xmlblock,
  ),
  config("YAML", [".yaml", ".yml"], ["#"]),
  config("TOML", [".toml"], ["#"]),
  config(
    "INI",
    [".ini", ".editorconfig", ".properties", ".cfg", ".conf"],
    ["#", ";"],
  ),
  // Scenes, resources and project settings share Godot's ConfigFile syntax.
  // Generated .import and .uid sidecars are deliberately left unregistered.
  config("Godot Resource", [".tscn", ".tres", ".godot", ".gdextension"], [";"]),
  config("Solution", [".sln", ".slnx"], ["#"]),
  text("Markdown", [".md", ".markdown", ".mdx", ".rmd", ".qmd"]),
  text("Text", [".txt", ".text", ".log"]),
  text("Documentation", [".rst", ".adoc", ".asc", ".org"]),
  text("LaTeX", [".tex", ".bib"]),
];
const byExtension = new Map<string, Language>(),
  byName = new Map<string, Language>(),
  bySuffix = new Map<string, Language>();
for (const l of builtins) {
  for (const e of l.extensions) if (!byExtension.has(e)) byExtension.set(e, l);
  for (const n of l.names)
    if (!byName.has(n.toLowerCase())) byName.set(n.toLowerCase(), l);
}
const documentation = new Set([
  "AsciiDoc",
  "Djot",
  "Markdown",
  "Mdx",
  "Org",
  "Po",
  "ReStructuredText",
  "Tex",
  "Text",
  "Typst",
  "UnrealDeveloperMarkdown",
]);
const resources = new Set(["Hex", "IntelHex", "Svg"]);
const configuration = new Set([
  "Cabal",
  "DotNetResource",
  "ForgeConfig",
  "GodotTextScene",
  "Ini",
  "Json",
  "MsBuild",
  "NuGetConfig",
  "RON",
  "Toml",
  "UnrealPlugin",
  "UnrealProject",
  "VisualStudioProject",
  "VisualStudioSolution",
  "XcodeConfig",
  "Xml",
  "XSL",
  "Yaml",
]);
// Register the actual parser per path, even for grouped languages like C/C++
// and CSS. The shared lookup works for Git paths that no longer exist on disk.
const parsers = new Map(catalog.languages.map((l) => [l.id, l]));
const overrides = new Map([
  [".v", "Verilog"],
  [".cfg", "Ini"],
  [".cginc", "Hlsl"],
]);
for (const spec of catalog.languages) {
  const add = (key: string, index: Map<string, Language>) => {
    const existing = index.get(key);
    if (existing?.tokei || key === ".vy") return; // .vy is Vyper, not Menhir.
    const parser = parsers.get(overrides.get(key) ?? spec.id)!;
    const category = resources.has(parser.id)
      ? "Resource"
      : documentation.has(parser.id)
        ? "DocumentationText"
        : configuration.has(parser.id)
          ? "Configuration"
          : "SourceCode";
    const blocks = (parser.blocks ?? []) as [string, string][];
    const nestedBlocks = (parser.nestedBlocks ?? []) as [string, string][];
    let base =
      existing ??
      language(
        parser.name,
        category,
        index === byExtension ? [key] : [],
        parser.comments,
        [...blocks, ...nestedBlocks],
        index === byName ? [key] : [],
      );
    // Make and Docker use '#'. A path glob or URL is not a C comment.
    if (["Makefile", "Dockerfile", "Just", "Meson"].includes(parser.id))
      base = { ...base, comments: parser.comments ?? ["#"], blocks };
    // Preserve markers not known to Tokei (e.g. Nim #[, CMake #[[,
    // WebAssembly (; and JSON with comments).
    const extraMarkers = [
      ...base.comments.filter(
        (m) => !parser.comments?.some((c) => m.startsWith(c)),
      ),
      ...base.blocks
        .filter(([m]) => ![...blocks, ...nestedBlocks].some(([b]) => m === b))
        .map(([m]) => m),
    ];
    index.set(key, {
      ...base,
      tokei: parser.id,
      nested: parser.nested,
      nestedBlocks,
      // Tokei delegates script and style regions to their embedded parsers.
      extraMarkers: parser.id === "Svelte" ? [] : extraMarkers,
    });
  };
  for (const ext of spec.extensions ?? [])
    add("." + ext.toLowerCase(), ext.includes(".") ? bySuffix : byExtension);
  for (const name of spec.names ?? []) add(name.toLowerCase(), byName);
  for (const suffix of spec.suffixes ?? []) add(suffix.toLowerCase(), bySuffix);
}
// Group only the display inventory. Classification retains the exact parser
// and fallback delimiters for each extension or file name.
const inventory = new Map<string, Language>();
for (const [key, l] of [...byExtension, ...byName, ...bySuffix]) {
  const group = inventory.get(l.name) ?? {
    ...l,
    extensions: [] as string[],
    names: [] as string[],
  };
  if (byName.has(key)) group.names.push(key);
  else group.extensions.push(key);
  inventory.set(l.name, group);
}
export const languages = [...inventory.values()];
export function extension(path: string): string {
  const n = path.replaceAll("\\", "/").split("/").pop() ?? "";
  const i = n.lastIndexOf(".");
  return i < 0 ? "" : n.slice(i);
}
export function registeredLanguage(path: string): Language | undefined {
  const name = path.replaceAll("\\", "/").split("/").pop()?.toLowerCase() ?? "";
  // An exact file name outranks its extension (CMakeLists.txt is not Text).
  let found = byName.get(name);
  if (!found) {
    for (const [suffix, l] of bySuffix) if (name.endsWith(suffix)) found = l;
    found ??= byExtension.get(extension(name));
  }
  return found;
}

// A filename alone cannot distinguish generated dependencies from D, or
// an include from a BitBake recipe. Probe a bounded prefix after decoding.
export const needsContent = (path: string) =>
  /\.(?:d|inc|cls|pp|in|tpl|srt)$/i.test(path);
export const probeLength = 16384;
function disambiguate(path: string, content: string): Language | undefined {
  const name = path.replaceAll("\\", "/").split("/").pop()!.toLowerCase();
  const s = content.slice(0, probeLength);
  const as = (ext: string) => byExtension.get(ext);
  switch (extension(name)) {
    case ".d":
      // Make-style dependency targets, including drive-qualified paths.
      if (
        /^(?:[a-z]:)?[^\r\n:]+\.(?:o|obj|exe|a|lib|dll|d|rlib|rmeta):\s/im.test(
          s,
        )
      )
        return;
      if (
        /^\s*(?:(?:public|static)\s+)?(?:module|import)\s+[\w.]+(?:\s*[:;,])|^\s*(?:void|int)\s+main\s*\(|^\s*\/\+/m.test(
          s,
        )
      )
        return as(".d");
      break;
    case ".inc":
      if (/<\?(?:php\b|=)/i.test(s)) return as(".php");
      if (
        /^\s*(?:%include|%define|%macro|\.section|\.equ|\.macro|\.text\b|section\s+\.|[\w.]+\s+(?:equ|proc|macro)\b|(?:mov|push|ldr|str|add|jmp)\s+\w+\s*,)/im.test(
          s,
        )
      )
        return as(".asm");
      if (/^\s*(?:#(?:ifn?def|define|include|pragma)\b|typedef\s+)/m.test(s))
        return as(".h");
      if (
        /^\s*(?:require\s+[\w./-]+\.inc|inherit\s+\w+|(?:SRC_URI|DESCRIPTION|LICENSE|DEPENDS|SUMMARY)\s*[+?]?=)/m.test(
          s,
        )
      )
        return as(".bb");
      if (
        /^\s*(?:procedure|function|uses|const|var|type)\s+\w+|\{\$\w+/im.test(s)
      )
        return as(".pas");
      break;
    case ".pp":
      if (
        /^\s*(?:unit|program|library|procedure|function|uses)\s+\w+|^\s*begin\b|\{\$\w+/im.test(
          s,
        )
      )
        return as(".pas");
      if (
        /^\s*(?:(?:class|define|node)\s+[\w:.'"-]+\s*[({]|(?:include|contain)\s+[\w:]+|[\w:]+\s*\{\s*['"$]|[$][\w:]+\s*=)/m.test(
          s,
        )
      )
        return as(".pp");
      break;
    case ".cls":
      if (
        /\\(?:NeedsTeXFormat|ProvidesClass|LoadClass|DeclareOption|RequirePackage)\b/.test(
          s,
        )
      )
        return as(".tex");
      if (
        /^\s*(?:VERSION\s+\d+(?:\.\d+)?\s+CLASS|Attribute\s+VB_\w+|Option\s+Explicit|(?:Public|Private)\s+(?:Sub|Function|Property)\b)/im.test(
          s,
        )
      )
        return as(".bas");
      if (
        /^\s*(?:@\w+\s+)*(?:(?:public|global|private|virtual|abstract|(?:with|without|inherited)\s+sharing)\s+)*(?:class|interface|enum)\s+\w+[^;{}]*\{/im.test(
          s,
        )
      )
        return source("Apex", [".cls"], ["//"], cblock);
      break;
    case ".in":
      if (/^(?:requirements(?:[-.]\w+)*|constraints)\.in$/.test(name))
        return config("Requirements", [".in"], ["#"]);
      if (/^(?:gnu)?makefile\.in$/.test(name))
        return config("Makefile template", [".in"], ["#"]);
      if (/^\s*(?:AC_INIT|AC_PREREQ|AM_INIT_AUTOMAKE)\s*\(/m.test(s))
        return as(".in");
      if (/^\s*#cmakedefine(?:01)?\b/m.test(s)) return as(".cmake");
      break;
    case ".tpl":
      if (/<\?php\b/i.test(s)) return as(".php");
      if (/\{%\s*(?:extends|block|for|if|include)\b/.test(s)) return as(".j2");
      if (/\{\{[#/!>]/.test(s)) return as(".hbs");
      if (
        /^\s*(?:(?:structure|unique|declaration)\s+)?template\s+[\w./-]+\s*;/m.test(
          s,
        )
      )
        return as(".pan");
      if (/<(?:!doctype\s+html|html|div|body|span|p|section)\b/i.test(s))
        return as(".html");
      break;
    case ".srt":
      if (
        /^\s*set\s+(?:mode|application)\s+|^\s*template\s+[\w-]+\s*$/m.test(s)
      )
        return as(".srt");
      return text("Subtitles", [".srt"]);
  }
  return;
}

export function classify(
  path: string,
  scope: Scope,
  content?: string,
): Language | null {
  const found = needsContent(path)
    ? disambiguate(path, content ?? "")
    : registeredLanguage(path);
  if (!found) return scope === "AllText" ? text("Plain Text", []) : null;
  return scope === "AllText" ||
    found.category === "SourceCode" ||
    (scope === "SourceAndConfiguration" && found.category === "Configuration")
    ? found
    : null;
}
