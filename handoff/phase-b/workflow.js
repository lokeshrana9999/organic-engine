export const meta = {
  name: 'engine-phase-b',
  description: 'Run the joint test and the four architecture experiments, each judged by someone other than its builder',
  phases: [
    { title: 'Judge', detail: 'fix the joint-test harness and a picture tool before any join exists' },
    { title: 'Build', detail: 'joins, bud height budget, general obstacle, checker gate' },
    { title: 'Verify', detail: 'independent re-measurement of every pass mark' },
    { title: 'Integrate', detail: 'one green tree and the written results' },
  ],
}

const RULES = `Project root: E:/projects/personal/engine. Read first: .claude/shipyard/plans/organic-engine.md (D12, D13, D29 to D33, steps 5 and 6), src/contract/types.ts, src/carriers/index.ts, src/mesh/index.ts, src/check/index.ts.
Rules:
- Work only inside the project root and the scratchpad C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad. Read no other folder on this machine.
- Engine-Study/ is read-only: never write there or run anything that writes there. Adapt code from vendor/study/ into src/ by copying it; never edit vendor/study/.
- Do not commit, push, switch branches, install packages or edit the plan. Edit only the folders your task names. If something outside them is wrong, report it in "needs".
- src/check must never import solver code, and nobody but the checker task may edit src/check or test/library.
- Never loosen a pass mark, a test or an expectation to get a pass. A failed mark reported honestly is a good result; a hidden one is the worst result.
- Seed all randomness. Same input, same bytes.
- Run your own tests with node --test on your own files, plus npm run -s typecheck. Do not run the whole suite unless told to. Report every run: exact command, exit code, tests run, failed, failing names, git rev-parse HEAD and uncommitted paths.
- Write scripts to files and run them by path (inline patches and long heredocs are blocked by a hook).
- Append measurements to your research file as you get them, not at the end. Numbers only from runs you made.
- No creature shapes or pictures of any kind. Plant pictures go in captures/plant/.
- Plain, short comments that say why. Match the style of the existing code.`

const RUNS = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      command: { type: 'string' }, exitCode: { type: 'integer' }, run: { type: 'integer' },
      failed: { type: 'integer' }, failing: { type: 'array', items: { type: 'string' } },
    },
    required: ['command', 'exitCode', 'run', 'failed', 'failing'],
  },
}
const MARKS = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      mark: { type: 'string' }, limit: { type: 'string' }, measured: { type: 'string' },
      met: { type: 'boolean' }, evidence: { type: 'string', description: 'script path and command' },
    },
    required: ['mark', 'limit', 'measured', 'met', 'evidence'],
  },
}
const BUILD = {
  type: 'object',
  properties: {
    summary: { type: 'string' }, files: { type: 'array', items: { type: 'string' } }, marks: MARKS,
    stopHit: { type: 'boolean', description: 'true if the "Stop when" condition was reached' },
    needs: { type: 'array', items: { type: 'string' } }, testRuns: RUNS,
  },
  required: ['summary', 'files', 'marks', 'stopHit', 'needs', 'testRuns'],
}
const VERDICT = {
  type: 'object',
  properties: {
    pass: { type: 'boolean', description: 'true only if every mark was re-measured by you and met, and no blocker is open' },
    marks: MARKS,
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { enum: ['blocker', 'major', 'minor'] }, title: { type: 'string' },
          evidence: { type: 'string' }, file: { type: 'string' }, fix: { type: 'string' },
        },
        required: ['severity', 'title', 'evidence', 'file', 'fix'],
      },
    },
    testRuns: RUNS,
  },
  required: ['pass', 'marks', 'findings', 'testRuns'],
}

const ask = (prompt, label, phase, schema) =>
  agent(`${RULES}\n\n${prompt}`, { label, phase, schema, model: 'opus' })

const verifyPrompt = (what, marks, built) => `You are the independent verifier for: ${what}. You did not build it. Edit nothing in the repo; put your scripts in the scratchpad.
Pass marks: ${marks}
The builder claims: ${JSON.stringify(built)}
Re-measure every mark with your own script. Do not reuse the builder's measuring code. Then try to break it with inputs the builder did not show: other sizes, angles, seeds and densities, and at least one case that must fail. Do not rerun the builder's own test files if nothing they cover changed. Look at any pictures it made with Read and say plainly what is wrong with them. A finding needs a script that shows it.`

const repairPrompt = (what, verdict) => `Continue the work on: ${what}. An independent verifier found the problems below. Reproduce each one first, then fix its cause and add a test for it. If you think a finding is wrong, prove it with a script. Report the marks measured again after your last change.
${JSON.stringify(verdict)}`

// The judge exists before the thing it judges, so the marks cannot drift towards a result.
phase('Judge')
const judge = await ask(`Build the joint-test harness and a picture tool. You write no join code.
1. test/joint/: the two fixed joints of D12 built from real carriers: a Y-fork with unequal radii, and a leaf base on a stem. Also define src/join/types.ts, the interface a join method implements: input carriers or meshes with addresses and a declared join; output one assembled Mesh or a Refusal. Each joint is judged at two mesh densities.
2. A judge function that takes any method and measures every D12 mark: 0 self-crossings by src/check, identical output hash on 10 runs, addresses recovered on at least 95% of the area outside the blend band per part, largest crease at most 5 degrees, band at most one local radius, one closed surface with no edge on more than two faces. It uses the checker for verdicts and a second measurement of its own for crease, band reach and address recovery.
3. Prove the judge can fail: a bare Manifold union with no smoothing (manifold-3d is installed) must be refused, naming the crease.
4. tools/render.ts: a small deterministic software renderer that writes a PNG of a Mesh (camera, one key light, smooth normals, plus a grazing-light mode that shows creases). Node only, no new packages. Check one picture by reading it.
Start research/04-joint-test.md with the marks and fixtures.`, 'judge:joint', 'Judge', BUILD)

const BUDMARKS = '0 crossings at 21 openings with relief present; radius growth at most 10% over the same flower without relief at 0.45 mm relief; zero relief reproduces the vendored positions exactly. Stop when growth stays above 20% after two designs.'
const LEAFMARKS = 'penetration at most 0.02 mm for a leaf on a flattened stem at aspect 1.0, 1.4 and 2.4; warm build under 30 ms; round branches give the vendored answers to 1e-6 mm; a control with the stem moved 1 mm into the leaf must read as a fault. Stop when more than 10% of 200 seeded cases fail to converge.'
const GATEMARKS = 'Experiment 3: a leaf on a branch reads resting, a planted 0.05 mm penetration reads fault, all 41 gasket fixtures keep their verdict; stop on any false pass in the fault library. Experiment 4: all four crossing sleeve cases refused, strength 0.3 kept, at most 200 ms at 40,000 triangles for the self-crossing gate (measured warm, median and worst of 20); stop when more than 1% of the 962 good shipped sweep builds are refused.'

// Phase A's last checker fixes were tested but never reviewed.
const REVIEWS = [
  {
    key: 'false-pass',
    prompt: `Fourth review of src/check. Three earlier rounds each found broken meshes marked valid; the last round of fixes has not been reviewed. Edit nothing in the repo; scripts go in the scratchpad. Find broken subjects or motions that check(), checkInterval() or checkClip() accepts. Aim at the newest code: src/check/crease.ts, join.ts, lift.ts, contact.ts, address.ts, interval-contact.ts, interval-facing.ts, and at the tests in test/check/reviewed.test.ts for what they leave out. Establish the truth with your own code, never the checker's. In "marks", list what you tried and the outcome. "pass" is true only if you found no broken thing accepted.`,
  },
  {
    key: 'false-refusal',
    prompt: `Fourth review of src/check. Edit nothing in the repo; scripts go in the scratchpad. Find sound subjects that are refused, above all exactly smooth joins, since the joint test in D12 depends on them. Known and still open: flat pads cut across at coarse edges (14 of 60 called creased at edge/half-width 0.3, 7 of 60 at 0.15) and bent thin leaves (2 of 60 and 1 of 60). Concentrate on what the joint test will produce: Y-forks with unequal radii, a leaf base on a stem, fillets of 0.3 to 1 local radius, irregular meshes from solid unions, at the edge lengths a 30,000-triangle plant allows. Say for each shape the coarsest mesh at which the verdict is right. Establish smoothness from the exact surface, never from the checker. "pass" is true only if no sound shape at a practical edge length is called a definite fault.`,
  },
]

const TRACKS = [
  {
    key: 'bud',
    what: 'experiment 1, the local height budget in the bud',
    marks: BUDMARKS,
    prompt: `Experiment 1 of Engine-Study/reports/EXPERIMENT-ROADMAP.md. Adapt the bud solver into src/solvers/bud/ in TypeScript with a height bound per place instead of one constant clearance. The bound comes from the detail layer before solving, so relief never needs a second solve. Expose each petal and leaf as a Carrier of the contract, for any opening from 0 to 1. Read Engine-Study/experiments/combos/e1*.mjs for the baseline. Tests in test/solvers/bud/. Notes in research/05-experiment-bud.md. Marks: ${BUDMARKS}`,
  },
  {
    key: 'leaf',
    what: 'experiment 2, the general obstacle for the leaf',
    marks: LEAFMARKS,
    prompt: `Experiment 2 of Engine-Study/reports/EXPERIMENT-ROADMAP.md. Adapt the leaf solver into src/solvers/leaf/ in TypeScript so that it rests on any Obstacle of the contract, not only a round branch, and give it an adapter that turns any tube or bulk carrier into an Obstacle. Expose the leaf as a Carrier. Read Engine-Study/experiments/combos/e7*.mjs for the baseline. Tests in test/solvers/leaf/. Notes in research/06-experiment-obstacle.md. Marks: ${LEAFMARKS}`,
  },
  {
    key: 'gate',
    what: 'experiments 3 and 4, resting contact and the self-crossing gate',
    marks: GATEMARKS,
    prompt: `Experiments 3 and 4 of Engine-Study/reports/EXPERIMENT-ROADMAP.md, against the existing checker in src/check. You are the only one who may edit src/check and test/library. Build a runner that feeds the 41 gasket fixtures and the 962 shipped sweep builds to the checker (generate the builds from the vendored code into the scratchpad, never by running a script that writes inside Engine-Study), then measure and, where needed, speed up the gate without weakening any verdict. After any change to src/check run test/check and test/library in full. Notes in research/07-experiment-checker.md. Marks: ${GATEMARKS}`,
  },
]

const track = async t => {
  let first = ''
  if (t.key === 'gate') {
    const reviews = await parallel(REVIEWS.map(r => () => ask(r.prompt, `review:${r.key}`, 'Verify', VERDICT)))
    if (reviews.some(r => !r)) log('checker review 4: a reviewer returned nothing')
    first = `\n\nBefore the experiments, deal with this fourth review of the checker. Reproduce each finding, fix its cause and add a test for it, or prove it wrong with a script. False passes come first. ${JSON.stringify(reviews.filter(Boolean).map(r => r.findings))}`
  }
  let built = await ask(t.prompt + first, `build:${t.key}`, 'Build', BUILD)
  let verdict = null
  for (let round = 1; round <= 3 && built; round++) {
    verdict = await ask(verifyPrompt(t.what, t.marks, built), `verify:${t.key}${round}`, 'Verify', VERDICT)
    const open = verdict ? verdict.findings.filter(f => f.severity !== 'minor') : []
    if (!verdict || (verdict.pass && !open.length)) break
    if (round === 3) { log(`${t.key}: still open after 3 rounds: ${open.map(f => f.title).join('; ')}`); break }
    built = await ask(repairPrompt(t.what, verdict), `repair:${t.key}${round}`, 'Build', BUILD)
  }
  return { key: t.key, built, verdict }
}

// D12 and D13: at most three designs per method, and method 2 only if method 1 fails.
const METHODS = [
  { n: 1, how: 'a manifold-3d union of the parts, then smoothing and refining the seam, with addresses carried through by triangle origin' },
  { n: 2, how: 'our own blended join: cut a matched loop in both parts and build a tangent-continuous blend between the loops, writing addresses back onto everything outside the band' },
]
const JOINMARKS = 'D12 for BOTH joints with the SAME method at both densities: 0 self-crossings, same hash on 10 runs, at least 95% of addresses recovered outside the band per part, crease at most 5 degrees, band at most one local radius, one closed surface.'
const joints = async () => {
  const attempts = []
  for (const m of METHODS) {
    for (let a = 1; a <= 3; a++) {
      const built = await ask(`Joint test, method ${m.n}, attempt ${a} of 3: ${m.how}. Implement it in src/join/ against src/join/types.ts and test it in test/join/. Judge it with test/joint, which you may not edit. An attempt is ONE design, finished properly and run on both joints. If the checker calls a crease that the exact surface does not have, prove it with a script and put it in "needs"; do not bend the join to please it, and remember that a finer mesh near the seam is allowed. The checker is being revised while you work, so judge once more just before you report. Do not special-case the two test joints: it will be used for petioles, flower stalks and, later, thick limbs. Log the attempt, its numbers and its plant pictures (normal and grazing light) in research/04-joint-test.md.
Marks: ${JOINMARKS}
Earlier attempts and why they failed: ${JSON.stringify(attempts.map(x => ({ method: x.method, attempt: x.attempt, summary: x.built && x.built.summary, verdict: x.verdict })))}`, `join:m${m.n}a${a}`, 'Build', BUILD)
      const verdict = built && await ask(verifyPrompt(`the joint test, method ${m.n}, attempt ${a}`, JOINMARKS, built), `verify:join-m${m.n}a${a}`, 'Verify', VERDICT)
      if (!built || !verdict) log(`joint method ${m.n} attempt ${a}: an agent returned nothing, so this attempt was not judged`)
      attempts.push({ method: m.n, attempt: a, built, verdict })
      if (verdict && verdict.pass && !verdict.findings.some(f => f.severity === 'blocker')) return { passed: true, method: m.n, attempts }
      log(`joint method ${m.n} attempt ${a} did not pass`)
    }
  }
  return { passed: false, method: null, attempts }
}

const [join, ...tracks] = await parallel([joints, ...TRACKS.map(t => () => track(t))])

phase('Integrate')
const integrated = await ask(`All Phase B builders have finished. Bring the tree to one consistent state. You may edit src/, test/ and tools/, but no pass mark and no library expectation. Fix the "needs" that still matter, remove duplicated helpers, and add test/phase-b.test.ts: one plant with a joined fork, a joined leaf resting on a flattened stem and a flower with relief, assembled through the contract and judged by the checker. Finish each research file with a short result section that states every mark as met or missed. The checker changed during this phase, so the joint test, the bud and the leaf must be judged again by the final checker: say whether each still meets its marks. Then run the FULL suite (npm test) and the type check once and report them.
Judge: ${JSON.stringify(judge && judge.needs)}
Joints: ${JSON.stringify(join && { passed: join.passed, method: join.method, last: join.attempts[join.attempts.length - 1] })}
Tracks: ${JSON.stringify(tracks)}`, 'integrate', 'Integrate', BUILD)

return { join, tracks, integrated }
