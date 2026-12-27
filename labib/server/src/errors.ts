import type { CloudErrorCode } from '@appubot/protocol';
import { MailError } from './adapters/messaging/mailer';

/**
 * Every refusal the apps see is `{ error: { code, message, retryAfter? } }` (protocol `CloudErrorSchema`); `code` is one of
 * `CloudErrorCode`, because the client branches on it (`CloudApiError.isState`, `device_limit`…).
 */
export class ApiError extends Error {
  /** what the sign-in pages say for it, in the page's language (`credentials`, `weak`, …); the apps go by `code` */
  reason?: string;
  /** a provider's refusal that another try won't change (hostd's `409 too_big`): the worker gives up at once */
  refused?: boolean;
  /** the computer's server has no room for a copy (hostd's `503 backup_no_room`): nothing was written, and it may have room later */
  noRoom?: boolean;
  constructor(public status: number, public code: CloudErrorCode, message: string, public retryAfter?: number) {
    super(message);
    this.name = 'ApiError';
  }
  body(): { error: { code: CloudErrorCode; message: string; retryAfter?: number; reason?: string } } {
    return { error: { code: this.code, message: this.message, ...(this.retryAfter !== undefined ? { retryAfter: this.retryAfter } : {}), ...(this.reason ? { reason: this.reason } : {}) } };
  }
}
/** a refusal another try won't change (`E.providerRefused`, an email service's no) */
export const isRefusal = (e: unknown): boolean => (e instanceof ApiError || e instanceof MailError) && e.refused === true;
/** a copy that wasn't made because its server has no room for it (`E.noRoomForCopy`) */
export const isNoRoom = (e: unknown): boolean => e instanceof ApiError && e.noRoom === true;
const why = (e: ApiError, reason: string): ApiError => { e.reason = reason; return e; };

export const E = {
  unauthorized: (m = 'Sign in again.') => new ApiError(401, 'unauthorized', m),
  invalid: (m: string) => new ApiError(400, 'invalid_request', m),
  notFound: (m = 'No such route.') => new ApiError(404, 'not_found', m),
  rateLimited: (retryAfter: number, m = 'Too many requests. Wait a moment and try again.') => new ApiError(429, 'rate_limited', m, retryAfter),
  signupsClosed: (m = 'Labib Cloud is sold out for now.') => new ApiError(503, 'signups_closed', m),
  noSubscription: (m = 'There’s no cloud computer on this account yet.') => new ApiError(409, 'no_subscription', m),
  notReady: (m = 'Your cloud computer is still being set up.') => new ApiError(409, 'not_ready', m),
  onHold: (m = 'Your payment is on hold; update your card from Manage billing.') => new ApiError(409, 'on_hold', m),
  exportOnly: (m = 'This plan has ended, so your cloud computer is stopped. Subscribe again from Settings › Billing to bring it back.') => new ApiError(409, 'export_only', m),
  suspended: (m = 'This computer is paused; contact support.') => new ApiError(409, 'suspended', m),
  conflict: (m: string) => new ApiError(409, 'conflict', m),
  providerError: (m: string) => new ApiError(502, 'provider_error', m),
  /** the provider said no for good (a size the host doesn't give): not retried */
  providerRefused: (m: string) => Object.assign(new ApiError(502, 'provider_error', m), { refused: true }),
  noRoomForCopy: (m: string) => Object.assign(new ApiError(502, 'provider_error', m), { noRoom: true }),
  internal: (m = 'Something went wrong on our side.') => new ApiError(500, 'internal', m),
  notAdmin: (m = 'Only an admin of this team can do that.') => new ApiError(403, 'not_admin', m),
  seatLimit: (m: string) => new ApiError(409, 'seat_limit', m),
  planLimit: (m: string) => new ApiError(409, 'plan_limit', m),
  lastAdmin: (m = 'A team always keeps one admin: make someone else an admin first.') => new ApiError(409, 'last_admin', m),
  // the members panel: the person asking is suspended on the team; the team's plan has no panel
  memberSuspended: (m = 'An admin has suspended you on this team. Ask an admin to let you back in.') => new ApiError(403, 'member_suspended', m),
  planFeature: (m = 'This team’s plan doesn’t include that. Pick a bigger plan.') => new ApiError(409, 'plan_feature', m),
  inviteInvalid: (m = 'This invite is gone or has expired. Ask an admin to send a new one.') => new ApiError(409, 'invite_invalid', m),
  repairRunning: (m = 'A fix is already running on your cloud computer. Wait for it to finish, then try again.') => new ApiError(409, 'repair_running', m),
  emailUnverified: (m = 'Verify your email first, from Settings › Account in the Labib app or from your account page on the web.') => new ApiError(403, 'email_unverified', m),
  // team workspaces: a join code
  invalidCode: (m = 'That code isn’t a Labib workspace’s. Check it and try again.') => new ApiError(404, 'invalid_code', m),
  expired: (m = 'That code has run out. Ask the workspace’s admin for a new one.') => new ApiError(410, 'expired', m),
  alreadyMember: (m = 'You’re in that workspace already.') => new ApiError(409, 'already_member', m),
  // spoken replies
  voiceAllowanceEnded: (m = 'Your spoken replies are used up. Replies arrive as text; you can buy another hour.') => new ApiError(402, 'voice_allowance_ended', m),
  voiceUnavailable: (m = 'Spoken replies can’t be reached right now.') => new ApiError(503, 'voice_unavailable', m),
  // included photos
  photoAllowanceEnded: (m = 'Your photos are used up. You can buy more.') => new ApiError(402, 'photo_allowance_ended', m),
  photoUnavailable: (m = 'Photos can’t be made right now.') => new ApiError(503, 'photo_unavailable', m),
  // sign-in with a password: one answer for a wrong email and a wrong password
  badCredentials: () => why(new ApiError(401, 'unauthorized', 'That email and password don’t match.'), 'credentials'),
  weakPassword: (m: string) => why(new ApiError(400, 'invalid_request', m), 'weak'),
  /** a one-time code that is wrong, used or too old */
  badCode: (m = 'That code isn’t right.') => why(new ApiError(400, 'invalid_request', m), 'code'),
  /** the same, when no code can be right any more: a new one is the only way on */
  oldCode: () => why(new ApiError(400, 'invalid_request', 'That code has expired. Ask for a new one.'), 'expired'),
  /** confirming an email from inside an account with a password; not a 401, which signs the apps out */
  passwordNeeded: () => why(new ApiError(400, 'invalid_request', 'Enter this account’s password with the code.'), 'password'),
  /** mail to the signed-in account's own address came back before (only ever said to the person signed in to it) */
  undeliverable: (support: string) => why(new ApiError(400, 'invalid_request', `Our email can’t be delivered to this address. Check that it’s right, or write to ${support}.`), 'undeliverable'),
  badEmail: () => why(new ApiError(400, 'invalid_request', 'Enter a valid email address.'), 'email'),
};
