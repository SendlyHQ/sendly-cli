import { Args, Flags } from "@oclif/core";
import { AuthenticatedCommand } from "../../../../lib/base-command.js";
import { apiClient } from "../../../../lib/api-client.js";
import {
  success,
  error,
  spinner,
  json,
  isJsonMode,
} from "../../../../lib/output.js";
import {
  FORWARDING_CALLER_IDS,
  FORWARDING_ROLE_HINT,
  buildForwardingBody,
  forwardingRows,
  reportVoiceError,
  voiceNumberForwardingPath,
  type VoiceForwarding,
} from "../../../../lib/voice.js";

export default class VoiceNumbersForwardingSet extends AuthenticatedCommand {
  static description =
    "Forward a number's calls to another US or Canadian phone, with voicemail and a text back for callers nobody answers. Saving turns forwarding on straight away and replaces the settings as a whole: flags you leave out go back to their defaults. Needs a live API key with calls:write (owner or admin in a team workspace)";

  static examples = [
    "<%= config.bin %> voice numbers forwarding set +15555550188 --to +15555550199",
    "<%= config.bin %> voice numbers forwarding set +15555550188 --to +15555550199 --ring-timeout 20 --missed-call-text",
    '<%= config.bin %> voice numbers forwarding set +15555550188 --to +15555550199 --no-voicemail --missed-call-text --text "Acme Plumbing: sorry we missed you, we\'ll call back soon. Reply STOP to opt out."',
    "<%= config.bin %> voice numbers forwarding set +15555550188 --to +15555550199 --caller-id number --json",
  ];

  static args = {
    number: Args.string({
      description: "Number id, or the phone number in E.164 (+15555550188)",
      required: true,
    }),
  };

  static flags = {
    ...AuthenticatedCommand.baseFlags,
    to: Flags.string({
      description:
        "The US or Canadian phone to ring, in E.164 (+15555550199). Not this number and not another of your Sendly numbers",
      required: true,
    }),
    "ring-timeout": Flags.integer({
      description:
        "Seconds to ring before the call counts as missed, 10 to 60 (default 25). Keep it shorter than the time your phone takes to send calls to its own voicemail",
    }),
    "caller-id": Flags.string({
      description:
        "What the forwarded call shows: caller (default, the caller's number where the carrier network allows it) or number (your Sendly number)",
      options: [...FORWARDING_CALLER_IDS],
    }),
    voicemail: Flags.boolean({
      description:
        "Let a caller nobody answers leave a voicemail (on by default; --no-voicemail turns it off)",
      allowNo: true,
    }),
    greeting: Flags.string({
      description:
        "What the caller hears before leaving a voicemail, up to 500 characters (default: a greeting with your business name)",
    }),
    "missed-call-text": Flags.boolean({
      description:
        "Text a caller nobody answers from this number (off by default). It skips callers who opted out, needs the number to be able to send texts, and costs normal SMS credits",
      allowNo: true,
    }),
    text: Flags.string({
      description:
        "The missed-call text, up to 320 characters (default: \"Sorry we missed your call. We'll call you back shortly. Reply STOP to opt out.\"). Your business name is added in front unless the text has it",
    }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(VoiceNumbersForwardingSet);

    const ref = args.number.trim();
    if (!ref) {
      error("Pass a number id or an E.164 phone number, e.g. +15555550188");
      this.exit(1);
    }

    const body = buildForwardingBody(flags);
    if (typeof body === "string") {
      error(body);
      this.exit(1);
    }

    const saveSpinner = spinner("Saving call forwarding...");
    if (!isJsonMode()) {
      saveSpinner.start();
    }

    let fwd: VoiceForwarding;
    try {
      fwd = await apiClient.put<VoiceForwarding>(
        voiceNumberForwardingPath(ref),
        body as Record<string, unknown>,
      );
      saveSpinner.stop();
    } catch (err) {
      saveSpinner.stop();
      if (
        reportVoiceError(err, {
          number: ref,
          forbiddenHint: FORWARDING_ROLE_HINT,
        })
      ) {
        this.exit(1);
      }
      throw err;
    }

    if (isJsonMode()) {
      json(fwd);
      return;
    }

    success("Call forwarding saved", Object.fromEntries(forwardingRows(fwd)));
  }
}
