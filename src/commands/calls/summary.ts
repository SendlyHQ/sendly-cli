import { Args } from "@oclif/core";
import { AuthenticatedCommand } from "../../lib/base-command.js";
import { apiClient } from "../../lib/api-client.js";
import { info, spinner, colors, json, isJsonMode } from "../../lib/output.js";
import {
  callSummaryPath,
  reportCallsError,
  summaryLines,
  type CallSummary,
} from "../../lib/calls.js";

export default class CallsSummary extends AuthenticatedCommand {
  static description =
    "Preview: show the AI notes for a call: a summary, what the caller wanted, the outcome, next steps, sentiment and any follow-up time. Notes are written after each answered agent call while call notes are on (`sendly voice call-summaries --on`)";

  static examples = [
    "<%= config.bin %> calls summary 6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
    "<%= config.bin %> calls summary 6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f --json",
  ];

  static args = {
    id: Args.string({
      description: "Call ID",
      required: true,
    }),
  };

  static flags = {
    ...AuthenticatedCommand.baseFlags,
  };

  async run(): Promise<void> {
    const { args } = await this.parse(CallsSummary);

    const loadSpinner = spinner("Fetching call notes...");
    if (!isJsonMode()) {
      loadSpinner.start();
    }

    let notes: CallSummary;
    try {
      notes = await apiClient.get<CallSummary>(callSummaryPath(args.id));
      loadSpinner.stop();
    } catch (err) {
      loadSpinner.stop();
      if (reportCallsError(err, { callId: args.id })) this.exit(1);
      throw err;
    }

    if (isJsonMode()) {
      json(notes);
      return;
    }

    switch (notes.status) {
      case "none":
        info("This call has no notes. Call notes were off, or nobody answered the call.");
        return;
      case "pending":
        info("The notes are being written. Run this again in a minute.");
        return;
      case "skipped":
        info("This call has no notes: it was too short, or a person answered it, so there is no transcript.");
        return;
      case "failed":
        info("The notes for this call couldn't be written.");
        return;
      default:
        break;
    }

    console.log();
    for (const line of summaryLines(notes)) console.log(line);
    console.log();
    console.log(colors.dim(`Call ${notes.callId}`));
  }
}
