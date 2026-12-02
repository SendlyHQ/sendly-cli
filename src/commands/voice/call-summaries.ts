import { Flags } from "@oclif/core";
import { AuthenticatedCommand } from "../../lib/base-command.js";
import { apiClient } from "../../lib/api-client.js";
import { success, info, spinner, colors, json, isJsonMode } from "../../lib/output.js";
import {
  VOICE_CALL_SUMMARIES_PATH,
  reportVoiceError,
  type VoiceCallSummarySettings,
} from "../../lib/voice.js";

const SETTINGS_ROLE_HINT =
  "Changing voice settings needs the owner or admin role in this workspace";

export default class VoiceCallSummaries extends AuthenticatedCommand {
  static description =
    "Preview: show or switch AI call notes. While on, Sendly writes notes after each answered agent call and sends the call.summarized webhook. Writing notes costs nothing. Switching needs a live API key with calls:write (owner or admin in a team workspace)";

  static examples = [
    "<%= config.bin %> voice call-summaries",
    "<%= config.bin %> voice call-summaries --on",
    "<%= config.bin %> voice call-summaries --off --json",
  ];

  static flags = {
    ...AuthenticatedCommand.baseFlags,
    on: Flags.boolean({
      description: "Switch call notes on",
      exclusive: ["off"],
    }),
    off: Flags.boolean({
      description: "Switch call notes off",
      exclusive: ["on"],
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(VoiceCallSummaries);
    const change = flags.on ? true : flags.off ? false : undefined;

    const loadSpinner = spinner(change === undefined ? "Fetching setting..." : "Saving setting...");
    if (!isJsonMode()) {
      loadSpinner.start();
    }

    let settings: VoiceCallSummarySettings;
    try {
      settings =
        change === undefined
          ? await apiClient.get<VoiceCallSummarySettings>(VOICE_CALL_SUMMARIES_PATH)
          : await apiClient.patch<VoiceCallSummarySettings>(VOICE_CALL_SUMMARIES_PATH, {
              enabled: change,
            });
      loadSpinner.stop();
    } catch (err) {
      loadSpinner.stop();
      if (reportVoiceError(err, { forbiddenHint: SETTINGS_ROLE_HINT })) this.exit(1);
      throw err;
    }

    if (isJsonMode()) {
      json(settings);
      return;
    }

    const state = settings.enabled ? colors.success("on") : colors.dim("off");
    if (change === undefined) {
      info(`Call notes are ${state}`);
      return;
    }
    success(`Call notes are ${state}`);
    if (settings.enabled) {
      console.log(
        colors.dim(`Read a call's notes with ${colors.code("sendly calls summary <callId>")}.`),
      );
    }
  }
}
