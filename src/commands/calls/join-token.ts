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
  callTokenPath,
  formatCallStatus,
  reportCallsError,
  type HumanCall,
} from "../../lib/calls.js";

export default class CallsJoinToken extends AuthenticatedCommand {
  static description =
    "Get a new join token for a call placed with `sendly calls click-to-call --browser` for a browser that didn't join before its token expired. Once a browser has joined, leaving ends the call. Each token lets one browser join that call only and stops working after ten minutes. Needs a live API key with calls:write";

  static examples = [
    "<%= config.bin %> calls join-token 6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
    "<%= config.bin %> calls join-token 6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f --json",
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
    const { args } = await this.parse(CallsJoinToken);

    const tokenSpinner = spinner("Getting a join token...");
    if (!isJsonMode()) {
      tokenSpinner.start();
    }

    let call: HumanCall;
    try {
      call = await apiClient.post<HumanCall>(callTokenPath(args.id), {});
      tokenSpinner.stop();
    } catch (err) {
      tokenSpinner.stop();
      if (reportCallsError(err, { callId: args.id })) this.exit(1);
      throw err;
    }

    if (isJsonMode()) {
      json(call);
      return;
    }

    success("Join token ready", {
      id: colors.code(call.id),
      Status: formatCallStatus(call.status),
      "Join URL": call.join?.url ?? "-",
      "Join token": call.join?.token ?? "-",
      Expires: call.join?.expiresAt ?? "-",
    });
  }
}
