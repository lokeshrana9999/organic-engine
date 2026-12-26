export const okStatus = (message = 'ok', stage = 'done') => ({ status: 'ok', code: 'ok', message, stage, witnesses: [] });

export const failure = (status, code, message, stage, witnesses = []) => ({ status, code, message, stage, witnesses });

// Thrown inside the pipeline and turned into a status object at the public boundary.
export class CoreError extends Error {
  constructor(status, code, message, stage, witnesses = []) {
    super(message);
    this.info = { status, code, message, stage, witnesses };
  }
}
