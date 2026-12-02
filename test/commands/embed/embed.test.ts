import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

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

import { setOutputFormat } from "../../../src/lib/output.js";
import { respond, runCommand } from "../../helpers/run-command.js";
import {
  EMBED_SESSIONS_PATH,
  buildEmbedSessionBody,
  embedSessionRows,
  splitList,
  type EmbedSession,
} from "../../../src/lib/embed.js";
import EmbedSessionsCreate from "../../../src/commands/embed/sessions/create.js";

const SESSION: EmbedSession = {
  object: "embed_session",
  id: "embs_0123456789abcdef0123456789abcdef",
  token: "emb_payload.signature",
  workspaceId: "ws_1",
  components: ["conversation"],
  allowedOrigins: ["https://crm.example.com"],
  contactPhone: "+15555550123",
  readOnly: false,
  theme: { accentColor: null, appearance: "system", radius: "md" },
  urls: {
    conversation:
      "https://sendly.live/embed/conversation?token=emb_payload.signature",
  },
  testMode: false,
  expiresAt: "2026-12-01T18:15:00.000Z",
  createdAt: "2026-12-01T18:00:00.000Z",
};

describe("embed session helpers", () => {
  it("splits repeated and comma separated values without repeats", () => {
    expect(splitList(["inbox, conversation", "inbox"])).toEqual([
      "inbox",
      "conversation",
    ]);
  });

  it("builds the body with the theme folded into one object", () => {
    expect(
      buildEmbedSessionBody({
        component: ["conversation"],
        origin: ["https://crm.example.com"],
        contact: "+15555550123",
        expiresIn: 30,
        readOnly: true,
        accent: "#2563eb",
        appearance: "dark",
      }),
    ).toEqual({
      components: ["conversation"],
      allowedOrigins: ["https://crm.example.com"],
      contactPhone: "+15555550123",
      expiresInMinutes: 30,
      readOnly: true,
      theme: { accentColor: "#2563eb", appearance: "dark" },
    });
  });

  it("refuses what the API would refuse", () => {
    const base = { component: ["inbox"], origin: ["https://crm.example.com"] };
    expect(buildEmbedSessionBody({ ...base, component: ["dialer"] })).toMatch(
      /Unknown component/,
    );
    expect(
      buildEmbedSessionBody({ ...base, origin: ["http://crm.example.com"] }),
    ).toMatch(/not an https origin/);
    expect(
      buildEmbedSessionBody({
        ...base,
        origin: ["https://crm.example.com/path"],
      }),
    ).toMatch(/not an https origin/);
    expect(
      buildEmbedSessionBody({ ...base, component: ["conversation"] }),
    ).toMatch(/--contact is required/);
    expect(buildEmbedSessionBody({ ...base, accent: "blue" })).toMatch(
      /hex color/,
    );
    expect(
      buildEmbedSessionBody({
        ...base,
        origin: Array.from({ length: 6 }, (_, i) => `https://a${i}.example.com`),
      }),
    ).toMatch(/at most 5/);
  });

  it("lists a URL per component", () => {
    const rows = embedSessionRows(SESSION);
    expect(rows["URL (conversation)"]).toBe(SESSION.urls.conversation);
    expect(rows.Contact).toBe("+15555550123");
  });
});

describe("sendly embed sessions create", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
  });

  afterEach(() => {
    setOutputFormat("human");
  });

  it("posts the session and prints the component URL", async () => {
    mockFetch.mockResolvedValueOnce(respond(201, SESSION));

    const run = await runCommand(EmbedSessionsCreate, [
      "--component",
      "conversation",
      "--contact",
      "+15555550123",
      "--origin",
      "https://crm.example.com",
    ]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`https://sendly.live${EMBED_SESSIONS_PATH}`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      components: ["conversation"],
      allowedOrigins: ["https://crm.example.com"],
      contactPhone: "+15555550123",
    });
    expect(run.stdout).toContain(SESSION.urls.conversation);
  });

  it("--json prints the session", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(respond(201, SESSION));

    const run = await runCommand(EmbedSessionsCreate, [
      "--component",
      "conversation",
      "--contact",
      "+15555550123",
      "--origin",
      "https://crm.example.com",
    ]);

    expect(JSON.parse(run.stdout).token).toBe(SESSION.token);
  });

  it("refuses a conversation without --contact before calling the API", async () => {
    const run = await runCommand(EmbedSessionsCreate, [
      "--component",
      "conversation",
      "--origin",
      "https://crm.example.com",
    ]);

    expect(run.exitCode).toBe(1);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(run.stderr).toContain("--contact is required");
  });

  it("explains embed_not_enabled", async () => {
    mockFetch.mockResolvedValueOnce(
      respond(404, {
        error: "embed_not_enabled",
        message: "Embedded components are not enabled for your account.",
      }),
    );

    const run = await runCommand(EmbedSessionsCreate, [
      "--component",
      "inbox",
      "--origin",
      "https://crm.example.com",
    ]);

    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("embed_not_enabled");
    expect(run.stderr).toContain("support@sendly.live");
  });
});
