---
quest: Dwarf Cannon
key: dwarf_cannon
status: passed-with-issues
tested: 2026-12-06
tester: agent
model: claude-opus-5-5
commit: 940d547efe215c7c39ad1efd7768cd1fda4f6e50
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Dwarf Cannon

The latest run is scripted and unwatched: [route.cjs](https://github.com/RSPSApp/tsps/blob/main/docs/quests/dwarf-cannon/route.cjs) plays the whole quest over the
agent MCP from a fresh account, checks Quest Helper's step before each leg and the stage after
it, and finishes with the rewards, a repeat talk and a relog. It passed from stage 0 to 11 with
no quest code changes; the cannon puzzle now follows Quest Helper's own steps. Still open: the
helper's once-per-scene `unavailable`, the `travel_to` no-route near the log balance, and the
unhandled Catherby Rocks shortcut on the way to Nulodion.

To re-run it (needs the Quest Helper bridge and a server with `AGENT_MCP=1`), from `server/`:

```bash
ROUTE_PASSWORD=<any> NODE_PATH=$PWD/node_modules node ../docs/quests/dwarf-cannon/route.cjs \
  --mcp http://127.0.0.1:<AGENT_MCP_PORT>/mcp --player <fresh account> [--from "<step>"]
```

On a failure it prints the step, the helper's step and the stage, and the `--from` to resume
with on the same account once the cause is fixed. `--from` and `--to` must name a step (the
script lists them otherwise). Step 12 saves the pre-completion observation to `--checkpoint`
(default: a per-account file in the system temp directory), so a resume at "13 rewards"
measures the reward against it; without that checkpoint it stops and asks for a resume from
step 12.

The script tests the server's quest logic, not the client UI: it sends the clicks a client would
send, so a client that fails to offer or send a click (see #1963) is not caught. Quests with
custom interfaces still need a check in a real client.

## Live behaviour (rsprox captures)

From local recordings 1001565 (rev 241, the whole quest), 1001618 (rev 241, start to the railings) and
1002239 (rev 242, start to Lollk). Ticks below count from the action that starts each step.

**varp 0 (`mcannon`)**, the saved stage:

| Value | Set when | Recording, tick |
| --- | --- | --- |
| 1 | Lawgof's "That's the spirit!", after the player's "Sure, I'd be honoured to join." | 1001565 4717 |
| 2 | Lawgof's "Excellent! I have two men there" in the railings report (all six fixed stays 1) | 1001565 5054, 1002239 2205 |
| 3 | climbing the watchtower's top ladder (`mcannonladder`), where the remains multiloc shows | 1001565 5087, 1002239 2246 |
| 4 | the continue of the remains box ("You give the Dwarf Captain his subordinate's remains...") | 1001565 5146 |
| 5 | entering the goblin cave (`mcannoncave`, the crawl to 2620,9797) | 1001565 5240, 1002239 2365 |
| 6 | "You untie the child." | 1001565 5291, 1002239 2416 |
| 7 | "The Dwarf Captain gives you a tool kit." | 1001565 5474 |
| 8 | the gear, with "Well done! You've fixed the cannon!..." | 1001565 5493 |
| 9 | the close after the player's "Okay, I'll see what I can do." (Okay then, just for you!) | 1001565 5566 |
| 10 | "The Cannon Engineer gives you some notes and a mould." (a two-item box) | 1001565 5665 |
| 11 | completion | 1001565 5895 |

Saves from before this numbering (internal 2 = railings unreported, 3 = reported, 5 = Lollk found, 6 = toolkit)
move once at login (`dwarf-cannon:stage-schema`): 2 to 1, 3 to 3 with the remains carried or 2 without, 5 to 6,
6 to 7.

**Chat animations** (seven rsprox.com recordings, revisions 241 to 243; their ticks are in
`dwarfcannon/data/chat-animations.json`). Live sends every line with its own head animation, and the same words can differ
between talks: the player's "Hello." is 588 before the quest and 567 with the remains; "Okay, I'll see what I can do." is
567 with the toolkit and 588 when agreeing to see Nulodion. So they are kept by transcript variant. The recordings agree
on every line they share. 59 of the page's 133 spoken lines have no public recording in their own talk (a lost toolkit, notes or mould, a full
pack, talks between steps) and keep the default. "I've fixed all these railings now." is recorded only as the last railing is
fixed (567: 59a6ff70e49b49f29d121f34b536292e t2646, 483e34495bdf4903bddcc1b51892195c t3432); wherever else ours says it, 567 is inferred. So are the heads of Lawgof's
rescue instructions when he repeats them at stages 4 and 5.

**Railings.** "This railing is broken and needs to be replaced." is a message box. Its continue sends "You
attempt to replace the broken railing..." (the Wiki transcript spells it "repalce"; we keep the Wiki), then
`mcannon_hammer_anim` (4190) with sound 2721 two ticks later, and the outcome two ticks after that. Success
sets `mcannon_railing<n>_fixed` (2240-2245) and takes a railing; railing 6 also sets `mcannon_taken_corpse`
(2246), in all three recordings, whichever railing is fixed last. Each failure pairs one message, one cry and
one effect, the same in all three recordings (counts over the three):

| Message | Cry | Effect | Then |
| --- | --- | --- | --- |
| Your arm is getting tired. | Urrrgh! | Crafting -1 | swings again 4 ticks later (4 of 5) |
| You cut yourself on the rusty old railing. | Oooch! | 1 damage | stops (4 of 4) |
| You accidentally crush your hand in the railing. | Ow! | 2 damage | stops (9 of 9) |
| You wrench your back trying to handle the railings. | Gah! | Strength -1 | swings again 4 ticks later (7 of 7) |

One of sounds 518-521 (delay 20) comes with each failure; on a hit live sends a second one with the hit splat, its ordinary player-hit sound, which this server doesn't send for any hit. The success chance is the Wiki's ("Railing", from
Mod Ash): Crafting only, 24% at level 1 to 59% at 99 (low 60, high 150 of 256); each failure is one of the four
at 25%.

The fence's unbroken parts (`mcannon_dwarf_railing_fixed`, 15601) answer Inspect with the player's "This part
of the railing seems fine." (chat_right, chatneu1), and nothing else (1001618 tick 3397, varp 0 = 1, with railings 2-6
already fixed). The one recording doesn't vary the stage, so every stage gives the same line.

**A fixed railing.** Inspect says "I think I've already fixed this one." (chat_right, chathap1 567), with other railings
still broken (rsprox.com c35b54b017f44af5bd22eb63602ba855 t1999-2000 and t2041) and with all six fixed
(59a6ff70e49b49f29d121f34b536292e t2647-2648, 483e34495bdf4903bddcc1b51892195c t3433). The Wiki transcript gives "I've fixed
all these railings now." there; live says that once, as the last railing is fixed (59a6ff70 t2646, 483e3449 t3432), with
head 567. After the report to Lawgof, and for
a railing used on a fixed one, there is no public recording, so both keep the Wiki's line.

**The remains.** Take plays the player's "I had better take these remains." first; the remains go into the pack,
and off the floor for that player (a `loc_del`), as the line closes. No chat message.

**Lollk.** The search: "You search the crate..." with `human_pickupfloor` (827); 3 ticks later "Inside you see a
dwarf child, tied up!" with `human_pickuptable` (832, delay 30); 2 ticks later "You untie the child.", varp 0 = 6,
and Lollk (5190) appears at 2571,9851 facing south saying "Hooray!" as his first line opens. With "The dwarf child
runs off into the caverns." he walks to 2570,9851, 2569,9850, 2568,9849, 2567,9848 and is gone the tick after.

**The mud pile.** `human_reachforladder` (828) two ticks after the last step up to it, and the move to 2623,3391 a tick
later (rsprox.com 835c79e45b2b4b4780a9079678645039 t5358-5362, a1f3b1aef1b04ca39ea2dc302b13ceec t2856-2860). Both walked up to
it; from a standing start there is no public recording, and ours climbs a tick after the click.

**The repair puzzle** (IF1 409). A tool click sets its `mcannonmulti_tool<n>` varbit and the selected model; it
stays selected after it is used. The spring set without the safety plays `mcannon_interface_gun_attach_spring`
(3202), the safety with the spring `mcannon_interface_gun_safety_off_with_spring` (3198), the gear with both
`mcannon_interface_gun_work_with_spring` (3205), and the interface closes 4 ticks after the gear. The recording
did the spring first, then the safety, then the gear.

**Lawgof looks at the cannon** (rsprox.com a1f3b1aef1b04ca39ea2dc302b13ceec t2986-2999,
835c79e45b2b4b4780a9079678645039 t5506-5521, 59a6ff70e49b49f29d121f34b536292e t3150-3172). With "That's fantastic, well
done!" he walks at the cannon (2563,3461), a tile a tick with the first on the line's own tick, and stops where it is in
the way, at 2565,3461 (a1f3b1ae). The line's continue closes the chat, and "Well I don't believe it..." opens 3 ticks after
the close, wherever he is by then; a player in his way keeps him where he is (835c79e4, 59a6ff70). His goal is inferred.
An NPC talking to a player beside it stands still, so for this walk the quest lifts that hold and his wandering, and puts
both back at the verdict or as soon as the player has left the talk.
Ours: a player who leaves their tile during the look has left the talk, and starts it again from "Hello again."; he stops
where he is. Another player's Talk-to stops him too, and he turns to them; while another player has him, he doesn't set off.

**Still different on his walk.** Live won't let an NPC cut a corner past a tile a player stands on, so in
eb578e8de56041d48c724740d2af2a04 (t990) and f2d78b6760e1404bb83717557c94b738 (t6877) he goes round the player, in the second
to 2563,3460, below the cannon. `MovementQueue.canWalkTo` lets our NPCs cut it, so from the same tiles ours takes a shorter
way and ends at 2565,3461. That is shared code and not changed here.

**His wander range** is the default, 5 tiles. In seven recordings (3,376 ticks with him in view: 59a6ff70 743, 835c79e4 638,
eb578e8d 499, a1f3b1ae 493, c35b54b017f44af5bd22eb63602ba855 381, 483e34495bdf4903bddcc1b51892195c 354, f2d78b67 268) he is
never seen more than 2 tiles from his spawn (2567,3460) outside the walk to the cannon. That is a largest distance seen, not
a known value, and short of the 5,000 idle ticks `docs/npc-spawn-captures.md` asks for, so it is left open.

**Completion.** Lawgof takes the notes and the mould (the Wiki's "Ammo mould" agrees), and every quest varbit
(2235-2246) goes back to 0, so the railings show broken again. The scroll shows the toolkit and four lines:
"1 Quest Point", "750 Crafting XP", "Ability to use a", "Dwarf Multicannon".

**The scroll's model** is the toolkit at zoom 400, placed at 78,128 (`if_setobject` and `if_setposition` on 153:5), in the
five recordings read to the end: rsprox.com eb578e8de56041d48c724740d2af2a04 t1284,
a1f3b1aef1b04ca39ea2dc302b13ceec t3286, 835c79e45b2b4b4780a9079678645039 t5895, 59a6ff70e49b49f29d121f34b536292e t3461 and
f2d78b6760e1404bb83717557c94b738 t7215.

**Recorded differences kept as the Wiki has them.** Dialogue wording: "The Black Guard? What's that?" (live
"The Black Guard, what's that?"), "seems to have stopped" (live "seem"), "Please traveler" (live "traveller"),
"It fires mould?" (live "It fires a mould?"), "Select an Option" (live "Select an option"), "You search the
crate.." in the Lollk variant (live "..."), and "repalce" above. The no-hammer line was not recorded (the
player had one).

**Ours (no source):** the post-quest Inspect of a railing (now shown broken again) keeps the player's "I've fixed
all these railings now."; a railing used on a broken railing is an Inspect; the gear before the safety and spring
does nothing; a later search of the crate is "You search the crate but find nothing."; Lollk leaves after 100 ticks
if the talk is abandoned before he runs off; the crate also works at varp 0 = 4 (a save migrated inside the cave).

## Findings

Newest first.

- **resolved (#7705)** The Catherby agility shortcut Rocks (62423, 2867,3428, 68 Agility) did nothing on
  Climb: the loc had no handler, but the travel data lists it, so `travel_to` between Lawgof and
  Nulodion stalled there. Not quest code; the 2026-12-06 run used a Falador teleport tablet to get past.
- **fixed** #1963: the X on the cannon repair interface (IF1 409, component 11, buttonType 3)
  did not close it. The client now closes the modal on an IF1 buttonType 3 click
  (`handleWidgetActionCloseButton`).
- **not reproduced** #1963: "tool selection does not work". The server recovered from seven
  wrong orders (gear first, pliers on the spring, a part with no tool, spring before safety,
  switching tools, the same tool twice) and the correct clicks still repaired the cannon; in a
  real client the repair worked both in order and after a wrong order first.
- **not a bug** #1963: railings "autofix" when spammed. Each Inspect is an attempt that
  succeeds at random, as on the Wiki ("It may take several attempts"); a new click replaces the
  pending attempt, so spamming does not stack rolls (six clicks: five attempts started, one
  resolved).
- **fixed** Railing repair failure: now the Wiki's four effects (1 or 2 damage, Crafting or Strength
  -1), each with the message and cry the captures pair it with; see "Live behaviour" above.
- **fixed** Headless Quest Helper did not see the cannon repair interface (IF1 409): its
  puzzle steps need `WidgetPresenceRequirement(McannonInterface.ROOT_RECT0)`, but the server's
  snapshot (`Snapshot.QuestHelper.js`) only lists widgets that have text, so the helper stays on
  its blank "use the toolkit" sub-step while the interface is open. Shared helper integration,
  not quest code; a browser client sends its own widgets.
  The snapshot now also lists the open modal's root component (409:0), so the helper (whose puzzle
  check is on component 0; checks on other components still need text) gives
  "Click the pliers and use it on the safety switch at the bottom." and the route follows it.
- **open** Headless `quest_helper` returns `unavailable` once after moving into a new scene
  (`MISSING_STATE` for 5-104 `objectDefinitions`); the next call is `active`. Headless request
  filling (`Requests.QuestHelper.js`) answers varbit requests only. Shared helper integration.
- **fixed** Railing repair timing and chance: from the captures and the Wiki's Crafting-based chance
  (see "Live behaviour" above), replacing the unverified 5-tick, 50% attempt.
- **fixed** The watchtower's Dwarf remains (loc id 0, `mcannonremains_multiloc`) never showed:
  the client treated loc id 0 as "no loc". Overrides now mark a removal with their own value.
  Take plays the transcript's "I had better take these remains." Covered by client unit tests,
  not yet checked in game. The remains now show from varp 0 = 3 (the tower's top ladder), as live.
- **open** `travel_to` returns `no-route` (with no reason) right after the goblin-side log
  balance, around (2600–2601, 3477), in both directions between Lawgof and Nulodion. On
  2026-10-30 it did not recover; on 2026-11-03 the next call routed on each time. Not a quest
  bug; recorded for the travel tool.
- **verified (capture)** The repair also works spring first, then safety, then gear (1001565).
- **verified** The cannon repair order: the Wiki walkthrough gives pliers (2nd tool) on the
  safety switch, the hooked tool (3rd) on the spring, then the toothed tool (1st) on the gear,
  and Quest Helper `06da90f` encodes the same pairing with the gear last. The plugin completes
  on the gear once safety and spring are set. Whether live OSRS rejects spring before safety is
  unverified.
- **fixed** The goblin cave entrance was claimed by Land of the Goblins, which moved the player to
  (2617, 9797) at once; it is now LocTeleports' captured crawl to (2620, 9797).
- **fixed** The goblin cave mud pile landed the player at (2622, 3395), but the transport data
  gives (2623, 3391). Corrected in the plugin's exit tile; re-tested by climbing the mud pile,
  which landed at (2623, 3391).

## Runs

### 2026-12-06 · agent · claude-opus-5-5

- **Start:** fresh account; the route's declared setup (`::master`, `::maxgear melee`, `::tele` beside
  Lawgof), Quest Helper `06da90f` headless through the bridge.
- **Route:** [route.cjs](https://github.com/RSPSApp/tsps/blob/main/docs/quests/dwarf-cannon/route.cjs).
  The cannon puzzle now follows the helper's own steps (pliers/safety, hook/spring, toothed/gear) instead
  of the fallback Wiki order.
- **Result:** passed, 15 of 15 steps. Step 11 stopped first at the Catherby Rocks shortcut (62423, above);
  the account broke a Falador teleport tablet and the route resumed from step 11 to the end. Quest points
  +1, Crafting XP +750, notes and mould taken, a repeat talk and a relog changed nothing.
- **Capture check:** completion in local recording 1001565 matches: varp 0 = 11, varp 1 = 0, the notes and
  mould removed, the same four scroll lines.

### 2026-11-17 · agent · claude-opus-5-5

- **Start:** fresh account; the route's declared setup (`::master`, `::maxgear melee`, `::tele` beside
  Lawgof), Quest Helper `06da90f` headless through the bridge.
- **Route:** [route.cjs](https://github.com/RSPSApp/tsps/blob/main/docs/quests/dwarf-cannon/route.cjs) on the capture-aligned plugin: each
  railing's message box continued as a client would, the remains taken after the player's line,
  the goblin cave entered by LocTeleports' captured crawl.
- **Result:** passed, 15 of 15 steps in 13 min 6 s. varp 0 = 0 → 1 (start) → 1 (six railings) → 2 (report)
  → 3 (tower) → 4 (hand-in) → 5 (cave) → 6 (untie) → 7 (toolkit) → 8 → 9 → 10 → 11, the saved stage
  matching each time. Quest points +1, Crafting XP +750, the notes and the mould taken; a repeat talk and a
  relog changed nothing.
- **Findings (all known, above):** Quest Helper unavailable once on two scene changes; it does not see the
  repair interface, so the Wiki order was clicked; `travel_to` no-route at (2600-2601, 3477) both ways
  between Lawgof and Nulodion, recovering on the next call.

### 2026-11-03 · agent · claude-opus-5-5

- **Start:** fresh account; declared setup `::master`, `::maxgear melee`, then `::tele` to
  (2567, 3458) beside Captain Lawgof (the only teleport). Baseline: varp 0 = 0, quest points
  varp 101 = 0, empty inventory.
- **Route:** scripted with [route.cjs](https://github.com/RSPSApp/tsps/blob/main/docs/quests/dwarf-cannon/route.cjs), unwatched, Quest Helper `06da90f` headless
  through the bridge. Before each leg the script asserts the helper's step names it; after it,
  the saved stage and varp 0. Talk to Lawgof (Yes.), inspect the six railings (failures
  retried), report back, `travel_to` up the southern watchtower's ladders and take the remains,
  hand them in, `travel_to` into the goblin cave and search the crate, leave by the mud pile,
  take the toolkit, repair the cannon in the Wiki order (pliers/safety, hook/spring,
  toothed/gear) through IF1 409's buttons, report, `travel_to` to Nulodion and back.
- **Result:** varp 0 = 0 → 1 → 2 → 3 → 4 → 6 → 7 → 8 → 9 → 10 → 11, the saved stage matching
  each time; the cache's endstate (11) agrees. Quest points +1, Crafting XP +750 (against a
  pre-completion snapshot), the notes taken and the ammo mould kept; Quest Helper reports the
  quest complete. A repeat talk to Lawgof changed no QP or XP. A relog kept stage 11, the QP,
  the XP and the mould. Two clean passes on fresh accounts took 12 min 21 s and 12 min 5 s,
  about 7 min 40 s of each the two walks between Lawgof and Nulodion.
- **Follow-up (#1963):** in a real client the cannon repair worked in order and after a wrong
  order first; the interface's X does not close it (finding above).
- **Not checked:** visuals of the rest of the route (no client was connected for it: the
  remains' loc was not seen), the offline save beyond the relog, Nulodion's post-quest
  dialogue, recovery cases (lost toolkit, notes or mould, full bag), out-of-order cannon clicks,
  and the railing failure's damage and messages beyond seeing them occur.

### 2026-10-30 · agent · claude-haiku-5-5

- **Start:** fresh account at (3089, 3524), baseline recorded before the route: varp 0 = 0,
  quest points varp 101 = 0, all skills at 99, empty inventory. No `::tele` was used.
- **Route:** `travel_to` to Captain Lawgof's area, then `walk_to` along a `plan_route` path past
  the log balance. Talk to Lawgof, accept the Black Guard offer, fix the six railings, report
  back, and climb the southern watchtower by its gate and ladders. Take the remains, hand them
  to Lawgof, and search the goblin-cave crate to rescue Lollk. Return to Lawgof, take the
  toolkit and repair the cannon (tool 1 with gear; tool 2 with safety; tool 3 with spring; then
  tool 1 with gear again). Report to Lawgof, go to Nulodion for the notes and ammo mould, and
  return to Lawgof to complete.
- **Result:** varp 0 = 0 → 1 → 2 → 3 → 4 → 6 (Lollk) → 7 → 8 → 9 → 10 → 11 (native values).
  Quest points 0 → 1. Crafting XP +750, delivered once. Toolkit and notes were consumed; the
  ammo mould was kept. Repeat talk to Lawgof gave no duplicate reward. A relog kept stage 11, QP
  1, Crafting XP and the inventory.
- **Re-test after fix:** a server restart after the mud pile exit tile change (the agent MCP
  reconnected). Stage 11 persisted, and climbing the mud pile from the cave landed at
  (2623, 3391).
- **Not checked:** the offline save (confirmed by relog only, not a parent export), Nulodion's
  post-quest dialogue, recovery cases (lost notes or ammo mould, full bag), and the cannon
  repair order against the wiki. No visual Quest Helper overlay was checked.
