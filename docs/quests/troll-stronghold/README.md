---
quest: Troll Stronghold
key: troll_stronghold
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Troll Stronghold

No native playthrough recorded; natural completion pending.

## Recordings

Public recordings on rsprox.com, all normal worlds, each playing the quest from start to end:

| Recording | Date | Revision | Started | Completed |
| --- | --- | --- | --- | --- |
| 6246aaf50a0b49e09046af97d38ae021 | 2026-11-17 | 242 | t21742 | t22975 |
| 13e499ba511e42998cd4ae7c54da083c | 2026-11-27 | 243 | t7200 | t8286 |
| eccb0e8991794333b2b680e655c7bfc1 | 2026-12-11 | 243 | t277 | t1504 |
| ddea51bff7a64971af5b0ad9cd810bb4 | 2026-12-14 | 243 | t323 | t1282 |

On rsprox.net, normal worlds, revision 233 (September 2025), of players who had finished the quest: 740 and 741 (Eadgar and
Godric in their cells), 3250 (Denulth), 3252 (Dunstan and Tenzing).

## Findings

Audit for issue [#1983](https://github.com/RSPSApp/tsps/issues/1983) against the Wiki and rsprox
captures 3, 738-742 and 1633 (none of those shows Dad's arena).

- Fixed: the first rocks north of the Death Plateau (loc 3748) were the 44 Agility Trollheim
  shortcut; they need 15 Agility and worn climbing boots, as captured (capture 3).
- Fixed: the quest starts, with "You've started a new quest: Troll Stronghold", as the player says "I'll get
  Godric back!", two lines after "Yes." (ddea51bf t323, eccb0e89 t277, 13e499ba t7200, 6246aaf5 t21742).
- Fixed: 15 Agility is no longer asked for at the start. The Wiki's Troll Stronghold page lists it as "not
  required to start", and its transcript warns a player below it or below combat level 50. No public recording
  shows either player here; the box, its place before "Start the ... quest?" and the text for the skills are as in Rag
  and Bone Man II (2f5a2889 t1630, 2b821256 t1794). The two texts that name the combat level are not recorded.
- Fixed: Dad's challenge plays on walking into the arena; "I accept your challenge!" starts his
  attack; he surrenders ("Stop! You win.") instead of dying, which advances the quest; only
  "Prepare to die!" kills him and turns the spectators on the player; afterwards he can't be
  attacked or talked to.
- Fixed: the recorded lines of the quest's talks, and of Denulth's, Dunstan's and Tenzing's after it, have live's chat
  heads. The quest's own lines are in the four recordings above, which agree on each line they share ("I'll be going
  now." is in ddea51bf t619 and eccb0e89 t613 only). Denulth's other answers and goodbye (3250 t11572-11966), Dunstan's
  spikes and anvil (3252 t1997-2291), Tenzing's menu (3252 t6079-6797) and the prisoners' lines (740 t1789, t1851; 741
  t68) are recorded only after the quest; that they look the same before and during it is inferred from the same words.
- Open: these lines are in no public recording and keep the default head, 589. Both sites were searched by exact text
  and by speaker, and every line these speakers say in a public recording was listed.
  - Denulth: "...and?", "Hurry, friend. Find a way to free Godric!", "Oh, what great news! ..."; to him: "I'm sorry to hear
    that.", "I've found my way into the prison.", "That's all.", "I have freed Godric!".
  - Dunstan: "Have you managed to rescue Godric yet?", "Please hurry! ...", "Looks like you don't have enough money ...",
    "Looks like you don't have any room ..."; to him: "No thanks...".
  - Tenzing: "Hello again traveller. ..."; to him: "Hello Tenzing!", "I don't have the money on me.".
  - Dad: "What tiny human do in troll arena? ...", "Troll named after first thing try to eat!", "Coward. ..."; to him: "Why
    are you called Dad?", "I accept your challenge!", "Eek! No thanks.", "I'm not done yet! Prepare to die!".
- Open: after the quest Dunstan answers "How is your son getting on?" with "He was captured by those blasted trolls! ..."
  and "Talk to Denulth, ..."; live says "He is getting on fine! ..." (3252 t2062, head 569). Paying for his law talisman
  ends the talk before the coins change hands; live hands it over (3252 t1953-1954).
- Fixed: the first Attack on Dad brings up "Tiny human brave. Dad squish!", from up to 10 tiles away, and
  the fight starts on the tick the line goes, with his roar and an arrow over him that every hit sets
  again (ddea51bf t515-523, eccb0e89 t479-488, 13e499ba t7433-7437, 6246aaf5 t22032-22036). He gives in
  on the hit that leaves him under 20 hitpoints, whatever dealt it. His health bar gives ranges: he
  fights on with 19 or 20 left (ddea51bf t606, eccb0e89 t596) and stops with 19 or 20 (13e499ba t7474),
  17 to 20 (6246aaf5 t22137) and 9 to 12 (eccb0e89 t601, ddea51bf t611); only "on at 20, stopped at 19"
  fits them all.
- Ours: Dad stays on the player he is fighting. A second player's Attack, or taking up his challenge in his talk, gets
  "Someone else is fighting that." and nothing else until the first has won, left or died. No public recording shows
  two challengers.
- Fixed: the arena entrance and exit open (pass-through gates); Dad blocks the exit until beaten.
- Fixed: the pass tunnel comes out at the end it leads to (ddea51bf t665, t690; eccb0e89 t658, t684;
  13e499ba t7545, t7568; 6246aaf5 t22211, t22239). The way back is inferred; no public recording shows it.
- Fixed: the stronghold's entrance lands on live's tile (#9743) and sets varbit 2 (ddea51bf t808, eccb0e89
  t811, 13e499ba t7730, 6246aaf5 t22420); the varbit is on again at login for who has been in or holds the
  prison key's stage. The Fremennik diary's "Enter the Troll Stronghold" comes there, not already in
  the tunnel. All of it applies to every player; the recordings show quest stage 20 only.
- Fixed: only the clicked leaf of the arena's gates opens, with sound 71, and Dad says just "No human
  pass through arena without defeating Dad!" as the entrance opens (ddea51bf t506, t647; eccb0e89
  t467, t640; 13e499ba t7426, t7519; 6246aaf5 t22021, t22185). The rest of his challenge is in his
  Talk-to. The exit's east leaf is inferred, and so is what a player who has not started hears: the
  line, without its varbit. At all eight ticks live's player steps through as the leaf opens; ours
  follows a tick later, as at every gate here.
- Fixed: the Trollheim thrower path is multi-combat (Wiki multicombat map, capture 1633), and the
  throwers hold their tiles while throwing instead of chasing players down the mountain.
- Fixed: a Troll general dropped two prison keys (the drop table's and the quest's own).
- Fixed: a killed Twig or Berry gave two cell keys, one put in the inventory and one from the drop table.
  The one key now falls to the floor as he does, two ticks before his other drops, for the killer only,
  200 ticks (ddea51bf t1080 and t1177, eccb0e89 t1183 and t1290, 13e499ba t8129 and t8185).
- Open: at those six ticks live also plays the guard's death sound, 866. Ours is silent: the shared combat sound data has
  no entry for Twig or Berry (4131, 4132).
- Fixed: a valid pickpocket of sleeping Twig or Berry now either yields that guard's cell key or
  wakes the guard to attack. The integer-level success values follow the published [Twig](https://oldschool.runescape.wiki/w/Twig)
  and [Berry](https://oldschool.runescape.wiki/w/Berry) charts; TSPS keeps the guaranteed
  level-81 endpoint for higher levels. Equipment modifiers and exact retail timing are not
  established here.
- Fixed: a successful pickpocket is the attempt's line on the click and, a tick later, the hand, its sound,
  "You pick the guard's pocket and find a key." and the key (6246aaf5 t22786-22787, t22866-22867). An empty pocket has the
  sound too (capture 740 t1739).
- Open: a failed pickpocket is in no public recording; its line, timing and what the guard does are as before.
- Fixed: the prison door opens and shuts behind the player (capture 740).
- Fixed: unlocking the prison door, not the general's death, is stage 30, with "You unlock the prison
  door."; the key is used up on that tick and the player walks through with an ordinary step (ddea51bf t972,
  eccb0e89 t1077, 13e499ba t8011, 6246aaf5 t22744). Live's step comes on that same tick, ours one tick later (shared
  door code).
- Inferred: the door stays unlocked for that player without the key, also after a logout. No public recording comes
  back to it during the quest; after the quest it needs no key (capture 740).
- Fixed: cell doors swing open and lock again per unlock, so every player frees their own
  prisoners; Godric and Eadgar answer Talk-to from their cells (captures 740, 741).
- Fixed: "You unlock the cell door." with its sound, the player's turn to the prisoner, his thanks and Godric's
  varp 317 = 40 come together (the varp stays 30 with both keys in hand); the door opens only as the prisoner reaches
  it, two ticks, and he walks down the corridor and is gone (Godric: ddea51bf t1191, eccb0e89 t1301,
  13e499ba t8196, 6246aaf5 t22878; Eadgar: t1090, t1196, t8203, t22885). Eadgar is back in his cell 59
  ticks later (ddea51bf t1181, eccb0e89 t1286); Godric's return is not in a public recording and is
  given the same time.
- Fixed: the prison's Exit and the Secret Door work; the Trollheim advanced rocks (loc 16523)
  follow capture 3 and no longer strand players on the ledge.
- Fixed: the reward has live's jingle (152), talisman model and three lines (ddea51bf t1282, eccb0e89
  t1504, 13e499ba t8286, 6246aaf5 t22975). Open: on that tick live also silences the area's music (song
  147), refills run energy and opens the rating prompt (983; three ticks later in 6246aaf5).
- Fixed: the prison's Exit says "You open the door." and sets varbit 1 (saved) as it lands the player in the
  pass (eccb0e89 t1330, the only public recording that uses it).
- Open: Berry (sleeping) is aggressive from the generated monster data (the Wiki infobox also
  says so, though its text says he only wakes on a failed pickpocket).
- Open: Dad's knock-back swing, the 16523 climbing animation and the Secret Door's refusal
  message have no capture.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q120); PRs: [#1184](https://github.com/RSPSApp/tsps/pull/1184).
