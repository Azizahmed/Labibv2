/** what hostd answers when it refuses or can't: `{ error: { code, message } }` with this status (http.ts) */
export class HostdError extends Error {
  constructor(readonly status: 400 | 404 | 409 | 422 | 500 | 503, readonly code: string, message: string) { super(message); this.name = 'HostdError'; }
}
