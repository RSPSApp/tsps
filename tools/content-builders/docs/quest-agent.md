# Quest authoring over MCP

Use `quest_guide` before building a quest. The human editor and MCP tools read and
write the same projects. The game MCP registers the quest tools when ContentBuilders
is enabled. Creator also exposes `/mcp` and `/quest-mcp` on its assigned local port.
Quest authoring, native animations, validation, export and playtesting work with
Animation Creator disabled. Saved animation references are optional.
Quest uses the saved animation provider for search, preview and test playback
when one is available. Scene previews bind the clip to the quest actor's model
and scene equipment.

## Build and review

1. Discover assets with `quest_search`. Use `kind:location` for named places and
   `quest_reference` with `kind:world` for native tiles, collision and existing NPCs.
   Use returned IDs for appearances and targets. A character's name is independent
   of its appearance. `source:private` creates a quest character for each player.
   Use `kind:music` to find tracks in the running world and `kind:portrait` in
   `quest_reference` to inspect an NPC's native dialogue expression.
2. Call `quest_create` with a name and ordered `operations`. A `character` followed
   by `start` defines the giver and opening conversation. The accepting response
   needs `accept:true`; declining can simply end the conversation.
3. Add steps with `step`, then tasks with `objective`. Tasks in one objective group
   start together unless their `after` list names prerequisite tasks. Connect the
   group's output after all tasks finish. A `branch` has separate response outputs.
4. Inspect with `quest_inspect`. `view:project` returns the complete document.
   Use collection views such as `items` or `cutscenes` with `target` to read one
   entry and its references. Pass a revision returned by `view:history` as
   `version` to inspect a previous save. Keep the current revision for edits,
   previews, validation, exports and publishing.
5. Review `quest_preview` images and structured routes. For scenes, request several
   ticks. Use native playtesting to assess camera framing, fades, audio and dialogue
   input. The raster scene image shows native actor meshes and authored placement.
6. Run `quest_validate`. Resolve errors, review warnings, then use `quest_playtest`
   to test acceptance, denial, every branch, objective completion and interrupted
   scenes. It creates a disposable native player with a one-use `gameUrl`. The
   snapshot identifies the loaded project and revision. Use the session ID and
   exact loaded revision to resolve component names, or use component IDs with
   the session ID alone. Teleport accepts either a quest entity or an exact tile.
   Close the session with `operation:stop` when finished.
7. Export the reviewed revision with `quest_export`. The plugin ZIP has a download
   URL, checksum and readable `quest://artifact/...` resource. `format:project`
   exports editable JSON. Installation and restarting the world are separate actions.
8. When the user authorizes publishing, use `quest_publish` with the exact revision
   and `confirm:true`. Set `reviewedWarnings:true` after reviewing any warnings.
   It installs the quest in the local world and reports the restart requirement.
   Check `quest_inspect` with `view:publication` for the last published revision.

An edit plan is atomic. If one operation fails, the saved revision stays unchanged.
`dryRun:true` reviews a plan without saving. On a revision conflict, inspect the
latest project and reconcile the human's edits. `quest_restore` can restore history
or create an independent copy; `quest_import` allocates new private identities.

## Common plans

Read the current `quest_edit` input schema for complete operation fields. IDs,
unique names and aliases created earlier in the same plan can address components.
`opening` addresses the starter conversation, `start` its accepted output, and
`complete` awards the quest's completion rewards. `after:detached` leaves a step
unconnected until a later `connect` operation.

For parallel kill and production objectives:

```json
[
  {"type":"step","kind":"objectives","name":"Help the village","after":"start","alias":"tasks"},
  {"type":"objective","step":"tasks","kind":"kill","target":"<discovered NPC ID>","quantity":5,"alias":"goblins"},
  {"type":"objective","step":"tasks","kind":"produce","target":"<discovered item ID>","skill":"SMITHING","quantity":5,"alias":"swords"},
  {"type":"objective","step":"tasks","kind":"location","name":"Return to the forge","location":{"x":3189,"y":3425,"z":0},"after":["goblins","swords"]},
  {"type":"connect","from":"tasks","to":"complete"}
]
```

Replace placeholder asset IDs with search results. Production objectives count
actual skill output; buying or collecting the item does not count as production.
Hand-ins use `kind:item-npc`, a character or target, an item and a quantity. Use
`itemRef` for a quest item ID, unique name or alias. Set `onTalk:false` to make
the player use the item on the NPC.
Use `kind:item-object` to use an item on a placed object, `kind:item` for an
inventory option, or `kind:event` to listen to a named host plugin event.

## Requirements and denial

The `requirements` operation accepts skill levels, completed quest keys, quest
points, combat level and carried items. Its `denial` object controls `check:accept`
or `check:talk`, speaker, expression, text and whether to list missing requirements.
Each requirement can override the denial with `denialText`.

Skills use base levels unless `boostable:true`. `when:progress` lists a later
requirement without blocking acceptance. Apply a skill condition to the later
interaction if it must be enforced there. Dragon Slayer I's quest-point gate and
The Knight's Sword's later, boostable Mining requirement illustrate the distinction:

- https://oldschool.runescape.wiki/w/Dragon_Slayer_I
- https://oldschool.runescape.wiki/w/The_Knight%27s_Sword

## Cutscenes

Attach a scene where the story requires it. A `step` with `kind:cutscene` creates an
automatic scene step; `scene` configures its location, cast and cues. `attach_scene`
can attach an existing scene after an objective, dialogue line, response or quest step.
Inspect `cutscenes` to review every attachment and the next step.

Scene actors are temporary copies. Give each a position and facing, and separate
actors from quest characters already at that tile. Actor facing is 0 south, 1 west,
2 north or 3 east. Native animations use a discovered sequence ID. Optional saved
animations use `animationProjectId`, resolve at export, and declare the required
animation plugin. Private playtests stage those dependencies automatically.

Cue `tick` is an earliest start in 0.6-second game ticks. Cues at the same tick run
together. A blocking wait postpones overdue later cues without adding its duration
again. Dialogue waits for input; player walking waits for arrival. Those actions can
extend the scene beyond its nominal duration. Fade `text` is `in` or `out`.
A `dialogue` cue freezes the logical scene clock by default until every native
page and response has been continued. The next cue keeps its remaining tick gap;
reading time never makes future cues overdue. Use `pauseScene:false` with
`timing:tracks` to keep background action moving while the conversation is open.
Scene completion still waits for its final Continue. Already-started native walks,
idle animations and client camera glides can settle while the clock is held.

Use `caption` for a timed native chatbox: `{type:'caption',tick:0,actor:'Mara',
text:'Watch the gate.',duration:4,speaker:'actor',expression:'thinking'}`.
`speaker:'narrator'` uses the native statement box. Continue is hidden and disabled;
the clip expires on scene ticks. `say` is timed overhead speech. Interactive
conversations take priority if a caption overlaps. Separate conversations around
timed sections, or use a dialogue line's actions for staging after its Continue.
Human Play timing previews conversation lines/choices and timed captions; use the
native playtest for exact font wrapping, effects and conditional responses.

Interrupted automatic story steps retry on login or NPC interaction. Interrupted
objective action chains preserve consumed items and completed action effects.

OSRS patterns used to review the workflow:

- [Romeo & Juliet](https://oldschool.runescape.wiki/w/Romeo_%26_Juliet): potion
  delivery and later dialogue trigger scenes within the story.
- [The Restless Ghost](https://oldschool.runescape.wiki/w/The_Restless_Ghost): using
  the skull on the coffin triggers the finale before completion.
- [Demon Slayer](https://oldschool.runescape.wiki/w/Demon_Slayer): a dialogue vision
  and an area-triggered scene lead back into gameplay and combat.
- [Recipe for Disaster](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Another_Cook%27s_Quest):
  room entry triggers a private cast with camera shots and actor movement.

## Advanced content

`entry` creates or updates events, flags, areas, quest items, journal rows and other
components. `quest_guide` with `topic:advanced` returns default rows and the supported
triggers, actions and conditions. `patch` changes any editable project field using
JSON pointers; array entries accept indices or stable IDs. Project/cache identities
are protected. New gameplay systems or bespoke minigame interfaces use host plugins
and namespaced quest events.


## Timeline staging

The human cutscene workspace has separate camera, movement, animation, dialogue,
audio and effects tracks. Moving a clip changes its `tick`; trimming supported clips
changes `duration`. Scene `timing:tracks` lets walking overlap other tracks. Legacy
scenes keep their existing scheduling until edited. Interactive dialogue still waits
for input. Walking and staged death can extend the scene until their work finishes.

Camera cues accept `motion:cut|linear|ease|arc`, `duration`, and `cameraEnd` with
`x,y,height,lookX,lookY,lookHeight`. An arc can use a `cameraControl` point with
`x,y,height`, or an automatic bend with `arcHeight`. `lookActor` keeps a named actor
in frame. The editor exposes start, target, end and curve points as 3D gizmos.

Use `equip` with `actor`, `item` or `itemId`, and `equipmentSlot`. `unequip:true`
removes that slot. NPC equipment uses native worn models; `hideModels` can replace
an existing prop. Player changes are cosmetic and restore on scene cleanup. Actor
outfits should be checked in preview, especially on non-human rigs.

An `attack` cue takes `actor`, `targetActor`, `damage`, `hitDelay` and optional
`kill:true`. It uses native attack animation and hitsplats. `death` plays the native
death animation on a temporary actor. Staged combat does not produce XP, loot or
quest kill events, and scenes cannot kill the player. Both cues are available through
`scene.cues` in semantic plans; actor names resolve to returned stable actor IDs.


## Dialogue reference evidence

The dialogue audit used the local quest implementations and their documented
transcript/capture references. Fresh public Wiki raw requests returned HTTP 403;
this was not a new live OSRS playthrough.

- Observatory Quest's camera tour is split into Continue checkpoints. Its source
  records RSProx capture `20261110T110141-5ab63b4`, revision 242, ticks 1402–1588.
  Title boxes and multi-line dialogue hold the next camera segment.
- Romeo & Juliet pauses its crypt transcript while timed camera shots or Romeo's
  walk play, then resumes the clickable conversation.
- Recipe for Disaster pauses the feast transcript while actors stage, then resumes.
  Its source explicitly identifies the feast framing as authored from Wiki stage
  directions, with no live feast capture.
- The Restless Ghost's release uses a timed chathead box with Continue hidden,
  overhead speech and camera/projectile action before completion.
- Demon Slayer's vision interleaves transcript checkpoints with scripted action.
