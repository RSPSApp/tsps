# Wandering dogs (Rescue)

After A Ruff Situation, nine lost dogs can be rescued and sent to the Dog Shelter
(`server/plugins/npcs/WanderingDogs.plugin.js`).

## Cache

Each dog spawns as its multinpc `<breed>_wander_multi`. The transform varbit shows the dog
(`transforms[0]`, the one with the Rescue op) at 0 and nothing at 1:

| Multinpc | Dog | Varbit (varp 5734) |
| --- | --- | --- |
| `collie_wander_multi` 16399 | Border Collie 16400 | `dog_unlock_1` 15833 |
| `corgi_wander_multi` 16401 | Corgi 16402 | `dog_unlock_2` 15834 |
| `greyhound_wander_multi` 16403 | Greyhound 16404 | `dog_unlock_3` 15835 |
| `chihuahua_wander_multi` 16397 | Chihuahua 16398 | `dog_unlock_4` 15836 |
| `samoyed_wander_multi` 16405 | Samoyed 16406 | `dog_unlock_5` 15837 |
| `shepard_wander_multi` 16407 | Bernese Mountain Dog 16408 | `dog_unlock_6` 15838 |
| `shiba_wander_multi` 16409 | Shiba 16410 | `dog_unlock_7` 15839 |
| `husky_wander_multi` 16411 | Husky 16412 | `dog_unlock_8` 15840 |
| `yorkie_wander_multi` 16413 | Yorkie 16414 | `dog_unlock_9` 15841 |

The plugin reads the visible id and varbit from the cache, so the table is for reference.

## Behaviour

- **Before the quest is complete** (rsprox capture, local 1002282 ticks 3026-3028): Rescue on
  the Samoyed gives only the game message `@mes_hl_red@You have nowhere to send this lost dog...`.
  There is no dialogue and the dog stays.
- **After** (Wiki transcripts "<Breed> (wandering)", npc-dialogues.json): the player says "Hey
  there, I can take you somewhere safe if you'd like?", the dog says "Arf arf!", then "The
  <Breed> heads to the dog shelter." The Wiki says this unlocks the breed for adoption.
- Ours: the breed's varbit is set when that last message shows, because no capture has a
  successful rescue. The dog then disappears for the rescuer only. The rescued set is saved
  (`wandering-dogs:rescued`, a bit per breed) and the varbits are sent again at login.

## Spawns

These come from the rsprox index (`local` recordings, where the dog was first added), with a wander
radius covering the captured roaming range. Husky and Chihuahua come from their Wiki maps.

| Dog | Spawn | Radius | Source |
| --- | --- | --- | --- |
| Border Collie | 2922,3288 | 18 | 1002189 (roams 2915-2950, 3281-3320) |
| Corgi | 2632,3302 | 19 | 1002152 (2609-2648, 3280-3318) |
| Greyhound | 1609,3477 | 18 | 1002391 (1604-1641, 3473-3491) |
| Chihuahua | 3507,3050 | 11 | Wiki map (22x60 rectangle) |
| Samoyed | 2816,3070 | 35 | 1002282 (2756-2827, 3070-3129) |
| Bernese Mountain Dog | 2710,3694 | 22 | 1001812 (2693-2727, 3667-3712) |
| Shiba | 1626,2997 | 18 | 1002597 (1598-1634, 2986-3017) |
| Husky | 1699,3945 | 25 | Wiki map (50x50 rectangle) |
| Yorkie | 3121,2419 | 8 | 1002456 (3108-3121, 2414-2426) |

## Adoption

The `dog_unlock_N` bits are the varp 5734 bits that Chase's adoption checks
(`server/plugins/quests/ruff/Puppies.Quests.js`, enum 5845's UNLOCK column). Rescuing a dog
therefore unlocks its breed for adoption, as the Wiki says.

## Not implemented

The cache has shelter copies of the rescued dogs: multinpcs 16415-16431 on the same varbits,
shown at 1 (Leo, Victor, Loot, Wrigley, Artsi, Timber, Keanna, Zoey, Smoky). They are not
spawned yet, so a rescued dog doesn't appear at the Dog Shelter (Wiki: 3037,3457).
