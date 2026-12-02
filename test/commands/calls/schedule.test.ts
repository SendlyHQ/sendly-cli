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

import CallsSchedule from "../../../src/commands/calls/schedule.js";
import CallsCancel from "../../../src/commands/calls/cancel.js";
import { CALL_STATUSES, formatCallStatus, formatHangupClass } from "../../../src/lib/calls.js";
import { setOutputFormat } from "../../../src/lib/output.js";
import { respond, runCommand } from "../../helpers/run-command.js";

const AT = "2026-12-03T15:30:00-05:00";

const SCHEDULED_CALL = {
  id: "00000000-0000-4000-8000-000000000002",
  object: "call",
  kind: "pstn",
  channel: "phone",
  direction: "outbound",
  status: "scheduled",
  handledBy: "dashboard",
  agentId: null,
  from: "+15555550188",
  to: "+15555550123",
  callerName: "Dana",
  calleeName: "+15555550123",
  startedAt: "2026-12-01T18:00:00.000Z",
  answeredAt: null,
  endedAt: null,
  durationSecs: 0,
  creditsCharged: 0,
  billing: "unbilled",
  hangupClass: null,
  agentKind: null,
  agentFallback: false,
  transfer: null,
  recordingStatus: null,
  metadata: {},
  connect: { type: "phone", number: "+15555550142", answeredAt: null },
  join: null,
  scheduledAt: "2026-12-03T20:30:00.000Z",
};

const CANCELLED_CALL = {
  ...SCHEDULED_CALL,
  status: "cancelled",
  hangupClass: "schedule_cancelled",
  endedAt: "2026-12-01T18:05:00.000Z",
  join: undefined,
};

describe("sendly calls schedule", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
  });

  afterEach(() => {
    setOutputFormat("human");
  });

  it("posts a phone connect with scheduledAt and sends only the flags given", async () => {
    mockFetch.mockResolvedValueOnce(respond(201, SCHEDULED_CALL));

    const run = await runCommand(CallsSchedule, [
      "--to",
      " +15555550123 ",
      "--ring",
      " +15555550142 ",
      "--at",
      ` ${AT} `,
    ]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/calls");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      to: "+15555550123",
      connect: { type: "phone", number: "+15555550142" },
      scheduledAt: AT,
    });
    expect(init.headers["Idempotency-Key"]).toMatch(/^sendly-cli-retry-/);
    expect(run.stdout).toContain("Call scheduled");
    expect(run.stdout).toContain("scheduled");
    expect(run.stdout).toContain("+15555550142");
    expect(run.stdout).toContain(`sendly calls cancel ${SCHEDULED_CALL.id}`);
  });

  it("sends every option, including the SMS reminder", async () => {
    mockFetch.mockResolvedValueOnce(respond(201, SCHEDULED_CALL));

    const run = await runCommand(CallsSchedule, [
      "--to",
      "+15555550123",
      "--ring",
      "+15555550142",
      "--at",
      AT,
      "--remind",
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
      "sched-1",
    ]);

    expect(run.exitCode).toBeUndefined();
    const [, init] = mockFetch.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({
      to: "+15555550123",
      connect: { type: "phone", number: "+15555550142", name: "Dana" },
      scheduledAt: AT,
      remindBySms: true,
      from: "+15555550188",
      record: false,
      maxDurationSecs: 900,
      metadata: { leadId: "lead_8812" },
    });
    expect(init.headers["Idempotency-Key"]).toBe("sched-1");
    expect(run.stdout).toContain("by SMS");
  });

  it("prints the API's call as JSON with scheduledAt", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(respond(201, SCHEDULED_CALL));

    const run = await runCommand(CallsSchedule, ["--to", "+15555550123", "--ring", "+15555550142", "--at", AT]);

    expect(run.exitCode).toBeUndefined();
    const out = JSON.parse(run.stdout);
    expect(out.status).toBe("scheduled");
    expect(out.scheduledAt).toBe("2026-12-03T20:30:00.000Z");
  });

  it("refuses to run without --ring or --at", async () => {
    setOutputFormat("json");
    const noRing = await runCommand(CallsSchedule, ["--to", "+15555550123", "--at", AT]);
    const noAt = await runCommand(CallsSchedule, ["--to", "+15555550123", "--ring", "+15555550142"]);
    const blankAt = await runCommand(CallsSchedule, ["--to", "+15555550123", "--ring", "+15555550142", "--at", " "]);

    expect(noRing.exitCode).toBe(1);
    expect(noAt.exitCode).toBe(1);
    expect(blankAt.exitCode).toBe(1);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("names the retry time when the time is outside calling hours", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(
      respond(422, {
        error: "outside_calling_hours",
        message: "Calls can only be placed between 8am and 9pm in the recipient's local time.",
        retryAt: "2026-12-04T13:00:00.000Z",
      }),
    );

    const run = await runCommand(CallsSchedule, ["--to", "+15555550123", "--ring", "+15555550142", "--at", AT]);

    expect(run.exitCode).toBe(1);
    const out = JSON.parse(run.stderr);
    expect(out.code).toBe("outside_calling_hours");
    expect(out.hint).toContain("2026-12-04T13:00:00.000Z");
  });

  it("exits 1 with human_calls_not_enabled while click-to-call is off", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(
      respond(404, {
        error: "human_calls_not_enabled",
        message: "Calls you take yourself over the API aren't enabled for this workspace yet.",
      }),
    );

    const run = await runCommand(CallsSchedule, ["--to", "+15555550123", "--ring", "+15555550142", "--at", AT]);

    expect(run.exitCode).toBe(1);
    const out = JSON.parse(run.stderr);
    expect(out.code).toBe("human_calls_not_enabled");
    expect(out.hint).toBeTruthy();
  });
});

describe("sendly calls cancel", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
  });

  afterEach(() => {
    setOutputFormat("human");
  });

  it("POSTs an empty body to the call's cancel path with an idempotency key", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, CANCELLED_CALL));

    const run = await runCommand(CallsCancel, [SCHEDULED_CALL.id]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`https://sendly.live/api/v1/calls/${SCHEDULED_CALL.id}/cancel`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({});
    expect(init.headers["Idempotency-Key"]).toMatch(/^sendly-cli-retry-/);
    expect(run.stdout).toContain("Scheduled call cancelled");
    expect(run.stdout).toContain("schedule_cancelled");
  });

  it("percent-encodes the id", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, CANCELLED_CALL));

    await runCommand(CallsCancel, ["call 1"]);

    const [url] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/calls/call%201/cancel");
  });

  it("exits 1 with call_not_scheduled once the call has rung", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(
      respond(409, {
        error: "call_not_scheduled",
        message: "This call isn't scheduled, so it can't be cancelled or moved.",
      }),
    );

    const run = await runCommand(CallsCancel, [SCHEDULED_CALL.id]);

    expect(run.exitCode).toBe(1);
    const out = JSON.parse(run.stderr);
    expect(out.code).toBe("call_not_scheduled");
    expect(out.hint).toContain(`sendly calls hangup ${SCHEDULED_CALL.id}`);
  });

  it("exits 1 with call_not_found for an unknown call", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(
      respond(404, { error: "call_not_found", message: "No call with that id is in this workspace." }),
    );

    const run = await runCommand(CallsCancel, [SCHEDULED_CALL.id]);

    expect(run.exitCode).toBe(1);
    const out = JSON.parse(run.stderr);
    expect(out.code).toBe("call_not_found");
  });
});

describe("scheduled call formatting", () => {
  it("lists scheduled as a status filter and keeps its text inside any colouring", () => {
    expect(CALL_STATUSES).toContain("scheduled");
    expect(formatCallStatus("scheduled")).toContain("scheduled");
  });

  it("labels the hangup classes a scheduled call can end with", () => {
    for (const hangupClass of [
      "schedule_cancelled",
      "outside_calling_hours",
      "do_not_call",
      "insufficient_credits",
      "lines_busy",
      "daily_call_limit",
      "calls_not_enabled",
      "account_suspended",
      "key_revoked",
      "member_removed",
      "permission_removed",
    ]) {
      const label = formatHangupClass(hangupClass);
      expect(label, hangupClass).toContain(hangupClass);
      expect(label, hangupClass).not.toBe(hangupClass);
    }
  });
});
