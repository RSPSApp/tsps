# Contributing to TSPS

**Submit the smallest complete, cohesive, independently verifiable change. Keep related implementation, tests, documentation and corrections together.**

This guide takes a change from a discovered problem to a merged PR. It applies whether you write the change yourself or use a coding agent. Work run through the [bugfix loop](docs/bug-loop.md) keeps that skill's own claim, publication and cleanup rules.

| You want to | Read |
| --- | --- |
| Report a problem or suggest a feature | [Report an issue](#report-an-issue) |
| Fix one small thing | [Check for overlap](#check-for-overlap-before-coding), [prepare the branch](#prepare-the-branch), [verify](#verify-the-exact-change), [submit](#submit-the-pr) |
| Submit several changes or a dependent one | [Choose the PR boundary](#choose-the-pr-boundary) |
| Answer a review, resolve a conflict or replace a PR | [Follow up on the same PR](#follow-up-on-the-same-pr) |
| Hand the work to an agent | [Using a coding agent](#using-a-coding-agent) |

You don't need an AI agent or GitHub CLI (`gh`). Every `gh` command here has an equivalent on the GitHub website. Ask questions on the issue, the PR or [Discord](https://discord.com/invite/TCTDGVzejn).

## Report an issue

1. Search [issues](https://github.com/RSPSApp/tsps/issues?q=is%3Aissue) and [pull requests](https://github.com/RSPSApp/tsps/pulls?q=is%3Apr), open and closed, for the quest, mechanic or error. If someone already reported it, add your reproduction or evidence there.
2. Use the [bug or feature form](https://github.com/RSPSApp/tsps/issues/new/choose). For a bug, give the starting conditions, shortest repeatable steps, expected result and actual result. Include the client, revision, world type and account restrictions when you know them and they matter. Remove private details from screenshots and logs.
3. For a feature, describe who needs it and what they should be able to do.
4. When one activity has several symptoms, number them so each can be checked separately. File unrelated problems separately.

"Fishing broke" is hard to investigate. "With one free slot, catch a fish, drop it and click the same spot again. Fishing should restart. The second click gives no animation or catch" gives a contributor a regression case.

Players do not need to find source files or a root cause. If someone asks you for evidence, reply on the same issue: one waiting on its reporter closes after 14 quiet days and reopens when you reply ([details](docs/bug-loop.md#waiting-on-the-reporter)).

**A PR doesn't need an issue first** when the change is small and matches live OSRS: describe the problem in the PR. Open an issue before building a new mode, a non-OSRS feature or default, or a change to accounts, saves, trust or tooling. Review holds those for a maintainer's decision, so ask before investing the work.

## Check for overlap before coding

Read the issue's latest comments, assignees and linked PRs. Search open, merged and closed work, including your own. Try the issue number, other names for the mechanic, the plugin file and its tests. Then reproduce the problem on current `main`. Search again just before opening the PR.

Replace the example terms. Searches miss renamed files, so open the file list of likely matches.

```sh
gh issue list -R RSPSApp/tsps --state all --search '"Murder Mystery"'
gh pr list -R RSPSApp/tsps --state all --search '"Murder Mystery"'
gh pr list -R RSPSApp/tsps --state open --author @me
gh pr view 9706 -R RSPSApp/tsps --json title,body,files
```

| What you find | What to do |
| --- | --- |
| Your open PR already covers it | Continue on that branch. |
| Someone else's open PR covers it | Don't open a competing PR. Offer a missing test, reproduction or finding on theirs. If theirs looks inactive, ask there before taking over. |
| Someone claimed the issue, no PR yet | Ask on the issue, or agree on a separate part. |
| An open PR touches the same files | Compare behaviour. Shared files alone are not duplication. Mention the overlap in your PR. |
| The fix already merged | If the problem remains on current `main`, describe the remaining case and link the earlier fix. |
| A broad issue is partly covered | Say which remaining outcomes you are taking. |
| Nothing | Go ahead. |

**Claim shared work with a comment** that names the outcomes you are taking, for example "Working on items 2 and 3; the others are free." You don't need assignment rights. If you stop, or find the work already done, say so on the issue so others can pick it up. A claim on work you haven't started blocks other people, so claim only what you are doing now.

## Choose the PR boundary

Ask two questions:

1. Can a reviewer verify and revert this PR on current `main` without another open PR?
2. Does another change you have open or planned share its cause, state transitions, evidence or end-to-end test? If so, they probably belong together.

| Situation | Preferred grouping |
| --- | --- |
| Several reports trace to one broken handler | One PR with a regression case per entry point. Link every report. |
| Several discrepancies come from one quest, activity or recorded run | Usually one PR, with a commit and a listed outcome for each. |
| One of those changes is much larger, riskier or needs a maintainer's decision | Give it its own PR so the rest isn't held up. Link the two. |
| Two changes share a file but have independent behaviour, risks and tests | Separate PRs are fine. Say how they overlap. |
| Several small, low-risk fixes of the same kind, such as NPC talks, item requirements or weapon stats | One PR of about 5 to 10, even across different quests or items, with a listed outcome and source for each. |
| Other unrelated features or fixes | Separate PRs. |
| CI fails, or review finds another edge case | Same PR. |

There is no file, line or per-quest limit. Split a PR when its parts can be judged independently and a reviewer would find that easier. Combine PRs when a reviewer would otherwise load the same context repeatedly.

**Good:** one quest PR corrects the start message, start tick and cancelled-dialogue behaviour, with three commits, three test cases and one set of recordings. A pathfinding bug found on the same run gets its own PR and reproduction.

**Poor:** five PRs opened together each change one line of dialogue in that quest file, cite the same recordings and don't mention each other. Equally poor: one PR combines the quest, a renderer change and a bank feature, so none can merge until all are right.

Every PR gets its own review and test run, so ten one-line fixes in ten PRs take far longer to merge than the same ten in one. If one fix in a group turns out to need more work, move it to its own PR so the rest can merge.

### Dependent PRs

Prefer an order in which each PR works on `main` alone. If a change really needs an unmerged one:

- Open the prerequisite first. Keep the dependent PR in draft and write `Depends on #N` and the merge order under **Related work**.
- GitHub can only target a branch in `RSPSApp/tsps`, so a stacked PR from a fork targets `main` and its diff also shows the prerequisite's commits. Say which commits are new.
- After the prerequisite merges, update your branch from `main` ([how](#conflicts-and-a-moving-main)), check that only your change remains in the diff, verify again and mark the PR ready.
- If the prerequisite is someone else's, tell them on their PR that you depend on it.

## Prepare the branch

**First time only.** Fork the repository and clone your fork. `gh repo fork RSPSApp/tsps --clone` does both and adds the remotes. Without it, use **Fork** on GitHub, then:

```sh
git clone https://github.com/<you>/tsps.git
cd tsps
git remote add upstream https://github.com/RSPSApp/tsps.git
```

Run `npm run setup` ([setup guide](docs/setup.md)). In this guide `origin` is your fork and `upstream` is `RSPSApp/tsps`; check yours with `git remote -v` and substitute if they differ.

**Each contribution** gets one branch from current upstream, used until it merges. Your fork's `main` can be stale, so name the base explicitly. From the root of your main checkout:

```sh
git status --short --branch
git fetch upstream main
scripts/wt new fix/fishing-restart upstream/main
```

The helper creates a [worktree](docs/worktrees.md) with its own ports and prints its directory. Work there. It needs a POSIX shell; on Windows use Git Bash. If you only work on one branch at a time and your checkout is clean, `git switch --no-track -c fix/fishing-restart upstream/main` is enough.

Name branches `type/short-description`: `fix/`, `feat/`, `docs/`, `test/` or `refactor/`.

**Before editing,** read [AGENTS.md](AGENTS.md) and, for server work, [server/AGENTS.md](server/AGENTS.md). They hold the project rules for people as well as agents. These catch most newcomers:

- Behaviour comes from live recordings, then the OSRS Wiki, never another private server ([sources](server/docs/agents/sources.md)).
- Never hand-edit [generated data](AGENTS.md#generated-data), including to resolve a conflict.
- Content changes update the progress record in the same PR ([guide](docs/progress/README.md#updating-content)). A [note file](docs/progress/README.md#note-files) avoids conflicts with other PRs. List the recordings you followed in its [`parity` field](docs/progress/README.md#evidence-in-a-note), not only in its text.
- Correct existing docs that your change makes untrue. Extend the page that covers the topic before adding another.

**Commit deliberately.** Use one commit per logical step, with a message that says what changed. Stage paths by name and read the staged diff:

```sh
git add server/plugins/skills/Fishing.plugin.js server/tests/fishing-restart.test.cjs
git status --short
git diff --cached
```

Avoid `git add -A` and `git add .`, which also pick up saves, editor settings and unrelated edits. Never commit credentials, private captures or `.env`.

## Verify the exact change

Follow the [self-review checklist](server/docs/agents/self-review.md) before marking work ready. It covers updating to current `main`, which tests to run, the revert check, variants and failure cases. Use the [testing guide](server/docs/agents/testing.md) for in-game checks. A small fix gets a short pass.

Then read what you are about to submit, from the contribution's directory:

```sh
git fetch upstream main
git status --short
git diff --check upstream/main...HEAD
git diff upstream/main...HEAD
```

Keep three kinds of result apart in the PR:

- **Isolated:** current `main` plus this PR alone. Give the base and head commits, commands and results. For a bug, show what failed before and passes now. Every PR needs this.
- **Combined:** this PR together with other branches. List them and their order. A combined run can reveal interactions, but it doesn't show that this PR works alone.
- **Not verified:** what you couldn't run, missing recordings and untested variants. Stating a gap is fine. Hiding it costs a review round.

Match the evidence to the change. A gameplay fix needs the real interaction and its observable result; reading source, building or passing CI doesn't show that. A documentation change needs its paths, anchors, commands and claims checked, not a gameplay run; pages under `docs/` must also build, which a check on the PR does.

**If a test fails and you think it isn't yours,** run the same test on an untouched checkout of the same `main` commit. If it fails there too, record the test, commit and result under **Not verified**, and leave the unrelated fix out of your PR. If you can't compare, say the cause is unknown. Checks on GitHub don't run the full server test suite, so a green PR isn't proof that it passes.

## Submit the PR

1. Search for overlap again.
2. Push to your fork: `git push -u origin HEAD`. The `-u` matters because a new worktree branch tracks `upstream/main`.
3. Open a PR against `RSPSApp/tsps` `main`, from the link that Git prints or with the command below. Leave **Allow edits by maintainers** on so a reviewer can fix small things.
4. Fill in the [PR template](.github/pull_request_template.md). GitHub inserts it on the website. With `--body-file`, start from a copy of it kept outside the repository.

```sh
gh pr create -R RSPSApp/tsps --base main --head <you>:fix/fishing-restart \
  --title "Fishing: a spot can be clicked again after a full inventory" --body-file <file>
```

**Title:** the affected system and the observable change. Both `Fishing: ...` and `fix(fishing): ...` are in use.

**Body:** what happened before, what happens now and why. End with `## Verified` and `## Not verified`, which reviewers look for. Put anything that needs a maintainer's decision at the top ([PR body rules](server/docs/agents/self-review.md#7-the-pr-body)).

**Issue links:** use `Fixes #123` only when the PR resolves the whole issue; merging then closes it. Repeat the keyword for each one: `Fixes #123, fixes #124`. Use `Refs #123` for partial work and list what remains. GitHub ignores negation, so "does not fix #123" closes it too.

**Draft or ready:** open a draft for early feedback, or while a dependency, the implementation or an essential check is outstanding. Mark it ready when a reviewer could merge it as it stands. Then check the rendered body, linked issues, file list and CI.

`scripts/agents/ship` belongs to the bugfix loop: it stages everything and pushes to the main repository. Don't use it for a fork contribution.

## Follow up on the same PR

Fix CI failures and review findings on the branch you already opened. A new PR loses the discussion and starts the review again.

**Responding to a review,** from a bot or a person:

- Check each finding against the code. Fix it, or explain with evidence why it doesn't apply. Automated reviews can be wrong, and so can the change.
- Reviews name the commit they read. When a comment says that a review is in progress, let it finish where you can. Push related corrections together rather than one at a time.
- Rerun the affected checks, update any claim in the body that is no longer true, and reply once with the new head commit, what changed and what you reran.
- A maintainer's decision settles scope and design. If one is outstanding, say what you are waiting for. A PR can be technically ready and still on hold.
- If a finding is real but outside the PR's scope, agree on that in the thread and record it in an issue.

**When a reviewer has pushed to your branch,** take their commits before you edit:

```sh
git fetch origin
git log --oneline HEAD..origin/fix/fishing-restart
git merge --ff-only origin/fix/fishing-restart
```

If the last command refuses, you both have new commits. Combine them; don't overwrite theirs. Never use plain `git push --force`. After a rebase, confirm that nothing on the remote branch is missing locally, then use `git push --force-with-lease`.

### Conflicts and a moving main

Rebase onto current `main` before the first review. Once review has started, prefer `git fetch upstream main` followed by `git merge upstream/main`, so the commits already reviewed stay recognisable.

- Check that `git config --get merge.ours.driver` prints nothing before you merge or rebase. If it is set, [.gitattributes](.gitattributes) makes Git keep one side of every `server/` file that both sides changed, and silently drop the other.
- Resolve by behaviour: keep both changes' intent. Regenerate generated files. Keep both sides' progress notes.
- Rerun the affected tests. If `main` now contains your fix, say so and close the PR.

You don't need to update the branch every time `main` moves. Do it for a conflict, when a newer merge affects your change, or when a reviewer asks.

### Replacing or stopping work

- Replace a PR only when its branch can't be continued. Link both ways, say which one to review, carry over unresolved findings and close the old one.
- If another PR covers the same change, agree on one. Move any better test or evidence to it, link it and close yours.
- To take over inactive work, ask on the PR first. Keep the author's commits or credit them with `Co-authored-by:`.
- If you can't continue, say what works and what is left, then close the PR or offer it to others. Release any issue claim.

### After it merges

1. Confirm that `Fixes` issues closed and `Refs` issues list what remains. If the fix doesn't hold on current `main`, report that on the issue. Merged doesn't mean deployed to a world.
2. Update any PR that depended on this one.
3. Clean up from your main checkout once the branch appears in the merged list. **Removing a worktree also deletes its ignored files, including local player saves and `.env`, without a warning.** Copy out anything you want first.

```sh
git fetch upstream main
git branch --merged upstream/main
scripts/wt rm fix/fishing-restart
git branch -d fix/fishing-restart
git push origin --delete fix/fishing-restart
```

If you didn't use a worktree, skip `scripts/wt rm` and switch to another branch first.

## Using a coding agent

You are responsible for what your agent submits. Read the diff and the PR body before publishing. Give the agent a concrete outcome and say whether it may publish:

```text
Read CONTRIBUTING.md, AGENTS.md and the project rules they link for this area.
Task: <issue number, or expected and actual behaviour>.
Before editing, and again before submission, search issues, open and closed PRs,
and my own branches. If someone else's PR covers this, stop and tell me.
If my own PR covers it, continue on that PR.
Work on one branch from current upstream/main. Preserve unrelated local changes.
Submit the smallest complete, cohesive, independently verifiable change: keep
related fixes, tests, docs and corrections together and explain any split.
Put small, low-risk fixes of the same kind in one PR of about 5 to 10.
Verify it alone on current main and follow server/docs/agents/self-review.md.
Stage paths by name. Write the PR body from .github/pull_request_template.md.
Report isolated and combined results separately, and list what you did not verify.
Do not push, comment or open a PR unless I say so: <allowed / not allowed>.
```
