# Aranei scouts: guided trips on Vampyrium

Two of the scouts take the player across Vampyrium after The Blood Moon Rises. The trips are routes in
`server/plugins/world/data/ferries.json` (`aranei-*`), played by the ferries' fade style. Test:
`server/tests/aranei-scout-trips.test.cjs`.

| Scout | Option | Slot | Lands |
| --- | --- | --- | --- |
| 15752, south of Sangvesti's bank (2577,7818) | Follow | 3 | (2654,7817), beside the forest's scout |
| 15754, in Sotfa Forest (2655,7817) | Sangvesti | 3 | (2576,7818), beside Sangvesti's scout |
| 15754 | Morytania | 4 | (3162,7711), beside the portal in Castle Drakan |

## From a recording of revision 243

Follow, six times (clicked at ticks 471, 945, 1317, 1700, 1910 and 2282), each the same:

- The player walks to (2576,7818). On that tick the screen fades out (30 cycles) and the minimap goes off.
- A tick later the player is at (2654,7817), facing the scout there.
- A tick after that the screen fades in (15 cycles) and the minimap is back.
- No message, no sound and no question. A bat's hit two ticks before (tick 473) did not stop it.

## From the OSRS Wiki (Aranei scout and its transcript, not recorded)

- The talks: "Would you like me to take you to the forest?" in Sangvesti, and "Would you like me to take you to
  Sangvesti? Or if you prefer, I could take you back to Morytania?" in the forest.
- Sangvesti goes back to the first scout. Morytania goes to the portal in Castle Drakan.

## Ours

- The ways back play like Follow. (2576,7818) is the tile live leaves from. (3162,7711) is where a recorded player stood
  to enter the Castle Drakan portal.
- Both offer their trips once The Blood Moon Rises is complete, and not during it.
- A destination the player may not go to is refused, as for the ferries, and a teleblock is left running.

Not implemented:

- On live the two scouts help only after the player has saved one from three Sanguidae on the path south of Sangvesti
  (`vampyrium_traversal_aranei_saved`, 15446). That fight is not built, so both offer their trips as soon as the quest is complete. The scout in
  Sangvesti uses his later talk, as his first one thanks the player for the rescue.
- The scout at Vampyrium's Castle Drakan (15749), who retrieves gravestones.
