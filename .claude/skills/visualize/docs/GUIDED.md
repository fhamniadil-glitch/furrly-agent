# Replay a guided lesson

A new guided spec needs a learning loop and a data-only `learningChecks` contract. It does not need a lesson ID in the engine. The following object is the value of `learningChecks` for the [gear example](../examples/specs/gear-pair.spec.json). The [executable test](../src/validation/guided-replay.test.mjs) includes the loop and intentionally reverses the lesson steps.

```json
{
  "version": 1,
  "stages": {
    "observe": "base",
    "predict": "boost",
    "manipulate": "boost",
    "discover": "boost",
    "explain": "base",
    "test": "boost",
    "transfer": "base"
  },
  "scenarios": [
    {
      "id": "base",
      "step": "External mesh reverses speed and multiplies torque",
      "checks": [{"field":"outputTorqueNm","eq":22.5,"unit":"N*m"}],
      "accepted": false
    },
    {
      "id": "boost",
      "step": "External mesh reverses speed and multiplies torque",
      "preset": "high-torque",
      "checks": [{"field":"outputTorqueNm","eq":100,"unit":"N*m"}],
      "accepted": true,
      "choiceChecks": ["outputRpm < 0", "outputRpm > 0"]
    }
  ]
}
```

Use all seven text stages in `learningLoop`. Each stage names a scenario through `stages`. This example assumes a prediction with the options “Reverse” and “Forward” and correct index zero. Several stages may share a scenario. Opening Observe, Try or Discover puts the model in that scenario, and Try starts with its first control where Observe left it. Observe must use the settings the page opens with: the defaults, then the first preset, or the first step’s `variant` and `sim` when it sets them. Test must demonstrate success. Put the earlier stages on another step than the challenge if one of them would already meet it.

- Supply one to 64 unique scenarios. Use the exact step title after trimming. Duplicate titles are ambiguous. Start from the defaults, optionally apply a named variant via `preset`, then supply partial control overrides via `params`. Every input must be on its slider grid.
- Supply one to 32 expectations per scenario. Each `field` names an equation. Use its declared unit, trimming outer spaces. Use an empty string for dimensionless quantities. `eq` expects a finite number or null for an unavailable value. `tolerance` is absolute, defaults to zero and may be at most 5% of `eq`, or 0.01 when `eq` is zero. Derive expectations independently and justify any rounding allowance.
- To link an evidence case, set `caseId`. Its step, settings and any specified preset must agree. The evidence audit still checks the referenced case separately. Model-specific requirements such as the PID domain benchmark remain in effect.
- Give each choice a `whyNot` list with one entry per option: the mistaken idea behind each wrong answer, and `null` for the right one. The learner sees the reason for the option they picked, then the explanation.
- Answering runs the scenario on the model, so the learner sees their prediction tested. It starts from the scenario named in `before`, or from the opening state, and lists the readouts in `checks` that changed. The change is an ordinary edit, so Undo works.
- For each challenge provide both an accepted and a rejected scenario. Omit `accepted` on steps with no challenge. Predict and transfer choices require one boolean expression per option in `choiceChecks` on their respective scenarios. Each expression must use an equation result. Only the declared correct option may evaluate to true, and its expression must depend on the readouts. Give the two choices separate scenarios. The card shows a choice in place of the stage text, so state its conditions in the prompt. Use the restricted expression language, never JavaScript.
- The schema and quality checks replay declared scenarios. The learner remains free to experiment. Only answering a choice, and Restart, move the controls for them.

The older unversioned pilot references remain regression checks against their original teaching text and model. Insignificant whitespace and lesson slug changes do not affect them. To author a different guide use version 1.

The shipped [queue](../examples/specs/queue-latency.spec.json) and [compound growth](../examples/specs/compound-growth.spec.json) lessons are complete guides made only of this data. Copy one as a starting point.

In Studio the guide takes a column on the right. A view that draws a plot over a 3D scene marks it with `data-plot`, so the page moves it clear. `pnpm check:spec` opens every stage and answer of the shipped guides at four laptop sizes and fails if the guide, challenge or a label covers the model or its text. Run `node scripts/check-spec.mjs <lesson.spec.json>` for your own. A custom scene must sit beside it as `<lesson>.scene.mjs`.

## Review and limits

Every number in the observe text must match a value on the opening page. In later stages a number may be derived, such as a difference, so the quality report lists the ones no scenario produces. Work those out by hand. Write each stage so it still holds after the learner has done the previous ones. For example, name the preset to return to before a challenge.

Scenario replay tests numerical consistency. The author supplies both the expected values and the answer predicates. A matching result therefore cannot establish independence, language accuracy or subject expertise. Inspect wording, choices, distractors and reference derivations using the [review workflow](EXTENDING.md#review-a-strict-build). Never treat an author-supplied scenario or passing strict build as a signed review.
