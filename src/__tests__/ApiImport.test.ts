import { describe, it, expect } from "vitest";
import { importPostman, importBruno } from "../features/apiImport";
const collection = (item: unknown[]) =>
  JSON.stringify({
    info: {
      schema:
        "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    auth: { type: "bearer", bearer: [{ key: "token", value: "{{token}}" }] },
    event: [{ script: { exec: ["throw 1"] } }],
    item,
  });
describe("external collection import preview", () => {
  it("preserves folders, disabled fields and inherited auth; scripts are inert", () => {
    const preview = importPostman(
      collection([
        {
          name: "users",
          item: [
            {
              name: "me",
              request: {
                method: "GET",
                url: {
                  raw: "{{base}}/me?skip=1",
                  query: [{ key: "q", value: "x", disabled: true }],
                },
                header: [{ key: "X-Disabled", value: "v", disabled: true }],
              },
            },
          ],
        },
      ]),
    );
    const folder = preview.collection.nodes[0],
      request = preview.collection.nodes[1];
    expect(request.parentId).toBe(folder.id);
    expect(request.request?.auth).toEqual({
      type: "bearer",
      token: "{{token}}",
    });
    expect(request.request?.params[0].enabled).toBe(false);
    expect(request.request?.headers[0].enabled).toBe(false);
    expect(preview.warnings[0]).toMatch("脚本");
  });
  it("shows unsupported bodies as skipped instead of importing altered requests", () => {
    const preview = importPostman(
      collection([
        {
          name: "upload",
          request: {
            url: "http://example.test",
            body: { mode: "file", file: { src: "/private/file" } },
          },
        },
      ]),
    );
    expect(preview.collection.nodes).toHaveLength(0);
    expect(preview.warnings.join()).toMatch("跳过");
  });
  it("parses Bruno multiline JSON, disabled headers and bearer; never executes tests", () => {
    const p = importBruno(
      'meta {\n  name: 登录\n  type: http\n}\npost {\n  url: {{base}}/login\n  auth: bearer\n}\nauth:bearer {\n  token: {{token}}\n}\nheaders {\n  ~X-No: disabled\n}\nbody:json {\n  {\n    "x": 1\n  }\n}\ntests {\n  throw new Error("never")\n}',
    );
    expect(p.collection.nodes[0].request?.body).toBe('{\n  "x": 1\n}');
    expect(p.collection.nodes[0].request?.auth).toEqual({
      type: "bearer",
      token: "{{token}}",
    });
    expect(p.warnings[0]).toMatch("不执行");
  });
  it("rejects malformed formats", () => {
    expect(() => importPostman("{}")).toThrow();
    expect(() => importBruno("get {\n url: x")).toThrow();
  });
});
