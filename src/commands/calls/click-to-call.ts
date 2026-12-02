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

export default class CallsClickToCall extends AuthenticatedCommand {
  static description =
    "Place a call that you take yourself instead of an AI agent. With --ring, Sendly rings your phone first and dials --to once you pick up. With --browser, you get a join token for the Sendly calling client in your own web app. Calling hours (8am to 9pm in the recipient's local time) and your do-not-call list apply, and the call is charged at the phone call rate; with --ring it uses two lines, so it costs twice the rate from the moment the lead answers and counts twice toward lines and daily minutes. US and Canadian numbers only; needs a live API key with calls:write and click-to-call switched on for the workspace";

  static examples = [
    "<%= config.bin %> calls click-to-call --to +15125550142 --ring +15125550199",
    '<%= config.bin %> calls click-to-call --to +15125550142 --ring +15125550199 --name "Dana" --from +15555550188 --record',
    "<%= config.bin %> calls click-to-call --to +15125550142 --browser --metadata leadId=lead_8812 --json",
  ];

  static flags = {
    ...AuthenticatedCommand.baseFlags,
    to: Flags.string({
      description: "Number to call, E.164 (US or Canada)",
      required: true,
    }),
    ring: Flags.string({
      description:
        "Your own phone, E.164 (US or Canada). Sendly rings it first and dials --to once you pick up",
      exclusive: ["browser"],
    }),
    browser: Flags.boolean({
      description:
        "Join from a browser instead: prints a join token and URL for the Sendly calling client, valid for ten minutes",
      exclusive: ["ring"],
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
        "Idempotency key (1-255 printable ASCII characters). Re-running with the same key within 24 hours returns the original call instead of placing another.",
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(CallsClickToCall);

    const to = flags.to.trim();
    if (!to) {
      error("--to cannot be empty", {
        hint: "Pass the number to call in E.164, e.g. --to +15125550142",
      });
      this.exit(1);
    }

    const ring = flags.ring?.trim();
    if (!flags.browser && !ring) {
      error("Choose how you join the call", {
        hint: "Pass --ring <your phone> to be rung first, or --browser for a join token",
      });
      this.exit(1);
    }

    const metadata = parseMetadataFlags(flags.metadata);
    if (typeof metadata === "string") {
      error(metadata);
      this.exit(1);
    }

    const connect: Record<string, string> = flags.browser
      ? { type: "browser" }
      : { type: "phone", number: ring as string };
    if (flags.name !== undefined) connect.name = flags.name;

    const body: Record<string, unknown> = { to, connect };
    if (flags.from) body.from = flags.from.trim();
    if (flags.record !== undefined) body.record = flags.record;
    if (flags["max-duration"] !== undefined) body.maxDurationSecs = flags["max-duration"];
    if (Object.keys(metadata).length > 0) body.metadata = metadata;

    const dialSpinner = spinner(flags.browser ? "Placing call..." : "Ringing your phone...");
    if (!isJsonMode()) {
      dialSpinner.start();
    }

    let call: HumanCall;
    try {
      call = await apiClient.post<HumanCall>(CALLS_PATH, body, true, {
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

    if (call.join) {
      success("Call placed", {
        id: colors.code(call.id),
        Status: formatCallStatus(call.status),
        From: call.from ?? "-",
        To: call.to ?? "-",
        "Join URL": call.join.url,
        "Join token": call.join.token,
        Expires: call.join.expiresAt,
      });
      console.log();
      console.log(
        colors.dim(
          `Hand the token and URL to your calling client. Get a new token with ${colors.code(`sendly calls join-token ${call.id}`)}.`,
        ),
      );
      return;
    }

    success("Ringing your phone", {
      id: colors.code(call.id),
      Status: formatCallStatus(call.status),
      "Your phone": call.connect?.number ?? "-",
      Calling: call.to ?? "-",
      From: call.from ?? "-",
    });
    console.log();
    console.log(
      colors.dim(
        `Pick up and Sendly dials the other person. Follow it with ${colors.code(`sendly calls get ${call.id}`)}; end it with ${colors.code(`sendly calls hangup ${call.id}`)}.`,
      ),
    );
  }
}
