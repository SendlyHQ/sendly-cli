import { Flags } from "@oclif/core";
import * as fs from "node:fs";
import { AuthenticatedCommand } from "../../../lib/base-command.js";
import { apiClient } from "../../../lib/api-client.js";
import { error, info, isJsonMode, json, spinner } from "../../../lib/output.js";
import { printOnboarding, type AgentOnboarding } from "../../../lib/agent-onboarding.js";

export default class EnterpriseAgentsOnboard extends AuthenticatedCommand {
  static description =
    "Add an agent in one request (preview): their workspace, a hosted opt-in page, a toll-free number, the toll-free verification, and optionally an invitation and an API key. Leaving out --toll-free-number buys a toll-free number, which costs money.";

  static examples = [
    "<%= config.bin %> enterprise agents onboard --external-id crm-agent-42 --name \"Ada Lovelace Insurance\" --business business.json",
    "<%= config.bin %> enterprise agents onboard --external-id crm-agent-42 --name \"Ada Lovelace Insurance\" --business business.json --invite-email ada@example.com --create-key",
  ];

  static flags = {
    ...AuthenticatedCommand.baseFlags,
    "external-id": Flags.string({
      description: "Your id for the agent. The same id always returns the same onboarding",
      required: true,
    }),
    name: Flags.string({
      char: "n",
      description: "The new workspace's name, such as the agent's name",
      required: true,
    }),
    business: Flags.string({
      description:
        "Path to a JSON file with the business details: businessName, website, address, contact, brn, useCase, useCaseSummary, sampleMessages",
      required: true,
    }),
    "toll-free-number": Flags.string({
      description: "A toll-free number already on the workspace's verification, to reuse instead of buying one",
    }),
    "invite-email": Flags.string({
      description: "Invite the agent to their workspace at this email",
    }),
    "invite-role": Flags.string({
      description: "The invited agent's role",
      options: ["admin", "member", "viewer"],
      dependsOn: ["invite-email"],
    }),
    "create-key": Flags.boolean({
      description: "Create an API key for the workspace. Its secret is shown once, by `enterprise agents get`",
      default: false,
    }),
    "key-name": Flags.string({
      description: "The API key's name",
      dependsOn: ["create-key"],
    }),
    "key-type": Flags.string({
      description: "The API key's type",
      options: ["test", "live"],
      dependsOn: ["create-key"],
    }),
    "idempotency-key": Flags.string({
      description:
        "Idempotency key (1-255 printable ASCII characters). Re-running with the same key within 24 hours returns the original result.",
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(EnterpriseAgentsOnboard);

    const externalId = flags["external-id"].trim();
    const name = flags.name.trim();
    if (!externalId || !name) {
      error("--external-id and --name cannot be empty");
      this.exit(1);
    }

    let business: unknown;
    try {
      business = JSON.parse(fs.readFileSync(flags.business, "utf-8"));
    } catch {
      error(`Could not read business details from ${flags.business}`, {
        hint: "Pass a JSON file with businessName, website, address, contact, brn, useCase, useCaseSummary and sampleMessages",
      });
      this.exit(1);
    }
    if (!business || typeof business !== "object" || Array.isArray(business)) {
      error(`${flags.business} must hold a JSON object`);
      this.exit(1);
    }

    const body: Record<string, unknown> = { externalId, name, business };
    if (flags["toll-free-number"]) body.tollFreeNumber = flags["toll-free-number"].trim();
    if (flags["invite-email"]) {
      const invite: Record<string, unknown> = { email: flags["invite-email"].trim() };
      if (flags["invite-role"]) invite.role = flags["invite-role"];
      body.invite = invite;
    }
    if (flags["create-key"]) {
      const apiKey: Record<string, unknown> = {};
      if (flags["key-name"]) apiKey.name = flags["key-name"];
      if (flags["key-type"]) apiKey.type = flags["key-type"];
      body.apiKey = apiKey;
    }

    const startSpinner = spinner("Starting onboarding...");
    if (!isJsonMode()) startSpinner.start();
    let onboarding: AgentOnboarding;
    try {
      onboarding = await apiClient.post<AgentOnboarding>("/api/v1/enterprise/agents", body, true, {
        idempotencyKey: flags["idempotency-key"],
      });
    } finally {
      startSpinner.stop();
    }

    if (isJsonMode()) {
      json(onboarding);
      return;
    }

    printOnboarding(onboarding);
    console.log();
    info(`Follow it with: sendly enterprise agents get ${onboarding.id}`);
  }
}
