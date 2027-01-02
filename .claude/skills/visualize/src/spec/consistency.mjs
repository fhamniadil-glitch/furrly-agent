// Facts describe model capabilities. Only an independent reviewer can decide
// whether learner-facing prose, references and illustrations describe them faithfully.
const questions = {
  mesh: "Are there two external gears on fixed axes with opposite rotation?",
  feedback: "Does continuous PID applied to the stated mechanical plant match the system?",
  orbit: "Does the lesson justify a free trajectory without drag or thrust?",
  flow: "Is there one server, FIFO service and no admission limit?",
  weights: "Are the single query and generated scalar example labelled as simplifications?",
  curve: "Do the series share units and a scale, and where did each input come from?",
  scene: "Does the custom scene show the declared mechanism, with every part in its real place and nothing implied that the model does not compute?",
  topology: "Is static structure the objective, or does the explanation depend on motion or time?",
};

export function semanticReview(input, view, includeFields = false) {
  const review = {
    status: "pending",
    releaseApproved: false,
    question: questions[view] ?? "Does the model represent the question?",
    provenance: input?.model?.provenance?.kind ?? "undeclared",
    checklist: [
      "Check the question against the actual mechanism, including exclusions and comparisons.",
      "Check every label, claim, explanation and option in context. Distinguish distractors from answers.",
      "Identify each input as hypothetical, generated or sourced. Verify measured series against their sources.",
      "Record discrepancies in the conceptual review for these exact HTML bytes before signing.",
    ],
  };
  if (includeFields) {
    // Walk the complete JSON rather than maintaining a partial list of labels.
    // Include expressions and reference passages so reviewers can trace claims.
    const fields = [], stack = [[input, ""]], seen = new Set();
    while (stack.length) {
      const [value, path] = stack.pop();
      if (typeof value === "string" && value.trim()) fields.push({path, text:value});
      if (!value || typeof value !== "object" || seen.has(value)) continue;
      seen.add(value);
      for (const [key, child] of Object.entries(value).reverse()) {
        const segment = key.replaceAll("~","~0").replaceAll("/","~1");
        stack.push([child, path + "/" + segment]);
      }
    }
    review.fields = fields;
  }
  return review;
}

export function equivalentFact(actual, expected) {
  if (typeof actual !== "string") return actual === expected;
  const normalized = actual.trim();
  if (typeof expected === "number") {
    return /^-?\d+(?:\.\d+)?$/.test(normalized) && Number(normalized) === expected;
  }
  return normalized.replace(/[·⋅]/g,"*") === expected;
}
