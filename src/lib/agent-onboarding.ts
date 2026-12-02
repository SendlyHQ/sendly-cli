import { colors, formatStatus, header, keyValue, table, warn } from "./output.js";

export interface AgentOnboardingStep {
  name: string;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  error: { code: string; message: string } | null;
}

export interface AgentOnboarding {
  id: string;
  externalId: string;
  status: string;
  workspaceId: string | null;
  optInPageUrl: string | null;
  tollFreeNumber: string | null;
  verificationId: string | null;
  verificationStatus: string | null;
  invitationId: string | null;
  inviteAcceptUrl: string | null;
  apiKey: {
    keyId: string;
    name: string | null;
    keyPrefix: string | null;
    type: string | null;
    key?: string;
  } | null;
  steps: AgentOnboardingStep[];
  error: { step: string; code: string; message: string } | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export function printOnboarding(onboarding: AgentOnboarding): void {
  header("Agent onboarding");
  const summary: Record<string, unknown> = {
    ID: onboarding.id,
    "External ID": onboarding.externalId,
    Status: formatStatus(onboarding.status),
  };
  if (onboarding.workspaceId) summary["Workspace"] = onboarding.workspaceId;
  if (onboarding.tollFreeNumber) summary["Toll-free number"] = onboarding.tollFreeNumber;
  if (onboarding.verificationStatus) summary["Verification"] = formatStatus(onboarding.verificationStatus);
  if (onboarding.optInPageUrl) summary["Opt-in page"] = onboarding.optInPageUrl;
  if (onboarding.inviteAcceptUrl) summary["Invite link"] = onboarding.inviteAcceptUrl;
  if (onboarding.apiKey) summary["API key"] = onboarding.apiKey.keyPrefix ?? onboarding.apiKey.keyId;
  keyValue(summary);

  if (onboarding.steps.length > 0) {
    console.log();
    table(
      onboarding.steps.map((step) => ({
        step: step.name,
        status: step.status,
        error: step.error ? `${step.error.code}: ${step.error.message}` : "",
      })),
      [
        { header: "Step", key: "step" },
        { header: "Status", key: "status", formatter: (v) => formatStatus(String(v)) },
        { header: "Error", key: "error" },
      ],
    );
  }

  if (onboarding.apiKey?.key) {
    console.log();
    warn("This is the only time the API key is shown. Store it now.");
    console.log(`  ${colors.code(onboarding.apiKey.key)}`);
  }
}
