import type { HttpResponse } from "../contracts";
import {
  findMissingVars,
  substitute,
  runAssertions,
  runExtractions,
  type ApiAssertion,
  type ExtractRule,
} from "./apiEnv";
export interface ApiTestRequest {
  method: string;
  url: string;
  headers: [string, string][];
  body?: string;
  assertions?: ApiAssertion[];
  extractRules?: ExtractRule[];
  timeoutMs?: number;
}
export function validateTestRequest(request: ApiTestRequest) {
  if (
    !request ||
    typeof request !== "object" ||
    !/^[A-Z][A-Z0-9-]*$/.test(request.method) ||
    typeof request.url !== "string" ||
    !Array.isArray(request.headers)
  )
    throw new Error("请求配置无效");
  const keys = new Set([
    "method",
    "url",
    "headers",
    "body",
    "assertions",
    "extractRules",
    "timeoutMs",
  ]);
  if (Object.keys(request).some((key) => !keys.has(key)))
    throw new Error("未知请求字段");
  if (request.url.length > 65536 || request.headers.length > 100)
    throw new Error("请求超限");
  if (request.body !== undefined && typeof request.body !== "string")
    throw new Error("正文必须是文本");
  if (
    request.timeoutMs !== undefined &&
    (!Number.isInteger(request.timeoutMs) ||
      request.timeoutMs < 1 ||
      request.timeoutMs > 300000)
  )
    throw new Error("超时必须是 1..300000 毫秒");
  for (const pair of request.headers) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      pair.some((v) => typeof v !== "string") ||
      !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(pair[0]) ||
      /[\r\n\0]/.test(pair[1])
    )
      throw new Error("请求头配置无效");
  }
  const assertions = request.assertions ?? [],
    extractors = request.extractRules ?? [];
  if (
    !Array.isArray(assertions) ||
    !Array.isArray(extractors) ||
    assertions.length > 100 ||
    extractors.length > 100
  )
    throw new Error("规则数量超限");
  for (const rule of assertions) {
    if (
      !rule ||
      typeof rule.enabled !== "boolean" ||
      typeof rule.name !== "string" ||
      typeof rule.expected !== "string" ||
      !["status", "latency", "header", "json", "body"].includes(rule.kind)
    )
      throw new Error("断言配置无效");
    if (!rule.enabled) continue;
    if (
      rule.kind === "status" &&
      (!rule.expected.trim() ||
        rule.expected
          .trim()
          .split(/[,，\s]+/)
          .some((v) => !/^\d{3}$/.test(v) || +v < 100 || +v > 599))
    )
      throw new Error("状态码断言无效");
    if (
      rule.kind === "latency" &&
      (!rule.expected.trim() ||
        !Number.isFinite(+rule.expected) ||
        +rule.expected < 0)
    )
      throw new Error("时延断言无效");
    if ((rule.kind === "json" || rule.kind === "header") && !rule.name.trim())
      throw new Error("断言缺少字段名称");
  }
  const names = new Set<string>();
  for (const rule of extractors) {
    if (
      !rule ||
      typeof rule.enabled !== "boolean" ||
      typeof rule.variable !== "string" ||
      typeof rule.path !== "string" ||
      !["body", "header"].includes(rule.source)
    )
      throw new Error("提取配置无效");
    if (!rule.enabled) continue;
    if (
      !/^[A-Za-z_][\w.-]*$/.test(rule.variable) ||
      names.has(rule.variable) ||
      !rule.path.trim()
    )
      throw new Error("提取变量名无效、重复或缺少路径");
    names.add(rule.variable);
  }
}
export function resolveTestRequest(
  request: ApiTestRequest,
  vars: Record<string, string>,
) {
  validateTestRequest(request);
  const inputs = [request.url, request.body ?? "", ...request.headers.flat()];
  const missing = findMissingVars(inputs, vars);
  if (missing.length) throw new Error(`变量未解析：${missing.join(", ")}`);
  const url = substitute(request.url, vars).text;
  const parsed = new URL(url);
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password
  )
    throw new Error("仅支持 HTTP/HTTPS 请求");
  const resolved = {
    ...request,
    url,
    headers: request.headers.map(
      ([k, v]) =>
        [substitute(k, vars).text, substitute(v, vars).text] as [
          string,
          string,
        ],
    ),
    body:
      request.body === undefined
        ? undefined
        : substitute(request.body, vars).text,
  };
  validateTestRequest(resolved);
  return resolved;
}
/** Shared desktop/CLI policy: never commit partial or failed extraction batches. */
export function evaluateTestResponse(
  request: Pick<ApiTestRequest, "assertions" | "extractRules">,
  response: HttpResponse,
) {
  const assertions = runAssertions(request.assertions ?? [], response);
  const eligible =
    response.status >= 200 &&
    response.status < 300 &&
    assertions.every((r) => r.passed);
  let extractions = eligible
    ? runExtractions(request.extractRules ?? [], response)
    : [];
  if (extractions.some((r) => r.value === null))
    extractions = extractions.map((r) =>
      r.value === null
        ? r
        : { ...r, value: null, reason: "本次提取未全部成功，未更新变量" },
    );
  const extractedVariables: Record<string, string> = Object.create(null);
  if (eligible && extractions.every((r) => r.value !== null)) {
    for (const result of extractions)
      extractedVariables[result.variable] = result.value!;
  }
  return {
    assertions,
    extractions,
    extractedVariables,
    ok:
      assertions.every((r) => r.passed) &&
      extractions.every((r) => r.value !== null),
  };
}
export function preflightApiSuite(
  requests: ApiTestRequest[],
  variables: Record<string, string>,
) {
  if (
    !variables ||
    typeof variables !== "object" ||
    Array.isArray(variables) ||
    Object.values(variables).some((v) => typeof v !== "string")
  )
    throw new Error("环境变量必须是字符串字典");
  if (!Array.isArray(requests) || !requests.length || requests.length > 100)
    throw new Error("请求数量必须是 1..100");
  const available = { ...variables };
  for (const request of requests) {
    resolveTestRequest(request, available);
    for (const rule of request.extractRules ?? [])
      if (rule.enabled) available[rule.variable] = "dry-run";
  }
}
export async function runApiSuite(
  requests: ApiTestRequest[],
  variables: Record<string, string>,
  transport: (r: ApiTestRequest) => Promise<HttpResponse>,
) {
  preflightApiSuite(requests, variables);
  const vars = { ...variables };
  const results = [];
  for (const original of requests) {
    const request = resolveTestRequest(original, vars);
    let response: HttpResponse;
    try {
      response = await transport(request);
    } catch (error) {
      return { ok: false, failure: "transport", error: String(error), results };
    }
    const evaluation = evaluateTestResponse(request, response);
    results.push({ response, ...evaluation });
    if (!evaluation.ok) return { ok: false, results };
    Object.assign(vars, evaluation.extractedVariables);
  }
  return { ok: true, results };
}
