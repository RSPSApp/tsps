# Animation Creator validation

The target inspected for this implementation is your worktree's Old School dat2
cache, revision 242. The editor reuses its model loaders, classic frame evaluator,
weighted curve loader, texture loader and runtime registries. It does not replace
the client renderer or write the source cache.

| Workflow | Evidence |
| --- | --- |
| Novice goblin wave | Browser test starts a goblin, selects an arm, records keys, drags its visible endpoint, plays and exports. No scripting or numeric asset IDs in that workflow. |
| New equipped player animation | Native player-kit and worn-model tests cover both body variants. Real Chrome login loaded private sequence 62999, all 60 compiled frames, and advanced playback with a dragon scimitar equipped. The screenshot was inspected. |
| Existing creature motion | Classic player and creature imports compare native vertex arrays, then export through the same rig registry used by the actual model loaders. |
| Weighted native motion | Kephri's revision-242 sequence 9419 preserves curves from index 22 and its original skeleton. Staged curves decode and match sampled native vertex and alpha values exactly. Runtime aliases retain native loop settings. |
| Native classic export | Actual client decoders read the staged skeleton, frames and sequence. Every compiled frame compares all vertices, face alpha, face colour and timing, with a required tolerance of zero. |
| Short held keys and loops | A 20 ms held pose inside a 15-second clip survives compilation. Loop regions agree between encoded frameStep and the runtime registry. |
| Partial posing | A hand key inserted into a smooth transition leaves every sampled leg value unchanged. Mirror twice restores every native operation. IK must reduce endpoint distance. |
| Animated components | Native move, rotate and scale operations drive existing group bindings. Presets emit editable keys; unsupported operations fail with an actionable message. |
| Native texture clone | Fire cape source texture 40 is cloned onto selected faces. The new native texture and model decode correctly, while the donor mesh and shared texture remain unchanged. The browser exercises equipment selection and the texture modal through staging download. |
| Persistence and recovery | API tests cover save conflicts, copy identity allocation and version retrieval. Browser tests reload an unsaved draft and exercise undo/redo after retiming. |
| Animation sets | API tests create an NPC project, preview its saved clip on edited geometry, compile combined movement and export dependencies. Player sets create worn weapon projects and pass ordinary and item-visual preview/export paths. Quest validation resolves the same saved project contract. |
| Actual game isolation | Actual-core test rejects reused login tickets, bypasses account persistence, verifies private-area entry and playback, hides temporary rows from other logins and removes them on close. |
| Standalone UI | Browser test checks player/creature authoring, equipment, pose shelf, layers, markers, native report, draft recovery and a 390-pixel mobile viewport. |

## Boundaries

Weighted curves can be preserved, played and staged, but not edited or retimed.
The UI disables those controls; validation rejects modified weighted sequence
settings. Native classic pivots and overlapping groups remain ordered operations,
not invented weighted bones. Friendly anatomical inference can need correction.
Advanced group controls expose native operations; they are not a modelling suite.

Foot planting and paired-hand solving are pose preferences, not guaranteed universal
constraints. Inspect grips, penetration and clipping in the viewport and game.
Static pose layers flatten at export; animated layer weight curves are not present.
Cross-rig retargeting requires verified compatible group mappings. Cross-cache
project imports fail explicitly rather than silently changing references.

Texture staging exports new model and texture assets and requires new item
definitions. The portable motion plugin exports the animation only. Gear Creator
provides the ready-to-play item workflow. Native texture direction/speed are
supported; arbitrary shaders, texture painting and unsupported texture keyframes
are outside the editor. Model components on equipped items use the actor's driving
sequence, with no new independent equipment controller.

Effects, sounds, impacts and release markers are preview/integration metadata.
The server controls damage, attack speed, cooldowns and world movement. The native
staging archive includes checksums and refuses to imply automatic cache publishing.

## Focused checks

Run from the checkout root:

```sh
node client/node_modules/tsx/dist/cli.mjs --test \
  tools/content-builders/tests/animation-editor.test.ts \
  tools/content-builders/tests/animation-production.test.ts \
  tools/content-builders/tests/animation-editor-browser.test.ts
node client/node_modules/tsx/dist/cli.mjs --tsconfig server/tsconfig.json --test \
  server/tests/animation-editor-playtest.test.ts
```

The browser test uses the existing Chrome installation and removes its temporary
profile and projects. `BUILDER_SCREENSHOTS` optionally retains screenshots for a
manual visual check. Native game acceptance uses the existing
`client/tests/vision-capture.browser.cjs --expect-sequence` option with a disposable
Animation Creator session. It confirms loaded frames and advancing client playback,
not only the server's assigned sequence number.
