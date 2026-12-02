import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("../../../src/lib/config.js", () => ({
  isAuthenticated: vi.fn(() => true),
  getAuthToken: vi.fn(() => "sk_live_v1_mock"),
  getStoredAccessToken: vi.fn(() => undefined),
  setAuthTokens: vi.fn(),
  resolveBaseUrl: vi.fn(() => "https://sendly.live"),
  getConfigValue: vi.fn(() => undefined),
  getEffectiveValue: vi.fn((key: string) => {
    if (key === "maxRetries") return 0;
    if (key === "timeout") return 30000;
    return undefined;
  }),
}));

const mockFetch = vi.fn();
global.fetch = mockFetch;

import CallsClickToCall from "../../../src/commands/calls/click-to-call.js";
import CallsJoinToken from "../../../src/commands/calls/join-token.js";
import { setOutputFormat } from "../../../src/lib/output.js";
import { respond, runCommand } from "../../helpers/run-command.js";

const JOIN = {
  token: "join-token-placeholder",
  url: "wss://voice.example.com",
  expiresAt: "2026-01-01T00:10:00.000Z",
};

const BROWSER_CALL = {
  id: "00000000-0000-4000-8000-000000000001",
  object: "call",
  kind: "pstn",
  channel: "phone",
  direction: "outbound",
  status: "ringing",
  handledBy: "dashboard",
  agentId: null,
  from: "+15555550188",
  to: "+15555550123",
  callerName: "Dana",
  calleeName: "+15555550123",
  startedAt: "2026-01-01T00:00:00.000Z",
  answeredAt: null,
  endedAt: null,
  durationSecs: 0,
  creditsCharged: 0,
  billing: "metered",
  hangupClass: null,
  agentKind: null,
  agentFallback: false,
  transfer: null,
  recordingStatus: null,
  metadata: {},
  connect: { type: "browser", number: null, answeredAt: null },
  join: JOIN,
};

const PHONE_CALL = {
  ...BROWSER_CALL,
  connect: { type: "phone", number: "+15555550142", answeredAt: null },
  join: null,
};

describe("sendly calls click-to-call", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
  });

  afterEach(() => {
    setOutputFormat("human");
  });

  it("rings your phone first with --ring and sends only the flags given", async () => {
    mockFetch.mockResolvedValueOnce(respond(201, PHONE_CALL));

    const run = await runCommand(CallsClickToCall, [
      "--to",
      " +15555550123 ",
      "--ring",
      " +15555550142 ",
    ]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/calls");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      to: "+15555550123",
      connect: { type: "phone", number: "+15555550142" },
    });
    expect(init.headers["Idempotency-Key"]).toMatch(/^sendly-cli-retry-/);
    expect(run.stdout).toContain("Ringing your phone");
    expect(run.stdout).toContain("+15555550142");
    expect(run.stdout).toContain(`sendly calls hangup ${PHONE_CALL.id}`);
  });

  it("sends every option and prints the join token with --browser", async () => {
    mockFetch.mockResolvedValueOnce(respond(201, BROWSER_CALL));

    const run = await runCommand(CallsClickToCall, [
      "--to",
      "+15555550123",
      "--browser",
      "--name",
      "Dana",
      "--from",
      "+15555550188",
      "--no-record",
      "--max-duration",
      "900",
      "--metadata",
      "leadId=lead_8812",
      "--idempotency-key",
      "ctc-1",
    ]);

    expect(run.exitCode).toBeUndefined();
    const [, init] = mockFetch.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({
      to: "+15555550123",
      connect: { type: "browser", name: "Dana" },
      from: "+15555550188",
      record: false,
      maxDurationSecs: 900,
      metadata: { leadId: "lead_8812" },
    });
    expect(init.headers["Idempotency-Key"]).toBe("ctc-1");
    expect(run.stdout).toContain("join-token-placeholder");
    expect(run.stdout).toContain("wss://voice.example.com");
    expect(run.stdout).toContain(`sendly calls join-token ${BROWSER_CALL.id}`);
  });

  it("refuses to run without --ring or --browser", async () => {
    setOutputFormat("json");
    const run = await runCommand(CallsClickToCall, ["--to", "+15555550123"]);

    expect(run.exitCode).toBe(1);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("exits 1 with human_calls_not_enabled while click-to-call is off", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(
      respond(404, {
        error: "human_calls_not_enabled",
        message: "Calls you take yourself over the API aren't enabled for this workspace yet.",
      }),
    );

    const run = await runCommand(CallsClickToCall, ["--to", "+15555550123", "--ring", "+15555550142"]);

    expect(run.exitCode).toBe(1);
    const out = JSON.parse(run.stderr);
    expect(out.code).toBe("human_calls_not_enabled");
    expect(out.hint).toBeTruthy();
  });

  it("names the retry time when the call is outside calling hours", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(
      respond(422, {
        error: "outside_calling_hours",
        message: "Calls can only be placed between 8am and 9pm in the recipient's local time.",
        retryAt: "2026-01-01T14:00:00.000Z",
      }),
    );

    const run = await runCommand(CallsClickToCall, ["--to", "+15555550123", "--ring", "+15555550142"]);

    expect(run.exitCode).toBe(1);
    const out = JSON.parse(run.stderr);
    expect(out.code).toBe("outside_calling_hours");
    expect(out.hint).toContain("2026-01-01T14:00:00.000Z");
  });
});

describe("sendly calls join-token", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
  });

  afterEach(() => {
    setOutputFormat("human");
  });

  it("POSTs to the call's token path and prints the new token", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, BROWSER_CALL));

    const run = await runCommand(CallsJoinToken, [BROWSER_CALL.id]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`https://sendly.live/api/v1/calls/${BROWSER_CALL.id}/token`);
    expect(init.method).toBe("POST");
    expect(run.stdout).toContain("join-token-placeholder");
  });

  it("exits 1 with call_not_joinable for a call you can't join from a browser", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(
      respond(409, {
        error: "call_not_joinable",
        message: "Only calls placed with connect type browser can be joined from a browser.",
      }),
    );

    const run = await runCommand(CallsJoinToken, [BROWSER_CALL.id]);

    expect(run.exitCode).toBe(1);
    const out = JSON.parse(run.stderr);
    expect(out.code).toBe("call_not_joinable");
    expect(out.hint).toContain("--browser");
  });
});
