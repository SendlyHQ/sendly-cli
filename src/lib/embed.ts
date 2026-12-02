import { ApiError } from "./api-client.js";

export const EMBED_SESSIONS_PATH = "/api/v1/embed/sessions";

export const EMBED_COMPONENTS = [
  "conversation",
  "inbox",
  "verification-status",
  "call-button",
] as const;

export const EMBED_APPEARANCES = ["light", "dark", "system"] as const;
export const EMBED_RADII = ["none", "sm", "md", "lg", "full"] as const;

export type EmbedComponent = (typeof EMBED_COMPONENTS)[number];

export interface EmbedSession {
  object: "embed_session";
  id: string;
  token: string;
  workspaceId: string;
  components: EmbedComponent[];
  allowedOrigins: string[];
  contactPhone: string | null;
  readOnly: boolean;
  theme: { accentColor: string | null; appearance: string; radius: string };
  urls: Partial<Record<EmbedComponent, string>>;
  testMode: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface EmbedSessionFlags {
  component: string[];
  origin: string[];
  contact?: string;
  workspace?: string;
  expiresIn?: number;
  readOnly?: boolean;
  accent?: string;
  appearance?: string;
  radius?: string;
}

export function splitList(values: string[]): string[] {
  const out: string[] = [];
  for (const value of values) {
    for (const part of value.split(",")) {
      const trimmed = part.trim();
      if (trimmed && !out.includes(trimmed)) out.push(trimmed);
    }
  }
  return out;
}

export function buildEmbedSessionBody(
  flags: EmbedSessionFlags,
): Record<string, unknown> | string {
  const components = splitList(flags.component);
  const origins = splitList(flags.origin);
  const unknown = components.find(
    (c) => !(EMBED_COMPONENTS as readonly string[]).includes(c),
  );
  if (unknown) {
    return `Unknown component "${unknown}". Use ${EMBED_COMPONENTS.join(", ")}`;
  }
  if (components.length === 0) return "Pass at least one --component";
  if (origins.length === 0) return "Pass at least one --origin";
  if (origins.length > 5) return "Pass at most 5 origins";
  const notHttps = origins.find((o) => !/^https:\/\/[^/?#\s]+$/i.test(o));
  if (notHttps) {
    return `"${notHttps}" is not an https origin. Pass the scheme and host only, like https://crm.example.com`;
  }
  if (components.includes("conversation") && !flags.contact) {
    return "--contact is required with the conversation component";
  }
  if (flags.accent !== undefined && !/^#[0-9a-fA-F]{6}$/.test(flags.accent)) {
    return "--accent must be a hex color like #2563eb";
  }
  const body: Record<string, unknown> = {
    components,
    allowedOrigins: origins,
  };
  if (flags.contact) body.contactPhone = flags.contact;
  if (flags.workspace) body.workspaceId = flags.workspace;
  if (flags.expiresIn !== undefined) body.expiresInMinutes = flags.expiresIn;
  if (flags.readOnly) body.readOnly = true;
  const theme: Record<string, unknown> = {};
  if (flags.accent) theme.accentColor = flags.accent;
  if (flags.appearance) theme.appearance = flags.appearance;
  if (flags.radius) theme.radius = flags.radius;
  if (Object.keys(theme).length > 0) body.theme = theme;
  return body;
}

export function embedSessionRows(session: EmbedSession): Record<string, unknown> {
  const rows: Record<string, unknown> = {
    ID: session.id,
    Workspace: session.workspaceId,
    Components: session.components.join(", "),
    Origins: session.allowedOrigins.join(", "),
    Expires: session.expiresAt,
  };
  if (session.contactPhone) rows.Contact = session.contactPhone;
  if (session.readOnly) rows["Read only"] = "yes";
  if (session.testMode) rows.Mode = "test (simulated messages only)";
  for (const component of session.components) {
    const url = session.urls[component];
    if (url) rows[`URL (${component})`] = url;
  }
  return rows;
}

export function embedErrorHint(err: ApiError): string | undefined {
  const code = typeof err.body?.error === "string" ? err.body.error : err.code;
  switch (code) {
    case "embed_not_enabled":
      return "Embedded components are switched on account by account. Contact support@sendly.live to turn them on";
    case "origin_not_allowed":
      return "Add the origin in the dashboard under Settings, Embed, or remove every origin there to allow any https origin";
    case "enterprise_required":
      return "Only an enterprise master key can create a session for another workspace";
    default:
      return undefined;
  }
}
