# Author OSRS animations through MCP

MCP is Animation Studio's primary authoring interface. An agent works with named
joints, atomic pose plans, native motion observations and saved revisions. The web
editor is a full human authoring and visual review client of the same projects.
No LLM API key, browser automation, player account or knowledge of cache IDs is
needed to create and export an animation.

## Connect and discover

Use your worktree's Creator endpoint, `http://localhost:3891/mcp` in slot 1, or the
existing game AgentMcp endpoint, `http://localhost:49801/mcp`. Run `scripts/wt ls`
from the checkout to find its assigned ports. Both endpoints expose the same
animation contracts. Reconnect an existing MCP client to refresh its tool list.

```json
{
  "mcpServers": {
    "ghostscape-animation": {
      "type": "http",
      "url": "http://localhost:3891/mcp"
    }
  }
}
```

Call `animation_guide` first. It supplies the workflow, units, quality criteria,
examples and format limits. `animation://guide` exposes the same guidance through
MCP resources. Tool schemas are the authoritative operation reference.

## Work toward a reviewed revision

1. Search for a creature, equipment or compatible source motion with
   `animation_search`. A named actor and a compatible source are selected when
   their returned identity and rig suit the brief. Ambiguous searches return
   candidates instead of choosing unrelated assets.
2. Call `animation_create` with an intent, actor and optional source or recipe.
   Wave and attack recipes are editable starting points. Record the returned
   `projectId` and `revision`. Inspect `view: "rig"` before posing. Joint IDs are
   stable native-operation references; anatomical names and hierarchy are inferred.
   Coverage, endpoints and allowed operations help distinguish a whole arm from a
   small finger or equipment group.
3. Submit a complete `animation_edit` plan. Block anticipation, contact and
   recovery, then add counter-motion, follow-through and timing markers. Use
   degrees, native translation units and scale percentages. Partial keys preserve
   other tracks and their easing. Every operation in the batch must succeed before
   a new revision is saved. `dryRun` returns a checked plan without saving it.
4. Call `animation_preview` for that revision. Inspect its inline contact sheet
   from multiple views. Check silhouette, arcs, grips, feet, contact and recovery
   at gameplay scale. Time labels are milliseconds; F/S/P label front, side and
   perspective. Selected joint endpoints appear in gold, with their pixel and
   world coordinates in the structured response. This is native pose evaluation
   with diagnostic rasterization, not a claim of exact game-renderer lighting.
5. Iterate targeted edits and previews until the motion communicates the brief.
   `animation_validate` must return `exportReady: true` with zero native parity
   errors. Loop seams, floor penetration and sampled vertex speed are measured
   diagnostics, not an animation-quality score or exhaustive clipping checks.
6. Use `animation_playtest` when an actual game-renderer check is needed. Start
   returns a one-use URL for a disposable character in a private area. Inspect the
   real motion, then stop the session. Authoring and exports work without a game
   process; only this optional test requires one.
For texture clones, also call `animation_preview` with `subject: "texture"` and
the edit's `textureIndex`. This shows native scrolling on the standalone item
surface. The actor view retains original equipment definitions until the staged
replacement is installed. Native export requires both actor and texture review
evidence for the same revision. `texture_update` can revise direction/speed or
remove a clone. Change `settings.body` to inspect male/female player bindings.

7. Export the reviewed revision using `animation_export`. Export requires preview
   evidence for that exact revision and reruns native validation. Read the returned
   `animation://artifact/...` URI through MCP `resources/read` to retrieve the ZIP
   or project JSON. HTTP download URLs and local paths are also returned.
   Completion means the artifact, visual evidence and native report name the same
   saved revision. Export never installs content or overwrites a cache.

A shell client can use the existing bridge:

```sh
scripts/agents/mcp animation_create '{"name":"Goblin greeting","actor":"Goblin","recipe":"wave","durationMs":1200,"intent":"Friendly wave with a readable hand silhouette and gentle settle."}'
```

Use the returned identity and revision in later calls. Do not copy placeholder
joint IDs from an example onto another rig.

## Tools

| Tool | Purpose |
| --- | --- |
| `animation_guide` | Discover the authoring process and completion criteria. |
| `animation_search` | Find named actors, equipment, motions, graphics, sounds or saved projects. |
| `animation_create` | Allocate and save a new clip, with optional native source or editable recipe. |
| `animation_inspect` | Read compact state, rig, keys, full source or recovery history. |
| `animation_edit` | Apply a typed, atomic batch of edits using the current revision. |
| `animation_preview` | Observe native-evaluated poses as inline PNGs and measured trajectories. |
| `animation_validate` | Check native parity, representability and sampled motion diagnostics. |
| `animation_export` | Produce a checked native staging ZIP, motion plugin or editable source. |
| `animation_restore` | Restore a saved version or make an independently allocated copy. |
| `animation_apply_set` | Create a new NPC or equipped-weapon project with animation dependencies. |
| `animation_playtest` | Start, inspect, replay, pause, loop or stop an isolated native test. |

Edit operations include named FK poses, IK endpoint targets, editable secondary
motion presets, full-pose mirroring, retiming, key movement/deletion, pose storage
and application, masked layers, markers, equipment, assignments and texture clones.
Advanced `group` and `native` operations expose ordered pivot, move, rotate, scale,
face-alpha and colour channels. Inspect their native labels before use.

Time uses 20 ms steps, up to 30 seconds. Rotation converts degrees to native
256-unit turns, with a 1.40625-degree resolution. Scale 100 preserves the original
size. Model translation uses native coordinates, with positive Y down and 128 units
per tile. Server ticks are 600 ms. Root animation does not move the actor in the
server world, and markers do not alter damage or cooldowns.

## Recovery and limits

A stale revision returns `REVISION_CONFLICT` and the current revision without
writing. Inspect the new state and rebase the plan. An invalid batch reports its
operation index and leaves the original unchanged. Unsupported native operations
fail before saving. `VISUAL_REVIEW_REQUIRED` means that the current revision needs
a preview before export. Name collisions return candidates; use an exact identity.

Weighted source curves can be preserved, previewed and staged, but pose and retime
controls remain read-only. Native group order and pivots are authoritative. IK and
paired-hand/foot preferences need visual inspection. Static pose layers flatten at
export; they do not introduce a new game controller.

Native texture clones include sprite checksums and new model/texture assets.
They require new item definitions. A motion-only plugin does not install those
assets. Use Gear Creator for its portable item workflow. Native staging and
motion plugins preserve source assets and have explicit target-cache requirements.

Exports retain at most eight files and 64 MiB per project. Save-history retention is
independent. Expired artifacts can be exported again from the saved revision.

## Human workflow and editor independence

The tab opens the full posing and timeline editor by default. Choose
**Agent workspace** for MCP connection details, live tool schemas and animation
projects. **Review visually** returns to the visual editor.
Humans can create, equip, pose, key, play, save, restore, validate, test and export
without connecting an AI agent. A clean visual review follows newer saved agent
revisions; an unsaved human draft is preserved and concurrent saves conflict safely.

Animation Creator and Quest Creator have separate projects, drafts, APIs and runtime
content exports. Each editor loads independently. `CONTENT_BUILDERS_EDITORS=animation` or `quest`
can disable the other editor in the shared host. Native quest animations do not
load Animation Creator. A quest can optionally reference an authored clip through
its saved-animation provider; only that explicit reference requires its exported
animation dependency. Animation authoring never requires Quest Creator.

Focused regression checks are `animation-agent.test.ts`,
`animation-editor-browser.test.ts`, `animation-editor.test.ts`,
`animation-production.test.ts`, `editor-independence.test.ts`, and the portable `package.test.ts` under
`tools/content-builders/tests/`.
