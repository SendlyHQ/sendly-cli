import { Args } from "@oclif/core";
import { AuthenticatedCommand } from "../../lib/base-command.js";
import { apiClient } from "../../lib/api-client.js";
import {
  success,
  spinner,
  colors,
  json,
  isJsonMode,
} from "../../lib/output.js";
import {
  callCancelPath,
  formatCallStatus,
  formatHangupClass,
  reportCallsError,
  type Call,
} from "../../lib/calls.js";

export default class CallsCancel extends AuthenticatedCommand {
  static description =
    "Cancel a scheduled call before it rings. Cancelling it again returns it unchanged; a call that has already rung or ended exits with call_not_scheduled (end a live call with `sendly calls hangup`)";

  static examples = [
    "<%= config.bin %> calls cancel 6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
    "<%= config.bin %> calls cancel 6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f --json",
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
    const { args } = await this.parse(CallsCancel);

    const cancelSpinner = spinner("Cancelling call...");
    if (!isJsonMode()) {
      cancelSpinner.start();
    }

    let call: Call;
    try {
      call = await apiClient.post<Call>(callCancelPath(args.id), {});
      cancelSpinner.stop();
    } catch (err) {
      cancelSpinner.stop();
      if (reportCallsError(err, { callId: args.id })) this.exit(1);
      throw err;
    }

    if (isJsonMode()) {
      json(call);
      return;
    }

    success("Scheduled call cancelled", {
      id: colors.code(call.id),
      Status: formatCallStatus(call.status),
      "Hangup class": formatHangupClass(call.hangupClass),
    });
  }
}
