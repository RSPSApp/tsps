# Draynor Manor's haunted scenery

The manor's doors, bookcases, secret-room lever and wardrobes had all been modelled as an instant
move on the click tick (or as nothing at all). On 5 December 2026 the bug-report folder
`draynor manor` recorded the shared defect: every one of these locs *opens for two ticks and the
player is walked through it*, never teleported.

- **Plugin:** `server/plugins/objects/PassThroughLoc.js` opens the loc and walks the opener
  through (one tile per tick, collision bypassed, as a forced walk). The Ernest the Chicken quest
  (`plugins/quests/quests/ErnestTheChicken.Quest.js`) owns the manor's doors, bookcases and the
  secret-room lever; Holy Grail owns the whistle-room door.
- **Wardrobes:** `server/plugins/objects/Wardrobes.plugin.js` swaps the cache's open leaves.
- **Tests:** `server/tests/draynor-manor-locs.test.cjs` drives every click through
  `ObjectActionPacketListener`.

## Captures and Wiki

| Evidence | Shows |
| --- | --- |
| rsprox 106205 [12159]-[12160] (closet door) | "You unlock the door." and sound 2419; inviswall 38848 replaces door 131, the open leaf 11445 stands at 3108,3367 turned a quarter, sound 58; two ticks later 131 returns and the leaf goes. |
| rsprox 106205 [12004]-[12008] (secret-room lever) | seq 834, lever down 161 for three ticks, sound 2400; "The lever opens the secret door!"; the player steps out under the lever at +2 and leaves through the bookcase at +4, sound 42. |
| [Wardrobe (skeleton, cobweb)](https://oldschool.runescape.wiki/w/Wardrobe_\(skeleton,_cobweb\)), [Wardrobe (skeleton, tidy)](https://oldschool.runescape.wiki/w/Wardrobe_\(skeleton,_tidy\)) | Open/Close swap the loc; 1/21 chance of the skeleton version (Mod Ash, 7 March 2022); Search on the skeleton answers "Eek! There's a skeleton in there!". |

The cache names each door's actionless open leaf: `draynorpanelleddoor_inactive` 11445,
`haunteddoorl_inactive` 11446, `haunteddoorr_inactive` 11447 and `hauntedbackdoor_inactive` 11448.
A wall loc's leaf stands one tile past the edge the closed loc blocks, turned a quarter
(face + 1); scenery such as the bookcase (`hauntedbookcaseopen` 157) swaps on its own tile.

## Behaviour by loc

| Loc | Object | Click | The player |
| --- | --- | --- | --- |
| Front doors | `haunteddoorl` 134, `haunteddoorr` 135 at 3108/3109,3353 | Open from outside | Walks inside to y 3354 while the doorway is held by 38848 and the leaf stands inside; the door is back two ticks later. From inside: "The doors won't open." (the Wiki: they lock behind you). |
| Back door | `hauntedbackdoor` 136 at 3123,3361 | Open, either side | Walks through to the other side (3360 or 3362), two-tick open. |
| Closet door | `closet_door` 131 at 3107,3367 | Open with the small key | "You unlock the door.", sounds 2419 and 58, inviswall + open leaf, walks to 3106 (or 3108 from the alcove). Without the key: "The door is locked." |
| Secret bookcases | `hauntedbookcasel/r` 155/156 at 3097,3358/3359 | Search | "You've found a secret door!", sound 54; the clicked bookcase becomes 157 for two ticks while the player walks into the secret room. |
| Secret-room lever | `hauntedleverup` 160 at 3096,3357 | Pull | seq 834, sound 2400, down loc 161 for three ticks; steps to 3096,3358 at +2 and leaves through the bookcase to 3098,3358 at +4 with sound 42. |
| Whistle-room door | `whistledoor` 22 at 3106,3361, plane 2 | Open, either side | The same two-tick open and walk through; the open leaf is 11445 (the same panelled door). |
| Wardrobes | `spookywardrobe` 388, `draynor_wardrobe` 5622 | Open / Search / Close | Opens to `_open` or, one time in 21, `_open_skeleton`; Search on the skeleton answers the Wiki line; Close restores the closed loc. |

## Puzzle ladders and the crypt stairs

- The basement ladder (`puzzle_ladder` 132 at 3117,9754) and the secret room's (`puzzle_ladder_top`
  133 at 3092,3362) now land on the walkable tile **south** of the destination ladder
  (3092,3361 and 3117,9753), not on the ladder's own blocked tile.
- The Vampyre Slayer stairs (`cryptstairsdown/up` 2616/2617) are staircases, so no climb animation
  plays: Count Draynor's climb event says `animate: false` (Ladders cannot see an object on the
  event to tell it is a staircase).

## Not verified

- No capture shows the front doors', back door's or whistle-room door's leaf positions: they use
  the closet's captured swing pattern (`face + 1`, leaf on the far tile) and the cache's own
  `_inactive` leaves. No capture shows their sounds either, so they play none (the closet's
  captured 2419/58 remain).
- No source quotes the empty wardrobe's Search line, so Search on the empty wardrobe does nothing
  rather than inventing a message.
- The 2025 Halloween possessed chairs that follow players around the manor are event-only content
  (the cache has no such NPC today); that report stays `needs-evidence`.
