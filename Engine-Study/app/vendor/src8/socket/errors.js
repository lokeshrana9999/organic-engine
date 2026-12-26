/** Thrown by importPart/loadSnapshot for unreadable input, and used internally to carry a refusal. */
export class CoreError extends Error {
  constructor(code, message, extra = {}) { super(message); this.name = 'CoreError'; this.code = code; Object.assign(this, { witnessIds: [], ...extra }); }
}
export const reason = (code, message, extra = {}) => ({ code, message, witnessIds: [], ...extra });
