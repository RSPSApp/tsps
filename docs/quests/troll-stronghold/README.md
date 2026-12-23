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

## Findings

Audit for issue [#1983](https://github.com/RSPSApp/tsps/issues/1983) against the Wiki and rsprox
captures 3, 738-742 and 1633 (none of those shows Dad's arena).

- Fixed: the first rocks north of the Death Plateau (loc 3748) were the 44 Agility Trollheim
  shortcut; they need 15 Agility and worn climbing boots, as captured (capture 3).
- Fixed: Dad's challenge plays on walking into the arena; "I accept your challenge!" starts his
  attack; he surrenders ("Stop! You win.") instead of dying, which advances the quest; only
  "Prepare to die!" kills him and turns the spectators on the player; afterwards he can't be
  attacked or talked to.
- Fixed: the arena entrance and exit open (pass-through gates); Dad blocks the exit until beaten.
- Fixed: the pass tunnel comes out at the end it leads to (ddea51bf t665, t690; eccb0e89 t658, t684;
  13e499ba t7545, t7568; 6246aaf5 t22211, t22239). The way back is inferred; no public recording shows it.
- Fixed: the stronghold's entrance lands on live's tile (#9743) and sets varbit 2 (ddea51bf t808, eccb0e89
  t811, 13e499ba t7730, 6246aaf5 t22420); the varbit is on again at login for who has been in or holds the
  prison key's stage. The Fremennik diary's "Enter the Troll Stronghold" comes there, not already in
  the tunnel. All of it applies to every player; the recordings show quest stage 20 only.
- Fixed: the Trollheim thrower path is multi-combat (Wiki multicombat map, capture 1633), and the
  throwers hold their tiles while throwing instead of chasing players down the mountain.
- Fixed: a Troll general dropped two prison keys (the drop table's and the quest's own).
- Fixed: a valid pickpocket of sleeping Twig or Berry now either yields that guard's cell key or
  wakes the guard to attack. The integer-level success values follow the published [Twig](https://oldschool.runescape.wiki/w/Twig)
  and [Berry](https://oldschool.runescape.wiki/w/Berry) charts; TSPS keeps the guaranteed
  level-81 endpoint for higher levels. Equipment modifiers and exact retail timing are not
  established here.
- Fixed: the prison door opens and shuts behind the player (capture 740).
- Fixed: cell doors swing open and lock again per unlock, so every player frees their own
  prisoners; Godric and Eadgar answer Talk-to from their cells (captures 740, 741).
- Fixed: the prison's Exit and the Secret Door work; the Trollheim advanced rocks (loc 16523)
  follow capture 3 and no longer strand players on the ledge.
- Open: Berry (sleeping) is aggressive from the generated monster data (the Wiki infobox also
  says so, though its text says he only wakes on a failed pickpocket).
- Open: Dad's knock-back swing, the 16523 climbing animation and the Secret Door's refusal
  message have no capture.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q120); PRs: [#1184](https://github.com/RSPSApp/tsps/pull/1184).
