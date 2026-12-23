import fs from "node:fs/promises";
import path from "node:path";
import { arr, num, obj, str } from "./model";
import { jsonLines, list, readJson } from "./io";
/**
 * Agents delete their own logs (Claude Code after 30 days by default), so records
 * already read are kept here once their source is gone. Unlike the cache, this
 * cannot be rebuilt: files are only ever appended to, one JSON line per lost source.
 */
export interface Usage {
  ts: number;
  request: string;
}
export interface LostSource<T> {
  file: string;
  records: T[];
}
export const archiveFile = (cacheDirectory: string, id: string): string =>
  path.join(path.dirname(cacheDirectory), "archive", id + ".jsonl");
export async function isMissing(file: string): Promise<boolean> {
  try {
    await fs.lstat(file);
    return false;
  } catch (e) {
    // An unreadable folder or a locked drive is not a deletion.
    return (e as NodeJS.ErrnoException).code === "ENOENT";
  }
}
async function readArchive<T extends Usage>(
  file: string,
  signal?: AbortSignal,
): Promise<LostSource<T>[]> {
  return jsonLines(
    file,
    (line) => {
      if (!line) return null;
      const d = obj(JSON.parse(line));
      return {
        file: str(d.file),
        records: arr(d.records).filter(
          (r) => typeof obj(r).ts === "number",
        ) as unknown as T[],
      };
    },
    signal,
  );
}
/** Adds what the archive does not hold yet, so repeating an interrupted run is harmless. */
async function append<T extends Usage>(
  file: string,
  held: LostSource<T>[],
  lost: LostSource<T>[],
): Promise<LostSource<T>[]> {
  const known = new Map<string, Set<string>>();
  for (const source of held) {
    let records = known.get(source.file);
    if (!records) known.set(source.file, (records = new Set()));
    for (const r of source.records) records.add(JSON.stringify(r));
  }
  const added = lost
    .map((source) => {
      const records = known.get(source.file);
      return records
        ? {
            file: source.file,
            records: source.records.filter(
              (r) => !records.has(JSON.stringify(r)),
            ),
          }
        : source;
    })
    .filter((source) => source.records.length);
  if (!added.length) return [];
  await fs.mkdir(path.dirname(file), { recursive: true });
  const handle = await fs.open(file, "a");
  try {
    for (const source of added)
      // The leading newline isolates a line cut short by an earlier crash, and
      // readline would split on the two Unicode separators JSON leaves as they are.
      await handle.appendFile(
        "\n" +
          JSON.stringify(source)
            .replaceAll("\u2028", "\\u2028")
            .replaceAll("\u2029", "\\u2029") +
          "\n",
      );
    await handle.sync();
  } finally {
    await handle.close();
  }
  return added;
}
/**
 * Archives the lost sources and returns every archived record that no present log
 * contains. Present logs always win, so a moved, compressed or restored log is not
 * counted twice.
 */
export async function retain<T extends Usage>(
  file: string,
  live: T[],
  liveSources: { has(file: string): boolean },
  lost: LostSource<T>[],
  signal?: AbortSignal,
): Promise<T[]> {
  const requests = new Set<string>();
  for (const r of live) if (r.request) requests.add(r.request);
  const absent = (source: LostSource<T>): LostSource<T> => ({
    file: source.file,
    records: source.records.filter((r) =>
      r.request ? !requests.has(r.request) : !liveSources.has(source.file),
    ),
  });
  const held = await readArchive<T>(file, signal),
    added = await append(file, held, lost.map(absent));
  return [...held.map(absent), ...added].flatMap((source) => source.records);
}
/**
 * Archives usage that only the original CodeLines cache still holds. Runs as part of
 * the import the user asks for; the legacy files are read and never changed.
 */
export async function importLegacyUsage(
  legacyCache: string,
  cacheDirectory: string,
): Promise<number> {
  let count = 0;
  for (const name of await list(legacyCache)) {
    if (!name.endsWith(".json")) continue;
    const id = name.slice(0, -".json".length),
      lost: LostSource<Usage>[] = [];
    for (const [file, entry] of Object.entries(
      obj(obj(await readJson(path.join(legacyCache, name))).Files),
    )) {
      // Codex compresses old rollouts in place; the adapter still reads those.
      if (!(await isMissing(file)) || !(await isMissing(file + ".zst")))
        continue;
      const records = arr(obj(entry).Records)
        .map((r) => legacyRecord(id, obj(r)))
        .filter((r) => r.ts > 0);
      if (records.length) lost.push({ file, records });
    }
    const target = archiveFile(cacheDirectory, id);
    for (const source of await append(target, await readArchive(target), lost))
      count += source.records.length;
  }
  return count;
}
function legacyRecord(id: string, r: Record<string, unknown>): Usage {
  const common = {
    ts: num(r.Ts),
    model: str(r.Model) || "unknown",
    input: num(r.Input),
    cacheRead: num(r.CacheRead),
    output: num(r.Output),
    thinking: num(r.Thinking),
    session: str(r.Session),
    request: str(r.Request),
    cwd: str(r.Cwd),
  };
  return id === "claude"
    ? ({
        ...common,
        cacheWrite5m: num(r.Write5m),
        cacheWrite1h: num(r.Write1h),
        branch: str(r.Branch),
      } as Usage)
    : ({
        ...common,
        cacheWrite: num(r.CacheWrite),
        cost: typeof r.Cost === "number" ? r.Cost : null,
        calls: num(r.Calls) || 1,
      } as Usage);
}
