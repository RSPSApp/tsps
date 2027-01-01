# Offering bones on altars

`server/plugins/skills/BoneAltars.plugin.js` lets members offer bones on the Chaos Temple's altar (level 38 Wilderness) for extra Prayer experience. Its data is in `server/plugins/skills/data/bone-altars.json`. Altars built in a player-owned house offer through the same loop: Construction (`server/plugins/skills/construction/Altars.Construction.js`) asks for it with `bone-altars:offer` and supplies the altar's bonus and message (see "House altars" below).

The bones and their burying experience come from the Prayer plugin through `prayer:bone` (docs/prayer-bones.md), so every bone that can be buried can be offered.

Bots and the agent MCP read the offerings from the player SDK's skill catalogue: `sdk.data.server.skillMethods({ skill: "prayer" })` lists one `kind: "offer"` row per bone (not `groundOnly`) and altar in `bone-altars.json`, named "<bone> on the <altar>", with the XP times `xpScale` floored to tenths as the game awards it (bones 15.7), `spareChance`, and `at: { locs, use, tile }` (the altar's own tile, since other locs are also called "Chaos altar"). A new altar in the data file shows there unchanged. House altars are not listed (they need a house and its burners).

Sources:
- the OSRS Wiki: Chaos Temple (church), Pay-to-play Prayer training, Zealot's robes, [Chapel](https://oldschool.runescape.wiki/w/Chapel), [Gilded altar](https://oldschool.runescape.wiki/w/Gilded_altar), [Incense burner (Oak)](https://oldschool.runescape.wiki/w/Incense_burner_(Oak));
- rsprox captures (<https://rsprox.net/database> and <https://rsprox.com>):
  - Pray-at on the Chaos Temple altar: recordings 435, 469, 3243, rev 232-233;
  - bones offered on the Chaos Temple altar (`chaosaltar` 411 at `2947, 3820, 0`): four normal-world rev 241–242 captures on `rsprox.com` — [`97d45a9e`](https://rsprox.com/recordings/97d45a9e481944b684f4c37e6ecf7029/) (rev 241, World 309, `2026-11-01`, dragon bones), [`764f5cba`](https://rsprox.com/recordings/764f5cba30414157944bc35b3c68eddd/) (rev 241, World 352, `2026-11-01`, dragon bones), [`01341c27`](https://rsprox.com/recordings/01341c2771f844f290afb00d6d891c5e/) (rev 242, World 406, `2026-11-08`, big bones), and [`1d28e11c`](https://rsprox.com/recordings/1d28e11c1fb64fef924d0e945b5a42af/) (rev 242, World 342, `2026-11-08`, dragon bones);
  - bones offered on a house altar (`poh_altar_saradomin_1`): recording 2850, rev 230;
  - coins offered on a gilded house altar (`poh_altar_saradomin_7`) on Leagues V: recordings 86 and 572, rev 227.

## The altar (Wiki & rev 241–242 captures)

| | |
| --- | --- |
| Loc | 411 `chaosaltar` at 2947, 3820, 0 |
| Experience | 3.5 × the bone's burying experience, keeping tenths (`01341c27` t18722–t18753: big bones `52.5` alternating `+53`/`+52`; `97d45a9e`, `764f5cba`, `1d28e11c`: dragon bones `252`) |
| Bone kept | 50% of offerings, with spam `"The Dark Lord spares your sacrifice but still rewards you for your efforts."` (`97d45a9e` t12/t20/t24/t28; `764f5cba` t355; `01341c27` t18722–t18737/t18753; `1d28e11c` t1928/t1935/t1939). Unspared offerings emit **no chat message** (`97d45a9e` t16/t40; `764f5cba` t352; `01341c27` t18741/t18745/t18749; `1d28e11c` t1931) |
| Members | Yes (free-to-play players can visit but not use it) |

- **Only this altar.** Loc 411 also stands in other chaos temples, which don't take bones, so the altar is matched by its tile.
- **Zealot's robes:** 1.25% per piece worn. Their roll only happens when the altar's own 50% fails (Mod Ash, quoted on the Wiki), so the full set keeps 52.5% of bones. The Wiki gives no message for a robe save, so none is sent.
- **Bones are taken from the top-left** of the inventory, not from the slot used (Wiki, 22 February 2023).
- **Superior dragon bones** need 70 Prayer. The refusal, "You need a Prayer level of 70 to offer these bones.", is ours.
- Noted bones and other items fall through to "Nothing interesting happens."
- The dragonbone necklace and the Catacombs restore don't apply: the Wiki gives them for burying only.

## An offering (captured on Chaos Temple & house altars)

When already adjacent to the altar (`97d45a9e` t12, t16, t20, t24, t28), the first offering plays on the click tick and repeats every 4 ticks while that kind of bone lasts. Walking or clicking anything else stops it, and so does a level-up pop-up, as for other skilling (docs/settings.md). The offering that levels up still plays its animation: the pop-up resets the player's animation, so the experience is given before the offering animates.

Each offering:
- **Player:** faces the altar, plays `human_bone_sacrifice` (3705).
- **Sound:** synth 958 (`poh_offer_bones`).
- **Graphic:** `poh_bone_sacrifice` (624) on the altar tile nearest the player (`01341c27`/`1d28e11c` at `(2947, 3820)` from `(2948, 3820)`; `97d45a9e`/`764f5cba` at `(2947, 3821)` from `(2948, 3821)`).
- **Message:** house altars send `"The gods accept/are pleased/are very pleased with your offering."` (spam); the Chaos Temple altar sends **no message** on unspared offerings and spam `"The Dark Lord spares your sacrifice but still rewards you for your efforts."` when spared (`97d45a9e`, `764f5cba`, `01341c27`, `1d28e11c`).
- **Bone:** one removed (or kept, as above).
- **Experience:** given.

Walking up from a non-adjacent tile: the click executes the tick after the step into reach, and live's first offering is one tick after that — the step's +2 — then the 4-tick cadence from the execution tick (+5, +9, ... from the step): `01341c27` step t18720 → t18722 → t18725 → t18729; `1d28e11c` step t1926 → t1928 → t1931 → t1935; `764f5cba` step t350 → t352 → t355; `97d45a9e`'s second run (click t424, step t425) → t427 → t430 → t434. The same pattern is captured on a house altar (recording 2850: step t4015 → t4017 → t4020 → t4024), so `BoneAltars` notes each use-item click's route and delays a walked-up use's first offering by that one tick, keeping the loop on its cadence. Adjacent clicks are unchanged: they offer on the click tick (`97d45a9e` t12; recording 2850 t240). The noted route is bound to the click's pending action, so a walk cancelled before its action ran leaves nothing behind for a later direct use. The Forthos Sacred Bone Burner, which offers through the same loop, is not opted in — no recording pins its walked-up tick — and still offers on the execution tick.

## House altars

Using a bone on an altar built in a house (oak to gilded) starts the offering above. Before this, each use offered one bone after a 3-tick click delay, with no message, sound or graphic and no repeat, and the experience came from a separate table that gave normal bones 5 instead of 4.5 and refused bones it didn't list, superior dragon bones among them.

| | |
| --- | --- |
| Bonus | Oak 100%, teak 110%, cloth 125%, mahogany 150%, limestone 175%, marble 200%, gilded 250% of the burying experience, plus 50% for each lit incense burner in the room (Wiki: Chapel). The Wiki's Gilded altar table gives the exact values (bones 11.25 / 13.5 / 15.75, superior dragon bones 375 / 450 / 525), keeping tenths (as the Chaos altar also does) |
| Message | No burner lit: "The gods accept your offering." (recording 2850). One: "The gods are pleased with your offering."; two: "The gods are very pleased with your offering." (Wiki: Gilded altar; both texts in recordings 86 and 572) |
| Repeat | Every 4 ticks while that kind of bone lasts (recording 2850; the Leagues recordings 86 and 572 show the same 4-tick repeat). The bonus and message are worked out again for each bone, so a burner going out mid-batch counts at once |
| Using a bone again | Offers at once and restarts the loop. Recording 572 has thousands of offerings one tick after the last, one per use, and the Wiki gives 2,550 bones an hour offered by hand against 1,070 left to repeat (Pay-to-play Prayer training) |
| Zealot's robes | 1.25% a piece to keep the bone, as at the Chaos altar (the Wiki lists house altars among the remains they affect). House altars keep no bone of their own |
| Stops | On walking or clicking anything else, on leaving the house, or when the altar is removed |

Incense burners (unchanged, already as the Wiki has them): a tinderbox and a clean marrentill light one for 200 + Firemaking level + a random 0 to level − 1 ticks.

Not checked: a gilded altar's message with no burner lit. Recording 2850's altar is an oak altar (13179), and the Leagues recordings on the gilded altar never show the no-burner message.

## Pray-at

"Chaos altar" had no Pray-at handler. It now restores Prayer as other altars do, as captured:
- `human_pray` and synth 2674;
- "You recharge your Prayer Points.", or "You already have full Prayer Points." when Prayer is full. The capture writes "Prayer points"; live has written "Prayer Points" since revision 240 (rsprox 241/900065).

The Yanille Agility Dungeon's trapdoor altar (412 `trappedchaosaltar`) has the same name; praying at it
drops the player into the pit below (`server/plugins/objects/Altars.plugin.js`).

## Burying inside the church

Burying a bone while standing in the church (the Wiki's outline, ground floor only) asks first.
The question is "Are you sure you want to do that?" and the answers are "Bury the bone" and
"Cancel" (live option dialogue, [chisel 603](https://chisel.weirdgloop.org/dialogue/content/603)).
"Bury the bone" buries that bone the same way a bury anywhere else does. "Cancel" closes the
dialogue and leaves the bone. The upstairs floor, and every other chaos temple, bury without asking.
