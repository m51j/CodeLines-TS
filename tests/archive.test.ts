import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { zstdCompressSync } from "node:zlib";
import { adapters, type AgentEnvironment } from "../src/ai/adapters";
import { importLegacyUsage } from "../src/ai/archive";
import { buildAi } from "../src/ai/builder";
import { payloadTotals } from "../src/ai/aggregate";
import { defaults } from "../src/domain/defaults";
import { Store } from "../src/services/persistence";
let env: AgentEnvironment, root: string;
const write = async (p: string, data: string | Uint8Array) => {
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, data);
};
const adapter = (id: string) => adapters(env).find((a) => a.id === id)!;
const rollout = (session: string, ...inputs: number[]) =>
  [
    { type: "session_meta", payload: { id: session, cwd: "C:\\proj" } },
    { type: "turn_context", payload: { model: "gpt-5" } },
    ...inputs.map((n, i) => ({
      timestamp: `2026-05-0${i + 1}T00:00:00Z`,
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          last_token_usage: { input_tokens: n, output_tokens: 1 },
          total_token_usage: { total_tokens: n * 10 + i },
        },
      },
    })),
  ]
    .map((r) => JSON.stringify(r))
    .join("\n");
const codex = (name: string) =>
  path.join(env.home, ".codex", "sessions", "2026", name);
const claude = (name: string) =>
  path.join(env.home, ".claude", "projects", "p", name);
const reply = (request: string, output: number) =>
  JSON.stringify({
    type: "assistant",
    timestamp: "2026-05-01T00:00:00Z",
    sessionId: "s",
    requestId: request,
    cwd: "C:\\proj",
    gitBranch: "main",
    message: {
      model: "claude-sonnet-4-5",
      usage: { input_tokens: 10, output_tokens: output },
    },
  });
const archive = (id: string) => path.join(root, "archive", id + ".jsonl");
const total = async (rescan = false) => {
  const result = await buildAi(env, defaults().aiUsage, rescan);
  const v = result.combined ? payloadTotals(result.combined) : [0, 0, 0, 0];
  return v[0] + v[1] + v[2] + v[3];
};
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "codelines-ts-archive-"));
  env = {
    home: path.join(root, "home"),
    appData: path.join(root, "roaming"),
    localAppData: path.join(root, "local"),
    cache: path.join(root, "cache"),
    temp: path.join(root, "temp"),
  };
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 3 });
});
describe("compressed Codex rollouts", () => {
  it("reads the same records before and after Codex compresses a rollout", async () => {
    const plain = codex("rollout-a.jsonl"),
      text = rollout("a", 100, 200);
    await write(plain, text);
    const before = await adapter("codex").load(false);
    expect(before).toHaveLength(2);
    await write(plain + ".zst", zstdCompressSync(Buffer.from(text)));
    await fs.rm(plain);
    expect(await adapter("codex").load(false)).toEqual(before);
    expect(await adapter("codex").load(true)).toEqual(before);
    await expect(fs.stat(archive("codex"))).rejects.toThrow();
  });
  it("skips a damaged or half-written file without losing the other rollouts", async () => {
    const packed = zstdCompressSync(Buffer.from(rollout("b", 7, 8, 9)));
    await write(codex("rollout-a.jsonl"), rollout("a", 100));
    await write(codex("rollout-bad.jsonl.zst"), "not zstd at all");
    await write(
      codex("rollout-cut.jsonl.zst"),
      packed.subarray(0, packed.length - 8),
    );
    expect(await adapter("codex").load(false)).toHaveLength(1);
    await write(codex("rollout-cut.jsonl.zst"), packed);
    expect(await adapter("codex").load(false)).toHaveLength(4);
  });
});
describe("usage archive", () => {
  it("keeps counting deleted transcripts across refreshes and full rescans", async () => {
    await write(claude("a.jsonl"), reply("r1", 5));
    await write(claude("b.jsonl"), reply("r2", 7));
    expect(await total()).toBe(32);
    await fs.rm(claude("a.jsonl"));
    expect(await total(true)).toBe(32);
    expect(await total()).toBe(32);
    const saved = await fs.readFile(archive("claude"), "utf8");
    expect(await total(true)).toBe(32);
    expect(await fs.readFile(archive("claude"), "utf8")).toBe(saved);
  });
  it("does not count a moved or restored transcript twice", async () => {
    await write(claude("a.jsonl"), reply("r1", 5));
    await write(claude("b.jsonl"), reply("r2", 7));
    await total();
    await fs.rename(claude("a.jsonl"), claude("moved.jsonl"));
    expect(await total()).toBe(32);
    await expect(fs.stat(archive("claude"))).rejects.toThrow();
    await fs.rm(claude("moved.jsonl"));
    expect(await total()).toBe(32);
    await write(claude("a.jsonl"), reply("r1", 5));
    expect(await total()).toBe(32);
  });
  it("keeps usage after the agent and all of its logs are removed", async () => {
    await write(claude("a.jsonl"), reply("r1", 5));
    await write(codex("rollout-a.jsonl"), rollout("a", 100));
    expect(await total()).toBe(116);
    await fs.rm(env.home, { recursive: true });
    expect(await total()).toBe(116);
    expect(await total()).toBe(116);
  });
  it("drops an extra transcript folder the user removed instead of archiving it", async () => {
    const extra = path.join(root, "extra"),
      options = defaults().aiUsage;
    await write(claude("a.jsonl"), reply("r1", 5));
    await write(path.join(extra, "b.jsonl"), reply("r2", 7));
    options.extraClaudeRoots = [extra];
    expect(
      (await buildAi(env, options, false)).combined?.meta.countedRecords,
    ).toBe(2);
    options.extraClaudeRoots = [];
    expect(
      (await buildAi(env, options, false)).combined?.meta.countedRecords,
    ).toBe(1);
  });
  it("keeps conversations deleted from an agent database", async () => {
    const file = path.join(env.home, ".local", "share", "kilo", "kilo.db");
    await fs.mkdir(path.dirname(file), { recursive: true });
    const run = (sql: string) => {
      const db = new DatabaseSync(file);
      db.exec(sql);
      db.close();
    };
    const data = JSON.stringify({
      role: "assistant",
      modelID: "m",
      tokens: { input: 10, output: 5 },
    });
    run(
      `create table session(id text,directory text);create table message(id text,session_id text,time_created integer,data text);insert into message values('1','s1',1777600000000,'${data}'),('2','s2',1777600000000,'${data}')`,
    );
    const before = await adapter("kilo").load(false);
    run("delete from message where id='1'");
    const after = await adapter("kilo").load(false);
    expect(after).toHaveLength(2);
    expect(after).toEqual(expect.arrayContaining(before));
    expect(await adapter("kilo").load(false)).toHaveLength(2);
  });
  it("survives a line cut short by a crash", async () => {
    await write(claude("a.jsonl"), reply("r1", 5));
    await write(claude("b.jsonl"), reply("r2", 7));
    await total();
    await write(archive("claude"), '{"file":"x","records":[{"ts":17');
    await fs.rm(claude("a.jsonl"));
    expect(await total()).toBe(32);
    expect(await total()).toBe(32);
  });
  it("replaces an unchanged 1.4.0 cache as well", async () => {
    await write(claude("a.jsonl"), reply("r1", 5));
    await total();
    const lines = (
      await fs.readFile(path.join(env.cache, "claude.jsonl"), "utf8")
    )
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x));
    const { file, ...entry } = lines[1];
    await fs.rm(path.join(env.cache, "claude.jsonl"));
    await write(
      path.join(env.cache, "claude.json"),
      JSON.stringify({ ...lines[0], files: { [file]: entry } }),
    );
    expect(await total()).toBe(15);
    expect(await fs.readdir(env.cache)).toEqual(["claude.jsonl"]);
  });
  it("converts a 1.4.0 cache and recovers logs deleted before the upgrade", async () => {
    await write(claude("b.jsonl"), reply("r2", 7));
    await total();
    const [head, line] = (
        await fs.readFile(path.join(env.cache, "claude.jsonl"), "utf8")
      )
        .trim()
        .split("\n")
        .map((x) => JSON.parse(x)),
      { file, ...entry } = line,
      gone = (request: string) => ({
        ...entry,
        records: [{ ...entry.records[0], request }],
      }),
      old = path.join(env.cache, "claude.json");
    await fs.rm(path.join(env.cache, "claude.jsonl"));
    await write(
      old,
      JSON.stringify({
        ...head,
        files: { [file]: entry, [claude("x.jsonl")]: gone("r3") },
      }),
    );
    await write(
      old + ".bak",
      JSON.stringify({ ...head, files: { [claude("y.jsonl")]: gone("r4") } }),
    );
    expect(await total()).toBe(51);
    expect(await total()).toBe(51);
    expect(await fs.readdir(env.cache)).not.toContain("claude.json");
    expect(await fs.readdir(env.cache)).not.toContain("claude.json.bak");
  });
});
describe("original CodeLines usage", () => {
  const record = (request: string) => ({
    Ts: Date.UTC(2026, 4, 1),
    Model: "claude-sonnet-4-5",
    Input: 1,
    Write5m: 2,
    Write1h: 3,
    CacheRead: 4,
    Output: 5,
    Thinking: 1,
    Session: "old",
    Request: request,
    Cwd: "C:\\old",
    Branch: "main",
  });
  it("imports only deleted logs, once, even when the settings were imported before", async () => {
    const legacy = path.join(root, "legacy"),
      data = path.join(root, "data"),
      store = new Store(data);
    await store.load();
    await write(path.join(legacy, "settings.json"), JSON.stringify(defaults()));
    await store.migrate(legacy);
    env.cache = path.join(data, "ai-usage", "cache");
    await write(claude("live.jsonl"), reply("r1", 5));
    await write(claude("packed.jsonl.zst"), "x");
    const file = path.join(legacy, "AgentUsage", "cache", "claude.json"),
      raw = JSON.stringify({
        Version: 1,
        Files: {
          [claude("live.jsonl")]: { Records: [record("r1")] },
          [claude("packed.jsonl")]: { Records: [record("r2")] },
          [claude("gone.jsonl")]: { Records: [record("r3"), record("r1")] },
        },
      });
    await write(file, raw);
    await store.migrate(legacy);
    expect(store.warnings.join()).toContain("Recovered 2 AI usage records");
    expect(await importLegacyUsage(path.dirname(file), env.cache)).toBe(0);
    expect(await fs.readFile(file, "utf8")).toBe(raw);
    // r1 is still in a present transcript, so only r3 is added to its 15 tokens.
    expect(await total()).toBe(30);
  });
});
