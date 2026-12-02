import { Flags } from "@oclif/core";
import { AuthenticatedCommand } from "../../../lib/base-command.js";
import { ApiError, apiClient } from "../../../lib/api-client.js";
import {
  error,
  success,
  spinner,
  json,
  isJsonMode,
} from "../../../lib/output.js";
import {
  EMBED_APPEARANCES,
  EMBED_COMPONENTS,
  EMBED_RADII,
  EMBED_SESSIONS_PATH,
  buildEmbedSessionBody,
  embedErrorHint,
  embedSessionRows,
  type EmbedSession,
} from "../../../lib/embed.js";

export default class EmbedSessionsCreate extends AuthenticatedCommand {
  static description =
    "Create a short-lived embed session that shows Sendly components inside your own app, in an iframe on the origins you list. Prints a ready-to-frame URL for each component. The token works for one workspace and these components until it expires (15 minutes by default, 60 at most) and never reveals your API key. Needs the sms:read and sms:send scopes";

  static examples = [
    "<%= config.bin %> embed sessions create --component conversation --contact +15555550123 --origin https://crm.example.com",
    "<%= config.bin %> embed sessions create --component inbox,verification-status --origin https://crm.example.com --expires-in 30",
    "<%= config.bin %> embed sessions create --component inbox --origin https://crm.example.com --accent '#2563eb' --appearance dark --json",
    "<%= config.bin %> embed sessions create --component inbox --origin https://crm.example.com --workspace ws_child --read-only",
  ];

  static flags = {
    ...AuthenticatedCommand.baseFlags,
    component: Flags.string({
      description: `A component to show: ${EMBED_COMPONENTS.join(", ")}. Repeat the flag or separate with commas`,
      required: true,
      multiple: true,
    }),
    origin: Flags.string({
      description:
        "An https origin that may frame the components, like https://crm.example.com. Repeat the flag or separate with commas, up to 5",
      required: true,
      multiple: true,
    }),
    contact: Flags.string({
      description:
        "The contact the conversation component shows, in E.164 format. Required with --component conversation",
    }),
    workspace: Flags.string({
      description:
        "With an enterprise master key, a workspace the enterprise owns (default: the key's workspace)",
    }),
    "expires-in": Flags.integer({
      description: "Minutes the token works, 1 to 60 (default: 15)",
      min: 1,
      max: 60,
    }),
    "read-only": Flags.boolean({
      description: "Hide the composer and refuse sends",
      default: false,
    }),
    accent: Flags.string({
      description: "Accent color as hex, like #2563eb",
    }),
    appearance: Flags.string({
      description: "light, dark, or system to follow the viewer (default: system)",
      options: [...EMBED_APPEARANCES],
    }),
    radius: Flags.string({
      description: "Corner rounding (default: md)",
      options: [...EMBED_RADII],
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(EmbedSessionsCreate);

    const body = buildEmbedSessionBody({
      component: flags.component,
      origin: flags.origin,
      contact: flags.contact,
      workspace: flags.workspace,
      expiresIn: flags["expires-in"],
      readOnly: flags["read-only"],
      accent: flags.accent,
      appearance: flags.appearance,
      radius: flags.radius,
    });
    if (typeof body === "string") {
      error(body, {
        hint: "See `sendly embed sessions create --help` for the flags",
      });
      this.exit(1);
    }

    const spin = spinner("Creating embed session...");
    if (!isJsonMode()) {
      spin.start();
    }

    let session: EmbedSession;
    try {
      session = await apiClient.post<EmbedSession>(
        EMBED_SESSIONS_PATH,
        body as Record<string, unknown>,
      );
      spin.stop();
    } catch (err) {
      spin.stop();
      if (err instanceof ApiError) {
        const hint = embedErrorHint(err);
        if (hint) {
          const code =
            typeof err.body?.error === "string" ? err.body.error : err.code;
          error(err.message, { code, hint });
          this.exit(1);
        }
      }
      throw err;
    }

    if (isJsonMode()) {
      json(session);
      return;
    }

    success("Embed session created", embedSessionRows(session));
  }
}
