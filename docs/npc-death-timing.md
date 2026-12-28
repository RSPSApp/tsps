# NPC death timing

How long a dead NPC stays in the world before its drops land and it is removed
(issue [#5507](https://github.com/RSPSApp/tsps/issues/5507)).

## Live (rsprox captures)

- **The sequence:** the killing hitsplat on tick T, the NPC's menu options cleared and its facing
  reset on T+1, the death animation on T+1 for an NPC standing still, then the drops and the NPC's
  removal together n ticks after the animation. Nothing else is sent in between: no fade (the
  transcripts carry `[transparency]` when live sends one, as in The Fractured Archive, and no NPC
  death has one).
- **A moving NPC dies later.** The animation (and the death sound with it) waits until the NPC
  has gone 3 ticks without a step: it starts on the later of T+1 and 3 ticks after its last step.
  In 511 deaths over five live recordings (revision 243: three Fight Cave runs, then men, women,
  goblins, bats, crawling hands, ghouls, zombie pirates, wyrms, frost nagua, Obor and Amoxliatl,
  killed both standing and walking), every NPC that stepped on T animated on T+3 (207), every one
  whose last step was T-1 on T+2 (31), and every other on T+1 (273), with no exception in that sample. Scripted
  Theatre of Blood nylocas are outside that sample and do not establish this rule. n is the
  same either way, so the removal moves with the animation. The Wiki (Fight Caves Speed-Runner):
  "Mobs die 2 ticks slower if they are moving compared to if they are stationary."
- **n is per NPC, not per animation length.** Cow 4 (399 deaths; rec 1001932 ticks 1628-1633),
  man 2 (368), moss giant 6 (407), giant 4, wolf 5, lesser demon 5, Dagannoth Kings 2 (633;
  rec 89 ticks 5348-5350). The animation's own length doesn't predict it: the cow's death
  is 292 client cycles and waits 4 ticks, a bear's is 188 and waits 5, a giant's 1145 and waits 4.
- **NPCs sharing a death animation mostly share n** (249 of 272 animations agree across every
  NPC captured with them), but not always: War Guild cyclopes 2 and other giants 4 on
  `giant_update_basic_death`, blue dragons 6 and bronze/iron 5 on `dragon_death`.

## Ours

`NPCDeathTask` stops the NPC the tick after the killing blow, plays the death animation on that
tick, or once the NPC has gone 3 ticks without a step (`MovementQueue.getLastMoveCycle()`), and
removes it, with its drops, `deathTicks` ticks after the animation, so `deathTicks` is n. The
killing hit lands at the start of the NPC's turn (`HitQueue`) but doesn't cancel that turn's step,
as on live: the retaliation it triggers leaves the walk queued (`CombatFactory.handleRetaliation`),
and a dying NPC that was chasing takes one more step toward its target instead of attacking,
unless it is already in reach and does not keep closing in while attacking (`Combat.preMovementProcess`). `NpcDefinitionLoader` takes `deathTicks` from:

1. `deathTicks` in `npc-combat-defs.json` (hand-set, mostly bosses);
2. the NPC's row in `npc-captured-death-ticks.json`: its death animation, its most common n,
   and the deaths timed. A row needs 3 deaths and its n in 80% of them (a capture where the
   player left the area early counts short);
3. the n every captured NPC with the same death animation shares, when at least 2 were
   captured and they all agree;
4. 2.

Plugins: a plugin that times something from the death animation can't know on the killing tick
(`onNpcBeforeDeath`) when it will come. On the tick after, `NPCDeathTask.ticksUntilAnimation(npc)`
gives the ticks still to wait (Araxxor times her brood's death and her health bar's fade with it;
Venenatis and Spindel dismiss their brood five ticks after their own animation).
A plugin that plays the death itself from `onNpcBeforeDeath` sets the event's `animateAtOnce`: the
death task then animates on its first run even if the NPC was walking (the Alchemical Hydra, and
Lucien in Temple of Ikov, who vanishes in smoke, the Mysterious Figure and Damien). The Hunllef sets `animateNow`
instead: live plays its death animation and sound with the killing hit's own tick, walking or not
(`docs/gauntlet.md`); the animation and the death sound play from `onNpcBeforeDeath`'s tick, and `deathTicks`
still counts from the animation. The Nylocas
room also opts its small/big wave NPCs out: their existing room-owned effects and splits keep
counting from the killing tick. Vasilias and Prinkipas retain the general movement wait, and
Vasilias' room completes when he is actually removed. This preserves the room's existing timing;
it does not correct its pre-existing difference from measured live small/big Nylocas deaths.
The review's NPC 8351 is a big aggressive wave Nylocas, not one of Verzik's 8381–8385 minions;
those separate owner tags receive no unsupported timing override.

The startup line `[npc-definitions] ... death ticks captured=..., by death animation=...`
counts the NPCs step 2 sets and those step 3 sets to something other than 2 (326 at this
writing).

`npc-captured-death-ticks.json` is built by `rsprox_index.py npc-deaths` in
[osrs-captures](https://github.com/Bandit-HaxUnit/osrs-captures) (`rsprox_npc_deaths.py`, main 4db8b96) from the rsprox.net index and local captures, after `link-cache` reads
the current cache's ids. Two runs over the same transcripts write the same file. Regenerate it
to pick up new captures; hand-set values in `npc-combat-defs.json` keep winning.

Of the 42 hand-set `deathTicks` with captures, 40 match. The two that differ are meant to. The Whisperer (12204) was captured at 5, the tick the player leaves the Shadow Realm and loses sight of her, and is set to 6, when her kill count and loot come (`docs/whisperer.md`). The other: the Crystalline Hunllef's Ranged form (9022) was captured at 6 ticks, its death animation to its removal, and is set to 3, the ticks to its death form, which the Gauntlet then leaves in the world 3 more (`docs/gauntlet.md`). The Dagannoth Kings' 5 had no capture
behind it and is now 2. Void Flare's was 2 against 15 captured deaths saying 3; the Yama recordings
(4 kills, 37 flares killed, all removed 3 ticks after animation 12134) are the check it was waiting for, and it is now 3
(`docs/yama.md`).

Not covered: a death that transforms the NPC first. The row is filed under the id that started
dying and counts from the second form's animation: the Alchemical Hydra's captured 7 is on 8621.
Live (rec 1000143, rev 227): animation 8257 on tick 494, `hydraboss_finaldeath` with 8258 on 497,
loot on 504. Her 8621 has a hand-set `deathTicks` of 9 (`npc-combat-defs.json`), counted as every
other from the tick after the killing hit, so the whole death ends on the recorded tick.

Also not covered: 26 NPCs play a different death animation for us than in the captures (Giant
spider 2477, Corrupted Hunllef 9035-9037, Xarpus 8340 ...). Their own rows apply, but they can't
lend or borrow a timing through step 3.
