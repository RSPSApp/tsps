# Aranei scouts: the rescue, the guided trips and the gravestones on Vampyrium

After The Blood Moon Rises, a player who saves an Aranei scout from three Sanguidae is taken across Vampyrium by two
others. The rescue is `server/plugins/npcs/AraneiRescue.plugin.js`; the trips are routes in
`server/plugins/world/data/ferries.json` (`aranei-*`), played by the ferries' fade style. Tests:
`server/tests/aranei-scout-rescue.test.cjs`, `server/tests/aranei-scout-trips.test.cjs`.

## The rescue

No recording shows it.

- **OSRS Wiki:** the scout is on the path between the Apsul Hunting Ground and the Ruined Village (2658,7792), attacked by
  three Sanguidae. Once all three are dead he says "Thank you." overhead, and talking to him gives his thanks. There is no
  reward but the trips.
- **Cache:** the scout is 15755 and his attackers 15756, with the other Sanguidae's level, stats and animations. Varbit 15446
  (`vampyrium_traversal_aranei_saved`) shows the two guides; 15447 is `..._saved_talked_after`.

Ours:

- It needs the quest complete: the Wiki says Vampyrium opens with it and does not mention the rescue in the quest.
- Each player has their own scout and Sanguidae, there while they are within 15 tiles. Leaving, dying or logging out before
  the last kill starts it over. It is not offered again after it.
- The Sanguidae stand beside him and swing at him every 3 ticks without hurting him, until they attack the player by their
  ordinary aggression. The place is single-way, so they come one at a time. They drop nothing, as the drop data has no table for them.
- The last kill sets 15446, whether or not the player then talks to him. He does not answer before it, and goes when the
  talk ends or the player leaves.
- 15447 is set by the first talk with the guide near Sangvesti, who thanks the player then and uses his later talk after it.
- Their hit and death sounds and the length of their death are those of the Sanguidae in Castle Drakan (16223). Their attack has no sound.

## The trips

| Scout | Option | Slot | Lands |
| --- | --- | --- | --- |
| 15752, south of Sangvesti's bank (2577,7818) | Follow | 3 | (2654,7817), beside the forest's scout |
| 15754, in Sotfa Forest (2655,7817) | Sangvesti | 3 | (2576,7818), beside Sangvesti's scout |
| 15754 | Morytania | 4 | (3162,7711), beside the portal in Castle Drakan |

They are spawned as the multi-NPCs 15751 and 15753, which 15446 shows as 15752 and 15754 and hides before the rescue.

### From a recording of revision 243

Follow, six times (clicked at ticks 471, 945, 1317, 1700, 1910 and 2282), each the same:

- The player walks to (2576,7818). On that tick the screen fades out (30 cycles) and the minimap goes off.
- A tick later the player is at (2654,7817), facing the scout there.
- A tick after that the screen fades in (15 cycles) and the minimap is back.
- No message, no sound and no question. A bat's hit two ticks before (tick 473) did not stop it.

### From the OSRS Wiki (Aranei scout and its transcript, not recorded)

- The talks: "Would you like me to take you to the forest?" in Sangvesti, and "Would you like me to take you to
  Sangvesti? Or if you prefer, I could take you back to Morytania?" in the forest.
- Sangvesti goes back to the first scout. Morytania goes to the portal in Castle Drakan.

### Ours

- The ways back play like Follow. (2576,7818) is the tile live leaves from. (3162,7711) is where a recorded player stood
  to enter the Castle Drakan portal.
- A destination the player may not go to is refused, as for the ferries, and a teleblock is left running.

## The gravestones

The scout by the portal in Castle Drakan's courtyard (2534,7843) moves a player's grave to them
(`server/plugins/npcs/AraneiGravestones.plugin.js`, `server/tests/aranei-scout-gravestones.test.cjs`).

- **rsprox.net 4269** (rev 239, a normal members' world) is the only recording I found of him. It has his spawn (tick 125: 15748 at
  2534,7843, facing south), his greeting (146, head 589) and the player's first line (148, head 588). The player then walks off,
  so the menu, the retrieval and varbit 15448 aren't on it.

- **Cache:** the multi-NPC 15748. Varbit 15448 (`vampyrium_gravestone_aranei_met`) shows him as 15749, with Talk-to only, or as
  15750, with Retrieve-gravestone and Give-feathers too.
- **OSRS Wiki** ([Aranei scout](https://oldschool.runescape.wiki/w/Aranei_scout), its transcript, and
  [Vial of blood](https://oldschool.runescape.wiki/w/Vial_of_blood)):
  - His price is a vial of blood (22446), 150 stymphike feathers or 50,000 coins. The coins can come from Death's Coffer or the
    bank as well (update of 8 July 2026).
  - Only a grave inside Vampyrium is moved, "near to" the player. Its own fee is still to pay.
  - His talks, and what he says without a grave, with one elsewhere and without the payment.

Ours:

- 15448 is set, and saved, once the first talk reaches "Thanks, I'll keep that in mind.".
- Retrieve-gravestone goes straight to his answer, as the transcript has the talk only.
- He takes the vial if the player carries one, then the feathers, then the coins: the order he names them in. The coins come
  from the first of the Coffer, the inventory and the bank that has all 50,000. Only the bank's have a line in the chat.
  (A grave's own fee has one from every source.)
- He takes his price again for a grave that already stands beside the player.
- If the player or he is gone when "Of course." has been read, the talk ends and nothing is taken or moved. If that happens
  during the first talk, he starts over the next time.
- The grave goes to the player's tile, or a free one beside it. It keeps its time, its items and its fee.
- The Wiki has "Until next time, my friend." open his later talk as well as end it, and so does ours.

Not implemented: Give-feathers, which belongs to the venators' hunt (varbit 15450).
