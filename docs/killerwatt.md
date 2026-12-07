# Killerwatt

Killerwatts (ids 469 and 470) hit much harder against a
player without insulated boots (Wiki, <https://oldschool.runescape.wiki/w/Killerwatt>).
They live on the Killerwatt plane; the way there is in [killerwatt-plane.md](killerwatt-plane.md).

| Attack | With insulated boots | Without |
| --- | --- | --- |
| Melee | max 6 | max 15 |
| Ranged (magical ranged) | max 8 | max 15 |

## Before

The monster dump carries a single max hit for the NPC (8), and the engine gives it one style
(melee), so a Killerwatt hit for up to 8 whatever the target wore: 2 more than the Wiki's melee
maximum with the boots and barely half of the 15 without them.

## Now

`server/plugins/npcs/Killerwatt.plugin.js` hooks `onCombatHitDamage`. For an accurate Killerwatt
hit on a player it re-rolls the hit between 0 and the Wiki maximum for what the player wears
(boots by item name, `Insulated boots`): 6 for melee with the boots, 15 for any hit without them.
Splashes are untouched, and protection prayers still apply afterwards.

Both maxima come from data, not the plugin: `server/data/definitions/npc-max-hits.json` is
osrsreboxed-db's export of every max hit the Wiki infobox lists, with its label (imported
unchanged, never hand-edited). `NpcDefinitionLoader` reads it, name-guarded like the status
immunities, and `NpcDefinition.getMaxHits()` returns the list (`[]` for an NPC without one;
`getMaxHit()` is still the dump's single value for every NPC). For a Killerwatt the plugin
takes the entry labelled `Melee` (6) as the insulated melee maximum and the entry whose label
contains `without insulated boots` (15) as the uninsulated one. Data from before the file
falls back to the Wiki's 6 and 15.

## Forms and styles

The cache has two Killerwatt NPCs: **470** is the floating ball (`killerwatt_ball_ready_update`)
and **469** is the biped (`killerwatt_biped_ready`, attack `killerwatt_biped_attack`, cast
`killerwatt_biped_cast`). The plane spawns 470. `server/plugins/npcs/Killerwatt.plugin.js`
turns 470 into 469 when Attack is clicked (or when a hit lands without a click), playing the
cache's `killerwatt_transform` graphic (2651) on the old ball as the limbs appear.

The plugin's `onNpcAttackOption` also makes the click hostile, as the Wiki says
(Killerwatt#Strategy: once clicked it grows limbs and turns on the player). It applies to
forms 470/469 only, and only when the click's real permission check allows the attack (Slayer,
area, single combat). The check is called without the combat method so a spell's own `canCast`
cannot send its refusal a second time. An accepted click that finds the monster idle gives it
the clicker as its target.

Wiki (Killerwatt#Strategy):

- Attacked in melee (or from an edge-adjacent tile), it keeps trying to reach melee range. A
  melee attack clicked from a distance also counts; this is the melee break.
- Ranged from at least two tiles, it answers with magical ranged attacks and does not close
  into melee.
- In melee range without the break, it alternates between the two. The melee-only style is for
  the break: the killerwatt's first attack must land before the player's first hit, and the
  player must have walked away from it (their combat target is no longer the killerwatt).
- `combat:keep-target` holds a chase's target across the plane; there is no distance leash, because
  the Wiki ends the chase only when the killerwatt dies, the player leaves the plane, dies or logs
  out. An ordinary ranged fight keeps core's own range (7 + 13) from the spawn.
- The plane's `Area` clears the chase when the player leaves the plane, dies or logs out, or when
  the killerwatt loses its target; a later player does not inherit it.

The plugin registers a combat method for 469: attack speed 2, melee distance 1 while chasing
and otherwise the Wiki's 13-tile reach; adjacent without the melee break, it picks melee or
ranged at random. The cast uses the cache's cast animation and core's generic NPC magic
projectile (91) because no capture or cache spotanim identifies Killerwatt's own projectile.

## Not done

- **Exact projectile and cast timing.** No recording of Killerwatt combat was found. The
  generic magic projectile and `Projectile.LEGACY_MAGIC_END_BASE` timing are the engine's
  standard NPC cast, not a captured Killerwatt value. The 8-with-boots ranged maximum is the
  dump's; the boots plugin leaves ranged hits alone with boots and rerolls them to 15 without.
- **Magical ranged accuracy.** The cast rolls as `RANGED`, so it checks the player's ranged
  defence. The Wiki calls it magical ranged, which should use magic defence and Protect from
  Missiles; core has no magical-ranged accuracy roll.
- Other insulated-boots effects (Verzik's electric ball, rune dragon electricity) belong to
  other fights.

## Verification

`node --test tests/killerwatt.test.cjs` (after `yarn build`) covers both maxima, the
unchanged cases, the loaded `getMaxHits()` list for both cache Killerwatts, and that the
maxima follow the labelled entries. In game, fighting a Killerwatt with Attack, Strength and Defence at 1: the
old code with the boots worn produced hits of 7 and 8 (24 samples, max 8); with the plugin
the same set-up capped at 6 (19 samples), and without the boots hits of 9 to 15 appeared
(17 samples, max 15).
