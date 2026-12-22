# Clue capacity and scroll cases

`ClueCapacity` owns the shared capacity and case state for all six tiers.
The old beginner minor/major attribute names are retained for existing saves.
Before X Marks the Spot, the receipt limit is one; afterward the combined
scroll/box/vessel limit is two plus consumed minor, major and Mimic bonuses.
The Mimic bonus applies to every tier, including beginner on free worlds.
Members cases cannot be opened on free worlds.

Box opening checks active clues in inventory, every bank tab, graves, Death's
Office and the implemented item retrieval services. The generic
`item-retrieval:items` query returns `{itemId, amount}` records from each storage
owner without changing that storage. Current owners: Zulrah, Nightmare, Yama,
Theatre of Blood and Hespori, and what Desert Treasure II's jailers took until
their chest gives it back.

An opened box swaps one box for the tier's clue scroll and shows that clue in an
item box (objectbox) reading "You open the clue box and find a clue scroll
inside!", with the same line copied to the chat as a message-box line. Live
recordings show this on normal and Leagues worlds; the Wiki gives
no wording for it. The Wiki confirms the already-have-a-clue refusal. The
full-inventory refusal, "The clue box refuses to open - you don't have enough
space for a clue.", is recorded (rsprox 243/960002, tick 569).

The capacity counts clues of a tier in any form: carried, banked, and waiting
in loot the player has won but not taken. Each place with such loot answers
`treasure-trails:unclaimed`: the Doom of Mokhaiotl's pile (the run's and the
lobby chest's), the chests of the Tombs of Amascut, the Theatre of Blood, the
Chambers of Xeric (and its private storage) and the Fractured Archive, and a
harvested drift net. The Gauntlet's reward is rolled as its chest is opened, so
none waits there. A shade chest without room keeps its roll, and a clue in it is
asked about only as the chest opens, so it takes no place until then. Ours: no
source says whether waiting loot counts.

Vessel opening reserves every output before consuming the clicked nest, bottle
or geode. Outputs have no metadata: a tagged box stack needs a separate slot,
and a matching stack must have capacity below the item limit. A nest also
needs room for its empty-nest output on members worlds. Reservation counts the
slot freed by consuming a single vessel, and rechecks the clicked source after
quest/storage callbacks. Failed reservation preserves the complete inventory.

Low or High Level Alchemy on a clue scroll (any tier; the clicked form, not a
scroll box, bottle, nest or geode) asks first: the clue in the item box with
"Wouldn't you rather solve the clue?" on its own, the same line in the chat,
then a "Clue scroll (<tier>)" menu of "Proceed to cast <spell> on it." and
"Cancel the alchemy spell."; proceeding alchs it as any untradeable item
(rsprox captures, recording 1000473, ticks 21505-21508, a hard clue). It
listens to `magic:alchemy-warning` and sets `box`, the question shown in place
of the untradeable line and "Really cast ..." line. Ours: it asks whatever the
All Settings untradeable alchemy row says, and on every tier although only a
hard clue was recorded.

Custom events:

- `treasure-trails:scroll-boxes`: `{player, unlocked, capacity:null}`, asked by the plugin
  itself after the X Marks the Spot check; a listener may set `unlocked` or a `capacity` of its
  own (a league's tier passive: every clue a box, without a limit).
- `treasure-trails:capacity`: `{player, tier, capacity:null}`.
- `treasure-trails:can-receive`: `{player, tier, allowed:null}`, with an optional `pending`: clues
  of the tier already won in the same reward (a drift net's), counted towards the cap.
- `treasure-trails:unclaimed`: `{player, items:[]}`; a listener adds the player's waiting loot, as
  `{id or itemId, amount}`.
- `treasure-trails:clue-item`: `{player, itemId, box:false}` resolves a reward
  into its post-quest box, without granting it.
- `Award.ClueCapacity.js` asks both for a source that rolls its own clue: the box or scroll to give,
  or null (after `treasure-trails:missed-clue`) at the cap; a source may give the missed line itself later. A source asks as it rolls the reward, so a
  raid's chest holds the box: live's cap line comes on the tick the Chambers of Xeric end (rsprox
  239/930011 tick 4032), and the Tombs of Amascut's chest inventory holds it (234/03280).
- `treasure-trails:open-vessel`: an item-action event; recognized requests are
  handled even when the clicked item is stale.
- `treasure-trails:case-eligible`: `{player, itemId, eligible:null}` excludes
  consumed cases and copies held in inventory or bank.
- `treasure-trails:milestone-rewards`: `{player, completed, milestones, drops, handled:false, error:null}`
  adds eligible canonical milestone rows. It does not invent reward thresholds.
  The service sets `handled` even when no case is eligible; callers can preserve
  their casket if the service is missing or reports an error.

Ground transfers use generic core events shared by walking pickup and Telegrab:

- `ground-items:take`: `{player, groundItem, source, itemId, amount, discard:0,
  allow:true, error:null}`. `source` is `pickup` or `telegrab`. Policies may
  reduce `amount`, refuse the transfer, or explicitly discard part of the
  uncredited remainder; quantities must be integral and bounded by the source.
- `ground-items:taken`: `{player, groundItem, source, itemId, amount, discarded}`
  reports actual inventory credit after the source has been updated.

The capacity plugin counts every inventory/bank clue form of that tier and
applies the persisted case upgrades to both transfer paths. At capacity it
refuses another box. Below capacity it credits the available capacity from an
oversized box stack and destroys the excess, using the dedicated Scroll box
page's singular/plural messages after a successful transfer. A full inventory
that cannot accept a matching stack preserves the whole pile and produces no
destruction message. Legacy clue forms respect the same combined limit but
do not acquire box-specific excess-destruction behavior. An active clue scroll
also excludes a second active scroll of that tier, including one held in
graves, Death's Office or an implemented retrieval service; box capacity does
not increase the number of active scrolls.

Core rechecks source identity, quantity, metadata, owner, state, location,
private area and visibility after preparation callbacks, then recalculates
inventory capacity. Reentrant transfers are blocked for the same pile or
player until completion callbacks finish. No inventory credit means no
discard and no completion event. Walking-only quest hooks and spell timing
remain separate.

Item IDs and case varbits come from the installed cache's named identifiers.
The thirteen consumed flags are registered for persistence and sent on login.
The case-eligibility query is available for Mimic reward integration; this
standalone change does not alter Mimic payouts or acquisition.

## Clue juggling

`Juggling.ClueCapacity.js` lets a player keep clues on the floor while they
work on another of the same tier.

- **An hour on the floor.** A clue scroll, challenge scroll or Mimic the player
  drops lies 6100 ticks (61 minutes), the owner's alone, never turning public.
  Live sends it as `despawn=6100, ownership=self, neverturnpublic=true`
  (rsprox 91: beginner, ticks 14074, 14319 and 14356; rsprox 1768: master,
  tick 12943), and a stack re-sent later counts down to the same tick.
  Picking it up and dropping it again starts a new hour. The update
  "Miscellaneous Quality of Life Changes" (6 March 2024) made it so for clues a
  player drops; drops from NPCs are unchanged, and scroll boxes keep the
  ordinary timer (Jagex on "Stackable Clues are here!"). Challenge scrolls and
  Mimics are from Wiki Guide:Clue Juggling, with no recording. The drop policy
  sets these through the drop event's `ground` options; the Wilderness still
  shows a drop at once.
- **Paused while logged out.** Wiki Guide:Clue Juggling: "Logging out pauses
  the timer". The Wiki's beginner clue page says instead that the timers reset
  at a logout; no recording shows either.
- **Steps done are the tier's.**
  - A new clue (from a box, a vessel or the floor) sets them back to 0, for the
    tier's clues on the floor too, as soon as it is obtained. Normal-world
    recording, rev 243, 17 December 2026 (local capture): an elite clue reads
    "You have completed 1 step on this elite clue scroll." (tick 241) and is
    dropped (251); a scroll box is opened (253); the new clue reads 0 steps
    (264), and so does the first one once picked up again (276). Wiki
    Guide:Clue Juggling says the same.
  - Recorded difference: in rsprox 91 (Leagues V, rev 227) a beginner clue
    fresh from a box read 2 steps (tick 14364). That is a league world, from
    2024, so the normal-world recording and the Wiki are followed.
  - A step counts for the tier's clues on the floor as well, and a casket sets
    them back to 0 (Wiki Guide:Clue Juggling, no recording). A clue keeps its
    own length, so one at its last step ends on its next.
  - `treasure-trails:clue-gained` {player, tier} tells the runtimes to start a
    new clue's trail, so a box's clue arrives as its step's own item (ticks 117
    and 253). They answer with `treasure-trails:trail-started` {player, tier},
    and send `treasure-trails:step-done` {player, tier, completed, casket}
    after each step.
- **Not done.** Dropped clues do not survive a server restart, as no ground
  item does (the Wiki says live keeps them through a system update). There are
  no other worlds for them to follow the player to.

Verification: `node --test tests/clue-juggling.test.cjs`.

Sources checked23 October2026:

- [Treasure Trails](https://oldschool.runescape.wiki/w/Treasure_Trails)
- [Scroll case](https://oldschool.runescape.wiki/w/Scroll_case)
- [Scroll box](https://oldschool.runescape.wiki/w/Scroll_box)
- [Mimic scroll case](https://oldschool.runescape.wiki/w/Mimic_scroll_case)
- [Clue geode](https://oldschool.runescape.wiki/w/Clue_geode)
- [Clue nest](https://oldschool.runescape.wiki/w/Clue_nest)

The dedicated Scroll box page distinguishes refusing a pickup at capacity
from destroying excess in an oversized stack below capacity. The general
Treasure Trails page has conflicting wording about destruction at capacity;
this implementation follows the dedicated page's detailed distinction. The
legacy-clue refusal message follows the Treasure Trails page.

This is an incremental parity change. Drop-warning settings, unsupported clue
routes, other-tier milestone awarders and Mimic acquisition/remaining tertiary
rules remain pending. Do not describe this as
complete Treasure Trails or Mimic parity. No generated reward artifact is edited.

Verification: `node --test tests/clue-capacity.test.cjs
tests/ground-item-transfer.test.cjs tests/ground-item-policy.test.cjs`.
Regressions use the real cache, Inventory,
PlayerSave round trips and actual skilling/vessel handlers; no live account.
