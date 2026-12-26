/** Collects checks, measured numbers and findings for one section of the report. */
export function recorder(section) {
  const r = { section, checks: [], notes: [], findings: [], skipped: [], data: {} };
  const text = (v) => (typeof v === 'number' ? Number(v.toPrecision(6)) : v);
  return Object.assign(r, {
    check(name, pass, detail = {}) { r.checks.push({ name, pass: Boolean(pass), ...detail }); return Boolean(pass); },
    /** |observed - expected| <= tolerance, relative when `relative` is set. */
    near(name, observed, expected, tolerance, { relative = false, ...detail } = {}) {
      const error = Math.abs(observed - expected) / (relative ? Math.abs(expected) : 1);
      return r.check(name, error <= tolerance, { observed: text(observed), expected: text(expected), error: text(error), tolerance, ...detail });
    },
    note(message) { r.notes.push(message); },
    /** A disagreement with the core or a documented promise. `severity` "defect" fails the run. */
    finding(severity, code, message, detail = {}) { r.findings.push({ severity, code, message, ...detail }); },
    skip(what, why) { r.skipped.push({ what, why }); },
  });
}
/** Every defect comes with a failed check; the second term only guards against one that does not. */
export const failed = (r) => Math.max(r.checks.filter((c) => !c.pass).length, r.findings.some((f) => f.severity === 'defect') ? 1 : 0);
