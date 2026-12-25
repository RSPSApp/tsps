# Quest journal

What the quest list's "Read journal" opens, from rsprox captures of live OSRS (revisions 224-239)
and the rev 241 cache.

## Native quest list (399)

The browser and RuneLite Gateway use the cache's own quest-list scripts (1340/2633),
rows, colours, headings, sorting, filters and scrollbar. A row's child index is the
quest table's `id` column, not its DB row number or position on screen. Both clients
send that same identity to QuestRuntime; there is no custom quest-list packet or
Gateway row-translation layer.

RSProx [4267](https://rsprox.net/download/4267) enables native operations 1–5 on
399:7. The current cache's row range is 0–217; the operation mask is `0x3e`.
View info, Read journal, Show on map and the two Wiki actions use their native
interfaces/scripts. Pin journal's cache label is dormant: live does not enable OP6.
Capture [3072](https://rsprox.net/download/3072) proves OP5 calls script3300 with
`["Search", "", "", "", "<quest>/Quick guide"]`. OP4's plain canonical page name
uses the same Wiki lookup path; that argument is inferred from the native guide
label and Wiki page naming, not independently captured. The browser implements
CS2 OPENURL through its shared HTTP/HTTPS link-opening boundary and preserves the
native new-window flag.

The active revision241 table contains 184 main quests, 20 miniquests and ten RFD
subquests. Native header variables publish maximum343 Quest Points, main completed
6347/total11877, miniquests completed14162, and subquests completed13987. Earned
Quest Points remain the saved gameplay value. Main and miniquest completion counts
read published native state against the cache threshold. RFD publishes its own
opening, rescue and final-battle states/count; a completed legacy parent restores
its native children without granting rewards or changing saved rescue flags.
Capture [339](https://rsprox.net/download/339) confirms the separate ten-subquest
count; its older revision230 totals are not used as current-cache totals.

Native progress publication preserves existing saved gameplay stages. Repairs cover
Between a Rock, Curse of Arrav, Eagles' Peak, Enlightened Journey, Eyes of Glouphrie,
Forgettable Tale, Fremennik Trials, King's Ransom, Legends' Quest, Swan Song,
Underground Pass, Vale Totems, Watchtower, Creature of Fenkenstrain, Dream Mentor,
Mourning's End I, Lost Tribe and Recruitment Drive. Shield of Arrav binds to its
current native quest bitfield while retaining its separate gang/world variables.
Fairytale II correctly remains unstarted through the pre-acceptance stage10 and
starts at its existing acceptance hook20. See [phase evidence](./quests/native-quest-state-a.md)
and the three native-quest-state regression suites for the preserved checkpoints.

### The quests in progress, newest first

The list has the quests in progress first, under "In Progress", in the order they last moved (client scripts 2633 and 2245,
mode 14). That holds for every choice of "Quest list sorting", unless the list's settings keep them among the others. The
order comes from ten varbits, 16741, 16742, 16746 to 16749 and 16753 to 16756. Each holds a quest's `id` in the cache's quest
table, newest first, and 0 when empty. Live keeps two lists of four beside it that no client script reads: the quests started
last (16760 to 16763) and finished last (16767, 16768, 16772 and 16773).
`server/plugins/quests/Recent.QuestRuntime.js` keeps all three with the account and sends them at login and when they change.

From rsprox.com recordings, revisions 242 and 243:

- A quest started goes to the front of the ten and of the started four, and the rest move down a place:
  [c8df92f4 t438](https://rsprox.com/recordings/c8df92f4cf4b4463ae64a527ce666da5/?from=430&to=445#t438), The Ascent of Arceuus.
- A quest finished leaves the ten, the rest close the gap, and it goes to the front of the finished four. It stays among the
  started: [521d9861 t1875](https://rsprox.com/recordings/521d9861c8cf4d6b88f819b244ae9ee6/?from=1870&to=1880#t1875), the same
  quest. In [82ff82a5 t1957](https://rsprox.com/recordings/82ff82a5edc74a4eadcdd4629179d92a/?from=1950&to=1965#t1957) Rag and
  Bone Man I ends and II starts on one tick. A quest that wasn't at the front leaves the same way:
  [41b45f22 t1928](https://rsprox.com/recordings/41b45f22d0cc4629a80c3d544dcaea0c/?from=1920&to=1935#t1928), Heroes' Quest,
  from second place.
- Each change of stage takes the quest off and puts it at the front again:
  [580bbfa5 t16620](https://rsprox.com/recordings/580bbfa57c3c4f9ab8a3d97b3b2c87d4/?from=16610&to=16630#t16620), Client of
  Kourend. The server sends the result only.
- **Inferred:** progress in an older quest brings it to the front. In every recording of progress read, the quest was there
  already.

Not covered: Recipe for Disaster is one quest here, where live lists its parts. Barbarian Training and The Enchanted Key keep
the progress a player makes outside the quest runtime, so playing them puts them in no list (Deadman's start and `::quest`
do, for Barbarian Training). An account from before this starts with empty lists. Where a quest's own page still says that
varps 6230 to 6238 are not sent, it is from before this.

### Content and verification limits

The stock list also displays 13 miniquests without registered gameplay journals.
All have cache metadata for map/Wiki actions; five have canonical overview start
text. Eight have no exact start sentence in the existing Wiki journal source or
bounded recording search: Curse of the Empty Lord, The Enchanted Key, The General's
Shadow, Lair of Tarn Razorlor, Mage Arena I, The Frozen Door, Into the Tombs and
The Fractured Archive. Their missing journal/overview content is rejected without
inventing text. The existing start-text generator was rerun in dry-run mode and
reported no change; candidate recordings1702/1694/3344 only contained started or
completed journals, not the missing overviews. This is a content limitation, not a
claim that every OSRS quest journal is implemented.

Native cache-VM tests cover status phases, saved-state/login/bootstrap replay,
NPC/loc transforms, sibling bits, settings and row actions. Live Gateway checks use
the native revision241 protocol client. Checkpoint MCP tests use declared quest
stages; they are not full natural playthroughs of every repaired quest. These checks
do not establish packet-for-packet timing for every intermediate quest transition.

## A quest not started: the overview (782)

Live OSRS opens `questjournal_overview` (782) for a quest the player has not started, not the
journal. The server sends:

1. `varp latest_quest_journal` (3679): the quest's row in the cache quest table (dbtable 0).
2. `if_opensub toplevel:floater -> questjournal_overview` (overlay).
3. `if_settext questjournal_overview:title "<col=7f0000><quest name></col>"`.
4. `if_setevents questjournal_overview:content_inner` slot 1, op 1 ("Show on Map").
5. `script questjournal_overview_setup` (6821) with `[quest row, start sentence,
   universe, content_inner, content_outer, scrollbar, inner, container, scroll, combat level]`.
   The component order is the one rev 235-237 captures send. The last argument is the player's
   combat level, stored in varc 52.

The setup script builds the rest from the quest's cache row: "I can start this quest by "
(or "miniquest"), then the start sentence, then "Show on Map", Difficulty, Length,
Storyline, Release Year, Requirements and Recommendations, coloured against the player's
stats. The only text the server sends is the start sentence, which it gets from:

- `server/plugins/quests/data/quest-start-text.json`, filled by `yarn sync:quest-start-text`
  from the OSRS Wiki's journal transcripts (`Transcript:<quest>/Journal`), plus the sentences
  live captures recorded for quests with no transcript. The Wiki and capture texts are the same
  for every quest that has both;
- otherwise, the quest's own not-started journal line, `I can start this quest by ...`.

A quest a world mode keeps shut (`quest:closed`, the Sailing quests in the leagues) gets " It can't be started on this
world." after the start sentence; that wording is ours.

"Show on Map" (content_inner slot 1) opens the world map and runs `script3331
[worldmap:map_noclick, startcoord, mapelement]` from the quest's row.

## A quest started or complete: the journal (119)

`questjournal` (119) with `qj_lines`, `quest_journal_reset` (5240), the title, a line per
`questjournal:qj<n>` and script 2523 `[0, line count]`. In the cache, every line widget's text
is black, so live OSRS colours each line itself: navy `<col=000080>` text, with names and places
in `<col=800000>` and then back to `<col=000080>`. Finished steps are `<str>`, and the
completion line is `<col=ff0000>QUEST COMPLETE!`. The runtime adds the navy to each line, so
quest journals write plain text with `<col=800000>...</col>` highlights.

## What a row click closes

The journal takes the place of an open chat, scroll, book or bank, and a row does nothing while a scene
holds its chat box: [dialogue-click-close.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/dialogue-click-close.md#quest-list-rows).

## A journal that asks which part to read

Recipe for Disaster's own row shows the council's eight portraits while any guest is still frozen
(rsprox captures RFD-Start ticks 1022-1056 and 1186-1216 (all eight guests), RFD-MountainDwarf ticks
296-310, RFD-LumbridgeGuide ticks 141-148; revision 243.1). On the click, live sends:

1. `latest_quest_journal`, `qj_lines` 0 and `busy` (varbit 12393) 1;
2. the title "Recipe for Disaster", `quest_journal_reset` and the journal (119) on the floater;
3. script `recipe_for_disaster_subquests` (3757), no arguments. It draws the portraits in the text
   layer, names from enum 1540, coloured from the subquests' varps;
4. `if_setevents questjournal:textlayer` slots 0-7, PAUSEBUTTON.

A portrait resumes `questjournal:textlayer` with its slot (0 Mountain Dwarf, 1 Wartface & Bentnoze,
2 Pirate Pete, 3 Lumbridge Guide, 4 Evil Dave, 5 Skrach Uglogwee, 6 Sir Amik Varze, 7 King Awowogei).
`busy` goes back to 0 and that guest's journal opens, titled "Recipe for Disaster - <name>".
`latest_quest_journal` stays on the parent's row.

A quest asks for this with `journalSelector(player, quest, { row })`, which returns
`{ script, rows }`: the script and the quest table display name each slot opens, or null for the
ordinary journal. The portraits are mounted as an overlay, as live does, so walking or talking leaves
them open. That follows from the mount type: no recording has a walk or an NPC click with them up.

**Differs from live:** closing the portraits without picking leaves `busy` at 1 on live (RFD-Start: closed
at tick 1026, still 1 when reopened at tick 1032). No recording shows what ends it without a pick, and
the client's buff timers read it, so tsps clears it when the journal is closed or replaced. Anything
that shares the close button (119:8, as `::staff` does) must close it with `closeInterface(119)`, which
reports the close.
