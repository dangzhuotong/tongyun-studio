import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ApiStream from "../features/ApiStream";
import CollectionImport from "../features/CollectionImport";
import * as bridge from "../bridge";
vi.mock("../bridge", () => ({
  startApiStream: vi.fn(),
  pollApiStream: vi.fn(),
  stopApiStream: vi.fn().mockResolvedValue(undefined),
  sendApiStreamMessage: vi.fn().mockResolvedValue(undefined),
}));
const request = () => ({
  method: "GET",
  url: "ws://example.test",
  headers: [] as [string, string][],
});
beforeEach(() => vi.clearAllMocks());
describe("stream lifecycle", () => {
  it("stops a late-created session when its tab is unmounted", async () => {
    let resolve!: (id: string) => void;
    vi.mocked(bridge.startApiStream).mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const view = render(<ApiStream protocol="websocket" request={request} />);
    fireEvent.click(screen.getByText("连接 WebSocket"));
    view.unmount();
    resolve("late-session");
    await waitFor(() =>
      expect(bridge.stopApiStream).toHaveBeenCalledWith("late-session"),
    );
  });
  it("renders stream events, sends text and stops the active session", async () => {
    vi.mocked(bridge.startApiStream).mockResolvedValue("s");
    vi.mocked(bridge.pollApiStream).mockResolvedValue({
      events: [
        { sequence: 1, kind: "open", data: "", event: "", id: "" },
        { sequence: 2, kind: "message", data: "hello", event: "", id: "" },
      ],
      done: false,
      dropped: false,
    });
    const view = render(<ApiStream protocol="websocket" request={request} />);
    fireEvent.click(screen.getByText("连接 WebSocket"));
    await screen.findByText("已连接");
    expect(screen.getByLabelText("流消息")).toHaveTextContent("hello");
    fireEvent.change(screen.getByLabelText("WebSocket 消息"), {
      target: { value: "reply" },
    });
    fireEvent.click(screen.getByText("发送消息"));
    expect(bridge.sendApiStreamMessage).toHaveBeenCalledWith("s", "reply");
    fireEvent.click(screen.getByText("停止连接"));
    expect(bridge.stopApiStream).toHaveBeenCalledWith("s");
    view.unmount();
  });
});
it("collection import previews before saving and keeps failed saves reviewable", async () => {
  const onImport = vi.fn().mockRejectedValue(new Error("disk full"));
  render(<CollectionImport onImport={onImport} />);
  fireEvent.click(screen.getByText("导入 Postman / Bruno"));
  fireEvent.change(screen.getByLabelText("集合内容"), {
    target: {
      value: JSON.stringify({
        info: {
          schema:
            "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
        },
        item: [{ name: "health", request: "http://example.test/health" }],
      }),
    },
  });
  expect(screen.getByText("确认导入")).toBeDisabled();
  fireEvent.click(screen.getByText("预览导入"));
  expect(onImport).not.toHaveBeenCalled();
  expect(screen.getByText("可导入 1 个请求")).toBeInTheDocument();
  fireEvent.click(screen.getByText("确认导入"));
  await screen.findByRole("alert");
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(onImport).toHaveBeenCalledOnce();
});

it('stops an in-flight connection before the session id arrives',async()=>{
 let resolve!:(id:string)=>void;
 vi.mocked(bridge.startApiStream).mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
 render(<ApiStream protocol="websocket" request={request}/>);
 fireEvent.click(screen.getByText('连接 WebSocket'));fireEvent.click(screen.getByText('停止连接'));resolve('cancelled-before-start');
 await waitFor(()=>expect(bridge.stopApiStream).toHaveBeenCalledWith('cancelled-before-start'));
 expect(screen.getByRole('status')).toHaveTextContent('已停止');
});
