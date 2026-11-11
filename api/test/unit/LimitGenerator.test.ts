// No `call` -> buildStore degrades to the in-memory store for these tests.
jest.mock("ioredis", () =>
  jest.fn().mockImplementation(() => ({ on: jest.fn() }))
);

import LimitGenerator, {
  KEY_GENERATORS
} from "../../src/models/LimitGenerator";
import { rateLimitStorePrefix } from "../../src/models/rateLimitPrefix";

describe("rateLimitStorePrefix", () => {
  it("includes category, key-kind, window, and limit so chat/embed never collide", () => {
    const chatIp = rateLimitStorePrefix("chat", "ip", 60000, 60);
    const embedIp = rateLimitStorePrefix("embed", "ip", 60000, 60);
    const chatHost = rateLimitStorePrefix("chat", "host", 60000, 60);

    expect(chatIp).toBe("chat:ip:60000-60");
    expect(embedIp).toBe("embed:ip:60000-60");
    expect(chatHost).toBe("chat:host:60000-60");
    expect(chatIp).not.toBe(embedIp);
    expect(chatIp).not.toBe(chatHost);
  });

  it("keeps equal numeric limits in different namespaces isolated", () => {
    // Jest/prod often use the same minute/hour/day numbers for chat and embed.
    expect(rateLimitStorePrefix("chat", "ip", 3_600_000, 600)).not.toBe(
      rateLimitStorePrefix("embed", "ip", 3_600_000, 600)
    );
  });
});

describe("rate-limit keying", () => {
  it("keys only on the client IP, never the shared Host header", async () => {
    expect(KEY_GENERATORS.map(k => k.kind)).toEqual(["ip"]);
    const req = { ip: "203.0.113.7", headers: { host: "embed.example.edu" } };
    await expect(
      KEY_GENERATORS[0].generator(req as never, {} as never)
    ).resolves.toBe("203.0.113.7");
  });

  // Regression: a host key made every visitor share one deployment-wide counter.
  it("one client exhausting its limit does not block other clients on the same host", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const limiters = LimitGenerator(
      { windowMs: 60_000, limit: 2 },
      KEY_GENERATORS,
      "regression"
    );

    const hit = async (ip: string): Promise<number> => {
      let status = 200;
      const req = {
        ip,
        headers: { host: "embed.example.edu" },
        method: "GET",
        app: { get: () => 1 }
      };
      const res = {
        headersSent: false,
        setHeader: jest.fn(),
        append: jest.fn(),
        on: jest.fn(),
        status(code: number) {
          status = code;
          return this;
        },
        json: jest.fn(),
        send: jest.fn()
      };
      for (const limiter of limiters) {
        let passed = false;
        await limiter(req as never, res as never, () => {
          passed = true;
        });
        if (!passed) return status;
      }
      return status;
    };

    expect(await hit("198.51.100.1")).toBe(200);
    expect(await hit("198.51.100.1")).toBe(200);
    expect(await hit("198.51.100.1")).toBe(429);
    expect(await hit("198.51.100.2")).toBe(200);
  });
});
