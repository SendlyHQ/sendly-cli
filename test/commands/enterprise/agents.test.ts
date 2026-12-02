import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

vi.mock("../../../src/lib/config.js", () => ({
  isAuthenticated: vi.fn(() => true),
  getAuthToken: vi.fn(() => "sk_live_v1_enterprise"),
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

import EnterpriseAgentsOnboard from "../../../src/commands/enterprise/agents/onboard.js";
import EnterpriseAgentsGet from "../../../src/commands/enterprise/agents/get.js";
import { setOutputFormat } from "../../../src/lib/output.js";
import { respond, runCommand } from "../../helpers/run-command.js";

const ID = "onb_0123456789abcdef0123456789abcdef";

const BUSINESS = {
  businessName: "Ada Lovelace Insurance LLC",
  website: "https://adainsurance.example",
  address: { street: "1 Main St", city: "Austin", state: "TX", zip: "78701" },
  contact: { firstName: "Ada", lastName: "Lovelace", email: "ada@adainsurance.example", phone: "+15125550100" },
  brn: "12-3456789",
  useCase: "Insurance Services",
  useCaseSummary: "Policy reminders for customers who opted in.",
  sampleMessages: "Your policy renews on 1 Jan. Reply STOP to opt out.",
};

function onboarding(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    externalId: "crm-42",
    status: "queued",
    workspaceId: null,
    optInPageUrl: null,
    tollFreeNumber: null,
    verificationId: null,
    verificationStatus: null,
    invitationId: null,
    inviteAcceptUrl: null,
    apiKey: null,
    steps: [
      { name: "workspace", status: "pending", startedAt: null, completedAt: null, error: null },
      { name: "invitation", status: "skipped", startedAt: null, completedAt: null, error: null },
    ],
    error: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

let dir: string;
let businessFile: string;

describe("sendly enterprise agents", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    setOutputFormat("human");
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "sendly-agents-"));
    businessFile = path.join(dir, "business.json");
    fs.writeFileSync(businessFile, JSON.stringify(BUSINESS));
  });

  afterEach(() => {
    setOutputFormat("human");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("onboard posts the business file with the invite, key and idempotency key", async () => {
    mockFetch.mockResolvedValueOnce(respond(202, onboarding()));

    const run = await runCommand(EnterpriseAgentsOnboard, [
      "--external-id", "crm-42",
      "--name", "Ada",
      "--business", businessFile,
      "--invite-email", "ada@adainsurance.example",
      "--invite-role", "admin",
      "--create-key",
      "--key-type", "test",
      "--idempotency-key", "onboard-42",
    ]);

    expect(run.exitCode).toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toBe("https://sendly.live/api/v1/enterprise/agents");
    expect(init.method).toBe("POST");
    expect(init.headers["Idempotency-Key"]).toBe("onboard-42");
    expect(JSON.parse(init.body)).toEqual({
      externalId: "crm-42",
      name: "Ada",
      business: BUSINESS,
      invite: { email: "ada@adainsurance.example", role: "admin" },
      apiKey: { type: "test" },
    });
    expect(run.stdout).toContain(ID);
    expect(run.stdout).toContain(`sendly enterprise agents get ${ID}`);
  });

  it("onboard leaves out the number, invite and key when not asked for", async () => {
    mockFetch.mockResolvedValueOnce(respond(202, onboarding()));

    await runCommand(EnterpriseAgentsOnboard, ["--external-id", "crm-42", "--name", "Ada", "--business", businessFile]);

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body).toEqual({ externalId: "crm-42", name: "Ada", business: BUSINESS });
  });

  it("onboard refuses a business file that is not JSON without calling the API", async () => {
    fs.writeFileSync(businessFile, "not json");

    const run = await runCommand(EnterpriseAgentsOnboard, ["--external-id", "crm-42", "--name", "Ada", "--business", businessFile]);

    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("Could not read business details");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("get shows each step, the failed step's error and the key once", async () => {
    mockFetch.mockResolvedValueOnce(
      respond(
        200,
        onboarding({
          status: "failed",
          workspaceId: "org_9",
          apiKey: { keyId: "key_9", name: "CRM", keyPrefix: "sk_test_v1_a", type: "test", key: "sk_test_v1_secret" },
          steps: [
            { name: "workspace", status: "completed", startedAt: null, completedAt: null, error: null },
            {
              name: "verification",
              status: "failed",
              startedAt: null,
              completedAt: null,
              error: { code: "resubmit_required", message: "Fix the business details" },
            },
          ],
          error: { step: "verification", code: "resubmit_required", message: "Fix the business details" },
        }),
      ),
    );

    const run = await runCommand(EnterpriseAgentsGet, [ID]);

    expect(String(mockFetch.mock.calls[0][0])).toBe(`https://sendly.live/api/v1/enterprise/agents/${ID}`);
    expect(run.stdout).toContain("org_9");
    expect(run.stdout).toContain("resubmit_required");
    expect(run.stdout).toContain("sk_test_v1_secret");
    expect(run.stdout).toContain("only time");
  });

  it("get --json prints the body unchanged", async () => {
    setOutputFormat("json");
    mockFetch.mockResolvedValueOnce(respond(200, onboarding()));

    const run = await runCommand(EnterpriseAgentsGet, [ID]);

    expect(JSON.parse(run.stdout)).toEqual(onboarding());
  });
});
