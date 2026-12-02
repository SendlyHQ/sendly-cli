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
  type HumanCall,
} from "../../lib/calls.js";

export default class CallsSchedule extends AuthenticatedCommand {
  static description =
    "Schedule a call that you take yourself: at --at, Sendly rings your phone (--ring) first and dials --to once you pick up. --at is 2 minutes to 30 days ahead, and both phones must be inside calling hours (8am to 9pm local) then. Nothing is dialled until that time; then every check runs again (calling hours, do-not-call, credits, lines, daily minutes and your standing), and a failing one ends the call failed or cancelled with a hangup class naming it, never retried. Once it rings it costs like click-to-call with --ring: twice the phone call rate from the moment the lead answers. US and Canadian numbers only; needs a live API key with calls:write and click-to-call switched on for the workspace";

  static examples = [
    "<%= config.bin %> calls schedule --to +15125550142 --ring +15125550199 --at 2026-12-03T15:30:00-05:00",
    '<%= config.bin %> calls schedule --to +15125550142 --ring +15125550199 --at 2026-12-03T20:30:00Z --remind --name "Dana" --from +15555550188',
    "<%= config.bin %> calls schedule --to +15125550142 --ring +15125550199 --at 2026-12-03T20:30:00Z --metadata leadId=lead_8812 --json",
  ];

  static flags = {
    ...AuthenticatedCommand.baseFlags,
    to: Flags.string({
      description: "Number to call, E.164 (US or Canada)",
      required: true,
    }),
    ring: Flags.string({
      description:
        "Your own phone, E.164 (US or Canada). Sendly rings it first at --at and dials --to once you pick up",
      required: true,
    }),
    at: Flags.string({
      description:
        "When to ring your phone: an ISO 8601 time with a time zone (2026-12-03T15:30:00-05:00), 2 minutes to 30 days ahead",
      required: true,
    }),
    remind: Flags.boolean({
      description:
        "If your phone doesn't pick up when the call rings, text it a reminder from the --from number (charged like any SMS)",
    }),
    name: Flags.string({
      description: "Name shown for you on the call, 1 to 100 characters",
    }),
    from: Flags.string({
      description:
        "Local voice-enabled number in your workspace to call from (required when you have more than one)",
    }),
    record: Flags.boolean({
      description:
        "Record the call (--no-record to not). Defaults to the workspace setting. Nothing announces the recording, so tell the other person",
      allowNo: true,
    }),
    "max-duration": Flags.integer({
      description: "Longest the call may run once answered, 60 to 3600 seconds",
      min: 60,
      max: 3600,
    }),
    metadata: Flags.string({
      description:
        "key=value attached to the call and echoed in every read and webhook (repeatable, up to 20)",
      multiple: true,
    }),
    "idempotency-key": Flags.string({
      description:
        "Idempotency key (1-255 printable ASCII characters). Re-running with the same key within 24 hours returns the original call instead of scheduling another.",
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(CallsSchedule);

    const to = flags.to.trim();
    if (!to) {
      error("--to cannot be empty", {
        hint: "Pass the number to call in E.164, e.g. --to +15125550142",
      });
      this.exit(1);
    }

    const ring = flags.ring.trim();
    if (!ring) {
      error("--ring cannot be empty", {
        hint: "Pass your own phone in E.164, e.g. --ring +15125550199",
      });
      this.exit(1);
    }

    const scheduledAt = flags.at.trim();
    if (!scheduledAt) {
      error("--at cannot be empty", {
        hint: "Pass an ISO 8601 time with a time zone, e.g. --at 2026-12-03T15:30:00-05:00",
      });
      this.exit(1);
    }

    const metadata = parseMetadataFlags(flags.metadata);
    if (typeof metadata === "string") {
      error(metadata);
      this.exit(1);
    }

    const connect: Record<string, string> = { type: "phone", number: ring };
    if (flags.name !== undefined) connect.name = flags.name;

    const body: Record<string, unknown> = { to, connect, scheduledAt };
    if (flags.remind) body.remindBySms = true;
    if (flags.from) body.from = flags.from.trim();
    if (flags.record !== undefined) body.record = flags.record;
    if (flags["max-duration"] !== undefined) body.maxDurationSecs = flags["max-duration"];
    if (Object.keys(metadata).length > 0) body.metadata = metadata;

    const scheduleSpinner = spinner("Scheduling call...");
    if (!isJsonMode()) {
      scheduleSpinner.start();
    }

    let call: HumanCall;
    try {
      call = await apiClient.post<HumanCall>(CALLS_PATH, body, true, {
        idempotencyKey: flags["idempotency-key"],
      });
      scheduleSpinner.stop();
    } catch (err) {
      scheduleSpinner.stop();
      if (reportCallsError(err)) this.exit(1);
      throw err;
    }

    if (isJsonMode()) {
      json(call);
      return;
    }

    success("Call scheduled", {
      id: colors.code(call.id),
      Status: formatCallStatus(call.status),
      "Rings your phone": call.scheduledAt
        ? new Date(call.scheduledAt).toLocaleString()
        : "-",
      "Your phone": call.connect?.number ?? "-",
      Calling: call.to ?? "-",
      From: call.from ?? "-",
      Reminder: flags.remind ? "by SMS if you don't pick up" : "none",
    });
    console.log();
    console.log(
      colors.dim(
        `Nothing is dialled until then. Follow it with ${colors.code(`sendly calls get ${call.id}`)}; cancel it with ${colors.code(`sendly calls cancel ${call.id}`)}.`,
      ),
    );
  }
}
