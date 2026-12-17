#!/usr/bin/env node
// Bundle existing TypeScript policy in memory; no generated code or user config.
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log(
    "node scripts/api-test.mjs --request <private.json> [--dry-run] [--agent-url http://127.0.0.1:9100]\nInput: { requests: [{method,url,headers,body?,assertions?,extractRules?}], variables?: {} }.\nDefault transport: cargo run -q -p studio-core --bin studio-api (no GUI). --agent-url reuses a running Studio Agent API. Failures exit nonzero.",
  );
  process.exit(0);
}
try {
  const allowed = new Set(["--request", "--dry-run", "--agent-url"]);
  for (let i = 0; i < args.length; i++) {
    if (!allowed.has(args[i])) throw new Error("Unknown argument");
    if (args[i] !== "--dry-run") i++;
  }
  const file = args[args.indexOf("--request") + 1];
  if (!args.includes("--request") || !file)
    throw new Error("--request is required");
  const raw = await readFile(file, "utf8");
  if (Buffer.byteLength(raw) > 4 * 1024 * 1024)
    throw new Error("Input exceeds 4 MiB");
  const input = JSON.parse(raw);
  if (
    !Array.isArray(input.requests) ||
    !input.requests.length ||
    input.requests.length > 100
  )
    throw new Error("requests must contain 1..100 entries");
  const bundle = await build({
    entryPoints: [path.join(root, "src/features/apiRunner.ts")],
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
  });
  const policy = await import(
    `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`
  );
  const dryRun = args.includes("--dry-run");
  const agentUrl = args.includes("--agent-url")
    ? args[args.indexOf("--agent-url") + 1]
    : null;
  if (agentUrl && !/^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(agentUrl))
    throw new Error("Agent URL must be loopback HTTP with explicit port");
  const transport = async (request) => {
    const { assertions, extractRules, ...r } = request;
    if (agentUrl) {
      const res = await fetch(
        `${agentUrl.replace(/\/$/, "")}/api/requests/run`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(r),
          signal: AbortSignal.timeout((r.timeoutMs ?? 15000) + 2000),
        },
      );
      const result = await res.json();
      if (!res.ok || !result.ok)
        throw new Error(result.error ?? "Agent request failed");
      return result.response;
    }
    const result = await new Promise((resolve, reject) => {
      const child = spawn(
        "cargo",
        ["run", "--quiet", "-p", "studio-core", "--bin", "studio-api"],
        { cwd: root, stdio: ["pipe", "pipe", "pipe"] },
      );
      let out = "",
        err = "";
      child.stdout.on("data", (b) => {
        out += b;
        if (out.length > 8 * 1024 * 1024) {
          child.kill();
          reject(new Error("Output limit exceeded"));
        }
      });
      child.stderr.on("data", (b) => {
        err = (err + b).slice(-4096);
      });
      child.on("error", reject);
      child.on("close", (code) => {
        try {
          const v = JSON.parse(out);
          if (code || !v.ok)
            reject(new Error(v.error ?? `Transport failed (${code})`));
          else resolve(v.response);
        } catch {
          reject(new Error(`Transport failed (${code}): ${err}`));
        }
      });
      child.stdin.on("error", () => {});
      child.stdin.end(JSON.stringify({ request: r }));
    });
    return result;
  };
  if (dryRun) {
    policy.preflightApiSuite(input.requests, input.variables ?? {});
    console.log(
      JSON.stringify({
        ok: true,
        dryRun: true,
        requests: input.requests.length,
      }),
    );
  } else {
    const result = await policy.runApiSuite(
      input.requests,
      input.variables ?? {},
      transport,
    );
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = result.failure === "transport" ? 2 : 4;
  }
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: String(error) }));
  process.exitCode = 2;
}
