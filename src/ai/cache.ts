import fs from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { cancelled } from "../services/scanner";
import { archiveFile, isMissing, retain, type Usage } from "./archive";
import { exists, jsonLines, readJson, UnreadableLog } from "./io";
interface Entry<T> {
  size: number;
  mtime: number;
  related?: number;
  records: T[];
}
interface Cache<T> {
  version: string;
  files: Map<string, Entry<T>>;
}
const cacheFile = (directory: string, id: string) =>
  path.join(directory, id + ".jsonl");
/** Whether earlier runs kept anything for an agent that is no longer installed. */
export const hasHistory = async (
  directory: string,
  id: string,
): Promise<boolean> =>
  (
    await Promise.all(
      [
        archiveFile(directory, id),
        cacheFile(directory, id),
        path.join(directory, id + ".json"),
      ].map(exists),
    )
  ).some(Boolean);
async function readCache<T>(
  file: string,
  signal?: AbortSignal,
): Promise<Cache<T>> {
  const cache: Cache<T> = { version: "", files: new Map() };
  await jsonLines(
    file,
    (line) => {
      const d = JSON.parse(line) as Entry<T> & {
        version?: string;
        file?: string;
      };
      if (typeof d.version === "string") cache.version = d.version;
      else if (typeof d.file === "string" && Array.isArray(d.records)) {
        const { file: name, ...entry } = d;
        cache.files.set(name, entry);
      }
      return null;
    },
    signal,
  );
  return cache;
}
/** Up to 1.4.0 a cache was one JSON document, which V8 cannot load past 512 MB. */
async function readSingleDocument<T>(file: string): Promise<Cache<T> | null> {
  const d = (await readJson(file)) as {
    version?: string;
    files?: Record<string, Entry<T>>;
  } | null;
  if (!d?.files || typeof d.files !== "object") return null;
  return {
    version: d.version ?? "",
    files: new Map(
      Object.entries(d.files).filter(([, e]) => Array.isArray(e?.records)),
    ),
  };
}
async function writeCache<T>(
  file: string,
  { version, files }: Cache<T>,
  signal?: AbortSignal,
): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    await pipeline(
      Readable.from(
        (function* () {
          yield JSON.stringify({ version }) + "\n";
          for (const [name, entry] of files)
            yield JSON.stringify({ file: name, ...entry }) + "\n";
        })(),
      ),
      createWriteStream(tmp, { flags: "wx", flush: true }),
      { signal },
    );
    await fs.rename(tmp, file);
  } catch (e) {
    cancelled(signal);
    throw e;
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
export interface CacheOptions<T> {
  directory: string;
  id: string;
  version: string;
  parse: (file: string) => Promise<T[]>;
  rescan: boolean;
  signal?: AbortSignal;
  progress?: (done: number, total: number) => void;
  related?: (file: string) => Promise<number>;
}
/** Parses new and changed logs only, and keeps the records of logs that were deleted. */
export async function cached<T extends Usage>(
  files: string[],
  options: CacheOptions<T>,
): Promise<T[]> {
  const { directory, id, version, signal, progress, related } = options,
    file = cacheFile(directory, id),
    old = path.join(directory, id + ".json"),
    migrating = !(await exists(file)) && (await exists(old)),
    single = migrating ? await readSingleDocument<T>(old) : null,
    previous = single ?? (await readCache<T>(file, signal)),
    // A full rescan ignores the cached records but still needs to know which logs are gone.
    reusable = !options.rescan && previous.version === version,
    next: Cache<T> = { version, files: new Map() },
    records: T[] = [];
  let done = 0,
    changed = !!single || previous.version !== version;
  for (const f of files) {
    cancelled(signal);
    const known = previous.files.get(f);
    try {
      const stat = await fs.stat(f),
        extra = related ? await related(f) : undefined;
      let entry = reusable ? known : undefined;
      if (
        !entry ||
        entry.size !== stat.size ||
        entry.mtime !== stat.mtimeMs ||
        entry.related !== extra
      ) {
        entry = {
          size: stat.size,
          mtime: stat.mtimeMs,
          related: extra,
          records: await options.parse(f),
        };
        changed = true;
      }
      next.files.set(f, entry);
    } catch (e) {
      cancelled(signal);
      if (e instanceof UnreadableLog) {
        // One damaged log must not hide the agent's others; it is tried again next time.
        if (known) next.files.set(f, known);
      } else if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    for (const record of next.files.get(f)?.records ?? []) records.push(record);
    done++;
    if (done % 25 === 0 || done === files.length)
      progress?.(done, files.length);
  }
  const lost = new Map<string, T[]>();
  const collect = async (cache: Cache<T> | null) => {
    for (const [f, entry] of cache?.files ?? []) {
      if (next.files.has(f) || lost.has(f)) continue;
      changed = true;
      if (await isMissing(f)) lost.set(f, entry.records);
    }
  };
  await collect(previous);
  // The backup beside a single-document cache can hold logs deleted before its last save.
  if (single) await collect(await readSingleDocument<T>(old + ".bak"));
  cancelled(signal);
  const kept = await retain(
    archiveFile(directory, id),
    records,
    next.files,
    [...lost].map(([f, r]) => ({ file: f, records: r })),
    signal,
  );
  cancelled(signal);
  // The archive is safe on disk before the cache forgets what was lost.
  if (changed && (next.files.size || previous.files.size))
    await writeCache(file, next, signal);
  if (single && (await exists(file)))
    for (const f of [old, old + ".bak"]) await fs.rm(f, { force: true });
  for (const record of kept) records.push(record);
  return records;
}
/** The same protection for databases, where a deleted conversation just stops being returned. */
export async function remembered<T extends Usage & { session: string }>(
  live: T[],
  directory: string,
  id: string,
  signal?: AbortSignal,
): Promise<T[]> {
  const file = cacheFile(directory, id),
    previous = await readCache<T>(file, signal),
    requests = new Set(live.map((r) => r.request)),
    sessions = new Map<string, Entry<T>>();
  for (const r of live) {
    const entry = sessions.get(r.session);
    if (entry) entry.records.push(r);
    else sessions.set(r.session, { size: 0, mtime: 0, records: [r] });
  }
  const lost = [...previous.files].map(([session, entry]) => ({
    file: session,
    records: entry.records.filter((r) => r.request && !requests.has(r.request)),
  }));
  const kept = await retain(
    archiveFile(directory, id),
    live,
    sessions,
    lost,
    signal,
  );
  cancelled(signal);
  if (
    sessions.size !== previous.files.size ||
    [...sessions].some(
      ([session, entry]) =>
        JSON.stringify(previous.files.get(session)?.records) !==
        JSON.stringify(entry.records),
    )
  )
    await writeCache(file, { version: "1", files: sessions }, signal);
  return [...live, ...kept];
}
