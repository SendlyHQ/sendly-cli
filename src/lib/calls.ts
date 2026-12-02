/**
 * Voice call helpers
 * Shapes, paths, formatting and error reporting shared by the `sendly calls`
 * commands (list, get, create, hangup, transfer, recording, schedule, cancel)
 */

import {
  ApiError,
  ApiKeyRequiredError,
  CREATE_LIVE_KEY_COMMAND,
  InsufficientCreditsError,
  isMissingScopesError,
  NotFoundError,
  ValidationError,
} from "./api-client.js";
import { colors, error, formatRelativeTime } from "./output.js";
import type { VoiceAgentKind } from "./voice.js";

export type CallStatus =
  | "scheduled"
  | "ringing"
  | "active"
  | "suspended"
  | "completed"
  | "no_answer"
  | "busy"
  | "cancelled"
  | "declined"
  | "failed";

export type CallDirection = "inbound" | "outbound";
export type CallKind = "pstn" | "internal";
export type CallChannel = "phone" | "whatsapp" | "browser" | (string & {});
export type CallHandledBy = "agent" | "dashboard";
export type CallBilling = "metered" | "settled" | "unbilled";
export type CallRecordingStatus = "recording" | "ready" | "failed" | null;

export interface CallTranscriptLine {
  speaker: "caller" | "agent";
  text: string;
  atMs: number;
}

export type CallTransferStatus = "pending" | "completed" | "failed" | (string & {});
export type CallTransferFailureReason =
  | "busy"
  | "no_answer"
  | "declined"
  | "unavailable"
  | "unknown"
  | (string & {});

export interface CallTransfer {
  to: string;
  status: CallTransferStatus;
  failureReason: CallTransferFailureReason | null;
}

export type CallSummaryStatus =
  | "none"
  | "pending"
  | "ready"
  | "failed"
  | "skipped"
  | (string & {});

export interface CallSummary {
  object: "call_summary";
  callId: string;
  status: CallSummaryStatus;
  summary: string | null;
  callerIntent: string | null;
  outcome: string | null;
  nextSteps: string[];
  sentiment: string | null;
  followUpAt: string | null;
  failureReason: string | null;
  completedAt: string | null;
}

export interface CallHandover {
  to: string;
  status: "dialing" | "connected" | "failed" | (string & {});
  reason: string;
  briefing: string;
  failureReason: string | null;
  acceptedBy: string | null;
  startedAt: string;
  connectedAt: string | null;
}

export interface Call {
  id: string;
  object: "call";
  kind: CallKind;
  channel?: CallChannel;
  direction: CallDirection;
  status: CallStatus;
  handledBy: CallHandledBy;
  agentId: string | null;
  from: string | null;
  to: string | null;
  callerName: string | null;
  calleeName: string | null;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  durationSecs: number;
  creditsCharged: number;
  billing: CallBilling;
  hangupClass: string | null;
  endReason?: string | null;
  sipCode?: number | null;
  agentKind?: VoiceAgentKind | null;
  agentFallback?: boolean;
  transfer?: CallTransfer | null;
  recordingStatus: CallRecordingStatus;
  metadata: Record<string, string>;
  transcript?: CallTranscriptLine[];
  summary?: CallSummary;
  handover?: CallHandover;
  connect?: CallConnect;
  scheduledAt?: string;
}

export type CallConnectType = "browser" | "phone" | (string & {});

export interface CallConnect {
  type: CallConnectType;
  number: string | null;
  answeredAt: string | null;
}

export interface CallJoin {
  token: string;
  url: string;
  expiresAt: string;
}

export interface HumanCall extends Call {
  join: CallJoin | null;
}

export interface CallListResponse {
  data: Call[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  };
}

export interface CallRecording {
  callId: string;
  status: "none" | "recording" | "ready" | "failed";
  url: string | null;
  expiresAt: string | null;
  contentType: string | null;
}

export const CALL_STATUSES: readonly CallStatus[] = [
  "scheduled",
  "ringing",
  "active",
  "suspended",
  "completed",
  "no_answer",
  "busy",
  "cancelled",
  "declined",
  "failed",
];

export const CALL_DIRECTIONS: readonly CallDirection[] = ["inbound", "outbound"];

export const CALLS_PATH = "/api/v1/calls";

export function callPath(id: string): string {
  return `${CALLS_PATH}/${encodeURIComponent(id)}`;
}

export function callHangupPath(id: string): string {
  return `${callPath(id)}/hangup`;
}

export function callTransferPath(id: string): string {
  return `${callPath(id)}/transfer`;
}

export function callRecordingPath(id: string): string {
  return `${callPath(id)}/recording`;
}

export function callTokenPath(id: string): string {
  return `${callPath(id)}/token`;
}

export function callCancelPath(id: string): string {
  return `${callPath(id)}/cancel`;
}

export const HUMAN_CALLS_ACCESS_HINT =
  "Click-to-call is being switched on workspace by workspace. Contact support@sendly.live to get it switched on.";

export function callSummaryPath(id: string): string {
  return `${callPath(id)}/summary`;
}

export const CALL_SUMMARIES_HINT =
  "Call notes are in preview and switched on workspace by workspace. Contact support@sendly.live to get them switched on";

export function formatCallHandover(handover: CallHandover | null | undefined): string {
  if (!handover) return colors.dim("-");
  switch (handover.status) {
    case "connected":
      return `${colors.success("connected")} to ${handover.to}`;
    case "dialing":
      return `${colors.warning("ringing")} ${handover.to}`;
    case "failed":
      return `${colors.error("not taken")} by ${handover.to}${handover.failureReason ? ` (${handover.failureReason})` : ""}`;
    default:
      return `${handover.status} ${handover.to}`;
  }
}

export function summaryLines(notes: CallSummary): string[] {
  const lines: string[] = [];
  if (notes.summary) lines.push(notes.summary, "");
  if (notes.callerIntent) lines.push(`${colors.dim("Caller wanted:")} ${notes.callerIntent}`);
  if (notes.outcome) lines.push(`${colors.dim("Outcome:")} ${notes.outcome}`);
  if (notes.sentiment) lines.push(`${colors.dim("Sentiment:")} ${notes.sentiment}`);
  if (notes.followUpAt) {
    lines.push(`${colors.dim("Follow up:")} ${new Date(notes.followUpAt).toLocaleString()}`);
  }
  if (notes.nextSteps.length > 0) {
    lines.push("", colors.dim("Next steps:"));
    for (const step of notes.nextSteps) lines.push(`  - ${step}`);
  }
  return lines;
}

export const E911_HINT =
  "Register one with `sendly voice numbers emergency-address <number> --street ... --city ... --state ... --zip ...`, or in the dashboard under Calls → Settings";

export const AGENT_IDS_HINT = "List your agents with `sendly voice agents list`";

export const VOICE_ACCESS_HINT =
  "Voice is being enabled workspace by workspace. Contact support@sendly.live to get it switched on.";

const HANGUP_CLASS_LABELS: Record<string, string> = {
  normal: "hung up after talking",
  caller_hung_up: "caller hung up",
  callee_hung_up: "callee hung up",
  caller_left: "caller left",
  peer_left: "other side left",
  agent_ended: "agent ended the call",
  agent_agent_hangup: "agent decided the conversation was over",
  agent_caller_left: "caller left the agent",
  ring_timeout: "nobody answered",
  callee_declined: "declined",
  callee_busy: "line busy",
  caller_cancelled: "cancelled before it was answered",
  room_closed_unanswered: "closed before it was answered",
  agent_left_unanswered: "agent left before it was answered",
  agent_caller_never_joined: "caller never joined",
  invalid_number: "invalid number",
  destination_rejected: "destination rejected the call",
  max_duration: "60-minute ceiling reached",
  credits_exhausted: "ran out of credits",
  media_aborted: "media aborted",
  peer_connection_lost: "connection lost",
  room_closed: "closed by the platform",
  agent_left: "agent left mid-call",
  transferred: "agent transferred the caller",
  voicemail: "reached voicemail, agent left a message",
  voicemail_unavailable: "reached a mailbox that could not take a message",
  setup_failed: "setup failed",
  agent_dispatch_failed: "agent could not be dispatched",
  agent_api_unreachable: "agent service unreachable",
  agent_remote_hangup: "your agent ended the call",
  agent_byo_failed: "your agent could not be reached or dropped",
  agent_already_ended: "agent had already ended",
  schedule_cancelled: "scheduled call cancelled before it rang",
  outside_calling_hours: "outside calling hours when it was due",
  do_not_call: "number was on the do-not-call list when it was due",
  insufficient_credits: "not enough credits when it was due",
  lines_busy: "every line was busy when it was due",
  daily_call_limit: "daily calling limit reached when it was due",
  calls_not_enabled: "calling was switched off when it was due",
  account_suspended: "account suspended when it was due",
  key_revoked: "the API key that scheduled it was revoked or expired",
  member_removed: "whoever scheduled it left the workspace",
  permission_removed: "whoever scheduled it can no longer place calls",
  ended: "ended",
};

export function shortId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id;
}

export function formatDuration(secs: number | null | undefined): string {
  if (secs == null || secs <= 0) return "-";
  const whole = Math.floor(secs);
  const minutes = Math.floor(whole / 60);
  const seconds = whole % 60;
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

export function formatCallStatus(status: string): string {
  switch (status) {
    case "active":
      return colors.success(status);
    case "scheduled":
      return colors.info(status);
    case "ringing":
    case "suspended":
      return colors.warning(status);
    case "completed":
      return status;
    case "failed":
    case "declined":
      return colors.error(status);
    case "no_answer":
    case "busy":
    case "cancelled":
      return colors.dim(status);
    default:
      return status;
  }
}

export function formatDirection(direction: string): string {
  return direction === "inbound" ? "in" : direction === "outbound" ? "out" : direction;
}

export function formatHangupClass(hangupClass: string | null): string {
  if (!hangupClass) return "-";
  const label = HANGUP_CLASS_LABELS[hangupClass];
  return label ? `${hangupClass} ${colors.dim(`(${label})`)}` : hangupClass;
}

const END_REASON_LABELS: Record<string, string> = {
  completed: "answered",
  busy: "line busy",
  declined: "declined",
  no_answer: "nobody answered",
  unavailable: "phone off or out of reach",
  invalid_number: "number could not be dialled",
  blocked: "refused by the phone company, likely labelled as spam",
  rejected: "refused by the phone network",
  network_error: "the phone network failed",
  cancelled: "cancelled before it was answered",
  not_placed: "never rang",
  ended: "ended",
};

export function formatEndReason(endReason: string | null | undefined, sipCode?: number | null): string {
  if (!endReason) return "-";
  const label = END_REASON_LABELS[endReason];
  const text = label ? `${endReason} ${colors.dim(`(${label})`)}` : endReason;
  const withCode = sipCode ? `${text} ${colors.dim(`SIP ${sipCode}`)}` : text;
  return endReason === "blocked" ? colors.error(withCode) : withCode;
}

const TRANSFER_FAILURE_LABELS: Record<string, string> = {
  busy: "line busy",
  no_answer: "nobody answered",
  declined: "declined",
  unavailable: "number unavailable",
  unknown: "reason unknown",
};

export function formatCallTransfer(transfer: CallTransfer | null | undefined): string {
  if (!transfer) return colors.dim("none");
  switch (transfer.status) {
    case "pending":
      return `${transfer.to} ${colors.warning("pending")}`;
    case "completed":
      return `${transfer.to} ${colors.success("completed")}`;
    case "failed": {
      const reason = transfer.failureReason
        ? (TRANSFER_FAILURE_LABELS[transfer.failureReason] ?? transfer.failureReason)
        : null;
      return `${transfer.to} ${colors.error("failed")}${reason ? ` ${colors.dim(`(${reason}, caller still on the call)`)}` : ""}`;
    }
    default:
      return `${transfer.to} ${transfer.status}`;
  }
}

export function formatRecordingStatus(status: string | null): string {
  if (!status) return colors.dim("none");
  switch (status) {
    case "ready":
      return colors.success(status);
    case "recording":
      return colors.warning(status);
    case "failed":
      return colors.error(status);
    default:
      return status;
  }
}

export function formatStartedAt(startedAt: string | null | undefined): string {
  if (!startedAt) return "-";
  return formatRelativeTime(startedAt);
}

export function formatTranscriptTime(atMs: number): string {
  const totalSecs = Math.max(0, Math.floor(atMs / 1000));
  const minutes = Math.floor(totalSecs / 60);
  const seconds = totalSecs % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function parseMetadataFlags(
  raw: string[] | undefined,
): Record<string, string> | string {
  if (!raw || raw.length === 0) return {};
  const out: Record<string, string> = {};
  for (const item of raw) {
    const idx = item.indexOf("=");
    if (idx <= 0) {
      return `Invalid --metadata "${item}": use key=value, e.g. --metadata crmId=lead_8812`;
    }
    const key = item.slice(0, idx).trim();
    const value = item.slice(idx + 1);
    if (!key) {
      return `Invalid --metadata "${item}": the key before "=" cannot be empty`;
    }
    out[key] = value;
  }
  return out;
}

export interface CallsErrorContext {
  callId?: string;
}

export function reportCallsError(
  err: unknown,
  context: CallsErrorContext = {},
): boolean {
  const callId = context.callId ?? "<callId>";
  if (err instanceof ApiError && err.code === "call_summaries_not_enabled") {
    error(err.message, { code: err.code, hint: CALL_SUMMARIES_HINT });
    return true;
  }
  if (err instanceof NotFoundError) {
    if (err.body?.error === "human_calls_not_enabled") {
      error(err.message, {
        code: "human_calls_not_enabled",
        hint: HUMAN_CALLS_ACCESS_HINT,
      });
      return true;
    }
    if (/voice is not enabled/i.test(err.message)) {
      error(err.message, { code: "voice_not_enabled", hint: VOICE_ACCESS_HINT });
      return true;
    }
    if (/aren't enabled for this workspace/i.test(err.message)) {
      error(err.message, {
        code: "outbound_calls_not_enabled",
        hint: VOICE_ACCESS_HINT,
      });
      return true;
    }
    if (/agent doesn't exist/i.test(err.message)) {
      error(err.message, {
        code: "agent_not_found",
        hint: AGENT_IDS_HINT,
      });
      return true;
    }
    if (/number isn't in your workspace/i.test(err.message)) {
      error(err.message, {
        code: "number_not_found",
        hint: "List your voice numbers with `sendly voice numbers list` and pass one of them as --from",
      });
      return true;
    }
    if (/no call with that id/i.test(err.message)) {
      error(err.message, {
        code: "call_not_found",
        hint: "List recent calls with `sendly calls list`",
      });
      return true;
    }
    return false;
  }

  if (err instanceof ApiKeyRequiredError && /live api key/i.test(err.message)) {
    error(err.message, {
      code: "live_key_required",
      hint: `Test keys can read calls but not place or end them. Create a live key with \`${CREATE_LIVE_KEY_COMMAND}\``,
    });
    return true;
  }

  if (isMissingScopesError(err)) {
    error(err.message, {
      code: "insufficient_permissions",
      hint: "Use an API key with the calls:read and calls:write scopes, or sign in with `sendly login`",
    });
    return true;
  }

  if (err instanceof InsufficientCreditsError) {
    error(err.message, {
      code: err.code,
      hint: "Check your balance with `sendly credits`, then add credits at https://sendly.live/dashboard/billing",
    });
    return true;
  }

  if (err instanceof ValidationError) {
    if (/which number to call from/i.test(err.message)) {
      error(err.message, {
        code: "from_number_required",
        hint: "Your workspace has more than one voice-enabled number. Pass --from <e164>",
      });
      return true;
    }
    if (/answered by an ai agent/i.test(err.message)) {
      error(err.message, {
        code: "agent_required",
        hint: `Pass --agent <id>. ${AGENT_IDS_HINT}`,
      });
      return true;
    }
    if (/us and canadian numbers/i.test(err.message)) {
      error(err.message, { code: "destination_not_supported" });
      return true;
    }
    if (err.body?.error === "transfer_to_required") {
      error(err.message, {
        code: "transfer_to_required",
        hint: `Pass --to <e164>, or give the agent a transfer number with \`sendly voice agents update <agentId> --transfer-to <e164>\``,
      });
      return true;
    }
    if (err.body?.error === "from_number_not_supported") {
      error(err.message, {
        code: "from_number_not_supported",
        hint: "Pass a US or Canadian voice number as --from. List your voice numbers with `sendly voice numbers list`",
      });
      return true;
    }
    return false;
  }

  if (!(err instanceof ApiError)) return false;

  const bodyCode = err.body?.error;
  const code = typeof bodyCode === "string" && bodyCode ? bodyCode : err.code;
  switch (code) {
    case "e911_required":
      error(err.message, { code, hint: E911_HINT });
      return true;
    case "agent_disabled":
      error(err.message, {
        code,
        hint: "Switch the agent on with `sendly voice agents update <agentId> --enable`",
      });
      return true;
    case "no_voice_number":
      error(err.message, {
        code,
        hint: "Switch voice on for a number with `sendly voice numbers update <number> --enable`, or in the dashboard under Calls → Settings",
      });
      return true;
    case "lines_busy":
      error(err.message, {
        code,
        hint: "Wait for a call to end, or retry in a moment",
      });
      return true;
    case "daily_call_limit":
      if (err.body?.limit === "from_number") {
        const retryAt = err.body.retryAt;
        error(err.message, {
          code,
          hint:
            typeof retryAt === "string"
              ? `This number has placed its calls for today. Use another number with --from, or try again after ${retryAt}`
              : "This number has placed its calls for today. Use another number with --from, or try again tomorrow",
        });
        return true;
      }
      error(err.message, { code });
      return true;
    case "rate_limit_exceeded": {
      const limit = err.body?.limit;
      const retryAfter = err.body?.retryAfter;
      if (limit !== "calls_per_second" && limit !== "concurrent_dials") return false;
      error(err.message, {
        code,
        hint:
          typeof retryAfter === "number"
            ? `Calls are going out faster than this workspace allows. Try again in ${retryAfter} second${retryAfter === 1 ? "" : "s"}`
            : "Calls are going out faster than this workspace allows. Try again in a few seconds",
      });
      return true;
    }
    case "voice_unavailable":
    case "agents_unavailable":
      error(err.message, {
        code,
        hint: "Try again later or check https://status.sendly.live",
      });
      return true;
    case "outbound_not_enabled":
      error(err.message, {
        code,
        hint: "Leave out --to to transfer to the agent's own transfer number. Calling out to other numbers is switched on workspace by workspace; contact support@sendly.live to get it switched on",
      });
      return true;
    case "call_not_active":
      error(err.message, {
        code,
        hint: `Only a call in progress can be transferred. Check it with \`sendly calls get ${callId}\``,
      });
      return true;
    case "call_not_transferable":
      error(err.message, {
        code,
        hint: "Only incoming phone calls can be transferred, not calls you placed or WhatsApp and browser calls",
      });
      return true;
    case "transfer_in_progress":
      error(err.message, {
        code,
        hint: `A call allows one transfer at a time and 3 attempts in all. See how it went with \`sendly calls get ${callId}\``,
      });
      return true;
    case "do_not_call":
      error(err.message, {
        code,
        hint: "The number is on your do-not-call list. Remove it there only if the person asked to be called again",
      });
      return true;
    case "outside_calling_hours":
      error(err.message, {
        code,
        hint:
          typeof err.body?.retryAt === "string"
            ? `Try again after ${err.body.retryAt}`
            : "Calls can only be placed between 8am and 9pm in the recipient's local time",
      });
      return true;
    case "call_not_joinable":
      error(err.message, {
        code,
        hint: "Only calls placed with `sendly calls click-to-call --browser` can be joined from a browser",
      });
      return true;
    case "call_not_scheduled":
      error(err.message, {
        code,
        hint: `The call has already rung or ended. End a live call with \`sendly calls hangup ${callId}\`, or check it with \`sendly calls get ${callId}\``,
      });
      return true;
    case "call_ended":
      error(err.message, {
        code,
        hint: `Check how it went with \`sendly calls get ${callId}\``,
      });
      return true;
    case "agent_kind_unsupported":
      error(err.message, {
        code,
        hint: "SIP and WebSocket agents answer incoming calls only. Place the call with a sendly or custom_llm agent, or point a number at this one with `sendly voice numbers update <number> --mode agent --agent <agentId>`",
      });
      return true;
    case "idempotency_key_mismatch":
      error(err.message, {
        code,
        hint: "An idempotency key can only replay an identical request; use a new key for a changed body",
      });
      return true;
    default:
      return false;
  }
}
