import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("../../src/lib/config.js", () => ({
  isAuthenticated: vi.fn(() => true),
  getAuthToken: vi.fn(() => "sk_test_v1_mock"),
  getStoredAccessToken: vi.fn(() => undefined),
  setAuthTokens: vi.fn(),
  resolveBaseUrl: vi.fn(() => "https://sendly.live"),
  getConfigValue: vi.fn(() => undefined),
  getCurrentOrg: vi.fn(() => null),
  getEffectiveValue: vi.fn((key: string) => {
    if (key === "maxRetries") return 0;
    if (key === "timeout") return 30000;
    return undefined;
  }),
}));

const mockFetch = vi.fn();
global.fetch = mockFetch;

import TemplatesUpdate from "../../src/commands/templates/update.js";
import ConversationsUpdate from "../../src/commands/conversations/update.js";
import LabelsAdd from "../../src/commands/labels/add.js";
import { setOutputFormat } from "../../src/lib/output.js";
import { respond, runCommand } from "../helpers/run-command.js";

describe("update commands use the verb and body the API serves", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("json");
  });

  afterEach(() => {
    setOutputFormat("human");
  });

  it("templates update PATCHes the template", async () => {
    mockFetch.mockResolvedValueOnce(
      respond(200, { id: "tpl_1", name: "Login V2", text: "{{code}}", variables: [], status: "draft", version: 2 }),
    );

    const run = await runCommand(TemplatesUpdate, ["tpl_1", "--name", "Login V2"]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/templates/tpl_1");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ name: "Login V2" });
  });

  it("conversations update PATCHes the conversation", async () => {
    mockFetch.mockResolvedValueOnce(
      respond(200, { id: "conv_1", phoneNumber: "+15555550100", status: "open", tags: ["vip"] }),
    );

    const run = await runCommand(ConversationsUpdate, ["conv_1", "--tags", "vip"]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/conversations/conv_1");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ tags: ["vip"] });
  });

  it("labels add POSTs labelIds as an array", async () => {
    mockFetch.mockResolvedValueOnce(respond(200, { conversationId: "conv_1", labelId: "lbl_1" }));

    const run = await runCommand(LabelsAdd, ["conv_1", "lbl_1"]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://sendly.live/api/v1/conversations/conv_1/labels");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ labelIds: ["lbl_1"] });
  });
});
