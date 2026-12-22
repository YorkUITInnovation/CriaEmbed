import { Component } from "react";
import { styled } from "styled-components";
import { getTheme } from "../chat/ChatHeader.jsx";
import QueryArea from "./QueryArea.jsx";
import Dictaphone from "./buttons/Dictaphone.jsx";
import { ResetChat } from "./buttons/ResetChat.jsx";
import { SendMessage } from "./buttons/SendMessage.jsx";
import SpeechAutoPlay from "./buttons/SpeechAutoPlay.jsx";
import { StartText } from "../chat/ChatSystemMessage.jsx";
import BotTrustWarning from "./buttons/BotTrustWarning.jsx";
import PoweredByAura from "./buttons/PoweredByAura.jsx";
import StreamingChatHandler from "../../utils/StreamingChatHandler.js";
import { chatTimeoutMs } from "../../utils/chatTimeout.js";

const OuterContainer = styled.div`
  width: 100%;
  min-width: 0;
  flex-shrink: 0;
  box-sizing: border-box;
  padding: 0 env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px)
    env(safe-area-inset-left, 0px);
`;

const SubOuterContainer = styled.div`
  margin: 0 clamp(6px, 3vw, 15px) clamp(6px, 2vh, 15px);
`;

const Container = styled.div`
  position: relative;
  border-radius: 10px;
  border: 3px solid #e8e8e8;
  display: flex;
  align-items: stretch;
  height: fit-content;
  flex-direction: column;

  &:focus-within {
    border-color: #c7d4fa;

    svg {
      color: #697783;
    }
  }
`;

const TrustWarning = styled.span`
  width: 100%;
  display: flex;
  justify-content: center;
`;

const ButtonArea = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  justify-content: space-between;
  margin-left: 8px;
  margin-bottom: 5px;
  margin-top: 10px;
  margin-right: 8px;
`;

let ChatExpiredCheckIntervalId;

export async function checkChatExpired() {
  return await fetch(
    `${window.Cria.chatApiUrl}/chats/${window.Cria.chatId}/exists`
  );
}

export default class QueryBox extends Component {
  #sendButtonId = "query-send-button";
  #chatExpiredCheckInterval = 120 * 1000;
  #chatExpired = false;
  #loadingTimer;
  #activeRequest = null;
  #disposed = false;
  state = { isLoading: false };

  componentDidMount() {
    this.#disposed = false;

    clearInterval(ChatExpiredCheckIntervalId);
    ChatExpiredCheckIntervalId = setInterval(
      this.checkChatExpired.bind(this),
      this.#chatExpiredCheckInterval
    );
    document.addEventListener("chatDispatch", this.onChatDispatch);
    document.addEventListener("chatExpired", this.onChatExpired);
  }

  onChatDispatch = (event) => {
    if (this.#activeRequest || this.#chatExpired) return;

    const content = event.detail;

    if (content.length < 1) {
      return;
    }

    this.sendChat(content);
  };

  onChatExpired = () => {
    this.#chatExpired = true;
    this.cancelActiveRequest();
  };

  setLoading(isLoading) {
    if (!isLoading) clearTimeout(this.#loadingTimer);
    this.setState({ isLoading: isLoading });
  }

  cancelActiveRequest() {
    const request = this.#activeRequest;
    if (!request) return;
    this.#activeRequest = null;
    clearTimeout(this.#loadingTimer);
    request.handler.cancel();
    if (!this.#disposed) this.setLoading(false);
  }

  getQueryBoxTheme() {
    return getTheme() || "#1d40a6";
  }

  async checkChatExpired() {
    if (this.#chatExpired) return;

    try {
      const response = await checkChatExpired();
      const json = (await response.json()) || {};
      if (this.#disposed) return;

      if (json.code === "SUCCESS") {
        // Case 1) Chat expired
        if (json.exists === false) {
          this.#chatExpired = true;
          document.dispatchEvent(new CustomEvent("chatExpired"));
          clearInterval(ChatExpiredCheckIntervalId);
        }

        // Case 2) Chat not expired
        else if (json.exists === true) {
        }

        // Case 3) Invalid response
        else {
          // noinspection ExceptionCaughtLocallyJS
          throw new Error("Invalid!");
        }
      }
    } catch (e) {
      // If there's an error, clear the interval rather than risk spamming forever
      clearInterval(ChatExpiredCheckIntervalId);
    }
  }

  async sendChat(content) {
    document.dispatchEvent(new CustomEvent("chatSend", { detail: content }));
    return this.sendChatStreaming(content);
  }

  componentWillUnmount() {
    this.#disposed = true;
    document.removeEventListener("chatDispatch", this.onChatDispatch);
    document.removeEventListener("chatExpired", this.onChatExpired);
    clearInterval(ChatExpiredCheckIntervalId);
    clearTimeout(this.#loadingTimer);
    this.cancelActiveRequest();
  }

  async sendChatStreaming(content) {
    const handler = new StreamingChatHandler(
      window.Cria.botId,
      window.Cria.chatId,
      window.Cria.chatApiUrl,
      { devKey: window.Cria.devKey }
    );
    const request = { handler };
    this.#activeRequest = request;
    const isCurrent = () => this.#activeRequest === request;
    this.setLoading(true);

    try {
      this.#loadingTimer = setTimeout(() => {
        if (!isCurrent()) return;
        this.cancelActiveRequest();
        document.dispatchEvent(
          new CustomEvent("chatStreamError", {
            detail: {
              message:
                "The request timed out. The response may already have been saved, so sending the question again may duplicate it.",
            },
          })
        );
      }, chatTimeoutMs(window.Cria));
      const result = await handler.sendStream(content, {
        onStatus: (engine, state, message) => {
          if (!isCurrent()) return;
          // Emit status event - will be consumed by ChatList
          document.dispatchEvent(
            new CustomEvent("chatStatus", {
              detail: { engine, state, message },
            })
          );
        },
        onChunk: (chunk) => {
          if (!isCurrent()) return;
          // Emit chunk event
          document.dispatchEvent(
            new CustomEvent("chatChunk", {
              detail: chunk,
            })
          );
        },
        onCitations: (sources) => {
          if (!isCurrent()) return;
          // Emit citations event
          document.dispatchEvent(
            new CustomEvent("chatCitations", {
              detail: sources,
            })
          );
        },
        onError: (error) => {
          if (!isCurrent()) return;
          console.error("Streaming error:", error);
        },
        onComplete: (result) => {
          if (!isCurrent()) return;
          // Success requires a terminal `done` (outcome === success).
          // EOF with partial text without done is interrupted, not success.
          if (result.outcome !== "success" || !result.received_done) {
            const errorMsg =
              result.errors.join("; ") ||
              (result.outcome === "aborted"
                ? "The request was cancelled. Please try again."
                : result.outcome === "interrupted"
                ? "The response ended without a terminal done event."
                : "The response ended without an answer. Please try again.");
            document.dispatchEvent(
              new CustomEvent("chatStreamError", {
                detail: {
                  message: errorMsg,
                  outcome: result.outcome,
                  partialEmitted: result.partial_emitted,
                },
              })
            );
            return;
          }

          if (!result.message?.trim() && !result.reply_html?.trim()) {
            const message =
              "The response ended without an answer. Please try again.";
            document.dispatchEvent(
              new CustomEvent("chatStreamError", { detail: { message } })
            );
            return;
          }

          document.dispatchEvent(
            new CustomEvent("chatReply", {
              detail: {
                code: "SUCCESS",
                // Prefer authoritative final HTML from done when present.
                reply: result.reply_html || result.message || null,
                replyId: null,
                relatedPrompts: null,
                verifiedResponse: null,
                elapsedMs: result.elapsed_ms,
                citations: result.citations,
                format: result.reply_html ? "html" : result.format || "text",
              },
            })
          );
          document.dispatchEvent(
            new CustomEvent("chatStreamComplete", {
              detail: result,
            })
          );
        },
      });

      return result;
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Streaming error:", error);
      document.dispatchEvent(
        new CustomEvent("chatStreamError", {
          detail: {
            message: error.message || "Unable to complete the response.",
          },
        })
      );
    } finally {
      if (isCurrent()) {
        this.#activeRequest = null;
        this.setLoading(false);
      }
    }
  }

  async sendChatRegular(content) {
    let response;
    try {
      response = await fetch(
        `${window.Cria.chatApiUrl}/embed/${window.Cria.botId}/send`,
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            ...(window.Cria.devKey
              ? { "X-Cria-Dev-Key": window.Cria.devKey }
              : {}),
          },
          body: JSON.stringify({
            chatId: window.Cria.chatId,
            prompt: content,
          }),
        }
      );
    } catch (ex) {
      console.log(ex);
      return;
    }

    const json = await response.json();

    if (json?.code === "NOT_FOUND") {
      document.dispatchEvent(new CustomEvent("chatExpired", { detail: json }));
      return;
    }

    // Log errors
    if (json?.code !== "SUCCESS") {
      console.error("Chat Send Failed:", json);
      json.reply = `Chat failed to send due to an error. Please try again later.`;
    }

    document.dispatchEvent(new CustomEvent("chatReply", { detail: json }));
  }

  render() {
    return (
      <OuterContainer id={"queryBox"}>
        <SubOuterContainer>
          <BotTrustWarning />
          <Container $boxTheme={this.getQueryBoxTheme()}>
            <QueryArea isLoading={this.state.isLoading} />
            <ButtonArea>
              <div>
                <ResetChat id={"reset-chat-button"} />
              </div>
              <div>
                <SpeechAutoPlay />
                <Dictaphone />
                <SendMessage
                  id={this.#sendButtonId}
                  onClick={() =>
                    document.dispatchEvent(new CustomEvent("sendButtonClicked"))
                  }
                  className={this.state.isLoading ? "send-woosh" : ""}
                />
              </div>
            </ButtonArea>
          </Container>
          <PoweredByAura />
        </SubOuterContainer>
      </OuterContainer>
    );
  }
}
