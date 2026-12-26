# Vorkath

Code: `server/plugins/bosses/vorkath/` (Combat, Specials, Shared). This page holds the capture facts
the zombified spawn relies on and those of the live kills below; the rest of the fight cites its
sources in the code.

## Zombified spawn explosion

When the spawn reaches the player it explodes. As recorded (rsprox.net recordings 127, 129 and 543,
revision 227; 3280, revision 234; every explosion in them alike), on that tick:

- the red game message `<col=ff3045>The spawn violently explodes, unfreezing you as it does so.</col>`;
- the spawn plays `ds2_spawn_attack` (seq 7890);
- `map_anim watersurge_impact` (1460) on the spawn's tile, delay 22, height 30;
- synth sounds 232 and 208 (delay 22) to the player. The landing sound 232 is a `sound_area`
  (range 16) when the spawn lands; the explosion sends it as a plain synth sound.

The hit lands and the spawn is removed on the next tick. Killing the spawn first sends
`@mes_hl_gre@You become unfrozen as you kill the spawn.</col>` instead (see "Live kills").

All the recordings are on Leagues or event worlds; nothing in them suggests the main game differs.

## Live kills (2026-12-08)

Three post-quest kills on the main game (revision 243) recorded with RSProx, compared with the same
kill on this server. What they show, and what the code now does:

- **Seen from outside.** Everyone outside the crater sees a world Vorkath asleep on her tile, in
  her no-op form 8058 (no "Poke"), facing south. Climbing in removes it and adds the player's own
  sleeping 8059 on the same tick (never a tick without her); it comes back on the way out. After a
  kill, too, she is removed and her sleeping form added on the same tick. Logging back in inside the
  crater puts the player outside the rocks, at 2272,4052 (seen in game; not in the recordings).
- **Her form.** Live tells the client each change of form through the NPC's transformation block:
  the sleeping 8059 turns into 8058 as she rises and into 8061 seven ticks later. This server's
  recording through the RuneLite gateway has no transformation block; the gateway updates the type
  only for clients that start seeing the NPC later. What that changes on screen was not
  established (the player there still saw her awake and attacked her), and it is a gateway matter.
- **Her task.** On a Blue Dragons task (her category, and the spawn's in the cache), her kill counts
  and none of five spawn kills does. The count drops on her death-animation tick, her Slayer XP is
  her 750 hitpoints, and the kill count and "Fight duration" lines come with her removal 6 ticks
  later, before the drop lines. Her credit is sent as her death animation starts, through Slayer's
  `slayer:credit-kill` (as TzTok-Jad's is). A Slayer key waits for her loot and lies with it.
- **Her first turn** is the tick after she turns awake. In all three kills the player attacked on
  that tick and she answered on it, and six standard attacks came before her first special. Left
  alone she lets the turn pass (as in the earlier captures): her first attack is six ticks after
  waking and the first special comes after five.
- **Her shots** (80 and 85 client cycles of flight, 64 of them) hit 2 ticks after the attack:
  `floor(flight / 30)`. The freeze of the icy breath lands the same way, 2 ticks after it.
- **Her head.** Shots, the bomb, the acid and the spawn leave from two tiles out of her middle toward
  their target, rounded to the nearest tile; each rapid-fire shot faces its own tile. The lobs (bomb,
  acid, rapid fire, spawn) use progress 128.
- **The acid phase** ends a full attack cycle after the last rapid-fire shot: her next attack is 33
  ticks after the acid cast (five phases).
- **The acid's leech** shows on her as a heal hitsplat (type 6) a tick after the player's hit.
- **The bomb** deals 48 one tile away. Wiki: 80-120 when hit directly, half (40-60) one tile away; the
  roll was 0-121 before halving. Her launch animation 7960 has a delay of 2 for the bomb only.
- **Crumble Undead** hit the spawn for 38 on all five casts. The plugin read the spell from the
  caster's combat after it had been cleared, so the spawn took an ordinary roll. It also always hits
  the spawn (Wiki: with a magic attack bonus above -64).
- **While the spawn is out** each attack on Vorkath does nothing and is told so as it is made; a shot
  already in flight lands in full (227/00100, 227/00543). No thrall ever hurts her (Wiki infobox).
- **Killing the spawn**: the player is unfrozen with the green line as its death animation starts,
  and her next attack is the tick after.
- **Her health bar** is headbar 21 (140 wide).
- **Messages**: `@mes_hl_red@You have been frozen!</col>`, `@mes_hl_red@Your prayers have been
  disabled!</col>`; the prayer-disabling breath plays no sound. After the kill count:
  `Fight duration: <col=ff0000>1:52</col>. Personal best: 1:17` (or `(new personal best)`). The
  time runs from her awake form to her death animation (187, 155 and 224 ticks read 1:52, 1:33 and
  2:14).

Left out:

- Projectile heights (shots 142 high, the acid 138 to 30, the bomb ending at 38): the engine's
  height parameter is a quarter of the wire value, so these cannot be sent exactly.
- The 8058 form is set on the poke, a tick before live's; the rise itself is on time.
- Live puts the player in the instance as they reach the rocks, before the climb; here it is as they
  land inside. The swap of the two Vorkaths is on one tick either way.
- The explosion line keeps `<col=ff3045>`: no explosion happened in these kills.
- The spawn lands 8 tiles away, as in every recording; the Wiki says 10.

**Floor items.** What a kill leaves on the room's floor, tradeable or not, a scroll box too, lasts 18,000 ticks (rsprox 234/00787: 209 of the 213 stacks in the room), through the room's `groundItemDespawnDelay`. No drop by hand is recorded there: it lasts the ordinary 300, which is ours. The usual 200 or 300 ticks apply everywhere else, and a pile that is moved out of the room takes them there, its age starting again.
