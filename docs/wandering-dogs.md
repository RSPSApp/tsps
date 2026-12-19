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

Each dog spawns as its multinpc. The spawn tile is the centre of the dog's roaming area: the
smallest box around both the tiles it was recorded on (rsprox `local` recordings) and its Wiki
`map1` rectangle. The wander radius is half that box's longer side, since tsps wander boxes are
square (`spawn ± radius`). Two dogs are off the centre: the Shiba by one tile, because the centre is
blocked, and the Chihuahua by seven, because the centre is inside a walled ruin it can't walk out
of. It spawns on the open shore east of the ruin instead.

| Dog | Spawn | Radius | Recorded (recording) | Wiki rectangle |
| --- | --- | --- | --- | --- |
| Border Collie | 2925,3300 | 40 | 2915-2950, 3281-3320 (1002189) | 2900-2940, 3260-3340 |
| Corgi | 2625,3312 | 32 | 2609-2648, 3280-3318 (1002152) | 2602-2624, 3289-3343 |
| Greyhound | 1627,3466 | 26 | 1604-1641, 3473-3491 (1002391) | 1602-1652, 3440-3490 |
| Chihuahua | 3514,3050 | 31 | none | 3496-3518, 3020-3080 |
| Samoyed | 2792,3097 | 36 | 2756-2827, 3070-3129 (1002282) | 2765-2825, 3065-3125 |
| Bernese Mountain Dog | 2710,3699 | 32 | 2693-2727, 3667-3712 (1001812) | 2690-2730, 3670-3730 |
| Shiba | 1625,2986 | 41 | 1598-1634, 2986-3017 (1002597) | 1586-1666, 2955-3005 |
| Husky | 1699,3945 | 25 | none | 1674-1724, 3920-3970 |
| Yorkie | 3124,2412 | 30 | 3108-3121, 2414-2426 (1002456) | 3094-3154, 2387-2437 |

The square box also reaches past the narrow side of a rectangle (the Chihuahua's 22-tile width
most of all); live roam areas aren't square, so that part can't be matched.

## Adoption

The `dog_unlock_N` bits are the varp 5734 bits that Chase's adoption checks
(`server/plugins/quests/ruff/Puppies.Quests.js`, enum 5845's UNLOCK column). Rescuing a dog
therefore unlocks its breed for adoption, as the Wiki says.

## Not implemented

The cache has shelter copies of the rescued dogs: multinpcs 16415-16431 on the same varbits,
shown at 1 (Leo, Victor, Loot, Wrigley, Artsi, Timber, Keanna, Zoey, Smoky). They are not
spawned yet, so a rescued dog doesn't appear at the Dog Shelter (Wiki: 3037,3457).
