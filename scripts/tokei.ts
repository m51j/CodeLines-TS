import { execFileSync } from "node:child_process";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

const args = ["--locked", "--manifest-path", "native/Cargo.toml"];
execFileSync("cargo", ["build", "--release", ...args], { stdio: "inherit" });
const host = execFileSync("rustc", ["-vV"], { encoding: "utf8" }).match(
  /^host: (.+)$/m,
)![1];
const metadata = JSON.parse(
  execFileSync(
    "cargo",
    ["metadata", "--format-version=1", "--filter-platform", host, ...args],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  ),
) as {
  target_directory: string;
  packages: {
    name: string;
    version: string;
    manifest_path: string;
    license: string;
    source: string | null;
  }[];
};
const packages = metadata.packages.filter((p) => p.source);
const tokei = packages.find((p) => p.name === "tokei")!;
const root = path.dirname(tokei.manifest_path);
const catalog = JSON.parse(
  await readFile(path.join(root, "languages.json"), "utf8"),
).languages as Record<
  string,
  {
    name?: string;
    extensions?: string[];
    filenames?: string[];
    path_suffixes?: string[];
    line_comment?: string[];
    multi_line_comments?: string[][];
    nested_comments?: string[][];
    nested?: boolean;
  }
>;
// Tokei's template stores delimiters as escaped Rust string literals.
const decode = (s: string) => s.replace(/\\(["\\])/g, "$1");
const rows = Object.entries(catalog).map(([id, v]) =>
  JSON.stringify({
    id,
    name: v.name ?? id,
    extensions: v.extensions,
    names: v.filenames,
    suffixes: v.path_suffixes,
    comments: v.line_comment?.map(decode),
    blocks: v.multi_line_comments?.map((pair) => pair.map(decode)),
    nested: v.nested,
    nestedBlocks: v.nested_comments?.map((pair) => pair.map(decode)),
  }),
);
const registry = "src/domain/tokei.generated.json";
const data =
  '{"version":"' +
  tokei.version +
  '","languages":[\n' +
  rows.join(",\n") +
  "\n]}\n";
if (process.argv.includes("--sync")) {
  await writeFile(registry, data);
  await copyFile(path.join(root, "LICENCE-MIT"), "native/TOKEI-LICENSE.txt");
} else if (
  (await readFile(registry, "utf8")).replaceAll("\r\n", "\n") !== data
) {
  throw new Error(
    "Tokei registry changed. Run npm run native:sync and review the updated registry.",
  );
}

const dir = "artifacts/native";
await mkdir(dir, { recursive: true });
const exe = "codelines-tokei" + (process.platform === "win32" ? ".exe" : "");
await copyFile(
  path.join(metadata.target_directory, "release", exe),
  path.join(dir, exe),
);
const notices: string[] = [];
for (const p of packages) {
  const folder = path.dirname(p.manifest_path);
  notices.push(
    p.name +
      " " +
      p.version +
      " (" +
      p.license +
      ")\nhttps://crates.io/crates/" +
      p.name +
      "/" +
      p.version,
  );
  for (const f of await readdir(folder, { withFileTypes: true })) {
    if (
      f.isFile() &&
      /^(licen[cs]e|copying|notice|copyright)([.-]|$)/i.test(f.name)
    )
      notices.push(await readFile(path.join(folder, f.name), "utf8"));
  }
}
await writeFile(path.join(dir, "RUST-LICENSES.txt"), notices.join("\n\n"));
