# Ava's devices

## Ammunition recovery

`server/plugins/items/AvasAccumulator.plugin.js` answers core's ranged ammo recovery for every
cape-slot item that saves ammunition. Core breaks 20% of each shot and drops what is not
recovered where the target stood (`CombatFactory.decrementAmmo`).

| Worn in the cape slot | Recovered | Source |
| --- | --- | --- |
| Ava's attractor | 60% | [Ava's device](https://oldschool.runescape.wiki/w/Ava%27s_device) |
| Ava's accumulator, accumulator max cape | 72% | [Ava's accumulator](https://oldschool.runescape.wiki/w/Ava%27s_accumulator) |
| Ava's assembler and its Masori/max cape forms | 80% | [Ava's assembler](https://oldschool.runescape.wiki/w/Ava%27s_assembler) |
| Ranging cape, max cape (Skillcapes plugin, `skillcape:ammo-recovery`) | 72%, 80% after Vorkath's head | [Ranging cape](https://oldschool.runescape.wiki/w/Ranging_cape), [Max cape](https://oldschool.runescape.wiki/w/Max_cape) |
| Dizana's quiver with Ava's effect (its own plugin) | the device it took | [Dizana's quiver](https://oldschool.runescape.wiki/w/Dizana%27s_quiver) |

## Metallic interference

None of the devices, the Ranging cape or the max cape recovers anything while the player wears
a metal torso: every shot then breaks or lands as if no device were worn. The torsos are the
rows marked "Interferes" in the Wiki's
[Metallic interference](https://oldschool.runescape.wiki/w/Ava%27s_device#Metallic_interference)
table (34 rows, among them most metal platebodies and chainbodies, the Barrows melee bodies
and Ahrim's robetop). Many torsos that look metal are marked compatible and keep recovering,
for example bronze, the heraldic (h1-h5) platebodies, the (g) iron/steel/mithril platebodies,
Dragon platebody (g), Bandos chestplate and Torva. The Ranging cape and max cape pages say they
are affected the same way; the Dizana's quiver page says the quiver is not.

- `server/plugins/items/data/avas-metallic-interference.json` lists the rows by name with their
  cache obj gamevals. The table tests one version of a Barrows body (100) and of the gold
  decorative platebody (Normal); their other wearable versions are the same piece and are
  listed with them. Rows marked Unknown are left out, so they keep recovering.
- Neither page gives a message for the interference, and none is sent.
- Tests: `server/tests/ranged-ammunition.test.cjs`.

## Metal items

A worn attractor, accumulator or assembler, in its locked, Masori and max cape forms too, finds a
metal item about every 3.5 minutes, as a Ranging or max cape does. The Skillcapes plugin gathers for
all of them (`server/plugins/items/skillcapes/MetalAttraction.SkillCapes.js`); it asks
`AvasAccumulator.plugin.js` which device is worn with `avas-device:worn`
`{ player, device, blocked }`.

| Device | Finds | Source |
| --- | --- | --- |
| Attractor | iron arrows, rarely another item of its table | [Ava's attractor](https://oldschool.runescape.wiki/w/Ava%27s_attractor) |
| Accumulator | steel arrows, rarely another item of its table | [Ava's accumulator](https://oldschool.runescape.wiki/w/Ava%27s_accumulator) |
| Assembler | mithril arrows, rarely another item of its table | [Ava's assembler](https://oldschool.runescape.wiki/w/Ava%27s_assembler) |

- **Timer.** It goes off every 350 ticks, counted from putting the device or cape on. A turn passes
  with nothing found unless the player is at least three tiles from where the last item came (Wiki),
  or, before the first one, from where they put it on. Taking it off between two turns, or
  Commune, doesn't move them. [RSProx recording 3139](https://rsprox.net/download/3139) (revision
  232, members world 367) shows this for a max cape put on at tick 10349: mithril arrows at 10699,
  11749, 12449 and 12799, nothing at 11049, 11399, 12099 and 13149, where the player had not moved,
  and the same turns after the cape was off (10360-10467) and Commune was off (until 10464). An
  accumulator's first find comes exactly 350 ticks after it is put on too (243/923546 t30704 to
  t31054, 243/923874 t19405 to t19755, 243/970676 t2630 to t2980).
- **Open windows.** A turn that comes up with a window or a conversation open waits for it to close,
  and the next one is counted from there. An accumulator's find at 243/923070 t14447, 372 ticks after
  the one before, comes as the bank closes, and the next at t14797; 243/970020 has a conversation, due
  at t1974, found at t2051, the next at t2401. In [RSProx recording 3329](https://rsprox.net/download/3329)
  (revision 235) a max cape put on at t1503 finds at t1853, then at t2209 instead of t2203: the bank
  was open from t2197 to t2209. A delayed player's turn waits as well, as for poison (osrs-docs, Timers).
- **Where it goes** (Wiki, Ava's accumulator): worn if its slot is empty or holds the same stack and
  the player's base levels allow it, else into the inventory, else onto the ground. All three are
  recorded for the accumulator (nine recordings of revisions 242 and 243, with 76 finds in the
  inventory or on the ground; 241/911521 t5803 into the empty ammunition slot). Rules that refuse
  an equip refuse the find too, which then goes into the inventory; they are asked with `unprompted`,
  so that they don't message or punish a player who clicked nothing (`onCanEquip`). The capes put
  theirs in the inventory only (Wiki, Ranging cape), and a turn with a full one passes.
- **On the ground** only its finder ever sees it, for 200 ticks: `despawn=200, ownership=self,
  neverturnpublic=true` (243/923070 t11275, 243/970676 t3680, 243/970379 t7945). An item the same
  player drops by hand can turn public (242/900232 t1767). An instance with its own floor lifetime
  keeps that one, which is ours.
- **Sound.** A device's find that goes into the inventory or onto the ground plays `anma_magnet`
  (3282) on its tick, as all 76 do. The one recorded going into the ammunition slot has none. A max
  cape's finds play it too: at all four ticks above in recording 3139, and at both in 3329. The
  Ranging cape follows it.
- **Burp** (Wiki, Ava's device, "Burping undead fowl"). With only the ground left, the chicken
  swallows the item in the places the Wiki lists as not allowing drops: "Ava's contraption makes an
  odd burping sound." They are a house in building mode or on a seat, the sea floor off Fossil
  Island, the Fishing Trawler's wreck and the Chambers of Xeric lobby. Each one's plugin answers
  `avas-device:drop` `{ player, refused }`. All but the sea floor also refuse an item the player drops
  by hand; there a recording shows one landing ([Fossil Island underwater](fossil-island-underwater.md)).
- **Commune**, on the worn device or a carried one, stops and starts it. The setting is the
  player's, shared with the Ranging and max capes (`skillcapes:accumulator-junk-off`). Its lines are
  the max cape's in recording 3139, ticks 9845-9848 (start) and 10078-10081 (stop); a worn
  accumulator has the same two boxes, and the same first line after each answer (241/911521 t5839,
  t5844 and t18135, 241/911558 t1611-1626).
- **Interference.** A device, a Ranging cape or a max cape finds nothing while a torso from the table
  above is worn: the turn passes. Each device's page says the device doesn't work with one, and both
  capes' pages say they are affected "like Ava's devices"; the Ava's device page itself names only the
  ammunition. No recording confirms it. 24 of them, on Leagues V and Grid Master worlds, show a device
  worn with such a torso for about 273,000 ticks in all and no find, but they have none without the
  torso either. None shows a cape's turn in one. The max cape's finds in recording 3329 came with a
  Virtus robe top (t1853) and a Sanguine Torva platebody (t2209) on, both "Compatible" there.
- Tests: `server/tests/avas-devices-gathering.test.cjs`.

Not confirmed by a recording:

- No recording shows an attractor, an assembler or a Ranging cape finding an item, or Commune on one.
  They follow the accumulator and the max cape.
- The rarer items of the tables, the burp and the interference are the Wiki's. That the burp has no
  magnet sound is ours.
- Recordings named `<revision>/<number>` were read by the reviewer of
  <https://github.com/RSPSApp/tsps/pull/9254>, not by its author; 3139 and 3329 are public.
- A turn with none of them worn ends the timer, and so do logging in and out: ours. So is that a
  cape's turn with a full inventory passes instead of waiting for room.
- That one Commune setting covers the devices and the capes is ours: the items hold no state of
  their own, and the recorded lines speak of the same chicken.
