import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile);
const dir = await mkdtemp(path.join(os.tmpdir(), "studio-api-cli-"));
const received = [];
const server = http.createServer((req, res) => {
  received.push({ url: req.url, auth: req.headers.authorization });
  res.setHeader("Content-Type", "application/json");
  res.end(req.url === "/login" ? '"fixture-token"' : '{"ok":true}');
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const status = {
  id: "s",
  enabled: true,
  kind: "status",
  name: "",
  expected: "200",
};
const suite = {
  variables: { base },
  requests: [
    {
      method: "POST",
      url: "{{base}}/login",
      headers: [],
      assertions: [status],
      extractRules: [
        {
          id: "token",
          enabled: true,
          variable: "token",
          source: "body",
          path: "$",
        },
      ],
    },
    {
      method: "GET",
      url: "{{base}}/me",
      headers: [["Authorization", "Bearer {{token}}"]],
      assertions: [status],
    },
  ],
};
// Use an object response and the existing JSON-path convention.
server.removeAllListeners("request");
server.on("request", (req, res) => {
  received.push({ url: req.url, auth: req.headers.authorization });
  res.setHeader("Content-Type", "application/json");
  res.end(req.url === "/login" ? ' {"token":"fixture-token"}' : '{"ok":true}');
});
suite.requests[0].extractRules[0].path = "/token";
const file = path.join(dir, "suite.json");
try {
  await writeFile(file, JSON.stringify(suite), { mode: 0o600 });
  const dry = await exec(process.execPath, [
    "scripts/api-test.mjs",
    "--request",
    file,
    "--dry-run",
  ]);
  assert.equal(JSON.parse(dry.stdout).dryRun, true);
  assert.equal(received.length, 0);
  const success = await exec(
    process.execPath,
    ["scripts/api-test.mjs", "--request", file],
    { maxBuffer: 4 * 1024 * 1024 },
  );
  assert.equal(JSON.parse(success.stdout).ok, true);
  assert.equal(received.length, 2);
  assert.equal(received[1].auth, "Bearer fixture-token");
  received.length = 0;
  suite.requests[0].assertions[0] = { ...status, expected: "201" };
  await writeFile(file, JSON.stringify(suite));
  try {
    await exec(process.execPath, ["scripts/api-test.mjs", "--request", file]);
    assert.fail("must fail");
  } catch (error) {
    assert.equal(error.code, 4);
    assert.equal(JSON.parse(error.stdout).ok, false);
  }
  assert.equal(received.length, 1);
  received.length = 0;
  suite.requests[0].headers = [["Bad Header", "x"]];
  await writeFile(file, JSON.stringify(suite));
  try {
    await exec(process.execPath, [
      "scripts/api-test.mjs",
      "--request",
      file,
      "--dry-run",
    ]);
    assert.fail("must reject invalid configuration");
  } catch (error) {
    assert.equal(error.code, 2);
  }
  assert.equal(received.length, 0);
  console.log(
    "CLI integration: 4 passed (dry-run no network, real chained HTTP, stop on assertion failure, invalid-input rejection)",
  );
} finally {
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
}
