# Studio reliability plan

A daily lesson should run offline, tell readers what they can trust, and let them reproduce a result. Keep the existing engines and the single-file player. Treat an independent review as a record of work on a specific artifact. It cannot establish that every claim is true.

## Implementation checklist

- [x] Add a versioned evidence contract used at authoring, browser QA and publication. Keep older lessons readable.
- [x] Put sources, assumptions, competing claims, unknowns and model limits within reach of each step. Keep citations optional for explicitly illustrative work.
- [x] Check declared results against the model across control states. Separate current success from historical completion. Support discrete controls and step-specific presets.
- [x] Audit the final narrated file. Require evidence coverage, a matching model, four checked screenshots and two verdicts for a new review. Retire stale badges without rewriting old verdicts.
- [x] Fix the turbofan and cooling counterexamples, exercise both engines, add planted faults and CI, document the everyday workflow.

## Evidence version 2

- [x] Pin local source text, match quotations to claims, flag expiration and reject changes during local review.
- [x] Map learner-facing copy to claims, flag unsupported numeric literals and check both directions of challenge predicates.
- [x] Exercise reference cases, including nearby wrong answers, through browser sliders. Record both viewport results.
- [x] Require citation, step and case notes for review and reject unreviewed Commons submissions. Keep draft previews available.

## Follow-up work by priority

1. Migrate remaining gallery lessons from their authoring sources. Establish a fresh independent review for each artifact. Track the source revision, report disputed specifications and add a regression case per correction. Never backfill reviewer decisions.
2. Add per-domain reference tests with maintainers. Start with cache traces, mechanical constraints and astronomy. Use independent implementations, held-out prompts and learner interviews. Compare unsupported claims, numerical errors, success-message contradictions, generation time and learning outcomes.
3. Add scheduled source refresh reports and signed reviewer attestations. Separate author-submitted records from project and named expert endorsements.
4. Isolate community executable content on a separate origin. Split media distribution from the installable skill. Partition CI by affected layers, test releases on supported harnesses, and track timing before changing renderer backends.
5. Grow the representation library and add source-grounded code exploration after these contracts stabilize. Keep generated artifacts usable without a server.

## How to work with a domain expert

Start with one misconception and one lesson. Send the expert the finished page, its evidence and three specific questions.

1. Which statement, label or visual relationship could teach the wrong mental model?
2. At what input or boundary does the explanation stop working? Ask for an expected result, tolerance, units and reference independent of the implementation.
3. Which simplification is acceptable for this audience, and what warning would make it clear?

Turn the response into a small reference case that a contributor can run. Record the source location, revision, input and expected output. Keep one nearby wrong answer that the check must reject. For example, test whether the same coolant flow at two loads really implies the same outcome. For code, compare the visualization against an actual trace at a pinned revision.

Link each correction to the affected step, claim ID and lesson hash. Recheck downstream narration and screenshots after rebuilding. Ask permission before identifying a reviewer publicly and describe the scope of their review. A review of one lesson does not cover future generated lessons in that domain.
