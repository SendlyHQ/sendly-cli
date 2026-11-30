import { Flags } from "@oclif/core";
import { AuthenticatedCommand } from "../../lib/base-command.js";
import { apiClient } from "../../lib/api-client.js";
import {
  success,
  error,
  spinner,
  colors,
  json,
  isJsonMode,
} from "../../lib/output.js";
import {
  CALLS_PATH,
  formatCallStatus,
  parseMetadataFlags,
  reportCallsError,
  type Call,
} from "../../lib/calls.js";

export default class CallsCreate extends AuthenticatedCommand {
  static description =
    "Place a phone call that one of your AI agents handles (a sendly or custom_llm agent; sip and websocket agents answer incoming calls only). US and Canadian numbers only; needs a live API key with calls:write, a voice-enabled number, and your attestation that the person agreed to be called (--consent-type and --consent-captured-at)";

  static examples = [
    "<%= config.bin %> calls create --to +15125550123 --agent 3c4d5e6f-7081-4293-a4b5-c6d7e8f90a1b --consent-type prior_express --consent-captured-at 2026-11-02T15:04:05Z",
    '<%= config.bin %> calls create --to +15125550123 --agent 3c4d5e6f-7081-4293-a4b5-c6d7e8f90a1b --consent-type prior_express_written --consent-captured-at 2026-11-02T15:04:05Z --consent-source "Booking form" --from +15555550188 --context "Confirm the 3pm appointment on Tuesday"',
    "<%= config.bin %> calls create --to +15125550123 --agent 3c4d5e6f-7081-4293-a4b5-c6d7e8f90a1b --consent-type prior_express --consent-captured-at 2026-11-02T15:04:05Z --metadata crmId=lead_8812 --metadata source=cli",
  ];

  static flags = {
    ...AuthenticatedCommand.baseFlags,
    to: Flags.string({
      description: "Number to call, E.164 (US or Canada)",
      required: true,
    }),
    agent: Flags.string({
      description: "Id of the AI agent that talks on the call",
      required: true,
    }),
    "consent-type": Flags.string({
      description:
        "Consent the person gave to be called by an AI agent: prior_express_written (written, which telemarketing calls need) or prior_express",
      options: ["prior_express_written", "prior_express"],
      required: true,
    }),
    "consent-captured-at": Flags.string({
      description:
        "When the person gave consent, as an ISO 8601 timestamp (e.g. 2026-11-02T15:04:05Z). Not in the future",
      required: true,
    }),
    "consent-source": Flags.string({
      description:
        "Where or how consent was captured, such as a form URL or a CRM record id (up to 500 characters)",
    }),
    from: Flags.string({
      description:
        "Voice-enabled number in your workspace to call from (required when you have more than one)",
    }),
    context: Flags.string({
      description:
        "Extra instructions for the agent on this call only, up to 2000 characters",
    }),
    metadata: Flags.string({
      description:
        "key=value attached to the call and echoed in every read and webhook (repeatable, up to 20)",
      multiple: true,
    }),
    "idempotency-key": Flags.string({
      description:
        "Idempotency key (1-255 printable ASCII characters). Re-running with the same key within 24 hours returns the original result instead of placing another call.",
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(CallsCreate);

    const to = flags.to.trim();
    const agentId = flags.agent.trim();
    if (!to) {
      error("--to cannot be empty", {
        hint: "Pass the number to call in E.164, e.g. --to +15125550123",
      });
      this.exit(1);
    }
    if (!agentId) {
      error("--agent cannot be empty", {
        hint: "List your agents with `sendly voice agents list`",
      });
      this.exit(1);
    }

    const capturedAt = flags["consent-captured-at"].trim();
    if (!capturedAt) {
      error("--consent-captured-at cannot be empty", {
        hint: "Pass when the person agreed to be called, e.g. --consent-captured-at 2026-11-02T15:04:05Z",
      });
      this.exit(1);
    }
    const consent: Record<string, string> = {
      type: flags["consent-type"],
      capturedAt,
    };
    if (flags["consent-source"] !== undefined) consent.source = flags["consent-source"];

    const metadata = parseMetadataFlags(flags.metadata);
    if (typeof metadata === "string") {
      error(metadata);
      this.exit(1);
    }

    const body: Record<string, unknown> = { to, agentId, consent };
    if (flags.from) body.from = flags.from.trim();
    if (flags.context !== undefined) body.context = flags.context;
    if (Object.keys(metadata).length > 0) body.metadata = metadata;

    const dialSpinner = spinner("Placing call...");
    if (!isJsonMode()) {
      dialSpinner.start();
    }

    let call: Call;
    try {
      call = await apiClient.post<Call>(CALLS_PATH, body, true, {
        idempotencyKey: flags["idempotency-key"],
      });
      dialSpinner.stop();
    } catch (err) {
      dialSpinner.stop();
      if (reportCallsError(err)) this.exit(1);
      throw err;
    }

    if (isJsonMode()) {
      json(call);
      return;
    }

    success("Call placed", {
      id: colors.code(call.id),
      Status: formatCallStatus(call.status),
      From: call.from ?? "-",
      To: call.to ?? "-",
      Agent: call.agentId ?? "-",
    });
    console.log();
    console.log(
      colors.dim(
        `Follow it with ${colors.code(`sendly calls get ${call.id}`)}; end it early with ${colors.code(`sendly calls hangup ${call.id}`)}.`,
      ),
    );
  }
}
