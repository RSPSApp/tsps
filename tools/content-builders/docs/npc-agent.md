# Custom NPC authoring over MCP

NPC Creator remains the main visual editor. Its **Agent workspace** button saves
and opens the same project for an agent. This worktree exposes NPC tools at
`http://localhost:3891/npc-mcp` and game MCP at `http://localhost:49801/mcp`.

## Kitbash first

A custom NPC should combine substantial native pieces from several donors.
Preserve their modelling detail, fit and slightly reshape the joins, and apply a
coherent paint job. Use generated geometry for minor additions. Both a mostly
generated character and a mostly unchanged vanilla mob fail this workflow.

1. Call `npc_guide` and write a donor plan for body/outfit, head/hair, limbs,
   wings and equipment. Find candidates with `npc_search`.
2. Inspect `npc_source` summary, then `view=preview`. Region names are inferred;
   inspect the actual geometry. A preview with `selection` isolates a region,
   label, colour, bounds or exact face list. `view=geometry` accepts the same
   filters and returns paginated face/vertex indices.
3. `npc_create` defaults to `appearance=blank`, `intent=custom`. Its complete rig
   is hidden. Use `add_part` with a region and/or selection filters to borrow
   pieces directly. `extract`, `delete_faces`, transforms and small sculpt edits
   fit the assembly while preserving donor provenance. Use an explicit template
   variant only when the user requested a variation of an existing NPC.
4. Preserve compatible native joints. `bind` remaps an incompatible piece onto
   the common rig, optionally restricted to returned joint labels. `fit.scale`
   and `fit.position` fit the rig. Rigid accessories can follow a parent. Inspect
   every affected movement. The retained geometry offset rotates with its mapped source joint. Use the native body donor as the common rig where possible. `preserveLabels=true` is for verified matching classic humanoid labels.
   Inspect `npc_inspect view=construction` for new donor cut boundaries. Use a continuous native body under armour so a forearm cut cannot leave the upper arm missing. Fit and connect neck and waist openings, then inspect `rest=true`, `focusPart` close-ups from the front, side and back. Native openings may be intentional or covered by other pieces.
5. Finish with **Paint → Apply palette** across the whole NPC to make the
   kitbash cohesive. Preserve shading and material
   variation. `palette` applies atomic material-family swaps, optionally using original geometry donor colours with `fromSource=true`. Preserve skin, eyes and hair separately from metal and cloth. Inspect coloured previews for native detail, coherent joins and
   the requested style. Use shape generators for small jewellery, trims or
   fittings after the main character is assembled.
6. Call `npc_compare` in clay or silhouette mode against the major geometry
   donors. It defaults to the largest visible contributor, independently of the
   animation rig. `source`, `sourceKind` and `variant` select another donor.
   Shared scale reveals retained outlines; coloured previews establish quality.
7. Configure gameplay and drops. Play every configured role with `npc_preview`
   `format=animation`. It returns an animated PNG resource, timing and motion
   diagnostics. Inspect complete idle, gait, block, each attack and defeat from
   several cameras, including loops, ground contact, grip and recovery. `timeMs`
   provides precise snapshots of problem frames. `movementSource` borrows observed NPC/player movements after checking the full classic transform base. `transition` supplies `blendInMs` and `blendOutMs` for whole-character action recovery. Death cannot recover to idle. `ground_motion` uses selected `parts`, `floorY` and `mode=plant|prevent-penetration` to translate the whole character without pulling seams apart. Review wing folding, cloth and weapon placement during defeat too.
   `npc_validate` must report `exportReady=true` for compilation. Check
   `pluginExportReady` and `exportBlockers` for the review still needed. Construction checks reject a
   majority of authored triangles, fewer than two substantial donor contributors,
   or a dominant vanilla donor. Triangle provenance is a diagnostic, not a
   quality/originality score. A token accessory does not establish donor variety.
8. At the final revision, call `npc_compare`, inspect it, then `npc_review`.
   Name the borrowed pieces, fitted joins, paint and minor details in the five
   review notes. Export requires that revision's comparison, review and ordinary
   preview. Full-timeline evidence is required for every configured role. Any edit
   invalidates that evidence.

The default wander radius applies unless an individual spawn supplies a radius.
Spell effects and damage still need game review; no isolated NPC playtest tool
is currently provided. The export budget reports each clip's stored frames and
encoded bytes. Frame reduction preserves timing within one model unit per
coordinate, and identical clips reuse a sequence without changing gameplay.
Native poses interpolate between keys. One-shot actions hold their final pose;
native death terminal holds are bounded by the configured death ticks. Animated
preview retention is 48 files/64 MiB per project.

## Visual editor

NPC Creator remains the main visual editor, with an **Agent workspace** button.
Build mode leads with the pictured native part library and **Start kitbash**.
**Add minor detail** and **Edit detail shape** expose optional generators.
**Bind selected part** fits native pieces; **Compare with donor** lets the user
select a geometry contributor and record the same design-review notes as MCP.

The design-intent selector distinguishes custom kitbashes from source variants.
The export window shows construction problems, the plugin budget and its largest
motion assets. Use **Review custom NPC** to open any required visual review.
Use **Preview resting model** for a creation with no configured motion. Shape regeneration preserves attachments, placement and poses.

## Edits, units and recovery

Plans are atomic and revision-checked. Set `as` on a new part or attack to
reference it later in that plan. Use `attack:<alias>` for its motion tracks.
Use returned IDs in subsequent calls. `paste_parts` copies a component from
an exact saved source project revision, preserving native meshes, placement,
attachments and equipment rigs. Attacks defined only by the source project
stay with that project. `npc_preview` accepts the same
`operations` array as `npc_edit` and renders the proposed changes. It leaves
the saved project and export review untouched. Use `npc_inspect` with a
`revision` when inspecting pages that must agree.

For exact joins, use the face indexes from `npc_inspect view=geometry`.
`connect mode=surface` opens the chosen patches. `mode=edge` links
existing boundary edges. Supply `sourceHit` and `targetHit` with
`faceId`. An optional `point` selects near a specific edge in assembled
model coordinates. Use `steps` for larger surface patches, `placement`
to keep, move or align the source, and `mirror=true` to join both sides
of compatible geometry. Preview the proposed join before saving it.

Coordinates use native model units, positive Y down and 128 units per tile.
Shape sizes are full extents. Loft station radii are half-width/depth normal to
the path. Rotations use degrees and scales are multipliers. Pose times use 20 ms
steps, up to eight seconds. Combat timing uses 600 ms ticks. Drop weight zero is
guaranteed; positive weights and `emptyWeight` form one weighted roll. `drop_chance` updates the selected weighted row while preserving
the ratios of other outcomes. Use `npc_inspect view=drops` to see custom
probabilities or the borrowed native table.

UI and MCP use the same store. Inspect and rebase on a revision conflict. History
retains up to eight versions and 16 MiB per project. Restore retains the current
identity; `copyName` allocates a new definition, model and movement identity.

`npc://guide` exposes the workflow. Exported ZIP/JSON artifacts have an MCP resource
URI, HTTP URL, local path and SHA-256. Artifact retention is eight files/64 MiB per
project. Export does not install the NPC or change the source cache. Arena phases,
summons, room hazards, dialogue and quests remain host-plugin work.

Continuous PNG previews sample at 25 frames per second or better for supported timelines and sizes, with a bounded pixel budget. Focused crops do not satisfy whole-model motion review. The main editor exposes Inspect seams, action blending and ground contact. Export uses the same compiled poses, reduces interpolation within one model unit per coordinate and compresses pose deltas without losing coordinates. Legacy absolute pose packages still load.

## Native equipment grips

Use `equip` on an item borrowed from a native male or female worn model, with
`actor` selecting the fitted body and `size` controlling scale around the grip.
It restores the native worn orientation while preserving selected donor faces
and their custom paint. Re-equipping on the same body also preserves authored
action poses, timing and sequence overrides. A
complete compatible classic player rig supplies the weapon pivots. The item
inherits the body driver's current and future actions without a second parent
attachment. Native weapon group 50 and shield group 161 use their respective
hand references; `handLabel` can choose another verified group.

Inspect the shaft through the hand during every action, including block and
recovery. Making a staff upright by rotating its rest mesh can break every
native staff movement. Equipment action poses apply around the moving grip
before the native weapon transform. Use those poses to settle the weapon on
defeat. Equip before adding decorations to the item.

## Leaps and flight

Preview the reference using `npc_source view=preview`, `sequence`,
`format=animation` and the desired camera. `view=rig` exposes the actual classic
translation channels. `trajectory` can import a selected translation channel
with a source range, retiming and scale. `close=true` removes end drift;
`airborne=true` clips positive vertical offsets. The resulting editable path
moves the complete character after ground contact. This transfers a trajectory
across different rigs without pretending their joint layouts are compatible.

Use `joint_motion` for native hip, knee, cloth or other pose overlays. Inspect
source group bounds first. Overlays use currently posed pivots, in listed order,
and apply to every fitted part sharing that complete rig. Apply hip motion before
knee motion, and check the resulting joins. `motion.timing` sets speed, phase,
strength and pose interpolation for one action. Global timing remains available
for intentional changes to every action.

The visual editor offers native equipping, whole-character arcs, editable path
and joint keys, and per-action timing. `npc_inspect view=motion` lists configured roles. Supply
`role` and optionally `part` to read the tracks, native sequence, pose keys
and timing overrides. Use `clear=true` on `ground_motion` or `transition`
to remove an override, and `timing=null` on `motion` to inherit timing again.
Review anticipation, actual foot lift,
wingbeat timing, apex posture, cloth follow-through and landing. Ground contact
must not pin an airborne path to the floor. Check the grip at takeoff, apex and
landing, then recheck every existing action. Large native previews support up to
480 pixels and retain bounded sampling at 25 frames per second or better over
the supported eight-second timeline.
