import { Args } from "@oclif/core";
import { AuthenticatedCommand } from "../../../lib/base-command.js";
import { apiClient } from "../../../lib/api-client.js";
import { isJsonMode, json } from "../../../lib/output.js";
import { printOnboarding, type AgentOnboarding } from "../../../lib/agent-onboarding.js";

export default class EnterpriseAgentsGet extends AuthenticatedCommand {
  static description =
    "Show an agent onboarding (preview): each step's status and, for a failed step, the exact error. The first read after the API key step shows the key's secret, once.";

  static examples = [
    "<%= config.bin %> enterprise agents get onb_0123456789abcdef0123456789abcdef",
    "<%= config.bin %> enterprise agents get onb_0123456789abcdef0123456789abcdef --json",
  ];

  static args = {
    onboardingId: Args.string({
      description: "Onboarding ID",
      required: true,
    }),
  };

  static flags = {
    ...AuthenticatedCommand.baseFlags,
  };

  async run(): Promise<void> {
    const { args } = await this.parse(EnterpriseAgentsGet);

    const onboarding = await apiClient.get<AgentOnboarding>(
      `/api/v1/enterprise/agents/${encodeURIComponent(args.onboardingId)}`,
    );

    if (isJsonMode()) {
      json(onboarding);
      return;
    }

    printOnboarding(onboarding);
  }
}
