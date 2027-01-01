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
smallest box around both the tiles it was recorded on and its Wiki `map1` rectangle. The wander
radius is half that box's longer side, since tsps wander boxes are square (`spawn ± radius`).
Three dogs are off the centre: the Corgi and the Shiba by one tile, because the centre is blocked,
and the Chihuahua by seven, because the centre is inside a walled ruin it can't walk out of. It
spawns on the open shore east of the ruin instead.

The recorded range is every tile the dog was seen on in all the normal-world recordings of
revisions 241-243 that show it (rsprox `local` ids): 31 for the Border Collie, 172 for the Corgi,
12 for the Greyhound, 33 for the Samoyed, 60 for the Bernese Mountain Dog, 18 for the Shiba and one
for the Yorkie. The table names recordings that reach its edges.

| Dog | Spawn | Radius | Recorded (recordings) | Wiki rectangle |
| --- | --- | --- | --- | --- |
| Border Collie | 2937,3300 | 40 | 2904-2974, 3266-3330 (1001678, 1001768, 1002218) | 2900-2940, 3260-3340 |
| Corgi | 2614,3306 | 41 | 2576-2655, 3268-3346 (1001862, 1001926, 1002082, 1002115) | 2602-2624, 3289-3343 |
| Greyhound | 1631,3469 | 30 | 1602-1661, 3443-3499 (1002073, 1002969, 1003021) | 1602-1652, 3440-3490 |
| Chihuahua | 3514,3050 | 31 | none | 3496-3518, 3020-3080 |
| Samoyed | 2800,3091 | 45 | 2756-2845, 3053-3129 (1002055, 1002270, 1002282) | 2765-2825, 3065-3125 |
| Bernese Mountain Dog | 2717,3694 | 39 | 2691-2745, 3655-3733 (1001788, 1001824, 1002693, 1002813) | 2690-2730, 3670-3730 |
| Shiba | 1625,2986 | 41 | 1598-1659, 2969-3018 (1002308, 1002597, 1002791, 1002874) | 1586-1666, 2955-3005 |
| Husky | 1699,3945 | 25 | none | 1674-1724, 3920-3970 |
| Yorkie | 3124,2412 | 30 | 3108-3121, 2414-2426 (1002456) | 3094-3154, 2387-2437 |

The square box also reaches past the narrow side of a rectangle (the Chihuahua's 22-tile width
most of all); live roam areas aren't square, so that part can't be matched.

## Adoption

The `dog_unlock_N` bits are the varp 5734 bits that Chase's adoption checks
(`server/plugins/quests/ruff/Puppies.Quests.js`, enum 5845's UNLOCK column). Rescuing a dog
therefore unlocks its breed for adoption, as the Wiki says.

## At the shelter

The cache has a second multinpc for each dog, on the same varbit and shown at 1. They stand at the Dog Shelter, so a
rescued dog is there for its rescuer only, from the moment it is gone from the wild:

| Multinpc | Dog | Name | Spawn |
| --- | --- | --- | --- |
| 16415 | Chihuahua | Leo | 3036,3459 |
| 16417 | Border Collie | Victor | 3038,3460 |
| 16419 | Corgi | Loot | 3038,3456 |
| 16421 | Greyhound | Wrigley | 3036,3457 |
| 16423 | Samoyed | Artsi | 3037,3455 |
| 16425 | Bernese Mountain Dog | Timber | 3037,3460 |
| 16427 | Shiba | Keanna | 3038,3454 |
| 16429 | Husky | Zoey | 3036,3454 |
| 16431 | Yorkie | Smoky | 3037,3456 |

- **Area:** each breed's Wiki page gives the rescued dog the same 8 by 12 rectangle around 3037,3457, and the
  [Dog Shelter](https://oldschool.runescape.wiki/w/Dog_Shelter) page has them "wandering in or around the shelter".
- **Ours:** the tiles, and a wander radius of 3, which keeps every dog inside that rectangle. No recording on rsprox.net or
  rsprox.com has one of the nine (searched by number, 2026-12-31).
- They have no options (cache), only an examine.
