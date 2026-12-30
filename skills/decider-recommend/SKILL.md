---
name: decider-recommend
description: Request a System One classifier second opinion when the user asks to recommend an approach, compare designs, or choose a plan. Uses the catalog classifier through codemode models.classify(); works only when pi's codemode tool is enabled.
---

# Decider recommendations

When the user asks for a recommendation between approaches, use pi's catalog
decision model (a `classifier` model) for a second opinion instead of relying
on chat-model intuition alone. The only configuration required is enabling
codemode in pi settings (`"defaultTools": ["+codemode"]`); no extra provider
configuration or environment variable is needed.

## When to use

- "recommend an approach", "which design should I pick", "compare these plans"
- a decision where the trade-off is explicit and you want a calibrated choice

Skip it when no classifier model is catalogued (`getAvailableOfType("classifier")`
returns an empty list) — continue with your own reasoning; never fail the turn.

## How to call it

Use the `codemode` tool with a small script:

```js
const model = await models.getModelOfType(
  "classifier",
  "<provider>",
  "<model-id>",
);
if (!model) return { note: "no classifier catalogued; using chat model only" };
const result = await models.classify(model, {
  state: {
    question: "Which approach fits this request?",
    options: {
      a: "the first approach",
      b: "the second approach",
    },
    context: "brief facts about the task",
  },
  questions: {
    recommendation: {
      type: "choice",
      instructions:
        "Pick the approach with the best expected outcome for `question`.",
      criteria: {
        a: "the first approach is the better fit",
        b: "the second approach is the better fit",
      },
    },
  },
});
return {
  choice: result.answers?.recommendation?.choice,
  probabilities: result.answers?.recommendation?.probabilities,
  stopReason: result.stopReason,
};
```

`models.classify()` never throws on provider errors: check `stopReason === "stop"`
and read `answers`. If `stopReason` is not `"stop"` or the model is absent,
fall back to your own recommendation and say that the decider was unavailable.
Never use a classifier as a chat model, image model or compaction summarizer.
