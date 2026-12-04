# 0003. Score with pure rules and a version number

## Problem

A score is only worth showing if a person can see where every point came from, and if the same
input always gives the same score. A score that changes silently when the rules change would
break the history of an account.

## Decision

Each rule is a plain object with an id, a category, a maximum, an effort, a method text, a
limitation text and a pure `evaluate(repo)` function. It receives data that has already been
fetched and returns whether it applies, the points, the evidence and the advice. Nothing in a
rule reads the network, the clock or the database.

- A rule that does not apply is left out of both the earned and the possible points, so its
  weight is shared by the others and the result is still a share of 100.
- The profile score is a weighted average of the repository scores. A repository weighs between
  1 and 3 by its number of code files, so a larger project counts more than a tiny one.
- Every number that changes a score lives in one file, `src/scoring/config.ts`, together with
  `RULESET_VERSION`.
- Each analysis stores the ruleset version it was made with. An analysis made with an older
  version is marked as outdated, and the history chart only compares results of one version.
- `GET /api/methodology` is generated from the same rule objects, so the page that explains the
  score cannot drift from the code.

## Consequences

- Rules are tested with plain objects as input, without a mock of anything. There are property
  tests for the bounds (a score is always between 0 and 100).
- A rule change means a new version number. That is a small cost for an honest history.
- Evidence strings are written for people, so they are part of the behaviour and are tested.

## Left out

- **Weights in the database or a settings file.** They would be editable at run time, which
  would make a score impossible to reproduce.
- **A single opaque formula.** It would be shorter, and impossible to explain.
