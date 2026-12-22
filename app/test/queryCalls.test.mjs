import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import vm from "node:vm";
import { transform } from "esbuild";
import RealStreamingChatHandler from "../src/home/utils/StreamingChatHandler.js";

const source = await fs.readFile(
  new URL("../src/home/components/query/QueryBox.jsx", import.meta.url),
  "utf8"
);
const { code } = await transform(source, { loader: "jsx", format: "cjs" });

function setup(
  sendStream,
  {
    devKey,
    fetch = () => assert.fail("Unexpected fetch"),
    timers = { setTimeout, clearTimeout },
    onCancel = () => {},
    chatTimeoutMs = () => 90000,
    streamingHandler,
  } = {}
) {
  const events = [];
  const handlerOptions = [];
  const exports = {};
  const module = { exports };
  class Component {
    setState(state) {
      Object.assign(this.state, state);
    }
  }
  class Handler {
    constructor(_botId, _chatId, _apiUrl, options) {
      handlerOptions.push(options);
    }
    async sendStream(content, callbacks) {
      return sendStream(content, callbacks);
    }
    cancel() {
      onCancel();
    }
  }
  vm.runInNewContext(code, {
    module,
    exports,
    require: (name) => {
      if (name === "react") return { Component };
      if (name === "styled-components")
        return { styled: { div: () => "div", span: () => "span" } };
      if (name.endsWith("StreamingChatHandler.js"))
        return streamingHandler
          ? { __esModule: true, default: streamingHandler }
          : Handler;
      if (name.endsWith("chatTimeout.js")) return { chatTimeoutMs };
      return {};
    },
    window: {
      Cria: {
        botId: "bot",
        chatId: "chat",
        chatApiUrl: "http://api.test",
        devKey,
      },
    },
    document: {
      dispatchEvent: (event) => events.push(event),
      removeEventListener: () => {},
    },
    CustomEvent: class {
      constructor(type, init) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    console: { error: () => {} },
    fetch,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    clearInterval,
  });
  return { QueryBox: module.exports.default, events, handlerOptions };
}

test("QueryBox passes the preview key to its streaming handler", async () => {
  const { QueryBox, handlerOptions } = setup(async () => ({}), {
    devKey: "preview-key",
  });
  await new QueryBox().sendChatStreaming("hello");
  assert.equal(handlerOptions[0].devKey, "preview-key");
});

test("blocking preview requests include the developer-key header", async () => {
  let headers;
  const { QueryBox } = setup(async () => ({}), {
    devKey: "preview-key",
    fetch: async (_url, options) => {
      headers = options.headers;
      return { json: async () => ({ code: "SUCCESS" }) };
    },
  });
  await new QueryBox().sendChatRegular("hello");
  assert.equal(headers["X-Cria-Dev-Key"], "preview-key");
});

test("empty streams report an error without dispatching a second chat POST", async () => {
  const { QueryBox, events } = setup(async (_content, callbacks) => {
    const result = {
      message: "",
      errors: [],
      outcome: "interrupted",
      received_done: false,
    };
    callbacks.onComplete(result);
    return result;
  });
  const box = new QueryBox();
  box.sendChatRegular = () =>
    assert.fail("Must not replay a non-idempotent POST");
  await box.sendChatStreaming("hello");
  assert.equal(events.at(-1).type, "chatStreamError");
  assert.match(events.at(-1).detail.message, /terminal done|without an answer/);
});

test("partial answer without done is not treated as success", async () => {
  const { QueryBox, events } = setup(async (_content, callbacks) => {
    const result = {
      message: "partial answer",
      errors: ["The response ended without a terminal done event."],
      outcome: "interrupted",
      received_done: false,
      partial_emitted: true,
    };
    callbacks.onComplete(result);
    return result;
  });
  const box = new QueryBox();
  box.sendChatRegular = () =>
    assert.fail("Must not replay a non-idempotent POST");
  await box.sendChatStreaming("hello");
  assert.equal(events.at(-1).type, "chatStreamError");
  assert.equal(events.filter((e) => e.type === "chatStreamError").length, 1);
  assert.equal(
    events.some((e) => e.type === "chatReply"),
    false
  );
});

test("unexpected stream failure reports an error without a blocking fallback", async () => {
  const { QueryBox, events } = setup(async () => {
    throw new Error("Connection lost");
  });
  const box = new QueryBox();
  box.sendChatRegular = () =>
    assert.fail("Must not replay a non-idempotent POST");
  await box.sendChatStreaming("hello");
  assert.equal(events.at(-1).type, "chatStreamError");
  assert.equal(events.at(-1).detail.message, "Connection lost");
});

test("stream errors finalize once after the terminal outcome is known", async () => {
  const { QueryBox, events } = setup(async (_content, callbacks) => {
    callbacks.onChunk("partial");
    callbacks.onError(new Error("upstream failure"));
    assert.equal(events.filter((e) => e.type === "chatStreamError").length, 0);
    const result = {
      outcome: "error",
      received_done: false,
      errors: ["upstream failure"],
      partial_emitted: true,
    };
    callbacks.onComplete(result);
    return result;
  });
  await new QueryBox().sendChatStreaming("hello");
  assert.deepEqual(
    events.map((e) => e.type),
    ["chatChunk", "chatStreamError"]
  );
  assert.equal(events[1].detail.message, "upstream failure");
});

test("unexpected cancellation and invalid timeout both finalize the turn", async () => {
  const cancelled = setup(async (_content, callbacks) => {
    callbacks.onComplete({ outcome: "aborted", errors: [] });
  });
  const first = new cancelled.QueryBox();
  await first.sendChatStreaming("hello");
  assert.match(cancelled.events[0].detail.message, /cancelled/);
  assert.equal(first.state.isLoading, false);

  const invalid = setup(() => assert.fail("Must not start request"), {
    chatTimeoutMs: () => {
      throw new Error("Invalid embed chatTimeoutMs configuration");
    },
  });
  const second = new invalid.QueryBox();
  await second.sendChatStreaming("hello");
  assert.match(invalid.events[0].detail.message, /Invalid embed/);
  assert.equal(second.state.isLoading, false);
});

test("successful streams preserve the reply and completion events", async () => {
  const { QueryBox, events } = setup(async (_content, callbacks) => {
    const result = {
      message: "Hello",
      errors: [],
      citations: [],
      elapsed_ms: 12,
      outcome: "success",
      received_done: true,
      reply_html: "<p>Hello</p>",
    };
    callbacks.onComplete(result);
    return result;
  });
  await new QueryBox().sendChatStreaming("hello");
  assert.deepEqual(
    events.map((event) => event.type),
    ["chatReply", "chatStreamComplete"]
  );
  assert.equal(events[0].detail.reply, "<p>Hello</p>");
});

test("timeout cancels the request and ignores its late events and completion", async () => {
  const callbacks = [];
  const resolve = [];
  const timeouts = [];
  let cancelled = 0;
  const { QueryBox, events } = setup(
    (_content, cb) => {
      callbacks.push(cb);
      return new Promise((done) => resolve.push(done));
    },
    {
      timers: {
        setTimeout: (fn) => {
          timeouts.push(fn);
          return timeouts.length;
        },
        clearTimeout: () => {},
      },
      onCancel: () => cancelled++,
    }
  );
  const box = new QueryBox();
  const first = box.sendChat("first");
  callbacks[0].onChunk("partial");
  timeouts[0]();
  assert.equal(cancelled, 1);
  assert.equal(box.state.isLoading, false);
  assert.equal(events.at(-1).type, "chatStreamError");
  assert.match(
    events.at(-1).detail.message,
    /timed out.*may already have been saved.*may duplicate it/
  );

  const second = box.sendChat("second");
  callbacks[0].onChunk("stale");
  callbacks[0].onComplete({
    outcome: "success",
    received_done: true,
    message: "stale",
  });
  resolve[0]({});
  await first;
  assert.equal(box.state.isLoading, true);
  assert.equal(
    events.some((e) => e.detail === "stale"),
    false
  );
  assert.equal(events.filter((e) => e.type === "chatReply").length, 0);

  callbacks[1].onComplete({
    outcome: "success",
    received_done: true,
    message: "fresh",
    citations: [],
  });
  resolve[1]({});
  await second;
  assert.equal(events.at(-2).detail.reply, "fresh");
  assert.equal(box.state.isLoading, false);
});

test("expiry and unmount cancel active work without late events", async () => {
  for (const action of ["onChatExpired", "componentWillUnmount"]) {
    let cb;
    let finish;
    let cancelled = 0;
    const { QueryBox, events } = setup(
      (_content, callbacks) => {
        cb = callbacks;
        return new Promise((resolve) => (finish = resolve));
      },
      { onCancel: () => cancelled++ }
    );
    const box = new QueryBox();
    const pending = box.sendChatStreaming("hello");
    box[action]();
    cb.onChunk("late");
    cb.onComplete({ outcome: "aborted" });
    finish({});
    await pending;
    assert.equal(cancelled, 1);
    assert.equal(events.length, 0);
  }
});

function sse(...payloads) {
  return payloads.map((p) => `data: ${JSON.stringify(p)}\n\n`).join("");
}

function fakeSseFetch() {
  const encoder = new TextEncoder();
  const streams = [];
  const fetch = async (_url, { signal }) => {
    const queue = [];
    let pending = null;
    const stream = {
      signal,
      honorAbort: true,
      cancelled: false,
      push(text) {
        const item = { done: false, value: encoder.encode(text) };
        if (pending) {
          pending.resolve(item);
          pending = null;
        } else queue.push(item);
      },
    };
    signal.addEventListener("abort", () => {
      if (!stream.honorAbort || !pending) return;
      pending.reject(new DOMException("Aborted", "AbortError"));
      pending = null;
    });
    streams.push(stream);
    return {
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: () =>
            queue.length
              ? Promise.resolve(queue.shift())
              : new Promise((resolve, reject) => {
                  pending = { resolve, reject };
                }),
          cancel: async () => {
            stream.cancelled = true;
          },
          releaseLock() {},
        }),
      },
    };
  };
  return { fetch, streams };
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

test("real handler: timeout aborts, late events are suppressed, next turn succeeds", async () => {
  const previousFetch = globalThis.fetch;
  const { fetch, streams } = fakeSseFetch();
  globalThis.fetch = fetch;
  const timers = new Map();
  let nextTimer = 0;
  try {
    const { QueryBox, events } = setup(null, {
      streamingHandler: RealStreamingChatHandler,
      timers: {
        setTimeout: (fn) => {
          timers.set(++nextTimer, fn);
          return nextTimer;
        },
        clearTimeout: (id) => timers.delete(id),
      },
    });
    const box = new QueryBox();

    const first = box.sendChat("first");
    await settle();
    streams[0].push(
      sse(
        { type: "status", engine: "search", state: "start", message: "go" },
        { type: "chunk", content: "partial" }
      )
    );
    await settle();
    assert.equal(events.at(-1).detail, "partial");

    // Data already in flight: the first reader ignores the abort.
    streams[0].honorAbort = false;
    timers.get(1)();
    assert.equal(streams[0].signal.aborted, true);
    assert.equal(box.state.isLoading, false);
    assert.match(events.at(-1).detail.message, /timed out/);
    const afterTimeout = events.length;

    const second = box.sendChat("second");
    await settle();
    assert.equal(box.state.isLoading, true);
    streams[0].push(
      sse(
        { type: "chunk", content: "stale" },
        { type: "citations", sources: [{ id: "stale" }] },
        { type: "done", reply_html: "<p>stale</p>" }
      )
    );
    await first;
    assert.deepEqual(
      events.slice(afterTimeout).map((e) => e.type),
      ["chatSend"]
    );
    assert.equal(box.state.isLoading, true);

    streams[1].push(
      sse(
        { type: "chunk", content: "fresh" },
        { type: "citations", sources: [{ id: "doc-1" }] },
        { type: "done", elapsed_ms: 7, reply_html: "<p>fresh</p>" }
      )
    );
    await second;
    assert.deepEqual(
      events.slice(afterTimeout).map((e) => e.type),
      [
        "chatSend",
        "chatChunk",
        "chatCitations",
        "chatReply",
        "chatStreamComplete",
      ]
    );
    const reply = events.at(-2).detail;
    assert.equal(reply.code, "SUCCESS");
    assert.equal(reply.reply, "<p>fresh</p>");
    assert.deepEqual(reply.citations, [{ id: "doc-1" }]);
    assert.equal(streams[1].signal.aborted, false);
    assert.equal(streams[1].cancelled, true);
    assert.equal(box.state.isLoading, false);
    assert.equal(timers.size, 0);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("real handler: timeout during a pending read settles without late events", async () => {
  const previousFetch = globalThis.fetch;
  const { fetch, streams } = fakeSseFetch();
  globalThis.fetch = fetch;
  let timeout;
  try {
    const { QueryBox, events } = setup(null, {
      streamingHandler: RealStreamingChatHandler,
      timers: {
        setTimeout: (fn) => ((timeout = fn), 1),
        clearTimeout: () => {},
      },
    });
    const pending = new QueryBox().sendChatStreaming("hello");
    await settle();
    timeout();
    const result = await pending;
    assert.equal(result.outcome, "aborted");
    assert.equal(streams[0].signal.aborted, true);
    assert.deepEqual(
      events.map((e) => e.type),
      ["chatStreamError"]
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});
