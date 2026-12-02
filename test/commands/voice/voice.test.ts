/**
 * Voice configuration wire-contract tests
 * Validates the request/response shapes the `sendly voice` commands rely on
 * (numbers, emergency address, agents, voices), the refusal codes the CLI
 * explains, and the shared helpers.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  ApiError,
  ApiKeyRequiredError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../../src/lib/api-client.js";

vi.mock("../../../src/lib/config.js", () => ({
  isAuthenticated: vi.fn(() => true),
  getAuthToken: vi.fn(() => "sk_live_v1_mock"),
  getStoredAccessToken: vi.fn(() => undefined),
  setAuthTokens: vi.fn(),
  resolveBaseUrl: vi.fn(() => "https://sendly.live"),
  getConfigValue: vi.fn((key: string) => {
    if (key === "baseUrl") return "https://sendly.live";
    return undefined;
  }),
  getEffectiveValue: vi.fn((key: string) => {
    if (key === "baseUrl") return "https://sendly.live";
    if (key === "maxRetries") return 0;
    if (key === "timeout") return 30000;
    return undefined;
  }),
}));

const mockFetch = vi.fn();
global.fetch = mockFetch;

import { apiClient } from "../../../src/lib/api-client.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setOutputFormat } from "../../../src/lib/output.js";
import { respond, runCommand } from "../../helpers/run-command.js";
import {
  VOICE_AGENTS_PATH,
  VOICE_AGENT_KINDS,
  VOICE_AGENT_TEST_KINDS,
  VOICE_MODES,
  VOICE_NUMBERS_PATH,
  VOICE_VOICES_PATH,
  FORWARDING_CALLER_IDS,
  agentTestLines,
  apiErrorCode,
  buildAgentBody,
  buildAgentTestBody,
  buildEmergencyAddressBody,
  buildForwardingBody,
  buildNumberUpdateBody,
  canPlaceCalls,
  connectionRows,
  emergencyAddressCommand,
  formatAddress,
  formatAgentKind,
  formatBackgroundAudio,
  formatEmergencyStatus,
  formatRates,
  formatTexting,
  formatTransfer,
  formatVoiceMode,
  forwardingRows,
  describeAnswering,
  needsEmergencyAddress,
  parseConnectionFlag,
  reportVoiceError,
  shellQuote,
  voiceAgentPath,
  voiceAgentTestPath,
  voiceNumberEmergencyAddressPath,
  voiceNumberForwardingPath,
  voiceNumberPath,
  type DeletedVoiceAgent,
  type Voice,
  type VoiceAgent,
  type VoiceAgentTest,
  type VoiceForwarding,
  type VoiceListResponse,
  type VoiceNumber,
} from "../../../src/lib/voice.js";
import VoiceNumbersUpdate from "../../../src/commands/voice/numbers/update.js";
import VoiceNumbersEmergencyAddress from "../../../src/commands/voice/numbers/emergency-address.js";
import VoiceAgentsCreate from "../../../src/commands/voice/agents/create.js";
import VoiceAgentsUpdate from "../../../src/commands/voice/agents/update.js";
import VoiceAgentsDelete from "../../../src/commands/voice/agents/delete.js";
import VoiceAgentsGet from "../../../src/commands/voice/agents/get.js";
import VoiceAgentsList from "../../../src/commands/voice/agents/list.js";
import VoiceAgentsTest from "../../../src/commands/voice/agents/test.js";
import VoiceNumbersForwardingGet from "../../../src/commands/voice/numbers/forwarding/get.js";
import VoiceNumbersForwardingSet from "../../../src/commands/voice/numbers/forwarding/set.js";
import VoiceNumbersForwardingRemove from "../../../src/commands/voice/numbers/forwarding/remove.js";

function ok(status: number, body: unknown) {
  return {
    ok: true,
    status,
    json: () => Promise.resolve(body),
    headers: new Map(),
  };
}

function fail(status: number, body: unknown) {
  return {
    ok: false,
    status,
    json: () => Promise.resolve(body),
    headers: new Map(),
  };
}

const NUMBER_ID = "5f0c1c2e-2a44-4d4b-9d51-0a9b0f6f4a11";
const AGENT_ID = "3c4d5e6f-7081-4293-a4b5-c6d7e8f90a1b";

const NUMBER: VoiceNumber = {
  id: NUMBER_ID,
  object: "voice_number",
  phoneNumber: "+15555550188",
  phoneNumberType: "local",
  countryCode: "US",
  isDefault: true,
  voiceEnabled: true,
  voiceMode: "agent",
  agentId: AGENT_ID,
  emergencyAddress: {
    status: "active",
    address: {
      street: "500 Example Ave",
      unit: "Suite 2",
      city: "Austin",
      state: "TX",
      zip: "78701",
      country: "US",
    },
  },
  ratePerMinute: { inbound: 2, outbound: 2, agent: 10 },
};

const AGENT: VoiceAgent = {
  id: AGENT_ID,
  object: "voice_agent",
  name: "Front desk",
  enabled: true,
  kind: "sendly",
  connection: null,
  hasSigningSecret: false,
  voice: "ashley",
  voiceLabel: "Ashley (US, warm)",
  language: "en-US",
  greeting: "Thanks for calling Acme, how can I help?",
  instructions: "Answer questions about opening hours.",
  tools: { sendSms: false, transferTo: null },
  canSendSms: true,
  callsHandled: 12,
  avgDurationSecs: 74,
  createdAt: "2026-09-14T17:00:00.000Z",
  updatedAt: "2026-09-14T17:05:00.000Z",
};

describe("voice wire contract", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("numbers list GETs /api/v1/voice/numbers and returns the data array", async () => {
    mockFetch.mockResolvedValueOnce(ok(200, { data: [NUMBER] }));

    const response = await apiClient.get<VoiceListResponse<VoiceNumber>>(
      VOICE_NUMBERS_PATH,
    );

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/voice/numbers");
    expect(init.method).toBe("GET");
    expect(init.headers).not.toHaveProperty("Idempotency-Key");
    expect(response.data).toHaveLength(1);
    expect(response.data[0].voiceMode).toBe("agent");
    expect(response.data[0].emergencyAddress?.address?.unit).toBe("Suite 2");
  });

  it("names a number by id or by its E.164 phone number with the + percent-encoded", async () => {
    expect(voiceNumberPath("+15555550188")).toBe(
      "/api/v1/voice/numbers/%2B15555550188",
    );
    expect(voiceNumberPath(NUMBER_ID)).toBe(`/api/v1/voice/numbers/${NUMBER_ID}`);
    expect(voiceNumberEmergencyAddressPath("+15555550188")).toBe(
      "/api/v1/voice/numbers/%2B15555550188/emergency-address",
    );
    expect(voiceNumberPath("a/b?c#d")).toBe("/api/v1/voice/numbers/a%2Fb%3Fc%23d");
    expect(voiceAgentPath("../account/keys")).toBe(
      "/api/v1/voice/agents/..%2Faccount%2Fkeys",
    );

    mockFetch.mockResolvedValueOnce(ok(200, NUMBER));
    const number = await apiClient.get<VoiceNumber>(voiceNumberPath("+15555550188"));
    expect(mockFetch.mock.calls[0][0]).toBe(
      "https://sendly.live/api/v1/voice/numbers/%2B15555550188",
    );
    expect(number.phoneNumber).toBe("+15555550188");
  });

  it("numbers update PATCHes voiceEnabled, voiceMode and agentId with no idempotency key", async () => {
    mockFetch.mockResolvedValueOnce(ok(200, NUMBER));

    const body = buildNumberUpdateBody({
      enable: true,
      mode: "agent",
      agent: ` ${AGENT_ID} `,
    });
    await apiClient.patch<VoiceNumber>(voiceNumberPath("+15555550188"), body);

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/voice/numbers/%2B15555550188");
    expect(init.method).toBe("PATCH");
    expect(init.headers).not.toHaveProperty("Idempotency-Key");
    const sent = JSON.parse(init.body);
    expect(sent).toEqual({ voiceEnabled: true, voiceMode: "agent", agentId: AGENT_ID });
    expect(sent).not.toHaveProperty("voiceAgentId");
  });

  it("builds the number update body from exactly the flags passed", () => {
    expect(buildNumberUpdateBody({})).toEqual({});
    expect(buildNumberUpdateBody({ disable: true })).toEqual({ voiceEnabled: false });
    expect(buildNumberUpdateBody({ mode: "none" })).toEqual({ voiceMode: "none" });
    expect(buildNumberUpdateBody({ mode: "ring_dashboard" })).toEqual({
      voiceMode: "ring_dashboard",
    });
    expect(buildNumberUpdateBody({ agent: "" })).toEqual({ agentId: null });
  });

  it("emergency address POSTs the address with an automatic idempotency key", async () => {
    mockFetch.mockResolvedValueOnce(
      ok(200, { ...NUMBER, emergencyAddress: { ...NUMBER.emergencyAddress, status: "provisioning" } }),
    );

    const body = buildEmergencyAddressBody({
      street: " 500 Example Ave ",
      unit: "Suite 2",
      city: "Austin",
      state: "TX",
      zip: "78701",
    });
    expect(typeof body).toBe("object");
    const number = await apiClient.post<VoiceNumber>(
      voiceNumberEmergencyAddressPath("+15555550188"),
      body as Record<string, string>,
    );

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(
      "https://sendly.live/api/v1/voice/numbers/%2B15555550188/emergency-address",
    );
    expect(init.method).toBe("POST");
    expect(init.headers["Idempotency-Key"]).toMatch(/^sendly-cli-retry-/);
    expect(JSON.parse(init.body)).toEqual({
      street: "500 Example Ave",
      unit: "Suite 2",
      city: "Austin",
      state: "TX",
      zip: "78701",
    });
    expect(number.emergencyAddress?.status).toBe("provisioning");
  });

  it("refuses a blank address field and omits unit and country when they were not given", () => {
    expect(
      buildEmergencyAddressBody({ street: "  ", city: "Austin", state: "TX", zip: "78701" }),
    ).toBe("--street cannot be empty");
    expect(
      buildEmergencyAddressBody({ street: "500 Example Ave", city: "Austin", state: "TX", zip: "" }),
    ).toBe("--zip cannot be empty");
    expect(
      buildEmergencyAddressBody({
        street: "100 Sample St",
        city: "Toronto",
        state: "ON",
        zip: "M5V 2T6",
        unit: " ",
        country: "CA",
      }),
    ).toEqual({ street: "100 Sample St", city: "Toronto", state: "ON", zip: "M5V 2T6", country: "CA" });
  });

  it("agents list and get return VoiceAgents with no model field", async () => {
    mockFetch.mockResolvedValueOnce(ok(200, { data: [AGENT] }));
    const list = await apiClient.get<VoiceListResponse<VoiceAgent>>(VOICE_AGENTS_PATH);
    expect(mockFetch.mock.calls[0][0]).toBe("https://sendly.live/api/v1/voice/agents");
    expect(list.data[0]).not.toHaveProperty("llmModel");

    mockFetch.mockResolvedValueOnce(ok(200, AGENT));
    const agent = await apiClient.get<VoiceAgent>(voiceAgentPath(AGENT_ID));
    expect(mockFetch.mock.calls[1][0]).toBe(
      `https://sendly.live/api/v1/voice/agents/${AGENT_ID}`,
    );
    expect(agent.canSendSms).toBe(true);
    expect(agent.tools).toEqual({ sendSms: false, transferTo: null });
  });

  it("agents create POSTs the camelCase body with an automatic idempotency key", async () => {
    mockFetch.mockResolvedValueOnce(ok(201, { ...AGENT, enabled: false }));

    const body = buildAgentBody({
      name: " Front desk ",
      disable: true,
      voice: "olivia",
      language: "en-GB",
      greeting: "Thanks for calling Acme, how can I help?",
      instructions: "Answer questions about opening hours.",
      sms: false,
    });
    const agent = await apiClient.post<VoiceAgent>(VOICE_AGENTS_PATH, body);

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/voice/agents");
    expect(init.method).toBe("POST");
    expect(init.headers["Idempotency-Key"]).toMatch(/^sendly-cli-retry-/);
    expect(JSON.parse(init.body)).toEqual({
      name: "Front desk",
      enabled: false,
      voice: "olivia",
      language: "en-GB",
      greeting: "Thanks for calling Acme, how can I help?",
      instructions: "Answer questions about opening hours.",
      tools: { sendSms: false },
    });
    expect(agent.enabled).toBe(false);
  });

  it("builds the agent body from exactly the flags passed", () => {
    expect(buildAgentBody({})).toEqual({});
    expect(buildAgentBody({ enable: true })).toEqual({ enabled: true });
    expect(buildAgentBody({ sms: true })).toEqual({ tools: { sendSms: true } });
    expect(buildAgentBody({ greeting: "" })).toEqual({ greeting: "" });
    expect(buildAgentBody({ name: "Front desk", sms: undefined })).toEqual({
      name: "Front desk",
    });
  });

  it("puts the transfer number and background audio in tools, and an empty --transfer-to turns transfers off", () => {
    expect(
      buildAgentBody({ sms: false, "transfer-to": " +15125550100 ", "background-audio": true }),
    ).toEqual({
      tools: { sendSms: false, transferTo: "+15125550100", backgroundAudio: true },
    });
    expect(buildAgentBody({ "transfer-to": "" })).toEqual({ tools: { transferTo: null } });
    expect(buildAgentBody({ "background-audio": false })).toEqual({
      tools: { backgroundAudio: false },
    });
  });

  it("agents update PATCHes only the changed fields, and an empty body is allowed", async () => {
    mockFetch.mockResolvedValue(ok(200, AGENT));

    await apiClient.patch<VoiceAgent>(
      voiceAgentPath(AGENT_ID),
      buildAgentBody({ voice: "edward", sms: false }),
    );
    let [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`https://sendly.live/api/v1/voice/agents/${AGENT_ID}`);
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ voice: "edward", tools: { sendSms: false } });

    await apiClient.patch<VoiceAgent>(voiceAgentPath(AGENT_ID), buildAgentBody({}));
    [, init] = mockFetch.mock.calls[1];
    expect(init.body).toBe("{}");
  });

  it("agents delete sends DELETE with no body and returns the deleted marker", async () => {
    const deleted: DeletedVoiceAgent = { id: AGENT_ID, object: "voice_agent", deleted: true };
    mockFetch.mockResolvedValueOnce(ok(200, deleted));

    const response = await apiClient.delete<DeletedVoiceAgent>(voiceAgentPath(AGENT_ID));

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`https://sendly.live/api/v1/voice/agents/${AGENT_ID}`);
    expect(init.method).toBe("DELETE");
    expect(init.body).toBeUndefined();
    expect(response).toEqual(deleted);
  });

  it("voices GETs /api/v1/voice/voices", async () => {
    const voices: Voice[] = [
      { id: "ashley", label: "Ashley (US, warm)", language: "en" },
      { id: "diego", label: "Diego (Spanish, MX)", language: "es" },
    ];
    mockFetch.mockResolvedValueOnce(ok(200, { data: voices }));

    const response = await apiClient.get<VoiceListResponse<Voice>>(VOICE_VOICES_PATH);
    expect(mockFetch.mock.calls[0][0]).toBe("https://sendly.live/api/v1/voice/voices");
    expect(response.data).toEqual(voices);
  });

  it("keeps the server's error body on typed errors so the code and extra fields survive", async () => {
    mockFetch.mockResolvedValueOnce(
      fail(409, {
        error: "agent_in_use",
        message: "This agent answers 1 number. Point it elsewhere first.",
        numbers: ["+15555550188"],
      }),
    );
    const inUse = await apiClient
      .delete(voiceAgentPath(AGENT_ID))
      .catch((err: unknown) => err);
    expect(inUse).toBeInstanceOf(ApiError);
    expect(apiErrorCode(inUse as ApiError)).toBe("agent_in_use");
    expect((inUse as ApiError).statusCode).toBe(409);
    expect((inUse as ApiError).body?.numbers).toEqual(["+15555550188"]);

    mockFetch.mockResolvedValueOnce(
      fail(404, { error: "number_not_found", message: "This number isn't in your workspace." }),
    );
    const missing = await apiClient
      .get(voiceNumberPath("+15555550100"))
      .catch((err: unknown) => err);
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(apiErrorCode(missing as ApiError)).toBe("number_not_found");

    mockFetch.mockResolvedValueOnce(
      fail(400, { error: "agent_required", message: "Choose an agent to answer this number." }),
    );
    const required = await apiClient
      .patch(voiceNumberPath("+15555550188"), { voiceMode: "agent" })
      .catch((err: unknown) => err);
    expect(required).toBeInstanceOf(ValidationError);
    expect(apiErrorCode(required as ApiError)).toBe("agent_required");

    mockFetch.mockResolvedValueOnce(
      fail(422, {
        error: "invalid_address",
        message: "That address couldn't be verified for emergency services.",
        suggested: { street: "500 Example Avenue", city: "Austin", state: "TX", zip: "78701" },
      }),
    );
    const unverified = await apiClient
      .post(voiceNumberEmergencyAddressPath("+15555550188"), { street: "500 Example Ave" })
      .catch((err: unknown) => err);
    expect(apiErrorCode(unverified as ApiError)).toBe("invalid_address");
    expect((unverified as ApiError).statusCode).toBe(422);
    expect((unverified as ApiError).body?.suggested).toMatchObject({
      street: "500 Example Avenue",
    });
  });
});

describe("voice command flags", () => {
  it("numbers update takes --enable or --disable, a --mode from the API's vocabulary, and --agent", () => {
    const flags = VoiceNumbersUpdate.flags;
    expect(flags.mode.options).toEqual([...VOICE_MODES]);
    expect(flags.enable.exclusive).toEqual(["disable"]);
    expect(flags.disable.exclusive).toEqual(["enable"]);
    expect(flags.agent).toBeDefined();
  });

  it("emergency-address requires street, city, state and zip but not unit or country", () => {
    const flags = VoiceNumbersEmergencyAddress.flags;
    for (const name of ["street", "city", "state", "zip"] as const) {
      expect(flags[name].required, name).toBe(true);
    }
    expect(flags.unit.required).toBeFalsy();
    expect(flags.country.required).toBeFalsy();
  });

  it("agents create requires --name and offers --sms/--no-sms and --disabled", () => {
    const flags = VoiceAgentsCreate.flags;
    expect(flags.name.required).toBe(true);
    expect(flags.sms.allowNo).toBe(true);
    expect(flags.sms.default).toBeUndefined();
    expect(flags.disabled).toBeDefined();
  });

  it("agents update accepts the create flags, with --disabled as an alias of --disable", () => {
    const flags = VoiceAgentsUpdate.flags;
    expect(flags.name.required).toBeFalsy();
    expect(flags.sms.allowNo).toBe(true);
    expect(flags.disable.aliases).toContain("disabled");
    expect(flags.enable.exclusive).toEqual(["disable"]);
  });

  it("agents create and update take --transfer-to and --background-audio/--no-background-audio", () => {
    for (const flags of [VoiceAgentsCreate.flags, VoiceAgentsUpdate.flags]) {
      expect(flags["transfer-to"]).toBeDefined();
      expect(flags["background-audio"].allowNo).toBe(true);
      expect(flags["background-audio"].default).toBeUndefined();
    }
  });

  it("agents create and update take --kind from the API's kinds and a --connection, and only update rotates the signing secret", () => {
    for (const flags of [VoiceAgentsCreate.flags, VoiceAgentsUpdate.flags]) {
      expect(flags.kind.options).toEqual([...VOICE_AGENT_KINDS]);
      expect(flags.kind.default).toBeUndefined();
      expect(flags.connection).toBeDefined();
    }
    expect(VOICE_AGENT_KINDS).toEqual(["sendly", "custom_llm", "sip", "websocket"]);
    expect(VoiceAgentsUpdate.flags["rotate-signing-secret"].allowNo).toBeFalsy();
    expect(VoiceAgentsCreate.flags).not.toHaveProperty("rotate-signing-secret");
  });

  it("agents delete can skip its confirmation with --yes", () => {
    expect(VoiceAgentsDelete.flags.yes.char).toBe("y");
  });
});

describe("voice helpers", () => {
  it("labels voice modes the way the dashboard does", () => {
    expect(formatVoiceMode("agent", true)).toContain("AI agent");
    expect(formatVoiceMode("ring_dashboard", true)).toContain("team");
    expect(formatVoiceMode("ring_dashboard", false)).toContain("off");
    expect(formatVoiceMode("none", true)).toContain("off");
  });

  it("formats an address on one line and the emergency status", () => {
    expect(formatAddress(NUMBER.emergencyAddress?.address)).toBe(
      "500 Example Ave, Suite 2, Austin, TX 78701, US",
    );
    expect(
      formatAddress({ street: "100 Sample St", city: "Toronto", state: "ON", zip: "M5V 2T6", country: "CA" }),
    ).toBe("100 Sample St, Toronto, ON M5V 2T6, CA");
    expect(formatAddress(null)).toBe("-");
    expect(formatEmergencyStatus(null)).toContain("not registered");
    expect(formatEmergencyStatus({ status: "active", address: null })).toContain("active");
    expect(formatEmergencyStatus({ status: "failed", address: null })).toContain("failed");
    expect(formatRates(NUMBER.ratePerMinute)).toBe("2 / 2 / 10");
  });

  it("says texting is on only when the tool is on, and flags a missing sending key", () => {
    expect(formatTexting({ tools: { sendSms: false, transferTo: null }, canSendSms: true })).toContain("off");
    expect(formatTexting({ tools: { sendSms: true, transferTo: null }, canSendSms: true })).toContain("on");
    expect(formatTexting({ tools: { sendSms: true, transferTo: null }, canSendSms: false })).toContain(
      "no sending key",
    );
  });

  it("shows the transfer number and background audio, or off", () => {
    expect(formatTransfer({ tools: { sendSms: true, transferTo: "+15125550100" } })).toBe("+15125550100");
    expect(formatTransfer({ tools: { sendSms: true, transferTo: null } })).toContain("off");
    expect(formatBackgroundAudio({ tools: { sendSms: true, transferTo: null, backgroundAudio: true } })).toContain("on");
    expect(formatBackgroundAudio({ tools: { sendSms: true, transferTo: null } })).toContain("off");
  });

  it("asks for an emergency address only on US and Canadian numbers without an active or pending one", () => {
    expect(needsEmergencyAddress(NUMBER)).toBe(false);
    expect(needsEmergencyAddress({ ...NUMBER, emergencyAddress: null })).toBe(true);
    expect(
      needsEmergencyAddress({ ...NUMBER, emergencyAddress: { status: "failed", address: null } }),
    ).toBe(true);
    expect(
      needsEmergencyAddress({ ...NUMBER, emergencyAddress: { status: "provisioning", address: null } }),
    ).toBe(false);
    expect(needsEmergencyAddress({ ...NUMBER, countryCode: "GB", emergencyAddress: null })).toBe(false);
  });

  it("builds a runnable emergency-address command, quoting values that need it", () => {
    expect(
      emergencyAddressCommand("+15555550188", NUMBER.emergencyAddress!.address!),
    ).toBe(
      'sendly voice numbers emergency-address +15555550188 --street "500 Example Ave" --unit "Suite 2" --city Austin --state TX --zip 78701 --country US',
    );
    expect(shellQuote("TX")).toBe("TX");
    expect(shellQuote('12 "B" St $HOME')).toBe('"12 \\"B\\" St \\$HOME"');
  });
});

describe("reportVoiceError", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    setOutputFormat("json");
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
    setOutputFormat("human");
  });

  function reported(): Record<string, unknown> {
    return JSON.parse(String(errorSpy.mock.calls[0][0]));
  }

  function withBody<T extends ApiError>(err: T, body: Record<string, unknown>): T {
    err.body = body;
    return err;
  }

  it("names the numbers an agent still answers and how to move them", () => {
    const err = withBody(
      new ApiError("agent_in_use", "This agent answers 2 numbers. Point them elsewhere first.", 409),
      {
        error: "agent_in_use",
        message: "This agent answers 2 numbers. Point them elsewhere first.",
        numbers: ["+15555550188", "+15555550199"],
      },
    );
    expect(reportVoiceError(err, { agentId: AGENT_ID })).toBe(true);
    const out = reported();
    expect(out.code).toBe("agent_in_use");
    expect(out.numbers).toEqual(["+15555550188", "+15555550199"]);
    expect(out.hint).toBe(
      "Point those numbers at another agent or back to the team first: sendly voice numbers update +15555550188 --mode ring_dashboard",
    );
  });

  it("joins the numbers into one line in human output", () => {
    setOutputFormat("human");
    const err = withBody(new ApiError("agent_in_use", "In use.", 409), {
      error: "agent_in_use",
      numbers: ["+15555550188", "+15555550199"],
    });
    expect(reportVoiceError(err)).toBe(true);
    const printed = errorSpy.mock.calls.map((call) => String(call[0])).join("\n");
    expect(printed).toContain("+15555550188, +15555550199");
  });

  it("prints the suggested address on a 422 and the command that registers it", () => {
    const err = withBody(
      new ApiError("invalid_address", "That address couldn't be verified for emergency services.", 422),
      {
        error: "invalid_address",
        suggested: { street: "100 Sample Street", unit: null, city: "Toronto", state: "ON", zip: "M5V 2T6" },
      },
    );
    expect(
      reportVoiceError(err, {
        number: "+15555550199",
        address: { street: "100 Sample St", city: "Toronto", state: "ON", zip: "M5V2T6", country: "CA" },
      }),
    ).toBe(true);
    const out = reported();
    expect(out.code).toBe("invalid_address");
    expect(out.suggested).toEqual({ street: "100 Sample Street", city: "Toronto", state: "ON", zip: "M5V 2T6" });
    expect(out.hint).toBe(
      'If the suggested address is right, register it with: sendly voice numbers emergency-address +15555550199 --street "100 Sample Street" --city Toronto --state ON --zip "M5V 2T6" --country CA',
    );
  });

  it("prints the suggestion as one line in human output", () => {
    setOutputFormat("human");
    const err = withBody(new ApiError("invalid_address", "Not verified.", 422), {
      error: "invalid_address",
      suggested: { street: "500 Example Avenue", city: "Austin", state: "TX", zip: "78701", country: "US" },
    });
    expect(reportVoiceError(err, { number: "+15555550188" })).toBe(true);
    const printed = errorSpy.mock.calls.map((call) => String(call[0])).join("\n");
    expect(printed).toContain("500 Example Avenue, Austin, TX 78701, US");
  });

  it("explains a malformed address without a suggestion", () => {
    const err = withBody(new ValidationError("Enter a five-digit ZIP code."), {
      error: "invalid_address",
      message: "Enter a five-digit ZIP code.",
    });
    expect(reportVoiceError(err, { number: "+15555550188" })).toBe(true);
    const out = reported();
    expect(out.code).toBe("invalid_address");
    expect(out).not.toHaveProperty("suggested");
    expect(String(out.hint)).toContain("--street");
  });

  it("points 404s at the list commands", () => {
    expect(
      reportVoiceError(
        withBody(new NotFoundError("This number isn't in your workspace."), { error: "number_not_found" }),
      ),
    ).toBe(true);
    expect(reported().code).toBe("number_not_found");
    expect(String(reported().hint)).toContain("sendly voice numbers list");

    errorSpy.mockClear();
    expect(
      reportVoiceError(
        withBody(new NotFoundError("That agent was already removed."), { error: "agent_not_found" }),
      ),
    ).toBe(true);
    expect(reported().code).toBe("agent_not_found");
    expect(String(reported().hint)).toContain("sendly voice agents list");
  });

  it("explains agent_required, agent_disabled and agent_limit", () => {
    expect(
      reportVoiceError(
        withBody(new ValidationError("Choose an agent to answer this number."), { error: "agent_required" }),
      ),
    ).toBe(true);
    expect(reported().code).toBe("agent_required");
    expect(String(reported().hint)).toContain("--agent");

    errorSpy.mockClear();
    expect(
      reportVoiceError(
        withBody(new ApiError("agent_disabled", "That agent is switched off.", 409), { error: "agent_disabled" }),
        { agentId: AGENT_ID },
      ),
    ).toBe(true);
    expect(reported().hint).toBe(
      `Switch the agent on first: sendly voice agents update ${AGENT_ID} --enable`,
    );

    errorSpy.mockClear();
    expect(
      reportVoiceError(
        withBody(new ApiError("agent_limit", "You've reached the agent limit.", 409), { error: "agent_limit" }),
      ),
    ).toBe(true);
    expect(String(reported().hint)).toContain("sendly voice agents delete");
  });

  it("uses the role hint the command passes on a 403 forbidden", () => {
    const err = withBody(
      new ForbiddenError("forbidden", "You don't have permission to do that in this workspace."),
      { error: "forbidden" },
    );
    expect(reportVoiceError(err, { forbiddenHint: "Owners and admins only" })).toBe(true);
    expect(reported().code).toBe("forbidden");
    expect(reported().hint).toBe("Owners and admins only");
  });

  it("tells a test key it can read voice settings but not change them", () => {
    const err = withBody(new ApiKeyRequiredError("Phone calls need a live API key."), {
      error: "live_key_required",
    });
    expect(reportVoiceError(err)).toBe(true);
    expect(reported().code).toBe("live_key_required");
    expect(String(reported().hint)).toContain("--type live");
    expect(String(reported().hint)).toContain("voice settings");
  });

  it("asks for a retry when voice could not be switched on or the address was refused", () => {
    for (const code of ["voice_attach_failed", "carrier_refused"]) {
      errorSpy.mockClear();
      const err = withBody(new ApiError(code, "Try again in a moment.", 502), { error: code });
      expect(reportVoiceError(err), code).toBe(true);
      expect(reported().code).toBe(code);
      expect(String(reported().hint)).toContain("Try again");
    }
  });

  it("falls back to the calls explanations for the shared refusals", () => {
    const dark = withBody(new NotFoundError("Voice is not enabled for your account."), {
      error: "voice_not_enabled",
    });
    expect(reportVoiceError(dark)).toBe(true);
    expect(reported().code).toBe("voice_not_enabled");

    errorSpy.mockClear();
    const scope = withBody(new ForbiddenError("insufficient_permissions", "Missing required scopes: calls:write"), {
      error: "insufficient_permissions",
    });
    expect(reportVoiceError(scope)).toBe(true);
    expect(String(reported().hint)).toContain("calls:write");
  });

  it("leaves unrelated errors to the base command", () => {
    expect(reportVoiceError(new ApiError("unknown_error", "HTTP 418", 418))).toBe(false);
    expect(reportVoiceError(new Error("boom"))).toBe(false);
  });
});

const SIGNING_SECRET = "whsec_example_0123456789abcdef";

const WS_AGENT: VoiceAgent = {
  ...AGENT,
  name: "Stream",
  kind: "websocket",
  connection: {
    url: "wss://agent.example.com/calls",
    audioFormat: "pcm16_16000",
    hasAuthToken: true,
    customParameters: { tenant: "acme" },
  },
  hasSigningSecret: true,
};

describe("bring your own agent", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
  });

  afterEach(() => {
    setOutputFormat("human");
  });

  it("sends kind, the connection as given and rotateSigningSecret only when asked", () => {
    expect(
      buildAgentBody({
        kind: "custom_llm",
        connection: { baseUrl: "https://llm.example.com/v1", model: "support-v2", apiKey: null },
      }),
    ).toEqual({
      kind: "custom_llm",
      connection: { baseUrl: "https://llm.example.com/v1", model: "support-v2", apiKey: null },
    });
    expect(buildAgentBody({ connection: { password: null } })).toEqual({
      connection: { password: null },
    });
    expect(buildAgentBody({ "rotate-signing-secret": true })).toEqual({
      rotateSigningSecret: true,
    });
    expect(buildAgentBody({ "rotate-signing-secret": false })).toEqual({});
    expect(buildAgentBody({ name: "Front desk" })).not.toHaveProperty("kind");
    expect(buildAgentBody({ name: "Front desk" })).not.toHaveProperty("connection");
  });

  it("parses --connection as a JSON object, inline or from @file", () => {
    expect(parseConnectionFlag('{"uri":"sip:+15125550100@sip.example.com","password":null}')).toEqual({
      uri: "sip:+15125550100@sip.example.com",
      password: null,
    });
    expect(parseConnectionFlag("not json")).toMatch(/JSON object/);
    expect(parseConnectionFlag("[1,2]")).toMatch(/JSON object/);
    expect(parseConnectionFlag("null")).toMatch(/JSON object/);
    expect(parseConnectionFlag('"wss://x"')).toMatch(/JSON object/);

    const dir = mkdtempSync(join(tmpdir(), "sendly-cli-connection-"));
    try {
      const file = join(dir, "connection.json");
      writeFileSync(file, '{"url":"wss://agent.example.com/calls","authToken":"example-token"}');
      expect(parseConnectionFlag(`@${file}`)).toEqual({
        url: "wss://agent.example.com/calls",
        authToken: "example-token",
      });
      expect(parseConnectionFlag(`@${join(dir, "missing.json")}`)).toMatch(/Could not read/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("labels kinds and says which ones can place calls", () => {
    expect(formatAgentKind("custom_llm")).toContain("chat completions endpoint");
    expect(formatAgentKind("sip")).toContain("SIP address");
    expect(formatAgentKind("websocket")).toContain("streamed");
    expect(formatAgentKind("something_new")).toBe("something_new");
    expect(canPlaceCalls("sendly")).toBe(true);
    expect(canPlaceCalls("custom_llm")).toBe(true);
    expect(canPlaceCalls("sip")).toBe(false);
    expect(canPlaceCalls("websocket")).toBe(false);
  });

  it("shows the public connection fields of each kind and only whether secrets are saved", () => {
    const llm = connectionRows({
      kind: "custom_llm",
      hasSigningSecret: true,
      connection: {
        baseUrl: "https://llm.example.com/v1",
        model: "support-v2",
        headerNames: ["X-Tenant"],
        hasApiKey: true,
      },
    });
    const llmMap = Object.fromEntries(llm);
    expect(llmMap.Endpoint).toBe("https://llm.example.com/v1");
    expect(llmMap.Model).toBe("support-v2");
    expect(llmMap["API key"]).toContain("saved");
    expect(llmMap["Extra headers"]).toContain("X-Tenant");
    expect(llmMap["Signing secret"]).toContain("set");

    const sip = Object.fromEntries(
      connectionRows({
        kind: "sip",
        hasSigningSecret: true,
        connection: {
          uri: "sip:+15125550100@sip.example.com",
          transport: "tls",
          mediaEncryption: "require",
          username: null,
          hasPassword: false,
          headers: { "X-Site": "austin" },
        },
      }),
    );
    expect(sip["SIP address"]).toBe("sip:+15125550100@sip.example.com");
    expect(sip.Transport).toBe("tls");
    expect(sip["Media encryption"]).toBe("require");
    expect(sip.Password).toContain("none");
    expect(sip["SIP headers"]).toBe("X-Site: austin");

    const ws = Object.fromEntries(connectionRows(WS_AGENT));
    expect(ws["WebSocket URL"]).toBe("wss://agent.example.com/calls");
    expect(ws["Audio format"]).toBe("pcm16_16000");
    expect(ws["Auth token"]).toContain("saved");
    expect(ws["Custom parameters"]).toBe("tenant=acme");

    expect(connectionRows(AGENT)).toEqual([]);
  });

  it("create sends --kind and --connection and prints the signing secret once with a save-it-now note", async () => {
    mockFetch.mockResolvedValueOnce(
      respond(201, { ...WS_AGENT, signingSecret: SIGNING_SECRET }),
    );

    const run = await runCommand(VoiceAgentsCreate, [
      "--name",
      "Stream",
      "--kind",
      "websocket",
      "--connection",
      '{"url":"wss://agent.example.com/calls","authToken":"example-token","customParameters":{"tenant":"acme"}}',
    ]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/voice/agents");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      name: "Stream",
      kind: "websocket",
      connection: {
        url: "wss://agent.example.com/calls",
        authToken: "example-token",
        customParameters: { tenant: "acme" },
      },
    });
    expect(run.stdout).toContain(SIGNING_SECRET);
    expect(run.stdout).toMatch(/save it now, it is never shown again/);
    expect(run.stdout).toContain("X-Sendly-Signature");
    expect(run.stdout).not.toContain("sendly calls create");
  });

  it("create --json returns the signing secret in the response", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(
      respond(201, { ...WS_AGENT, signingSecret: SIGNING_SECRET }),
    );

    const run = await runCommand(VoiceAgentsCreate, [
      "--name",
      "Stream",
      "--kind",
      "websocket",
      "--connection",
      '{"url":"wss://agent.example.com/calls"}',
    ]);

    expect(JSON.parse(run.stdout).signingSecret).toBe(SIGNING_SECRET);
  });

  it("create refuses a --connection that is not a JSON object before calling the API", async () => {
    const run = await runCommand(VoiceAgentsCreate, [
      "--name",
      "Stream",
      "--kind",
      "websocket",
      "--connection",
      "wss://agent.example.com/calls",
    ]);

    expect(run.exitCode).toBe(1);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(run.stderr).toMatch(/JSON object/);
  });

  it("update --rotate-signing-secret sends only rotateSigningSecret: true and prints the new secret", async () => {
    mockFetch.mockResolvedValueOnce(
      respond(200, { ...WS_AGENT, signingSecret: SIGNING_SECRET }),
    );

    const run = await runCommand(VoiceAgentsUpdate, [AGENT_ID, "--rotate-signing-secret"]);

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`https://sendly.live/api/v1/voice/agents/${AGENT_ID}`);
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ rotateSigningSecret: true });
    expect(run.stdout).toContain(SIGNING_SECRET);
    expect(run.stdout).toMatch(/never shown again/);
  });

  it("update passes null in --connection through so a saved secret is removed", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, WS_AGENT));

    const run = await runCommand(VoiceAgentsUpdate, [
      AGENT_ID,
      "--connection",
      '{"authToken":null}',
    ]);

    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({
      connection: { authToken: null },
    });
    expect(run.stdout).not.toMatch(/never shown again/);
  });

  it("get shows the kind and connection, list shows the kind", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, WS_AGENT));
    const got = await runCommand(VoiceAgentsGet, [AGENT_ID]);
    expect(got.stdout).toMatch(/Kind\s.*websocket/);
    expect(got.stdout).toMatch(/WebSocket URL\s.*wss:\/\/agent\.example\.com\/calls/);
    expect(got.stdout).toMatch(/Auth token\s.*saved/);
    expect(got.stdout).toMatch(/Signing secret\s.*set/);

    mockFetch.mockResolvedValueOnce(respond(200, { data: [AGENT, WS_AGENT] }));
    const listed = await runCommand(VoiceAgentsList, []);
    expect(listed.stdout).toContain("Kind");
    expect(listed.stdout).toContain("websocket");
    expect(listed.stdout).toContain("sendly");
  });

  it("explains byo_agents_not_enabled and a connection field the API refused", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(
      respond(403, {
        error: "byo_agents_not_enabled",
        message: "Your own agents aren't switched on for this workspace. Contact support.",
      }),
    );
    const off = await runCommand(VoiceAgentsCreate, [
      "--name",
      "Stream",
      "--kind",
      "websocket",
      "--connection",
      '{"url":"wss://agent.example.com/calls"}',
    ]);
    expect(off.exitCode).toBe(1);
    const offOut = JSON.parse(off.stderr);
    expect(offOut.code).toBe("byo_agents_not_enabled");
    expect(offOut.hint).toContain("support@sendly.live");

    mockFetch.mockResolvedValueOnce(
      respond(400, {
        error: "invalid_request",
        message: "connection.url: must start with wss://",
      }),
    );
    const bad = await runCommand(VoiceAgentsUpdate, [
      AGENT_ID,
      "--connection",
      '{"url":"ws://agent.example.com"}',
    ]);
    expect(bad.exitCode).toBe(1);
    const badOut = JSON.parse(bad.stderr);
    expect(badOut.code).toBe("invalid_request");
    expect(badOut.message).toBe("connection.url: must start with wss://");
    expect(badOut.hint).toContain("--connection");

    mockFetch.mockResolvedValueOnce(
      respond(400, {
        error: "invalid_request",
        message: "rotateSigningSecret: Only your own agents have a signing secret.",
      }),
    );
    const sendly = await runCommand(VoiceAgentsUpdate, [AGENT_ID, "--rotate-signing-secret"]);
    expect(JSON.parse(sendly.stderr).hint).toContain("--kind");
  });
});

describe("voice agents test", () => {
  const PASSED: VoiceAgentTest = {
    ok: true,
    outcome: "ok",
    message: "Your agent's server answered in 84 ms.",
    status: 200,
    latencyMs: 84,
    signed: false,
    steps: [
      { step: "address", ok: true, detail: "sip.example.com points to a public server." },
      { step: "connect", ok: true, detail: "Connected over TLS to sip.example.com:5061 in 41 ms." },
      { step: "reply", ok: true, detail: "SIP 200 OK" },
    ],
  };

  const FAILED: VoiceAgentTest = {
    ok: false,
    outcome: "auth_failed",
    message: "Your endpoint refused the API key. Check the key and save it again.",
    status: 401,
    latencyMs: 120,
    signed: true,
    steps: [
      { step: "address", ok: true, detail: "llm.example.com points to a public server." },
      { step: "connect", ok: true, detail: "Connected to llm.example.com:443 in 30 ms." },
      { step: "reply", ok: false, detail: "HTTP 401 Unauthorized" },
    ],
  };

  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
  });

  afterEach(() => {
    setOutputFormat("human");
  });

  it("posts an empty body to the agent's test path with no idempotency key", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, PASSED));

    const run = await runCommand(VoiceAgentsTest, [AGENT_ID]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`https://sendly.live/api/v1/voice/agents/${AGENT_ID}/test`);
    expect(voiceAgentTestPath("a/b")).toBe("/api/v1/voice/agents/a%2Fb/test");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({});
    expect(init.headers).not.toHaveProperty("Idempotency-Key");
  });

  it("sends --kind, --connection and --instructions exactly as given", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, PASSED));

    await runCommand(VoiceAgentsTest, [
      AGENT_ID,
      "--kind",
      "sip",
      "--connection",
      '{"uri":"sip:+15125550100@sip.example.com","transport":"tls","password":"s3cret"}',
      "--instructions",
      "You are the front desk at Acme.",
    ]);

    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({
      kind: "sip",
      connection: { uri: "sip:+15125550100@sip.example.com", transport: "tls", password: "s3cret" },
      instructions: "You are the front desk at Acme.",
    });
    expect(buildAgentTestBody({})).toEqual({});
    expect(buildAgentTestBody({ instructions: "" })).toEqual({ instructions: "" });
  });

  it("takes only your own kinds for --kind", () => {
    expect(VoiceAgentsTest.flags.kind.options).toEqual([...VOICE_AGENT_TEST_KINDS]);
    expect(VOICE_AGENT_TEST_KINDS).toEqual(["custom_llm", "sip", "websocket"]);
    expect(VoiceAgentsTest.flags.connection).toBeDefined();
    expect(VoiceAgentsTest.flags.instructions).toBeDefined();
  });

  it("prints a check line with the message, then each step, and exits 0 when the test passed", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, PASSED));

    const run = await runCommand(VoiceAgentsTest, [AGENT_ID]);

    expect(run.exitCode).toBeUndefined();
    const lines = run.stdout.split("\n");
    expect(lines[0]).toContain("✓");
    expect(lines[0]).toContain("Your agent's server answered in 84 ms.");
    expect(run.stdout).toMatch(/outcome ok/);
    expect(run.stdout).toMatch(/84 ms/);
    expect(run.stdout).toMatch(/address\s+sip\.example\.com points to a public server\./);
    expect(run.stdout).toMatch(/reply\s+SIP 200 OK/);
  });

  it("prints a cross line and exits 1 when the test failed", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, FAILED));

    const run = await runCommand(VoiceAgentsTest, [AGENT_ID]);

    expect(run.exitCode).toBe(1);
    const lines = run.stdout.split("\n");
    expect(lines[0]).toContain("✗");
    expect(lines[0]).toContain("Your endpoint refused the API key.");
    expect(run.stdout).toMatch(/outcome auth_failed/);
    expect(run.stdout).toMatch(/✗ reply\s+HTTP 401 Unauthorized/);
  });

  it("prints the result as JSON with --json and still exits 1 on a failed test", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(respond(200, PASSED));
    const passed = await runCommand(VoiceAgentsTest, [AGENT_ID]);
    expect(passed.exitCode).toBeUndefined();
    expect(JSON.parse(passed.stdout)).toEqual(PASSED);

    mockFetch.mockResolvedValueOnce(respond(200, FAILED));
    const failed = await runCommand(VoiceAgentsTest, [AGENT_ID]);
    expect(failed.exitCode).toBe(1);
    expect(JSON.parse(failed.stdout)).toEqual(FAILED);
  });

  it("shows an outcome and step it doesn't know as they came", () => {
    const lines = agentTestLines({
      ...FAILED,
      outcome: "dns_flapping",
      status: null,
      latencyMs: null,
      steps: [{ step: "handshake", ok: false, detail: "No answer." }],
    }).join("\n");
    expect(lines).toContain("outcome dns_flapping");
    expect(lines).toMatch(/handshake\s+No answer\./);
    expect(lines).not.toContain("null");
  });

  it("refuses a --connection that is not a JSON object before calling the API", async () => {
    const run = await runCommand(VoiceAgentsTest, [AGENT_ID, "--connection", "sip:a@sip.example.com"]);

    expect(run.exitCode).toBe(1);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(run.stderr).toMatch(/JSON object/);
  });

  it("explains the rate limit, a sendly agent without --kind and a missing agent", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(
      respond(429, {
        error: "rate_limit_exceeded",
        message: "You can run 10 connection tests a minute. Try again shortly.",
      }),
    );
    const limited = await runCommand(VoiceAgentsTest, [AGENT_ID]);
    expect(limited.exitCode).toBe(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const limitedOut = JSON.parse(limited.stderr);
    expect(limitedOut.code).toBe("rate_limit_exceeded");
    expect(limitedOut.hint).toContain("10 tests a minute");

    mockFetch.mockResolvedValueOnce(
      respond(400, {
        error: "invalid_request",
        message: "kind: This agent is a sendly agent; pass kind and connection to test your own agent's settings.",
      }),
    );
    const sendly = await runCommand(VoiceAgentsTest, [AGENT_ID]);
    expect(sendly.exitCode).toBe(1);
    expect(JSON.parse(sendly.stderr).hint).toContain("--kind");

    mockFetch.mockResolvedValueOnce(
      respond(404, { error: "agent_not_found", message: "That agent doesn't exist in this workspace." }),
    );
    const missing = await runCommand(VoiceAgentsTest, [AGENT_ID]);
    expect(missing.exitCode).toBe(1);
    expect(JSON.parse(missing.stderr).code).toBe("agent_not_found");

    mockFetch.mockResolvedValueOnce(
      respond(403, { error: "byo_agents_not_enabled", message: "Your own agents aren't switched on for this workspace." }),
    );
    const off = await runCommand(VoiceAgentsTest, [AGENT_ID]);
    expect(off.exitCode).toBe(1);
    expect(JSON.parse(off.stderr).hint).toContain("support@sendly.live");
  });
});

describe("voice numbers forwarding", () => {
  const FORWARDING: VoiceForwarding = {
    object: "voice_forwarding",
    numberId: NUMBER_ID,
    phoneNumber: "+15555550188",
    active: true,
    forwardTo: "+15555550199",
    ringTimeoutSecs: 25,
    callerId: "caller",
    voicemail: { enabled: true, greeting: null },
    missedCallText: { enabled: false, body: null },
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
  };

  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
  });

  afterEach(() => {
    setOutputFormat("human");
  });

  it("get reads the number's forwarding path and prints where calls go", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, FORWARDING));

    const run = await runCommand(VoiceNumbersForwardingGet, ["+15555550188"]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/voice/numbers/%2B15555550188/forwarding");
    expect(init.method).toBe("GET");
    expect(voiceNumberForwardingPath("a/b")).toBe("/api/v1/voice/numbers/a%2Fb/forwarding");
    expect(run.stdout).toContain("+15555550199");
    expect(run.stdout).toContain("25 seconds");
    expect(run.stdout).toMatch(/default greeting/);
  });

  it("set PUTs only --to when nothing else is passed, with no idempotency key", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, FORWARDING));

    const run = await runCommand(VoiceNumbersForwardingSet, ["+15555550188", "--to", "+15555550199"]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/voice/numbers/%2B15555550188/forwarding");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual({ forwardTo: "+15555550199" });
    expect(init.headers).not.toHaveProperty("Idempotency-Key");
    expect(run.stdout).toContain("Call forwarding saved");
  });

  it("set sends every setting it was given", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, FORWARDING));

    await runCommand(VoiceNumbersForwardingSet, [
      NUMBER_ID,
      "--to",
      " +15555550199 ",
      "--ring-timeout",
      "20",
      "--caller-id",
      "number",
      "--no-voicemail",
      "--missed-call-text",
      "--text",
      "Acme: sorry we missed you. Reply STOP to opt out.",
    ]);

    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({
      forwardTo: "+15555550199",
      ringTimeoutSecs: 20,
      callerId: "number",
      voicemail: { enabled: false },
      missedCallText: { enabled: true, body: "Acme: sorry we missed you. Reply STOP to opt out." },
    });
  });

  it("builds the body from exactly the flags passed, and an empty greeting or text means the default", () => {
    expect(buildForwardingBody({ to: "+15555550199" })).toEqual({ forwardTo: "+15555550199" });
    expect(buildForwardingBody({ to: "+15555550199", greeting: " ", text: "" })).toEqual({
      forwardTo: "+15555550199",
      voicemail: { greeting: null },
      missedCallText: { body: null },
    });
    expect(buildForwardingBody({ to: " " })).toMatch(/--to/);
    expect(buildForwardingBody({ to: "+15555550199", "ring-timeout": 9 })).toMatch(/10 to 60/);
    expect(buildForwardingBody({ to: "+15555550199", "ring-timeout": 61 })).toMatch(/10 to 60/);
    expect(buildForwardingBody({ to: "+15555550199", greeting: "x".repeat(501) })).toMatch(/500/);
    expect(buildForwardingBody({ to: "+15555550199", text: "x".repeat(320) })).toEqual({
      forwardTo: "+15555550199",
      missedCallText: { body: "x".repeat(320) },
    });
    expect(buildForwardingBody({ to: "+15555550199", text: "x".repeat(321) })).toMatch(/320/);
  });

  it("refuses a bad flag before calling the API", async () => {
    const run = await runCommand(VoiceNumbersForwardingSet, ["+15555550188", "--to", "+15555550199", "--ring-timeout", "90"]);

    expect(run.exitCode).toBe(1);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(run.stderr).toMatch(/10 to 60/);
  });

  it("set requires --to, offers caller or number for --caller-id and lets voicemail and the text be turned off", () => {
    const flags = VoiceNumbersForwardingSet.flags;
    expect(flags.to.required).toBe(true);
    expect(flags["caller-id"].options).toEqual([...FORWARDING_CALLER_IDS]);
    expect(FORWARDING_CALLER_IDS).toEqual(["caller", "number"]);
    expect(flags.voicemail.allowNo).toBe(true);
    expect(flags["missed-call-text"].allowNo).toBe(true);
    expect(VoiceNumbersForwardingRemove.flags.yes).toBeDefined();
  });

  it("remove sends DELETE and prints who answers now", async () => {
    mockFetch.mockResolvedValueOnce(
      respond(200, { ...NUMBER, voiceMode: "ring_dashboard", agentId: null }),
    );

    const run = await runCommand(VoiceNumbersForwardingRemove, ["+15555550188", "--yes"]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/voice/numbers/%2B15555550188/forwarding");
    expect(init.method).toBe("DELETE");
    expect(run.stdout).toContain("Call forwarding removed");
    expect(run.stdout).toContain("ringing in the dashboard");
  });

  it("prints the forwarding as JSON with --json", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(respond(200, FORWARDING));
    const run = await runCommand(VoiceNumbersForwardingSet, ["+15555550188", "--to", "+15555550199"]);
    expect(JSON.parse(run.stdout)).toEqual(FORWARDING);
  });

  it("explains forwarding that is off for the workspace, missing, or pointed at a bad phone", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(
      respond(404, { error: "forwarding_not_enabled", message: "Call forwarding isn't switched on for this workspace." }),
    );
    const off = await runCommand(VoiceNumbersForwardingGet, ["+15555550188"]);
    expect(off.exitCode).toBe(1);
    expect(JSON.parse(off.stderr).code).toBe("forwarding_not_enabled");
    expect(JSON.parse(off.stderr).hint).toContain("support@sendly.live");

    mockFetch.mockResolvedValueOnce(
      respond(404, { error: "forwarding_not_found", message: "This number has no call forwarding set up." }),
    );
    const missing = await runCommand(VoiceNumbersForwardingRemove, ["+15555550188", "--yes"]);
    expect(missing.exitCode).toBe(1);
    expect(JSON.parse(missing.stderr).hint).toContain("sendly voice numbers forwarding set +15555550188");

    mockFetch.mockResolvedValueOnce(
      respond(400, { error: "invalid_forward_to", message: "forwardTo can't be one of your Sendly numbers." }),
    );
    const bad = await runCommand(VoiceNumbersForwardingSet, ["+15555550188", "--to", "+15555550188"]);
    expect(bad.exitCode).toBe(1);
    expect(JSON.parse(bad.stderr).code).toBe("invalid_forward_to");
    expect(JSON.parse(bad.stderr).hint).toContain("US or Canadian");

    mockFetch.mockResolvedValueOnce(
      respond(403, { error: "forbidden", message: "Your role can't change this." }),
    );
    const forbidden = await runCommand(VoiceNumbersForwardingSet, ["+15555550188", "--to", "+15555550199"]);
    expect(forbidden.exitCode).toBe(1);
    expect(JSON.parse(forbidden.stderr).hint).toContain("call forwarding");
  });

  it("labels a forwarded number and lists the settings in plain words", () => {
    expect(formatVoiceMode("forward", true)).toContain("forwarded");
    expect(describeAnswering({ ...NUMBER, voiceMode: "forward" })).toContain("forwarded to another phone");
    const rows = Object.fromEntries(
      forwardingRows({ ...FORWARDING, callerId: "number", missedCallText: { enabled: true, body: "Hi" } }),
    );
    expect(rows["Caller ID"]).toBe("your Sendly number");
    expect(rows["Missed-call text"]).toContain("your text");
    expect(Object.fromEntries(forwardingRows({ ...FORWARDING, active: false })).Forwarding).toContain("not in use");
  });
});
