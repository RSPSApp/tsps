# Falconry

Piscatoris falconry: Matthias lends a gyr falcon and falconer's glove, the player clicks a
kebbit, and the falcon holds the catch until it is retrieved. The code is
`server/plugins/skills/hunter/Catching.Hunter.js` (`catchFalcon`, `collect`, `retrieve`,
`process`) with the kebbit table in `Data.Hunter.js`; its test is the falconry part of
`server/tests/skill-max-level.test.cjs`, with the flights, sounds, hint arrow, overlay timer,
movement, and lines in `server/tests/falcon-return.test.cjs`.

Recordings 948 and 3414 (rev 235) contain Matthias and the perches; 3414 also has the falconers'
own flights. First-person normal-world rev 242–243 captures on `rsprox.com`
([`ee08cc19`](https://rsprox.com/recordings/ee08cc1921074a3098419c7cca89a65f/) World 515 `2026-11-19`,
[`00650d2d`](https://rsprox.com/recordings/00650d2d79154542bd31b46236896fd2/) World 612 `2026-12-21`,
[`c998521c`](https://rsprox.com/recordings/c998521c25a34ea38d53134b5632f310/) World 472 `2026-12-04`,
[`9471df2d`](https://rsprox.com/recordings/9471df2d4804402bb5541808361325a2/) World 461 `2026-12-06`,
[`6358fd9e`](https://rsprox.com/recordings/6358fd9ecf394b8d9339fe19af6e3a97/) World 409 `2026-11-26`,
[`7d7d54a6`](https://rsprox.com/recordings/7d7d54a687034bb6b0d39a8f6bbe6dd5/) World 332 `2026-11-28`,
[`72831fc0`](https://rsprox.com/recordings/72831fc065e342d4be8eeac857b5a5f9/) World 317 `2026-11-29`)
confirm the player launch graphic, launch/catch/retrieve synth sounds, `floor(cycles / 30) + 1`
catch and miss timing, miss line, spam chat types, `add_overlaytimer_npc` (5471), and 101-tick
unretrieved expiry. The rest follows the OSRS Wiki, fetched for this change:

- [Falconry](https://oldschool.runescape.wiki/w/Falconry): after a catch the player retrieves
  the falcon and the drops. "Excess resources are discarded rather than dropped" (a full
  inventory no longer stops the retrieval), a bonecrusher kept in the inventory buries the
  bones on retrieval, and since the 19 August 2026 Summer Sweep Up update players are no longer
  prevented from moving while the falcon chases a kebbit. If the falcon isn't retrieved in time
  the game says "Your falcon has left its prey. You see it heading back toward the falconer." and
  the lost prey gives no XP.
- [Spotted kebbit](https://oldschool.runescape.wiki/w/Spotted_kebbit) and
  [Dashing kebbit](https://oldschool.runescape.wiki/w/Dashing_kebbit): bones and fur always; the
  dashing kebbit also drops a raw dashing kebbit. Catch rates (about 55.9% at level 69 for the
  dashing kebbit, 80% at 99) already match `Context.Hunter.probability`.

## What the server does

| Case | Behaviour |
| --- | --- |
| Retrieve with a full inventory | The falcon is retrieved and the Hunter XP is given; items that don't fit are discarded, nothing lands on the floor. With one free slot the fur takes it and the bones are discarded (rsprox.com 00650d2d t5191). An open fur pouch with room still takes the fur, with the usual line: "Furs are only discarded if both the player's fur pouch and inventory are full" (Wiki, 19 August 2026) |
| Hunter level too low for the kebbit | "You need a Hunter level of at least 57 to catch this creature." for a dark kebbit ([73aacf94 tick 4111](https://rsprox.com/recordings/73aacf949fc4414b89f65d72ec2c1e3d/?from=4106&to=4121#t4111)) |
| Dashing kebbit | Bones, dashing kebbit fur and a raw dashing kebbit |
| Spotted and dark kebbit | Bones and fur |
| Bonecrusher | The bones go through `npc-drops:generated` like a kill's, so an active, charged bonecrusher crushes them for Prayer XP and they never reach the inventory |
| Sending the falcon | The player plays `human_falconer_attack` (5162), `falcon_launch_anim` (918, height 150), and synth sounds `hunting_falcon_fly` (2633) and `hunting_falcon_swoop` (2634) (`ee08cc19` t17492/t17532, `00650d2d` t4964/t5060). `falcon_travel_anim` (922) flies from cycle 24 at 8 cycles/tile (start height 150, end height 5, angle 10, progress 64) locked on to the kebbit, and `falcon_hit_anim` (923, height 0) is sent on the kebbit on the launch tick delayed to the projectile's end (`delay = arrival`). Flight runs independently of player movement so walking/running mid-flight does not cancel it (Wiki 19 August 2026 Summer Sweep Up; `ee08cc19` t17492 also launches on a run-arrival tick). |
| Catch | Resolves at `floor(arrival / 30) + 1` ticks (1–4 tiles = 2 ticks, 5–7 tiles = 3 ticks across 51 rev 242–243 `rsprox.com` recordings, including `ee08cc19` and `00650d2d`). Spawns the falcon visible immediately on the kebbit's tile, sets `current_hint_arrow` (varbit 14192) to 5, resets and sends the NPC hint arrow, sends `add_overlaytimer_npc` (script 5471: `[npc_uid, 4, 109, 2031427, 1]`), plays `kebbit_hit` (528), and sends `"The falcon successfully swoops down and captures the kebbit."` as spam chat (`ee08cc19` t17495, `00650d2d` t4967). |
| Miss | Sends the out-and-back projectile pair on the launch tick (`24 -> arrival`, `150 -> 50`; `arrival -> returnCycles`, `50 -> 100`, locked on player). At `floor(returnCycles / 30) + 1` ticks (including distance-3 `96` cycles = 4 ticks in `ee08cc19` t17609→t17613 / `c998521c` t1176→t1180, and distance-4 `120` cycles = 5 ticks in `c998521c` t1157→t1162 and `9471df2d` t1141→t1146 / t1500→t1505), restores the falcon to the glove and sends `"The falcon swoops down on the kebbit, but just misses catching it."` as spam chat (`ee08cc19` t17534/t17613/t17625, `00650d2d` t5063). |
| Retrieve | `human_pickupfloor` (827), then 1 tick later `"You retrieve the falcon as well as the fur of the dead kebbit."` (or `"You retrieve the falcon."` when nothing fits) as spam chat, synth sound `pick` (2581), `current_hint_arrow` 0 and a hint reset (`ee08cc19` t17500–t17501, `00650d2d` t4974–t4975). |
| Unretrieved falcon | After 101 ticks (`6358fd9e` t12426→t12527 and 10/10 natural rev 243 expiries; `5471` displays 109) the falcon leaves with `"Your falcon has left its prey. You see it heading back toward the falconer."` as a game message (also confirmed on `logout_transfer` world-hop exits in `7d7d54a6` t456 and `72831fc0` t4731), no XP, the hint arrow is cleared, and the glove stays empty (`6358fd9e` t12527, local 1002796 t12527, 1002985 t3679): the falcon is back with Matthias. |
| Talk-to Matthias with the glove on | Empty glove, whether the falcon has left its catch (local 1002796 t12654, 1002985 t3722) or still sits on it (local 1003091 t7883, 1003097 t12685): "Hi, er, your falcon ran away.", and "Yes, please." puts a falcon on the glove for free on the tick the message box opens (1003091 t7912, 1002796 t12680). Declining hands the glove back. Falcon on the glove: "Hello again.", with the choice to hand both back. A falcon in the air counts as on the glove (ours). |
| Full inventory | An open fur pouch takes the fur and an open meat pouch the raw dashing kebbit; what no pouch takes is discarded (Wiki). |
| Gear in hand at Matthias | A weapon, shield and gloves go into the inventory if there is room for all of them. If not, nothing comes off, no coins are taken, and he asks for them to be put away first (Wiki, 19 August 2026). |
| Teleporting out of the grounds | "As you leave, Matthias' falcon flies back to him." as a game message on the tick of landing, with the glove gone (47 on `rsprox.com`, all teleports, e.g. `ee08cc19` t25259, `7e2945b9` t52). Ours says it too with the falcon in the air or on its catch, and for walking out; no recording shows those. |
| Dying with the falcon | The glove and falcon go back to Matthias before the death sorts the player's items, wherever the falcon is, with the line above. Ours: no recording has a death with it. |
| Logging out on the grounds | The glove stays on: 14 logins on the grounds begin with it worn (e.g. 243/920733, 243/920889; 243/923435 with the empty glove). A falcon on its catch leaves it with its line, as in the row above on unretrieved falcons, and the glove stays empty. Ours: a falcon in the air is back on the glove. |
| Logging out elsewhere, or while dying | The glove and falcon go back (ours; no recording begins with the glove anywhere else). At login a glove in the inventory or bank goes back to Matthias, and one worn off the grounds goes back on the next tick (ours). |
| Falcon left on a catch after a fetch | It stays there and leaves with its message 101 ticks after its catch, without touching the fetched falcon (local 1003091: caught t7840, fetched t7912, left t7941; a newer catch of t8027 is retrieved at t8031 after the older one left at t8029). It keeps the arrow until a newer catch takes it: `current_hint_arrow` 5, 0, 5 (local 1003097 t12731). Retrieving it gives the catch but no second falcon (ours). |

## Not done

- **Kebbity tuft** during a Hunter Rumour: the Rumours module owns it.
- **Recorded difference:** Transcript:Matthias has a warning for "If the falcon is holding a kebbit" ("I suggest you keep track of it"). Ten rev 243 normal-world talks in that state play the "ran away" conversation instead (local 1003091, 1003097, 2000762, 2000867, 2001032), so the warning is not used.
- **Quick-falcon with a glove on** takes the glove (and any falcon) back; no recording shows that click, so it is ours.
