# Bleed

`server/plugins/combat/Bleed.plugin.js` is the one bleed status on players
([Bleed (15429677)](https://oldschool.runescape.wiki/w/Bleed?oldid=15429677): "a temporary status effect that
causes the player to lose a flat amount of hitpoints at regular intervals"). Its sources start it, each with its
own damage, and its cures end it. Tests: `server/tests/bleed.test.cjs`.

## The status

As the rsprox recordings show it (3128 revision 232, 3285 revision 234, 1156 revision 237, 4190 revision 238,
4288 revision 239, 1703 revision 226):

- **Start:** "You have started bleeding!" and synth 7081 (`bleed_start`) on the tick it is applied (1703, the
  oldest, colours the line differently). A new bleed while one runs starts nothing: no line or sound, and the
  first one's hits go on unchanged (1156 t27413, 3285 t18580 and nine more re-cuts).
- **Hits:** hitmark 67, 6, 11 and 16 ticks after the start while the player stands still. Running adds hits
  two ticks after a tick the player ran on (all 32 extra hits up to the 16th tick), though not every run gives one
  (1703 t3605). At most one hit a tick. Walking, attacking and teleports add none. The plugin stops at the 16th
  tick (as 1156 t26512 and t26587 show; 4288 t13746, a sanguidae bleed, has a hit two ticks later).
- **End:** it goes on through teleports ([Vardorvis (15429908)](https://oldschool.runescape.wiki/w/Vardorvis?oldid=15429908):
  "The bleed will persist even through teleportation.") and ends on death. Nothing is said when it ends or is
  cured.

The Wiki gives other timings (Bleed: "for 14 ticks", and for Vardorvis "3 hitpoints every 3 ticks"); every
recording of every source shows three hits 5 ticks apart while the player is not delayed, which the plugin
follows.

## Sources

`combat:bleed` `{ target, damage, onDamage? }` starts it:

- **Vardorvis's axes:** 3 a hit, 5 awakened and 2 in Desert Treasure II's fight ([Desert Treasure II - The Fallen Empire (15401542)](https://oldschool.runescape.wiki/w/Desert_Treasure_II_-_The_Fallen_Empire?oldid=15401542):
  "residual damage hits of 2"; rsprox 1703), credited to the fight (`docs/vardorvis.md`). His death ends it: in
  rsprox 3285 and 1156 no bleed hit lands after he reaches 0 Hitpoints in any of 14 kills, while other sources'
  bleeds outlive their attacker (4190, 4288).
- **The Emissary Enforcer (The Final Dawn):** 1 a hit (rsprox 3128).
- **Custodian stalkers' spore stomp** (`server/plugins/npcs/CustodianStalkers.plugin.js`): 3 a hit
  ([Elder custodian stalker (15353320)](https://oldschool.runescape.wiki/w/Elder_custodian_stalker?oldid=15353320): "9 total
  damage"), from 20% of its Hitpoints, starting with the stomp's own hit of 5 a tick after the spores (4190 t1532-1533),
  including *Shadows of Custodia*'s strange creatures (`soc_quest_juvenile`, 14706; live rev-242 recording
  `55eb951085de40f1bdfe8a34ded7649e@7854-7856`, [Shadows of Custodia (15391626)](https://oldschool.runescape.wiki/w/Shadows_of_Custodia?oldid=15391626)).
  A miss or Protect from Magic leaves a 0 and no bleed. Doing it on the first attack there, once a life, is ours.
- **Ezekiel's flying swords (The Fractured Archive):** 2 a hit, on every player a sword goes through
  ([The Fractured Archive/Strategies (15437710)](https://oldschool.runescape.wiki/w/The_Fractured_Archive/Strategies?oldid=15437710): "inflicting a bleed
  starting at 2 damage"). Wiki only: no recording shows it, and the Wiki gives its interval and total as "?", so the hits keep
  the timing above.
- **Xarth's melee (The Fractured Archive):** 2 a hit when his slash deals damage and its chance comes up
  ([The Fractured Archive/Strategies (15430133)](https://oldschool.runescape.wiki/w/The_Fractured_Archive/Strategies?oldid=15430133):
  "has a chance to apply a bleed that has a starting value of 2"). The chance, 1 in 4, is ours: no source gives it.
- **The Smorks' ranged volley (The Fractured Archive):** 2 a hit on every player it hurts (same page: "If unblocked, they
  can inflict bleed starting at 2 damage"); Protect from Missiles blocks the hit and the bleed, and the potion volley
  never bleeds. That every unblocked hit bleeds is ours.

The Fractured Archive's recordings (241/900109-900117) are a spectator's: they show no player's hitsplats, so none of its
bleeds is recorded.

Zebak's bleed is not a true bleed ([Haemostatic dressing (15355891)](https://oldschool.runescape.wiki/w/Haemostatic_dressing?oldid=15355891):
"Haemostatic dressing cannot be used to cure Zebak's "bleed", since it is not a true bleed.") and stays in its
room code (`docs/tombs-of-amascut.md`). Morrigan's javelin's PvP bleed keeps its own task,
and its own lines to the target ([Morrigan's javelin (bh) (15191343)](https://oldschool.runescape.wiki/w/Morrigan%27s_javelin_(bh)?oldid=15191343)):
"You start to bleed as a result of the javelin strike." with the first damage, then "You continue to bleed as a result of
the javelin strike." with each later one. The Ursine chainmace's special bleeds players and monsters on its own schedule,
with ordinary hitsplats and no start line (rsprox 4095, 4096; [Revenant weapons](revenant-weapons.md#bear-down)).

## Cures

`combat:clear-bleed` `{ target }` ends it and sets `cleared` when a bleed was stopped. The javelin's and the
chainmace's bleeds listen to it too.

- **Haemostatic dressing:** Apply uses one dose and cures; it heals 5 Hitpoints only when it stopped a bleed and
  can be applied while not bleeding (Haemostatic dressing, above). Nothing is left after the last dose (the cache
  has no empty dressing).
- **Ornate rejuvenation pool:** [Ornate rejuvenation pool (15379192)](https://oldschool.runescape.wiki/w/Ornate_rejuvenation_pool?oldid=15379192)
  cures bleed with poison, venom and disease, but not for a player who drinks while already standing next to it
  ("The player must move at least one tile before interacting with the pool."); a drink right after a step counts.
- **Elidinis Statuette:** [Elidinis Statuette (15359774)](https://oldschool.runescape.wiki/w/Elidinis_Statuette?oldid=15359774)
  "cures venom, poison, bleed".
- **Flask of fervour (Leagues):** [Demonic Pacts League (15411764)](https://oldschool.runescape.wiki/w/Demonic_Pacts_League?oldid=15411764),
  6 May 2026: "Status effects such as bleed, poison and venom will now get cleared." (rsprox 4190).

## Not covered

- No recording shows a bleed being cured by a dressing, a pool or the statuette, so the dressing has no animation,
  sound, line or delay, and the cures say nothing.
- Logout ends it, as the bleeds before this plugin did; no source covers logout.
- A hit due while the player is delayed lands on its tick. In the recordings it waits for the delay to end: 4288's
  +11 hit lands at t13742, the first tick after a door's fade (t13739 to t13741), and 4190's last hit lands a tick
  late at t7829, after a teleport. Two recordings are too few to model.
- Vardorvis's death ending the bleed rests on two seasonal-world recordings (3285 Grid Master, 1156 Leagues VI);
  no Wiki page or normal-world recording covers it. The hit due on his death tick lands here, as in 3285 t18588;
  1156 t27850 has none.
- Sanguidae do not start it yet: the only recording, 4288 (revision 239, normal world), does not settle what does, and
  it contradicts the Wiki ([Sanguidae (15374172)](https://oldschool.runescape.wiki/w/Sanguidae?oldid=15374172): "their damage
  increases by 1 every two attacks. At 4 damage, they will cause a bleed effect"). Of its 41 sanguidae attacks, 40 hit the player
  (no 0; one, t5778, shows no hitsplat), 38 for 1 and 2 for 2, none higher; its two bleeds (2 a hit) start on the tick of a sanguidae's first hit of 1
  (t12436, t13728), and longer lives (five attacks at t5322-5334, four at t4444-4453) never rise above 1. No rule fits
  both bleeds and the other 39 attacks, so none is made up here. The Guthixian root is not in this server.
- The client's "Bleeding." buff-bar entry is not sent; no recording from revision 226 on sends one.
