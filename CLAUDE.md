# Solid Native

## iOS

There's no iOS hardware to build or test on for now. Don't implement, build or test iOS parts of
a change. Do flag anything you notice that would be impossible on iOS, so the design isn't based
on an approach that can't work there (write it in the design's doc, under "iOS").

## Docs

`docs/*.md` is the public documentation: `apps/docs` publishes every file there except those in
`PRIVATE` in `apps/docs/scripts/sync-docs.mjs`. Public docs explain the current state of things,
for a developer using or working on Solid Native: what they need to know, with examples,
gotchas, architecture and mental models.

- No history. Don't say what an API replaced or used to be ("`format` goes", "it used to…",
  "since removed"), how something was first built or recorded, or what a spike or review found.
  That belongs in git history and commit messages.
- Keep a design's reasoning only where it explains how things work now, or why an obvious
  alternative isn't used.
- Keep it short. Say a thing once, where a reader would look for it.
- When a change makes a doc wrong, rewrite the passage to match; don't add a note about what
  changed.
- Plans, spikes, reviews and draft upstream issues go in a doc listed in `PRIVATE`, not in a
  public one.
