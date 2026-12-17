import { describe, it, expect, vi } from "vitest";
import {
  evaluateTestResponse,
  runApiSuite,
  resolveTestRequest,
} from "../features/apiRunner";
import type { HttpResponse } from "../contracts";
const response: HttpResponse = {
  status: 200,
  statusText: "OK",
  headers: [],
  body: '{"token":"next"}',
  latencyMs: 1,
};
const rules = [
  {
    id: "e",
    enabled: true,
    variable: "token",
    source: "body" as const,
    path: "token",
  },
];
describe("shared API test policy", () => {
  it("requires 2xx, all assertions, and the entire extraction batch before any variable commit", () => {
    expect(
      evaluateTestResponse(
        { extractRules: rules },
        { ...response, status: 401 },
      ).extractedVariables,
    ).toEqual({});
    expect(
      evaluateTestResponse(
        {
          extractRules: rules,
          assertions: [
            {
              id: "s",
              kind: "status",
              enabled: true,
              name: "",
              expected: "201",
            },
          ],
        },
        response,
      ).extractedVariables,
    ).toEqual({});
    const partial = evaluateTestResponse(
      {
        extractRules: [
          ...rules,
          { ...rules[0], id: "e2", variable: "missing", path: "missing" },
        ],
      },
      response,
    );
    expect(partial.ok).toBe(false);
    expect(partial.extractedVariables).toEqual({});
  });
  it("chains successful extraction and stops before later side effects when assertions fail", async () => {
    const transport = vi
      .fn()
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce({ ...response, status: 500 });
    const result = await runApiSuite(
      [
        {
          method: "POST",
          url: "http://example.test/login",
          headers: [],
          extractRules: rules,
        },
        {
          method: "GET",
          url: "http://example.test/me",
          headers: [["Authorization", "Bearer {{token}}"]],
          assertions: [
            {
              id: "a",
              kind: "status",
              enabled: true,
              name: "",
              expected: "200",
            },
          ],
        },
        { method: "DELETE", url: "http://example.test/danger", headers: [] },
      ],
      {},
      transport,
    );
    expect(result.ok).toBe(false);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[1][0].headers).toEqual([
      ["Authorization", "Bearer next"],
    ]);
  });
  it("fails unresolved variables before transport and does not mutate caller variables", async () => {
    const transport = vi.fn();
    await expect(
      runApiSuite(
        [{ method: "GET", url: "http://{{host}}/x", headers: [] }],
        {},
        transport,
      ),
    ).rejects.toThrow("host");
    expect(transport).not.toHaveBeenCalled();
    expect(() =>
      resolveTestRequest(
        { method: "GET", url: "file:///tmp/x", headers: [] },
        {},
      ),
    ).toThrow();
  });
});

it("validates later steps before any request and rejects substitutions that inject header lines", async () => {
  const transport = vi.fn();
  await expect(
    runApiSuite(
      [
        { method: "POST", url: "http://example.test/start", headers: [] },
        {
          method: "GET",
          url: "http://example.test/end",
          headers: [["Bad Header", "x"]],
        },
      ],
      {},
      transport,
    ),
  ).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();
  expect(() =>
    resolveTestRequest(
      {
        method: "GET",
        url: "http://example.test",
        headers: [["Authorization", "{{token}}"]],
      },
      { token: "bad\r\nInjected: yes" },
    ),
  ).toThrow();
});
