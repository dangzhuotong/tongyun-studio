import { useEffect, useRef, useState } from "react";
import {
  startApiStream,
  pollApiStream,
  stopApiStream,
  sendApiStreamMessage,
} from "../bridge";
import type { ApiStreamEvent } from "../contracts";
import type { CodegenRequest } from "./apiCodegen";
export default function ApiStream({
  protocol,
  request,
}: {
  protocol: "sse" | "websocket";
  request: () => CodegenRequest;
}) {
  const [events, setEvents] = useState<ApiStreamEvent[]>([]);
  const [state, setState] = useState("未连接");
  const [running, setRunning] = useState(false);
  const [timeoutMs, setTimeoutMs] = useState(60000);
  const [message, setMessage] = useState("");
  const id = useRef<string | null>(null);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
      if (id.current) void stopApiStream(id.current).catch(() => {});
    },
    [],
  );
  const connect = async () => {
    if (running) return;
    const version = ++generation.current;
    setRunning(true);
    setState("连接中");
    setEvents([]);
    try {
      const session = await startApiStream({
        ...request(),
        protocol,
        timeoutMs,
      });
      if (generation.current !== version) {
        await stopApiStream(session);
        return;
      }
      id.current = session;
      let after = 0;
      while (generation.current === version) {
        const snapshot = await pollApiStream(session, after);
        if (generation.current !== version) break;
        if (snapshot.events.length) {
          after = snapshot.events.at(-1)!.sequence;
          setEvents((prev) => [...prev, ...snapshot.events].slice(-256));
          for (const event of snapshot.events) {
            if (event.kind === "open") setState("已连接");
            if (event.kind === "error") setState(`失败：${event.data}`);
            if (event.kind === "cancelled") setState("已停止");
          }
        }
        if (snapshot.dropped) setState("部分较早消息已移出缓冲区");
        if (snapshot.done) {
          setState((prev) =>
            prev === "已连接" || prev === "连接中" ? "已关闭" : prev,
          );
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    } catch (error) {
      if (generation.current === version) setState(String(error));
    } finally {
      if (generation.current === version) {
        setRunning(false);
        id.current = null;
      }
    }
  };
  return (
    <section className="api-stream" aria-label="流式会话">
      <div className="api-stream-controls">
        <span role="status">{state}</span>
        <label>
          最长连接毫秒{" "}
          <input
            aria-label="流超时毫秒"
            type="number"
            min={1}
            max={300000}
            value={timeoutMs}
            disabled={running}
            onChange={(e) => setTimeoutMs(Number(e.target.value))}
          />
        </label>
        <button type="button" disabled={running} onClick={() => void connect()}>
          连接 {protocol === "sse" ? "SSE" : "WebSocket"}
        </button>
        <button
          type="button"
          disabled={!running}
          onClick={() => {
            generation.current++;
            const session = id.current;
            id.current = null;
            setRunning(false);
            setState("已停止");
            if (session)
              void stopApiStream(session).catch((e) => setState(String(e)));
          }}
        >
          停止连接
        </button>
      </div>
      {protocol === "websocket" && (
        <div className="api-stream-controls">
          <input
            aria-label="WebSocket 消息"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <button
            type="button"
            disabled={!running || state !== "已连接"}
            onClick={() => {
              if (id.current)
                void sendApiStreamMessage(id.current, message).catch((e) =>
                  setState(String(e)),
                );
            }}
          >
            发送消息
          </button>
        </div>
      )}
      <pre className="api-stream-events" aria-label="流消息">
        {events
          .map(
            (e) =>
              `${e.sequence} ${e.kind}${e.event ? ` event=${e.event}` : ""}${e.id ? ` id=${e.id}` : ""} ${e.data}`,
          )
          .join("\n") || "连接后在这里查看消息；二进制消息显示为 base64。"}
      </pre>
    </section>
  );
}
