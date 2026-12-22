# The bug loop

The maintained instructions live in the repo-owned
[TSPS bugfix skill](https://github.com/RSPSApp/tsps/blob/main/.agents/skills/tsps-bugfix-loop/SKILL.md).
Read that skill to claim issues, dispatch workers, verify fixes, publish ready PRs and clean up.

Its short references cover worker recovery, gameplay/client verification, capture searches,
generated-data repairs and safe worktree retirement, including the diagonal-door lessons.
Update those versioned files when a new lesson changes how the next fix should be handled.

The helpers remain in `scripts/agents/`. Reading these instructions does not start a loop;
a one-off fix or local preview does not resume stopped bugfix or review loops.

## Waiting on the reporter

When an issue can't be reproduced, or needs repro steps, a recording or another answer from
the reporter, ask in a comment and add the `needs-evidence` or `question` label. Remove the
label if someone else answers or the issue no longer waits on the reporter. When the reporter
comments, `.github/workflows/evidence-reply.yml` removes the labels itself.
`.github/workflows/stale-needs-evidence.yml` closes a labelled issue as not planned after 14
days with no activity, and the evidence-reply workflow reopens it if the reporter comments later.
