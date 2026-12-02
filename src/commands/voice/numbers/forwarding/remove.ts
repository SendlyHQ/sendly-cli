import { Args, Flags } from "@oclif/core";
import inquirer from "inquirer";
import { AuthenticatedCommand } from "../../../../lib/base-command.js";
import { apiClient } from "../../../../lib/api-client.js";
import {
  success,
  error,
  info,
  spinner,
  colors,
  json,
  isJsonMode,
} from "../../../../lib/output.js";
import {
  FORWARDING_ROLE_HINT,
  describeAnswering,
  reportVoiceError,
  voiceNumberForwardingPath,
  type VoiceNumber,
} from "../../../../lib/voice.js";

export default class VoiceNumbersForwardingRemove extends AuthenticatedCommand {
  static description =
    "Stop forwarding a number's calls and delete its forwarding settings. The number goes back to ringing your team in the dashboard. Needs a live API key with calls:write (owner or admin in a team workspace)";

  static examples = [
    "<%= config.bin %> voice numbers forwarding remove +15555550188",
    "<%= config.bin %> voice numbers forwarding remove +15555550188 --yes",
    "<%= config.bin %> voice numbers forwarding remove 5f0c1c2e-2a44-4d4b-9d51-0a9b0f6f4a11 --json",
  ];

  static args = {
    number: Args.string({
      description: "Number id, or the phone number in E.164 (+15555550188)",
      required: true,
    }),
  };

  static flags = {
    ...AuthenticatedCommand.baseFlags,
    yes: Flags.boolean({
      char: "y",
      description: "Skip confirmation prompt",
      default: false,
    }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(VoiceNumbersForwardingRemove);

    const ref = args.number.trim();
    if (!ref) {
      error("Pass a number id or an E.164 phone number, e.g. +15555550188");
      this.exit(1);
    }

    if (!flags.yes && !isJsonMode() && process.stdin.isTTY) {
      const { confirm } = await inquirer.prompt([
        {
          type: "confirm",
          name: "confirm",
          message: `Stop forwarding calls to ${colors.code(ref)}? Calls will ring your team in the dashboard instead.`,
          default: false,
        },
      ]);
      if (!confirm) {
        info("Nothing changed");
        return;
      }
    }

    const removeSpinner = spinner("Removing call forwarding...");
    if (!isJsonMode()) {
      removeSpinner.start();
    }

    let number: VoiceNumber;
    try {
      number = await apiClient.delete<VoiceNumber>(voiceNumberForwardingPath(ref));
      removeSpinner.stop();
    } catch (err) {
      removeSpinner.stop();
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
      json(number);
      return;
    }

    success("Call forwarding removed", {
      Number: colors.code(number.phoneNumber),
      "Answered by": describeAnswering(number),
    });
  }
}
