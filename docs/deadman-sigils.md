# Deadman Sigils

The combat sigils from Deadman: Armageddon, for the permanent Deadman mode only. Everything here is behind `DeadmanMode:enabled` (off by default); on any other world no sigil hook, drop, shop entry or option is registered and the items behave as the ordinary cache items. Wiki and recordings win over this document wherever they disagree. Values marked **(ours)** are not from the Wiki or a recording: they are our own design and can change.

Status: attuning, unlocking, unattuning, the duplicate cash-out, death handling and the drops are in the Sigils plugin; the skull and Skull Store (Deadman: Annihilation only) are in `DeadmanMode` (`deadman/Skull.DeadmanMode.js`); the passive effects are under "Built effects". The prices in the tables below are the drop weights (SIGILS.md's Armageddon coin values), not the Skull Store's.

The skull, the Skull Store and Skull Points belong to Deadman: Annihilation only (the only iteration the Wiki has them in): `DeadmanMode:iteration` `annihilation` loads them. The permanent world has none of them and keeps the duplicate cash-out below.

## How they work

- **Attune** a sigil from your inventory to turn it on. You can have up to **3** attuned at once.
- **Unlock** sigils (marked below) are permanent once unlocked and **don't count** toward the 3.
- An attuned sigil works while it's in your **inventory or bank**, and you **keep it on death**.
- You can only attune or unattune in a bank (Wiki: "Sigils may only be attuned while in a bank ... Unattuning the sigil must also be done in a bank"), and not while in combat or skulled.
- **Unattune** a sigil to free up a slot. Attuning and unattuning play the Deadman cast animation and graphics.
- Attuned sigils are always kept on death, an Ultimate Ironman included (Wiki gives no exception), and can't be destroyed until unattuned.
- Activated sigils have **Activate** (start the effect) and **Check** (time left or cooldown).

### Sigils that can't be combined

Only Swashbuckler, Gunslinger and Arcane Swiftness (pick one; Wiki: "Cannot be used in conjunction").

Resistance/Titanium, Aggression/Rampage and Fortification/Rampart can all be attuned together: the Wiki only says their effect "does not stack" and that there is no limit on permanent sigils. The effect code applies the stronger of each pair, not both.

## How to get them

### Monster drops

Every monster out in the world can drop a sigil (Deadman worlds only). Raids, minigames and events don't drop them (no Inferno, Colosseum, Chambers of Xeric, Pest Control, Wintertodt and so on). The Wilderness counts, revenants and the Wilderness bosses included (they place their own loot, so they ask for the sigil themselves).

The other bosses that hand out loot of their own ask for it too (`sigils:kill-drops`, then `sigils:dropped` for the announcement): Zalcano and her golems, Nex, the Nightmare and Phosani's Nightmare, the Hueycoatl, the Revenant maledictus, and the Maggot King as his corpse is harvested. A kill makes one roll, for the player who did the most (ours, as for every other kill; the Hueycoatl's is the top damager among those who qualify for loot, as the others' are, while its Big bones stay with the top damager overall). A golem rolls by its own 14 hitpoints, like any monster. Two more kills that place their own loot ask too: a juvenile vampyre the Guthix balance cures to death, and the Mimic in its arena, whose sigil lies by it because the casket pays the rest. The quest Hespori pays no loot, so it rolls none. Araxxor's and the Royal Titans' sigil lies by the corpse, beside a Slayer key, so it is not lost with a Destroy or a Sacrifice (each Royal Titan is a kill of its own, so a pair of titans makes two rolls), and public Scurrius's stays in the most damaging player's loot. The Kraken and the Shellbane Gryphon roll like any monster: their own code only stops the loot of a private room that is already gone, and of a kill off task, which gives nothing at all. Clan Wars is a minigame, so its monsters drop none. The Doom of Mokhaiotl (loot per delve level, held until claimed) and the Moons of Peril (loot from a chest) drop none yet.

Each kill makes two rolls (the whole drop design below is **ours**: the Wiki gives no formula):

1. **Does a sigil drop?** The more hitpoints the monster has, the better the chance: 1 in 100,000 ÷ its hitpoints (ours).

   | Monster | Hitpoints | Chance |
   |---|---|---|
   | Hill giant | 35 | 1/2,857 |
   | A 100-hitpoint monster | 100 | 1/1,000 |
   | Big bosses | 1,000+ | 1/100 (the best possible) |
   | Very weak monsters | — | never worse than 1/20,000 (ours: hitpoints are held to 5..1,000) |

2. **Which sigil?** Cheaper sigils are much more common. A 750K starter sigil drops 20 times as often as a 15M one.

The server's drop rate boosts the chance too (ours: the `Sigils:dropRateMultiplier` setting). Every sigil drop is announced to the whole world (ours: the wording and the announcement are invented).

### The Skull Store (Annihilation)

Sigils are bought with **Skull Points** at the Deadman's Skull Store, the cache's omnishop (`deadman_skull_shop`, interfaces 819/806),
opened by **Shop** on the **Deadman's skull** (item 33065, untradeable; Wiki: Deadman's skull). The skull is given at login when the player
holds none. The cache's own price per sigil applies (Wiki: Deadman: Annihilation/Skull shop): 100 Resistance, Deft Strikes, Alchemaniac,
Remote Storage, Enhanced Harvest and Specialised Strikes; 150 Consistency, Onslaught, Deception, Infernal Chef; 250 Lightbearer, Litheness, Faith,
Hoarding, Automation; 350 Rigorous Ranger, Meticulous Mage; 500 the starter three, Barrows, Porcupine, Fortification, Finality and most utility;
1,000 to 3,000 the Master and Titanium tier; 5,000 Swashbuckler, Gunslinger, Arcane Swiftness, Adroit, Conclusion; 10,000 Aggression, Rampage.
The store sells the unattuned item; Attune or Unlock it in a bank as above. Quest lamps and the Ruinous Powers tome are listed but refused
("That is not available yet."): their rubbing and the prayer-book swap are separate content.

The balance is the saved `deadman:skull-points-earned` less `deadman:skull-points-spent`, sent as varps `deadman_skull_points` and
`deadman_skull_points_used`. Points come from other plugins through `deadman:skull-points` `{ player, amount, source }`.

### Skull Points (Annihilation)

Earned through `deadman/Points.DeadmanMode.js` (Wiki: Deadman: Annihilation/Points; quest points give none): levelling (5 a level to 49, 10 from 50, 300 for 99; each level once), 10 for each new Collection Log slot,
clue caskets (beginner 5, easy 8, medium 15, hard 20, elite 30, master 55; five times that for the first of a tier), diary tasks (easy 15, medium 25, hard 40, elite 60) and
combat achievement tasks (easy 10 to grandmaster 75). Boss kills pay a first-kill figure and then a figure per kill, up to 100 kills a boss (`deadman/data/boss-points.json`, the Wiki's table; matched by NPC name, Barrows 5 a brother; raids are not matched, an Awakened boss pays as its normal form). Breach damage is not built.

### Duplicates

**Permanent:** trying to attune a sigil you already have attuned offers to **cash it out for 125,000 coins** (`sigilCashOutCoins` in
`data/iterations.json`). This is a custom value of ours: the Wiki has no coin cash-out. **Annihilation:** duplicates sell back on the skull, as below.
Reborn, Apocalypse and Armageddon have neither.

A duplicate sigil (one the player has attuned, or a second copy held) sells back **at its purchase price** when it is used on the Deadman's
skull or sold on the Skull Store's side panel (Wiki: "Duplicate sigils can be sold back to the skull shop by using them on the deadman's skull").
The free starting sigil (`deadman:grant-starter-sigil`) does not sell back. Not built: the choice that would send it (no player gets one yet), reclaiming a lost skull from the Emblem Trader, the skull's Unlocks, Swap and Breach Check options, and the archaic emblem exchange. Caskets pay for the first 100 of a tier; one that turns into the Mimic counts as it is opened (`treasure-trails:casket-mimic`), and its chest pays nothing more.

## The sigils

### Starter sigils (750K, the most common drops; every price here is ours, used as the drop weight)

| Sigil | Effect |
|---|---|
| Ruthless Ranger | Ranged hits have a 10% chance to cripple: 3 hits of 15 over the next few ticks, draining the target's run energy |
| Formidable Fighter | +30 melee accuracy. 30% chance to prime your next hit for +10 damage |
| Menacing Mage | Magic hits have a 10% chance to curse: 3 hits of 18 |

### Accuracy

| Sigil | Price | Effect |
|---|---|---|
| Rigorous Ranger | 2.5M | +20 ranged accuracy, 50% ammo saving |
| Meticulous Mage | 2.5M | +40 magic accuracy, 50% rune saving |
| Barrows | 2.5M | +40% accuracy with Barrows weapons, and Barrows gear doesn't degrade |
| Deft Strikes (unlock) | 5M | +20% accuracy against monsters |
| Adroit | 5M | +1% accuracy for every hitpoint you're missing |
| Precision | 7.5M | +50% accuracy against monsters |
| Meticulousness (unlock) | 15M | +75% accuracy against monsters |

### Damage

| Sigil | Price | Effect |
|---|---|---|
| Consistency | 2.5M | +1 damage on every hit |
| Aggression | 7.5M | +10% damage dealt, but +5% damage taken |
| Rampage | 7.5M | Each rampage count gives +3% damage and +3% accuracy, up to 3 counts; the count resets after 6 seconds without attacking (Wiki: Sigil of Rampage) |
| Restoration (unlock) | 10M | Heals you for 10% of the damage you deal (not on special attacks) |

### Defence

| Sigil | Price | Effect |
|---|---|---|
| Fortification | 2.5M | +50 defence against melee and ranged |
| Resistance (unlock) | 5M | 25% less damage from monsters |
| Pious Protection | 5M | 35% less damage when your protection prayer matches the attack, 5% more when it doesn't |
| Rampart | 10M | +100 defence against melee and ranged |
| Titanium (unlock) | 15M | 60% less damage from monsters |

### Speed and regen

| Sigil | Price | Effect |
|---|---|---|
| Resilience | 2.5M | 15× hitpoint regeneration |
| Lightbearer | 5M | Faster special attack regeneration |
| Swashbuckler | 10M | Melee weapons attack 1 tick faster |
| Gunslinger | 10M | Ranged weapons attack 1 tick faster |
| Arcane Swiftness | 10M | Magic attacks are 1 tick faster |

### Activated sigils (right-click "Activate")

| Sigil | Price | Effect | Lasts | Cooldown |
|---|---|---|---|---|
| Binding | 2.5M | +75% accuracy against bound, snared or entangled targets | 12 seconds | 15 seconds |
| Specialised Strikes | 5M | Special attacks cost 10% less | 12 seconds | 20 seconds |
| Porcupine | 5M | Attackers take 4 recoil damage | 15 seconds | 60 seconds |
| Finality | 7.5M | Your next special attack is guaranteed to hit | 12 seconds | 30 seconds |

## Built effects

The numbers below are Deadman: Annihilation's (the Wiki's Annihilation row of each Sigil page); the tables above are the Armageddon values of SIGILS.md
and differ (Aggression has no damage taken penalty here). `sigils/Effects.Sigils.js`; an attuned sigil held in the inventory or bank is active:

- Damage: Consistency +1 on a landed hit; Aggression +10%; Rampage +7% damage and accuracy a count (alternate combat styles, up to 2, same style or 6 idle seconds resets; not with Aggression);
  Restoration heals 10% of the damage a single-target hit takes, rounded up (not specials); Resistance 25% and Titanium 60% less from monsters (the better one only);
  Pious Protection 35% less with the matching protection prayer, 5% more with a wrong one.
- Accuracy (the attack roll): Deft Strikes +30% and Meticulousness +75% against monsters; Adroit 1% per missing hitpoint, 2% at or below 20 hitpoints.
- Speed: Swashbuckler, Gunslinger, Arcane Swiftness take 1 tick off a melee, ranged or magic base attack speed above 4 (rapid counts on top; Gunslinger not for the crystal bow, Bow of faerdhinen or Morrigan's throwing axe).
- Activated (`sigils/Activated.Sigils.js`; Activate and Check on the attuned item): Specialised Strikes (12 s, next special 10 energy cheaper, then 10 s cooldown), Porcupine (25 s, damage back to the attacker of each landed hit taken, 1 minute cooldown: 2 up to combat level 80 and 4 from 81. The Wiki gives these per world bracket; going by the wearer's own combat level is **ours**, since one world here holds every level), Finality (12 s, next special attack accurate, 10 s cooldown). Timed by game ticks; the cooldown starts when the effect is used up or ends.
- Not built: the starter sigils' procs, Rigorous Ranger/Meticulous Mage (ammo and rune saving, flat accuracy), Barrows, Fortification (needs the defence bonus, not the roll), Lightbearer
  (special regeneration), Binding. Precision, Rampart, Resilience and Binding have no Annihilation row on the Wiki.

## Coming later

- **Onslaught** and **Augmented Thrall** exist as items but don't do anything yet, so they don't drop and aren't sold.
- The skilling and utility sigils from Deadman aren't in yet. This first batch is the combat sigils.
