import { Args } from "@oclif/core";
import { AuthenticatedCommand } from "../../../../lib/base-command.js";
import { apiClient } from "../../../../lib/api-client.js";
import {
  json,
  error,
  colors,
  spinner,
  keyValue,
  isJsonMode,
} from "../../../../lib/output.js";
import {
  forwardingRows,
  reportVoiceError,
  voiceNumberForwardingPath,
  type VoiceForwarding,
} from "../../../../lib/voice.js";

export default class VoiceNumbersForwardingGet extends AuthenticatedCommand {
  static description =
    "Show where a number forwards its calls, how long it rings, and what a caller nobody answers gets: a voicemail, a text, or both";

  static examples = [
    "<%= config.bin %> voice numbers forwarding get +15555550188",
    "<%= config.bin %> voice numbers forwarding get 5f0c1c2e-2a44-4d4b-9d51-0a9b0f6f4a11 --json",
  ];

  static args = {
    number: Args.string({
      description: "Number id, or the phone number in E.164 (+15555550188)",
      required: true,
    }),
  };

  static flags = {
    ...AuthenticatedCommand.baseFlags,
  };

  async run(): Promise<void> {
    const { args } = await this.parse(VoiceNumbersForwardingGet);

    const ref = args.number.trim();
    if (!ref) {
      error("Pass a number id or an E.164 phone number, e.g. +15555550188");
      this.exit(1);
    }

    const loadSpinner = spinner("Fetching call forwarding...");
    if (!isJsonMode()) {
      loadSpinner.start();
    }

    let fwd: VoiceForwarding;
    try {
      fwd = await apiClient.get<VoiceForwarding>(voiceNumberForwardingPath(ref));
      loadSpinner.stop();
    } catch (err) {
      loadSpinner.stop();
      if (reportVoiceError(err, { number: ref })) this.exit(1);
      throw err;
    }

    if (isJsonMode()) {
      json(fwd);
      return;
    }

    console.log();
    console.log(colors.bold(`Call forwarding for ${fwd.phoneNumber}`));
    console.log();
    keyValue(forwardingRows(fwd));

    if (!fwd.active) {
      console.log();
      console.log(
        colors.dim(
          `These settings are saved but the number isn't forwarding. Save them again to turn forwarding on: ${colors.code(`sendly voice numbers forwarding set ${fwd.phoneNumber} --to ${fwd.forwardTo}`)}`,
        ),
      );
    }
  }
}
