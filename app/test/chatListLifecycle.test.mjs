import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { transform } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const source = await fs.readFile(
  new URL("../src/home/components/chat/ChatList.jsx", import.meta.url),
  "utf8"
);
const { code } = await transform(source, { loader: "jsx", format: "cjs" });

function setup() {
  class Component {
    pending = [];
    setState(update) {
      this.pending.push(update);
    }
    flush() {
      for (const update of this.pending.splice(0)) {
        const next = typeof update === "function" ? update(this.state) : update;
        if (next) Object.assign(this.state, next);
      }
    }
  }
  const exports = {};
  const module = { exports };
  vm.runInNewContext(code, {
    module,
    exports,
    require: (name) => {
      if (name === "react") return { Component };
      if (name === "styled-components")
        return {
          styled: {
            div: () => "div",
            button: () => "button",
            span: () => "span",
          },
        };
      return {};
    },
    React: {
      createElement: (type, props, ...children) => ({
        type,
        props: { ...props, children },
      }),
    },
    window: { Cria: {} },
    document: { removeEventListener() {} },
    Date,
    Math,
  });
  return new module.exports.default();
}

test("batched partial response is retained on error and the next turn succeeds", () => {
  const list = setup();
  list.onChatSend({ detail: "first" });
  list.onChatStatus({ detail: { engine: "search", state: "started" } });
  list.onChatChunk({ detail: "partial" });
  list.onChatCitations({ detail: [{ id: "source" }] });
  list.onChatStreamError({ detail: { message: "Timed out" } });
  list.flush();

  assert.equal(list.state.streaming, null);
  assert.equal(list.state.chats.length, 3);
  const failed = list.state.chats[2].props.content.props;
  assert.equal(failed.message, "partial");
  assert.equal(failed.steps.length, 1);
  assert.equal(failed.citations.length, 1);
  assert.equal(failed.hasError, true);
  assert.equal(failed.errorMessage, "Timed out");

  list.onChatSend({ detail: "second" });
  list.onChatChunk({ detail: "new" });
  list.onChatReply({ detail: { code: "SUCCESS", reply: "final" } });
  list.onChatStreamComplete();
  list.flush();
  assert.equal(list.state.chats.length, 5);
  const completed = list.state.chats[4].props.content.props;
  assert.equal(completed.message, "final");
  assert.equal(completed.hasError, false);
  assert.equal(list.state.streaming, null);
});

test("an interrupted bubble renders its partial answer, trace and allowed sources", async () => {
  const source = await fs.readFile(
    new URL(
      "../src/home/components/chat/StreamingChatBubble.jsx",
      import.meta.url
    ),
    "utf8"
  );
  const { code } = await transform(source, { loader: "jsx", format: "cjs" });
  const require = createRequire(import.meta.url);
  const exports = {};
  const module = { exports };
  const ShowSourcesContext = React.createContext(true);
  vm.runInNewContext(code, {
    module,
    exports,
    require: (name) => {
      if (["react", "styled-components", "framer-motion"].includes(name))
        return require(name);
      if (name === "./ReasoningBlock.jsx")
        return () => React.createElement("div", null, "Trace");
      if (name === "./SourceCitations.jsx")
        return () => React.createElement("div", null, "Source card");
      if (name === "./showSourcesContext.js") return { ShowSourcesContext };
      if (name === "../../utils/showSources.js")
        return {
          shouldRenderSources: (enabled, sources) =>
            enabled && sources.length > 0,
        };
      if (name === "./Chat.jsx") return { parseHTMLEmojis: (text) => text };
      if (name === "./agentChatTheme.js")
        return { buildThinkingSummary: () => "", getAccentColor: () => "#000" };
      return () => null;
    },
  });
  const Bubble = module.exports.default;
  const props = {
    hasError: true,
    errorMessage: "Timed out",
    message: "<p>Partial answer</p>",
    steps: [{ engine: "search", state: "started" }],
    citations: [{ id: "source" }],
    isComplete: true,
    showShimmer: false,
  };
  const render = (showSources) =>
    renderToStaticMarkup(
      React.createElement(
        ShowSourcesContext.Provider,
        { value: showSources },
        React.createElement(Bubble, props)
      )
    );
  const html = render(true);
  assert.match(html, /role="alert"/);
  assert.match(html, /Timed out/);
  assert.match(html, /Partial answer/);
  assert.match(html, /Trace/);
  assert.match(html, /Source card/);
  assert.doesNotMatch(render(false), /Source card/);
});
