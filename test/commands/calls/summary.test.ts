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

import CallsSummary from "../../../src/commands/calls/summary.js";
import VoiceCallSummaries from "../../../src/commands/voice/call-summaries.js";
import VoiceAgentsUpdate from "../../../src/commands/voice/agents/update.js";
import { buildAgentBody, formatHandover } from "../../../src/lib/voice.js";
import { formatCallHandover } from "../../../src/lib/calls.js";
import { setOutputFormat } from "../../../src/lib/output.js";
import { respond, runCommand } from "../../helpers/run-command.js";

const CALL_ID = "00000000-0000-4000-8000-000000000001";
const AGENT_ID = "00000000-0000-4000-8000-000000000002";

const NOTES = {
  object: "call_summary",
  callId: CALL_ID,
  status: "ready",
  summary: "The caller asked to move their cleaning to Friday.",
  callerIntent: "Reschedule a cleaning.",
  outcome: "Request taken.",
  nextSteps: ["Move the booking", "Text the caller"],
  sentiment: "positive",
  followUpAt: null,
  failureReason: null,
  completedAt: "2026-12-01T15:04:05.000Z",
};

const AGENT = {
  id: AGENT_ID,
  object: "voice_agent",
  name: "Front desk",
  enabled: true,
  kind: "sendly",
  connection: null,
  hasSigningSecret: false,
  voice: "ashley",
  voiceLabel: "Ashley",
  language: "en-US",
  greeting: "",
  instructions: "",
  tools: { sendSms: true, transferTo: null },
  handover: { enabled: true, number: "+15555550142", whenToHandOver: "billing" },
  canSendSms: true,
  callsHandled: 0,
  avgDurationSecs: 0,
  createdAt: null,
  updatedAt: null,
};

describe("sendly calls summary", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
  });

  afterEach(() => {
    setOutputFormat("human");
  });

  it("GETs the call's summary path and prints the notes", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, NOTES));

    const run = await runCommand(CallsSummary, [CALL_ID]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`https://sendly.live/api/v1/calls/${CALL_ID}/summary`);
    expect(init.method).toBe("GET");
    expect(run.stdout).toContain("move their cleaning to Friday");
    expect(run.stdout).toContain("Reschedule a cleaning.");
    expect(run.stdout).toContain("- Text the caller");
  });

  it("explains a call with no notes yet", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, { ...NOTES, status: "pending", summary: null }));

    const run = await runCommand(CallsSummary, [CALL_ID]);

    expect(run.stdout).toContain("being written");
  });

  it("prints the notes unchanged with --json", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(respond(200, NOTES));

    const run = await runCommand(CallsSummary, [CALL_ID]);

    expect(JSON.parse(run.stdout)).toEqual(NOTES);
  });

  it("explains the preview refusal", async () => {
    mockFetch.mockResolvedValueOnce(
      respond(404, {
        error: "call_summaries_not_enabled",
        message: "Call summaries aren't switched on for this workspace yet.",
      }),
    );

    const run = await runCommand(CallsSummary, [CALL_ID]);

    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("aren't switched on");
    expect(run.stderr).toContain("preview");
  });
});

describe("sendly voice call-summaries", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
  });

  it("reads the setting without flags", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, { object: "voice_call_summary_settings", enabled: false }));

    const run = await runCommand(VoiceCallSummaries, []);

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/voice/call-summaries");
    expect(init.method).toBe("GET");
    expect(run.stdout).toContain("off");
  });

  it("PATCHes enabled true with --on and false with --off", async () => {
    mockFetch
      .mockResolvedValueOnce(respond(200, { object: "voice_call_summary_settings", enabled: true }))
      .mockResolvedValueOnce(respond(200, { object: "voice_call_summary_settings", enabled: false }));

    await runCommand(VoiceCallSummaries, ["--on"]);
    await runCommand(VoiceCallSummaries, ["--off"]);

    expect(mockFetch.mock.calls[0][1].method).toBe("PATCH");
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ enabled: true });
    expect(JSON.parse(mockFetch.mock.calls[1][1].body)).toEqual({ enabled: false });
  });

  it("refuses --on together with --off before calling the API", async () => {
    const run = await runCommand(VoiceCallSummaries, ["--on", "--off"]);

    expect(run.exitCode ?? run.error).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe("agent handover flags", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
  });

  it("builds handover only from the flags given", () => {
    expect(buildAgentBody({})).toEqual({});
    expect(buildAgentBody({ handover: true, "handover-to": " +15555550142 ", "handover-when": "billing" })).toEqual({
      handover: { enabled: true, number: "+15555550142", whenToHandOver: "billing" },
    });
    expect(buildAgentBody({ "handover-to": "" })).toEqual({ handover: { number: null } });
    expect(buildAgentBody({ handover: false })).toEqual({ handover: { enabled: false } });
  });

  it("sends handover on update and shows the refusal before the preview is on", async () => {
    mockFetch
      .mockResolvedValueOnce(respond(200, AGENT))
      .mockResolvedValueOnce(
        respond(403, { error: "handover_not_enabled", message: "Handover to a person isn't switched on for this workspace yet." }),
      );

    const ok = await runCommand(VoiceAgentsUpdate, [AGENT_ID, "--handover", "--handover-to", "+15555550142"]);
    const refused = await runCommand(VoiceAgentsUpdate, [AGENT_ID, "--no-handover"]);

    expect(ok.exitCode).toBeUndefined();
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({
      handover: { enabled: true, number: "+15555550142" },
    });
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain("preview");
  });

  it("formats an agent's and a call's handover", () => {
    expect(formatHandover({ handover: AGENT.handover })).toContain("+15555550142");
    expect(formatHandover({ handover: undefined })).toContain("off");
    expect(
      formatCallHandover({
        to: "+15555550142",
        status: "failed",
        reason: "",
        briefing: "",
        failureReason: "no_answer",
        acceptedBy: null,
        startedAt: "2026-12-01T15:00:00.000Z",
        connectedAt: null,
      }),
    ).toContain("no_answer");
  });
});
