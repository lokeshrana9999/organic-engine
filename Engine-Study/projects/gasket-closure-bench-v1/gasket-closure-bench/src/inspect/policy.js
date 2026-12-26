// Policy resolution and pair rules, shared by the static and the interval inspection
// so that one policy can never mean two different things.
import { validateSnapshot, defaultPolicy } from '../core/snapshot.js';

export class InputError extends Error { constructor(code, message) { super(message); this.code = code; } }

/** Fill gaps from the defaults, then reject anything the tests could misread. */
export function resolvePolicy(snapshot, given) {
  if (given !== undefined && (given === null || typeof given !== 'object')) throw new InputError('bad-policy', 'policy must be an object');
  const policy = defaultPolicy(snapshot, given ?? {});
  const fail = (m) => { throw new InputError('bad-policy', m); };
  if (policy.mode !== 'exact' && policy.mode !== 'measured') fail(`unknown mode ${policy.mode}`);
  if (!(policy.D > 0) || !Number.isFinite(policy.D)) fail('D must be positive');
  if (!(policy.tolerance >= 0) || !Number.isFinite(policy.tolerance)) fail('tolerance must be a finite number, zero or more');
  if (!(policy.normalDotMax >= -1 && policy.normalDotMax < 0)) fail('normalDotMax must lie in [-1, 0)');
  if (!Number.isInteger(policy.path.maxDepth) || policy.path.maxDepth < 0 || policy.path.maxDepth > 9) fail('path.maxDepth must be an integer from 0 to 9');
  if (!(policy.maxSeparatedEvents >= 0)) fail('maxSeparatedEvents must be zero or more');
  if (!Array.isArray(policy.allowedPairs)) fail('allowedPairs must be a list');
  for (const p of policy.allowedPairs) if (!p || !Number.isInteger(p.a) || !Number.isInteger(p.b)) fail('allowedPairs entries need integer material ids a and b');
  // A policy may bring its own seal declaration, held to the same rules as the snapshot's.
  if (policy.seal && policy.seal !== snapshot.seal) validateSnapshot({ ...snapshot, seal: policy.seal });
  return policy;
}

/** (a, b) -> 0 not allowed, 1 allowed, 2 allowed as a hinge. An explicit prohibition beats a permission. */
export function pairRules(snapshot, policy) {
  const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`), rules = new Map();
  for (const p of policy.allowedPairs) rules.set(key(p.a, p.b), Math.max(rules.get(key(p.a, p.b)) ?? 0, p.hinge ? 2 : 1));
  for (const p of snapshot.forbiddenPairs ?? []) rules.set(key(p.a, p.b), 0);
  const cache = new Map(); // nested by number, since this is asked for every close pair
  return (a, b) => {
    let row = cache.get(a);
    if (!row) cache.set(a, (row = new Map()));
    let r = row.get(b);
    if (r === undefined) row.set(b, (r = rules.get(key(a, b)) ?? 0));
    return r;
  };
}
