# Gear Creator MCP

Gear Creator opens in its visual editor. The **Agent workspace** button saves the
current draft and opens `/gear-agent`, with the saved creation selected. The
workspace shows connection details, saved gear, image previews, validation,
downloads and a console for the same structured calls an agent uses.

Connect an HTTP MCP client to `http://localhost:3891/mcp` for the current content
builders worktree, or use its game MCP at `http://localhost:49801/mcp`. Creator
ports follow `3890 + WT_SLOT`. The workspace displays its actual address. The
standalone `/mcp` endpoint includes gear, NPC tools and enabled quest and animation tools;
`/gear-mcp` exposes only gear. Gear authoring works when the optional animation
and quest services are disabled. Custom player-animation dependencies require
the animation service.

Start with `gear_guide`. The agent can discover templates, choose details omitted
by the user, build a complete saved item or set, inspect its images and export it
without browser automation or a player login. The workspace does not run a
language model. Paste its copied task into the connected AI agent.

## Authoring workflow

1. Use `gear_search` to find native item templates, creature donors, compatible
   player motions, textures, graphics, sounds, special attacks, passive references
   or saved gear. Use an explicit returned ID when a name has several matches.
2. Inspect native assets with `gear_reference`. Item and creature references expose
   available part keys, data and a paged mesh. Supply a returned key as `region`
   to inspect just that part. Use the returned original face indices in
   `part_add.selection.indices`, including when you also specify a region.
   Special references include editable
   recipes, mechanic parameter schemas, sounds and projectiles. Set `preview: true`
   to receive donor, texture, movement or graphic images, or native sound audio.
3. Plan a kitbash of native pieces that retain useful modelling detail. Custom
   blades, elaborate hilts and fittings can define equipment. Judge the complete
   design rather than applying NPC donor percentages. Call `gear_create` with
   `appearance: blank`, `intent: custom` and `items: [{template, name?}]` to keep
   template data and hidden reference views. Use template appearance for source
   variants. One item creates
   an ordinary project. Multiple items or `set: true` creates a set. Use
   `items: [{projectId, revision, item?, name?}]` to copy a saved item. Include
   `item` when the source set has multiple members. The Creator allocator
   reserves fresh item, model and movement IDs.
4. Read `gear_inspect` and topic-specific `gear_guide` responses. Guides cover data,
   geometry, paint, effects, visuals, animation and examples. Inspect returns item,
   part, passive and layer IDs. Geometry pages retain the original vertex/face IDs.
5. Apply a `gear_edit` plan with the latest saved `revision`. Operations can refer
   to unique names created earlier in the same plan. `dryRun: true` validates the
   complete proposed document without saving it. Pass the same `operations` to
   `gear_preview` to review the unsaved geometry and motion as an inline image.
   Failed batches save nothing.
6. Follow `gear_guide` construction's `logicalWeaponRules` for grip, cutting
   direction, shared axles and clearance. Include `views: ["top"]` to catch
   sideways head alignment. Inspect the inline PNG from `gear_preview`. Review inventory, male and female
   fitting, authored head views, movement and the full visual cycle. The renderer
   uses native rig evaluation and the same texture, particle and motion samplers
   as the client. Equipped-set previews use `equipment` to choose alternatives
   by numeric slot and resolve handedness. A null value leaves that slot empty.
   Choose `bodyStyle: character` for the editor's neutral player body.
   `format: animation` returns continuous animated PNG playback and a bounded
   artifact resource. `role` selects the item's actual idle, walk, run, attack,
   block, death or special. Inspect all applicable roles in both worn views.
   `motion` overrides that selection with a discovered compatible player motion.
   `focusPart` magnifies grip and joins. `body: false` keeps the complete rig and
   hides its geometry. `loop: false` holds a one-shot action's terminal pose.
   Native joints use the client interpolation routine. `durationMs` selects an
   explicit review window up to eight seconds; review longer visual cycles in
   contact sheets at the corresponding `timesMs`. Finish geometry, fitting and
   motion corrections, then use **Paint → Apply palette** across every visible
   model view as the final appearance edit. The paint guide's `finalPass` and
   `presets` cover this step. Review that coloured revision before export.
7. Use `gear_simulate` for the UI's deterministic combat and recovery estimates.
   It uses native preview ammunition where applicable and accepts
   `targetIsPlayer` and `impactMs`. Use `gear_validate` for native model, material, dependency, packet and plugin checks.
8. Call `gear_export` with the current revision for a plugin ZIP and an editable
   project backup. Return the artifact URLs and `reviewUrl` to the user.

Exports also provide a local path, SHA-256 and `gear://artifact/...` resource URI.
MCP clients can retrieve the bytes through `resources/read`. Exporting does not
install the plugin. Import the ZIP through the existing admin Plugins UI, restart
the world and log in again to check the final appearance and behavior.

## Coverage

| Creator task | MCP operations |
| --- | --- |
| Items and gear sets | `gear_create`, `item_add`, `item_copy`, `item_remove`, `document_name` |
| Equipment data | `settings`, with named bonuses and all 24 skill requirements |
| Native/custom shapes | Filtered `part_add`, editable `shape` generators, `mesh`, `part_update`, `part_copy`, `part_remove` |
| Attachments and fitting | `fit_rig`, `part_parent`, joint/bone fields, `generate_views` |
| Face construction | `face_add`, `fill_opening`, `faces_delete`, `connect` with surface, edge, opening, placed and guided joins and optional mirror and cleanup |
| Sculpting | `vertices`, `sculpt` with brush or region selections |
| Painting | `paint`, `palette`, `restore_materials` |
| Construction review | `gear_inspect` with `view: construction`, `gear_compare`, focused/full animated `gear_preview` |
| Special attacks and set effects | `special`, `passive`, nested `patch` operations |
| Native feature rules, sounds, projectiles | Editable imported recipes and the rule/extra-feature schemas in `gear_guide` |
| Animated materials | `visual` with `kind: textures` for native textures, procedural patterns or imported RGBA frames |
| Particles and item motion | `visual` with `kind: particles` or `models` |
| Player movement | `animation` with native motions or saved player-animation dependencies |
| Precise full-project changes | `gear_inspect` with `view: project`, then JSON-pointer `patch` operations |
| Fresh export identities | `reassign_ids` in an atomic edit plan |
| Backups, copies and recovery | `gear_import`, `gear_restore`, `gear_export` with `format: project` |

`patch` allows every editable document field while protecting project/export
identity and template/cache fields. Arrays can be edited, appended with `/-`,
reordered by replacement or removed. Shared Creator validators still apply.

## Revisions, recovery and limits

The visual editor and MCP use the same project files, allocator, validators and
exporter. Unsaved browser drafts stay local. A stale mutation/export returns
`REVISION_CONFLICT`, with the current revision, and cannot overwrite a newer UI
save. Inspect the current project and adapt the plan before retrying.

Use `item_copy.source: {projectId, revision}` to copy gear into an existing set.
The copy has fresh export IDs. If the item has a passive that requires source
set members, copy the full set with `gear_restore` and `copyName` to retain those
links, or update the copied passive in the same edit plan.

The shared project store retains up to eight previous versions and 16 MiB per
project. UI saves and MCP saves contribute to the same recovery history.
`gear_restore` requires the current revision. `copyName` creates an independent
project with fresh export IDs. Explicit project backups remain the durable
editing format.

Generated exports retain at most six files per project and 128 MiB globally.
Expired artifact URLs can be regenerated by exporting the saved revision again.
Projects are never removed by this retention policy.

Native mesh, visual, transport and plugin budgets remain those of the visual
Creator. Tool request bodies allow up to 24 MiB. Previews use diagnostic lighting
and orbit cameras; inventory camera settings and final equipped clipping need a
game check. Combat simulation reports estimates, not executed gameplay callbacks.
Native item templates retain their family behavior. The tools author the data
supported by Creator; new engine mechanics still require code changes.

## Construction and fitting

`gear_guide` with `topic: construction` returns editable component presets and
the kitbash workflow. `gear_reference.selection` filters donor images and paged
geometry together; indices remain in the original donor mesh. Its rig rows show
native labels, bounds and centres. Use native worn sources for weapons so their
hand alignment survives casting and attacks.

`shape` adds or regenerates a component in a chosen model view. Its `spec`
supports profiles along paths, rings, boxes and rounded forms. Worn components
fit the native equipment rig by default. `fit_rig` binds reshaped or transplanted
geometry at its current placement without replacing its shape or paint. It uses
the template's worn joints, or an explicit `source` and `labels`. Fit components
before attaching children, pairing them, connecting boundaries or adding visual
layers. Whole-character flight and joint overlays belong to player animation
authoring; gear-local tracks remain item deformation.

`palette` accepts either `colours` for main/accent/detail painting or `swaps` of
`{from: [native colours], to: hex}` material families. `fromSource: true` matches
original donor colours. Swaps apply atomically, so one recolour cannot cascade
into another. Generated views retain donor identities for later paint recovery.

Construction reports expose donors and open boundaries per model view. Native
openings may be intentional or covered by another piece. Inspect the visible
joins and use connections or fills where needed. `gear_compare` removes paint
and shows the chosen donor at the same scale. Reports guide visual judgement;
they do not block bespoke geometry with NPC composition thresholds.

The main editor exposes **Start gear kitbash**, **Add custom component**,
**Fit to equipment rig**, and **Review joins and movement** in Build. It remains
the human entry point with the same Agent workspace button.

Held-item fitting: after choosing a borrowed player motion, use `gear_inspect view=animation` and `animation_align` with a discovered `motion` or current `role`, `variant`, `position`, `rotation` and optional `pivot`. This moves the whole rigid weapon/shield after the player pose, preserves item visuals and exports to the game. Alignments are per actual sequence and worn fit; fitting a trial does not assign it. Bind worn pieces to weapon group 50 or shield group 161 and keep a rigid grip section outside model tracks. Preview complete clips in both fits. In the UI use Animate → Align held item, pause/scrub, then Move/Rotate gizmos or numeric fields; copy to the other fit and check it.

Regenerating female/inventory views carries visual layers with the geometry and keeps matching part/layer IDs and view-specific settings. Effects are fitted to the regenerated coordinate frames, including after source rotations. Repeat generation after editing male geometry; review the draft and apply it in one undo step. Named orphan effects from older failed generation attempts are reattached where their source is identifiable.

Applying a gear palette from any view updates inventory, both worn fits and head views, including hidden parts. Brush scope still controls local face painting. MCP `palette.parts` includes the matching components in the other model views.
