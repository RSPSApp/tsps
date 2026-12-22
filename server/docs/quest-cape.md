# Quest point cape

The Quest cape is members-only. The Wise Old Man sells a Quest point cape and hood for 99,000 coins after every main quest in
cache DB table `quest` that this server has is complete. Eligibility matches each cache quest title
to one unique `QuestRuntime` definition; a duplicate definition closes the purchase, equip, emote,
and teleport gates. Two kinds of quest don't count:

- **Miniquests** (type 1 in the cache table), registered or not.
- **Cache quests with no definition here**, which nobody can do: A New Leaf, Rag and Bone Man III,
  A Shell of a Friend and The Graveyard in revision 243. Each counts from the day it is defined, and
  a worn cape then comes off at login until it is done, as on live when a quest is released.

Free-to-play worlds don't load this plugin, so no cape is sold, worn or trimmed there. The same
answer (`quest-cape:can-use`) gates the Achievement diary cape's Trim and Twiggy O'Korn's trimmed
sale, and the Music cape's Trim.

Talk-to plays the Wiki's Wise Old Man menu. The "another hood" option appears only after the
player has owned the cape (a persisted purchase flag covers a lost cape or a newly released
quest), and the purchase option only while every main quest is complete and the player does not
already own the cape; the recordings offer one of the two at a time. The hood is free and
needs one inventory slot; the cape and hood cost 99,000 coins and need two free slots, less a
slot freed when all the coins are spent. A full inventory, missing coins or an incomplete quest
list plays the Wiki's spoken refusal instead of a false hand-out. With no cape option available
the "More..." menu is taken directly, so the player sees its options without a page turn. The
Wise Old Man is free-to-play, so on those worlds the cape options are hidden and only the
free quest junk list is offered.

The same menu's "Could you check my items for junk, please?" option opens cache interface 371,
the Wise Old Man's Recycling Centre, after the Bank PIN guard. It lists junk items from the
cache's quest enums whose quests the player has completed. "Remove All" reveals the interface's
confirmation layer; Confirm clears every eligible item from every bank tab (not the inventory),
says "You have removed N items." and plays sound 1181. An item's own "Remove" op clears every
bank copy of that item. The buttons and item ops only act while interface 371 is open.

The cape can be trimmed or untrimmed after all tiers of every Achievement Diary are complete.
The requirement is checked from diary progress, not by looking for an Achievement diary cape;
OSRS permits this toggle even when a later quest temporarily removes the cape's wear requirement.
The cape teleports to the Legends' Guild gate.

The OSRS wiki lists the cape and hood at 99,000 coins, the trim requirement as all Achievement
Diaries, and the unlimited teleport as the Legends' Guild gates:
[Quest point cape](https://oldschool.runescape.wiki/w/Quest_point_cape).
