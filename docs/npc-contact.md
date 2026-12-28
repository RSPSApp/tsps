# NPC Contact

The Lunar spell NPC Contact (cache name Astral Contact): the cast in
`server/src/main/typescript/elvarg/game/content/combat/magic/LunarSpells.ts`, the contact list and the
contacts in `server/plugins/interface/NpcContact.plugin.js` with `server/plugins/interface/data/npc-contact.json`.

## What live does (rsprox captures)

- **The cast** (rsprox 4045, rev 237, three casts): on the click the caster plays `lunar_human_magic_summon2`
  with `quest_lunar_magic_flax_strim` at height 92 and sound 3618. Seven ticks later the runes (1 astral,
  1 cosmic, 2 air) and the Magic XP (63, Wiki) go, `toplevel_mainmodal_open [-1, -1]` runs and `lunar_contact_npc`
  (interface 75) opens in the main modal. Clicking to walk in between (tick 746) doesn't stop it. Too few runes
  is refused on the click ("You do not have enough Cosmic Runes to cast this spell.", tick 326).
- **The list** is built by the client from the cache's `npc_contact` table (dbtable 130, 23 rows): cs2 1190 and
  2094 lay out the heads and names, and 9733 picks each row's alternate name or head from quest state, for
  example greyed-out locked contacts and Aya for Turael. The server sends nothing to fill it. In rev 242 the
  rows have no named components. Their "Contact" op runs cs2 9732, which sends `if_triggeroplocal` on
  `lunar_contact_npc:scrolllayer` (75:4) with `[contact_id, alt]`; `alt` is 1 only for Amy's contract op
  (cs2 9734).
- **A contact** (4045 tick 716 Watson, 4056 tick 808 Nieve, 1146 Duradel, 1698 Turael/Mazchna/Cyrisus):
  `lunar_contact_lastid` (varbit 5006) becomes the contact_id, the list closes and the NPC's conversation
  opens at once. The Slayer masters open their own Talk-to ("'Ello, and what are you after then?"), not the
  Wiki transcript's astral-contact variant ("'Ello, can I help you?").

- **The Dark Mage** (1840 ticks 9765-9778 and 1850 ticks 417-425, rev 227): "What do you want? Can't you see I'm
  busy?", then a menu of the help he gives: book, repair, pouch, nothing. After an answer the menu comes back without what was asked and with
  "Thanks." last. The pouches are whole again on his "Fine. A simple transfiguration spell..." line. With no free slot he
  refuses a pouch for the space, a Colossal pouch carried or not (1850 tick 734).
- **The spell's right-click** is the client's (cs2 2615): option 2 is the last contact's name, or their alternate's, and
  option 3 "Last-tier contract" while the last contact is Amy and her contracts have been discussed.

## What we do

- `NpcContact.plugin.js` opens the list, checks the locks and says who answers. Turael, Mazchna, Nieve and Duradel give way
  to Aya, Achtryn, Steve and Kuradal on cs2 9733's conditions (`REPLACED`).
- `magic:npc-contact-selected { player, name, contactId, npcId, alt, near, handled }` goes first, so a contact's own content
  answers. `npcId` is the head that speaks, `near` whether the contact is in the player's view, `alt` 1 for Amy's
  "Last-tier contract". `npccontact/Contacts.NpcContact.js` has the contact ids, `answerContact(api, contactId, talk)` for a
  plugin that answers one, and `live(play)` for steps worked out when the talk reaches them.
- The spell's options 2 and 3 skip the list. Without a last contact, or with one who has since become locked, they open it.
- Slayer masters open their own Talk-to through `npc-dialogue:start`, with no NPC in the world. Their menu has no "Have you
  any rewards for me, or anything to trade?" row: no recorded contact shows it (rsprox 823, 1142, 1150, 1698, 4056), and the
  Wiki's Astral Contact page lists only the task. Beside the player they say the Wiki's one line instead.

| Contact | Answered by | What the player gets |
| --- | --- | --- |
| Honest Jimmy | `troublebrewing/Contact.TroubleBrewing.js` | Time to the next Trouble Brewing game, and who is waiting |
| Bert | `diaries/ArdougneBertSandDiary.AchievementDiaries.js` | The day's 84 buckets of sand |
| Lanthus | `castlewars/Lanthus.CastleWars.js` | Time to the next Castle Wars game, and who is in each waiting room |
| Advisor Ghrim | `managingmiscellania/Ghrim.ManagingMiscellania.js` | Two questions about the kingdom. He collects, and his window moves workers but no money (Wiki) |
| Dark Mage | `runecrafting/DarkMage.Runecrafting.js` | Pouch repairs (the bank's too, Wiki), an Abyssal book, a small pouch |
| Murphy | `fishingtrawler/Murphy.FishingTrawler.js` | Whether the trawler is at sea, and who is waiting |
| Cyrisus | `npccontact/Cyrisus.NpcContact.js` | His four talks in turn; Dream Mentor and While Guthix Sleeps answer first |
| Smoggy | `farming/Charcoal.Farming.js` | What is in the charcoal furnaces (docs/farming.md) |
| Captain Ginea | `world/IntelligenceGathering.plugin.js` | The next gang meeting |
| Watson | `trails/Watson.TreasureTrails.js` | The clue scrolls he still needs (docs/treasure-trails.md) |
| Random | `npccontact/Random.NpcContact.js`, `data/npc-contact-random.json` | One of 26 characters |
| Barbarian guard | `quests/AlfredGrimhandsBarcrawl.Quest.js` | Vial smashing on or off |
| Amy | `construction/MahoganyHomes.Construction.js` | A contract, or one of the last tier |

- Locked contacts are refused: cs2 9733's lock conditions (the greyed-out head) are checked again on the
  trigger, since the greyed row still has its Contact op.
  For example Krystilia needs `wilderness_master_warning`, Konar `konar_spoken`, Mortimer
  `mortimer_introduction`, Spria `porcine` 40, Cyrisus `dream_prog` 16 and `wgs` 660 or less.

The talks are the Wiki's [Transcript:Astral_Contact](https://oldschool.runescape.wiki/w/Transcript:Astral_Contact). I found
no recording of any of them but the Dark Mage's on rsprox.net or rsprox.com. Where that page stops, the
[RuneScape Wiki's](https://runescape.wiki/w/Transcript:NPC_Contact) words for the same talk are used: Lanthus' answers,
Bert's line when there is sand to send, and Advisor Ghrim's goodbye.

## Ours

1. A second click on the spell before the list has opened is ignored, so one list costs one cast.
2. Dying, logging out or any modal opening before the list does ends the cast unpaid (no capture shows either), so it never
   pays or opens the list in a later life or over that modal. That counts the same modal mounted again after a close, and one
   opened and closed between ticks (`Player.getInterfaceOpens`). Walking, or closing the modal open since the click, doesn't.
3. A locked contact's list stays open and nothing is sent. Cyrisus, once lost in While Guthix Sleeps, gets the Wiki's box as
   a chat message.
4. Speaking to Konar sets `konar_spoken`, and Krystilia's first task sets `wilderness_master_warning` (Wiki: she can be
   contacted after the first Wilderness assignment).
5. "Within their vicinity" is the contact in the player's view. Bert's is the Dragon Inn, as the Wiki has it.
6. The last contact is kept over a logout.
7. Random's characters are equally likely, and so are the talks of one who has several. The Wiki has the Wise Old Man's fire
   blast, not its graphic or sound: those are the spell's.
8. The Dark Mage's "Actually, I don't need anything right now." ends the talk. With nothing to ask him for, it is said without
   a menu. He offers a small pouch only to someone who has none.
9. Honest Jimmy still says a game is ready to start during its 30-second countdown.
10. Lanthus' words for a waiting room with people in it, and for when no game is coming up.
11. Bert's own page's words for a full bank, and its menu for a player who has turned the deliveries off. With the bank's stack of sand at its limit
    he asks for less sand, and Advisor Ghrim for "a smaller stack" of what doesn't fit; both do so in person too.
12. The words when the kingdom's window, opened by the spell, refuses to deposit or withdraw.
13. Amy repeats a contract still in hand, as her Contract option does.
14. Once the player has died or left the game, a talk by the spell gives, takes, changes and opens nothing more. It ends at its
    next menu or step; Continue still reads the lines up to there (`whileTalking` on `npc-dialogue:start`,
    `npcs/StillTalking.js`). That covers every contact, and what is chosen after a talk: a Slayer task, its amount, and the
    kingdom's window after a Bank PIN. A quest that answers a contact itself (Dream Mentor, While Guthix Sleeps) plays its
    talk as before. In person the Dark Mage and Advisor Ghrim also stop once the player is more than 5 tiles away.

## Not covered

- The caster doesn't turn to a contact in view, and the `busy` varbit (12393) the cast toggles is not sent.
