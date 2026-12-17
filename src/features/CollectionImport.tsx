import { useState } from "react";
import { importPostman, importBruno, type ImportPreview } from "./apiImport";
import type { CollectionFile } from "./apiWorkspace";
export default function CollectionImport({
  onImport,
}: {
  onImport: (file: CollectionFile) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false),
    [source, setSource] = useState(""),
    [format, setFormat] = useState("postman");
  const [preview, setPreview] = useState<ImportPreview | null>(null),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  return (
    <>
      <button
        type="button"
        className="secondary-button-sm"
        onClick={() => setOpen(true)}
      >
        导入 Postman / Bruno
      </button>
      {open && (
        <div className="modal-overlay">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="导入集合"
            className="modal-dialog"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !saving) setOpen(false);
            }}
          >
            <div className="modal-header">
              <h2>导入集合</h2>
            </div>
            <div className="modal-body">
              <select
                aria-label="集合格式"
                disabled={saving}
                value={format}
                onChange={(e) => {
                  setFormat(e.target.value);
                  setPreview(null);
                }}
              >
                <option value="postman">Postman v2.1 JSON</option>
                <option value="bruno">Bruno .bru</option>
              </select>
              <label>
                选择集合文件
                <input
                  type="file"
                  multiple
                  accept=".json,.bru"
                  aria-label="选择集合文件"
                  disabled={saving}
                  onChange={async (e) => {
                    const files = Array.from(e.target.files ?? []);
                    if (!files.length) return;
                    setPreview(null);
                    setError("");
                    setSaving(true);
                    try {
                      if (
                        files.reduce((sum, file) => sum + file.size, 0) >
                        4 * 1024 * 1024
                      )
                        throw new Error("文件总量超过 4 MiB");
                      const merged: ImportPreview = {
                        collection: { version: 1, nodes: [] },
                        warnings: [],
                      };
                      for (const file of files) {
                        const content = await file.text();
                        const result = file.name.toLowerCase().endsWith(".bru")
                          ? importBruno(content)
                          : importPostman(content);
                        merged.collection.nodes.push(
                          ...result.collection.nodes,
                        );
                        merged.warnings.push(
                          ...result.warnings.map((w) => `${file.name}：${w}`),
                        );
                      }
                      setPreview(merged);
                    } catch (error) {
                      setError(String(error));
                    } finally {
                      setSaving(false);
                    }
                  }}
                />
              </label>
              <textarea
                aria-label="集合内容"
                disabled={saving}
                rows={12}
                value={source}
                onChange={(e) => {
                  setSource(e.target.value);
                  setPreview(null);
                }}
              />
              <p>先预览，再保存到当前项目用例集；不执行集合脚本。</p>
              {error && <p role="alert">{error}</p>}
              {preview && (
                <div className="api-import-preview">
                  <p>
                    可导入{" "}
                    {
                      preview.collection.nodes.filter((n) => n.kind === "case")
                        .length
                    }{" "}
                    个请求
                  </p>
                  <ul>
                    {preview.collection.nodes.map((n) => (
                      <li key={n.id}>
                        {n.kind === "folder" ? "目录" : "请求"}：{n.name}
                      </li>
                    ))}
                  </ul>
                  {preview.warnings.map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                </div>
              )}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                disabled={saving}
                onClick={() => setOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  try {
                    setPreview(
                      format === "postman"
                        ? importPostman(source)
                        : importBruno(source),
                    );
                    setError("");
                  } catch (e) {
                    setPreview(null);
                    setError(String(e));
                  }
                }}
              >
                预览导入
              </button>
              <button
                type="button"
                disabled={
                  saving ||
                  !preview?.collection.nodes.some((n) => n.kind === "case")
                }
                onClick={async () => {
                  if (!preview) return;
                  setSaving(true);
                  try {
                    await onImport(preview.collection);
                    setOpen(false);
                  } catch (e) {
                    setError(String(e));
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                确认导入
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
