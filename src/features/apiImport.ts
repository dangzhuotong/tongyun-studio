import {
  nextWorkspaceId,
  splitUrlQuery,
  type CollectionFile,
  type WorkspaceRequest,
  type WorkspaceAuth,
  type WorkspaceField,
} from "./apiWorkspace";
export interface ImportPreview {
  collection: CollectionFile;
  warnings: string[];
}
type Obj = Record<string, any>;
function obj(v: unknown): Obj {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Error("集合结构无效");
  return v as Obj;
}
function rows(values: unknown): WorkspaceField[] {
  if (!Array.isArray(values)) return [];
  return values.map((v) => ({
    id: nextWorkspaceId("field"),
    key: String(v.key ?? v.name ?? ""),
    value: String(v.value ?? ""),
    enabled: v.disabled !== true && v.enabled !== false,
  }));
}
function auth(
  raw: Obj | undefined,
  headers: WorkspaceField[],
  params: WorkspaceField[],
): WorkspaceAuth {
  if (!raw || raw.type === "noauth" || raw.type === "none")
    return { type: "none" };
  const values = Array.isArray(raw[raw.type])
    ? Object.fromEntries(raw[raw.type].map((v: Obj) => [v.key, v.value]))
    : (raw[raw.type] ?? {});
  if (raw.type === "bearer")
    return { type: "bearer", token: String(values.token ?? "") };
  if (raw.type === "basic")
    return {
      type: "basic",
      username: String(values.username ?? ""),
      password: String(values.password ?? ""),
    };
  if (raw.type === "apikey") {
    (values.in === "query" ? params : headers).push({
      id: nextWorkspaceId("key"),
      key: String(values.key ?? ""),
      value: String(values.value ?? ""),
      enabled: true,
    });
    return { type: "none" };
  }
  throw new Error(`暂不支持鉴权 ${raw.type}`);
}
export function importPostman(source: string): ImportPreview {
  if (source.length > 4 * 1024 * 1024) throw new Error("集合超过 4 MiB");
  const root = obj(JSON.parse(source));
  if (
    !Array.isArray(root.item) ||
    !String(root.info?.schema ?? "").includes("/v2.1.0/")
  )
    throw new Error("需要 Postman v2.1 集合");
  const collection: CollectionFile = { version: 1, nodes: [] };
  const warnings: string[] = [];
  const walk = (
    items: Obj[],
    parentId: string | null,
    inherited?: Obj,
    depth = 0,
  ) => {
    if (depth > 32 || collection.nodes.length > 1000)
      throw new Error("集合层级或数量超限");
    for (const item of items) {
      const id = nextWorkspaceId("import");
      const name = String(item.name ?? "未命名");
      if (item.event?.length) warnings.push(`${name}：脚本未导入、不会执行`);
      const a = item.auth ?? inherited;
      if (Array.isArray(item.item)) {
        collection.nodes.push({ id, kind: "folder", name, parentId });
        walk(item.item, id, a, depth + 1);
        continue;
      }
      try {
        const r =
          typeof item.request === "string"
            ? { url: item.request }
            : obj(item.request);
        if (r.event?.length) warnings.push(`${name}：请求脚本不会执行`);
        const rawUrl =
          typeof r.url === "string" ? r.url : String(r.url?.raw ?? "");
        if (!rawUrl) throw new Error("缺少 URL");
        const split = splitUrlQuery(rawUrl);
        const headers = rows(r.header);
        const params = Array.isArray(r.url?.query)
          ? rows(r.url.query)
          : split.params;
        const requestAuth = auth(r.auth ?? a, headers, params);
        let body = "";
        if (r.body && !r.body.disabled) {
          if (r.body.mode === "raw") body = String(r.body.raw ?? "");
          else if (r.body.mode === "urlencoded") {
            body = rows(r.body.urlencoded)
              .filter((v) => v.enabled)
              .map(
                (v) =>
                  `${encodeURIComponent(v.key)}=${encodeURIComponent(v.value)}`,
              )
              .join("&");
            if (!headers.some((h) => h.key.toLowerCase() === "content-type"))
              headers.push({
                id: nextWorkspaceId("h"),
                key: "Content-Type",
                value: "application/x-www-form-urlencoded",
                enabled: true,
              });
          } else throw new Error(`正文模式 ${r.body.mode} 尚不能无损导入`);
        }
        const request: WorkspaceRequest = {
          id,
          name,
          method: String(r.method ?? "GET").toUpperCase(),
          url: split.base,
          params,
          headers,
          auth: requestAuth,
          body,
        };
        collection.nodes.push({ id, kind: "case", name, parentId, request });
      } catch (e) {
        warnings.push(
          `${name}：已跳过，${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
  };
  if (root.event?.length) warnings.push("集合脚本不会执行");
  if (root.variable?.length)
    warnings.push("集合变量未写入环境；请在环境面板补齐 {{变量}} 后再发送");
  walk(root.item, null, root.auth);
  return { collection, warnings };
}
/** Bruno text blocks close at column zero; nested JSON braces remain body text. */
export function importBruno(source: string): ImportPreview {
  if (source.length > 4 * 1024 * 1024) throw new Error("集合超过 4 MiB");
  const blocks = new Map<string, string>();
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const match = lines[i].match(/^([\w:-]+)\s*\{\s*$/);
    if (!match) throw new Error(`Bruno 第 ${i + 1} 行无效`);
    const start = ++i;
    while (i < lines.length && !/^}\s*$/.test(lines[i])) i++;
    if (i === lines.length) throw new Error(`Bruno ${match[1]} 缺少结束括号`);
    if (blocks.has(match[1])) throw new Error(`重复 Bruno 块 ${match[1]}`);
    blocks.set(
      match[1],
      lines
        .slice(start, i)
        .map((l) => l.replace(/^  /, ""))
        .join("\n"),
    );
  }
  const dictionary = (name: string) =>
    rows(
      (blocks.get(name) ?? "")
        .split("\n")
        .filter((l) => l.trim())
        .map((l) => {
          const m = l.match(/^\s*(~?)([^:]+):\s*(.*)$/);
          if (!m) throw new Error(`${name} 字段格式不支持`);
          return { key: m[2].trim(), value: m[3], disabled: m[1] === "~" };
        }),
    );
  const methods = [...blocks.keys()].filter((k) =>
    /^(get|post|put|patch|delete|head|options)$/i.test(k),
  );
  if (methods.length !== 1)
    throw new Error("一个 .bru 文件必须恰好包含一个 HTTP 请求");
  const method = methods[0];
  const settings = Object.fromEntries(
    dictionary(method).map((r) => [r.key, r.value]),
  );
  const meta = Object.fromEntries(
    dictionary("meta").map((r) => [r.key, r.value]),
  );
  if (meta.type && meta.type !== "http")
    throw new Error("暂不支持此 Bruno 协议");
  if (!settings.url) throw new Error("Bruno 请求缺少 URL");
  const split = splitUrlQuery(settings.url);
  const params = blocks.has("params:query")
    ? dictionary("params:query")
    : split.params;
  const headers = dictionary("headers");
  let requestAuth: WorkspaceAuth = { type: "none" };
  if (settings.auth && !["none", "inherit"].includes(settings.auth)) {
    const fields = Object.fromEntries(
      dictionary(`auth:${settings.auth}`).map((r) => [r.key, r.value]),
    );
    requestAuth = auth(
      { type: settings.auth, [settings.auth]: fields },
      headers,
      params,
    );
  }
  const warnings: string[] = [];
  for (const key of blocks.keys())
    if (/^(script|tests|vars|assert)/.test(key))
      warnings.push(`${key} 未导入，不执行脚本、不自动改环境`);
  let body = "";
  const bodyKeys = [...blocks.keys()].filter((k) => k.startsWith("body"));
  for (const key of bodyKeys) {
    if (!["body:json", "body:text", "body:xml"].includes(key))
      throw new Error(`暂不支持 ${key}，未导入请求`);
    body = blocks.get(key)!;
  }
  if (bodyKeys.length > 1) throw new Error("多个正文块无法无损导入");
  if (body && !headers.some((h) => h.key.toLowerCase() === "content-type"))
    headers.push({
      id: nextWorkspaceId("h"),
      key: "Content-Type",
      value: blocks.has("body:json")
        ? "application/json"
        : blocks.has("body:xml")
          ? "application/xml"
          : "text/plain",
      enabled: true,
    });
  const id = nextWorkspaceId("import");
  const name = meta.name || "Bruno 请求";
  return {
    collection: {
      version: 1,
      nodes: [
        {
          id,
          kind: "case",
          name,
          parentId: null,
          request: {
            id,
            name,
            method: method.toUpperCase(),
            url: split.base,
            params,
            headers,
            auth: requestAuth,
            body,
          },
        },
      ],
    },
    warnings,
  };
}
