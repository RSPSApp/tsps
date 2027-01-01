# Collection log

The collection log lives in `server/plugins/achievements/collectionlog/`. What it holds (tabs, categories and their items) is read from the cache. What a player has obtained, each category's count and the overview's recent items are persisted per player.

## What counts

- **Loot counts the moment it drops**, not when it's picked up:
  - **Through `npc-drops:roll`:** every roll is read once its handlers have finished editing it. That covers NPC drops, the Gauntlet's chest and Doom's delve loot (its unique included).
  - **Through `collection-log:obtain`,** for content whose loot doesn't go through that roll:
    - ToA: as in OSRS, when the loot is claimed, i.e. when the sarcophagus is searched or a chest opened, each entry once;
    - Wintertodt: each crate reward;
    - the Colosseum: each wave's loot;
    - the Inferno and the Fight Caves: their capes;
    - the Volcanic Mine's ore pack: its pickaxe fills "Dragon pickaxe (broken)", also in Raging Echoes, where the pack gives the finished one (recorded, rsprox 227/910574 tick 7697);
    - the Frozen cache: another cache, the ancient icon, a Venator shard and ancient essence. No recording shows a first one from a cache;
    - pickpocketing: a blood shard (rsprox 234/3273 tick 9939, 237/1140 tick 28246) and an enhanced crystal teleport seed (234/3273 tick 10510, 237/1104 tick 13369);
    - the raids' capes, once however often they are taken: Sinhaza shrouds (rsprox 231/410 tick 877), Icthlarin's shrouds and the Xeric's capes for Challenge Mode;
    - a port task's shark paint, when the task pays it (242/912183 tick 1742), also when it then waits at the port master;
    - Fishing: the big bass, swordfish and shark and Camdozaal's barronite handle, also when a bank or container takes the catch, and the golden tench;
    - Camdozaal: a crushed deposit's barronite head and ancient relics, and the mace and Imcando hammer Ramarno makes;
    - an impling jar's or catch's loot: the elven signet, and a lucky impling's clue items;
    - the picklocked chests' Medallion fragment and Xeric's talisman, and the Dark Chest's shield left half;
    - the other [Medallion fragments](medallion-of-the-deep.md);
    - golem crafting's Jeweller's chisel, a bounty crate's ancient artefacts and a sacred eel's scales.

    Not logged, as on the Wiki: a dragon cannonball from the cannonball stall, dragon nails from a port reward bag (nothing is known of the bag's other logged items, so none is logged), a chromium ingot from the Stranglewood, and an uncut onyx bought or stolen. Of the raids, chests and activities in the last seven lines only the Sinhaza shroud and the shark paint are recorded; the Wiki lists the others as collection log items, and says an entry is tracked by the item, not by where it came from.

    ToA, Wintertodt, the Colosseum and the Inferno roll only their pets through `npc-drops:roll` (Pets takes them from there), so no loot is counted twice.
- **Kills tally the category of the same name,** e.g. killing Zulrah adds to "Zulrah". Plugins that keep their own count answer for it instead (Zulrah, the Kalphite Queen; Guardians of the Rift's rifts closed and searches, varps 2048 and 2941).
- **Pets** report through the log (owned pets are synced silently on login).
- **Barrows:** each chest's rolled loot is logged once, even when it overflows onto the ground. The category's chest count comes from Barrows' existing saved tally.
- **Reward shops:** successful purchases of original stock in the shops listed in `plugins/achievements/collectionlog/data/reward-shops.json` log their trackable items through `shop:purchase`. General-store resale and unrelated shops do not grant collection credit. The event reports the quantity actually paid for and delivered.
- **A league's finished items** (Raging Echoes and Demonic Pacts) fill the slot of the part they replace: an item with no slot of its own is asked about through `collection-log:resolve`, and the league answers with the part (`server/docs/leagues.md`).

A category's **count** (the "Zulrah kills: 1" line) is the content's own record. Boss pages take the
Combat Achievement kill count (`combat-achievements:kills`, the same number the boss page shows).
A page shared by several monsters fills each of its lines in the order cache script 2735 reads
them: Dagannoth Supreme/Prime/Rex, the Corrupted and normal Gauntlet, and the Nightmare and
Phosani's Nightmare. `data/monsters.json`'s `collectionLog` names handle pages whose names differ
from the monster's (Barrows Chests, The Fight Caves, The Inferno). The Wilderness pairs put the
singles boss's own count (Artio, Spindel, Calvar'ion) on the first line and the main boss's Combat
Achievement count on the second. The raids' pages are answered by their own plugins, which keep
the per-mode counts. Last Man Standing fills its three lines — games played, wins and kills — from
its own saved counters; Castle Wars has no count line (script 2735 has no case for
struct 514). The skilling and minigame pages answer from the content's own saved counters too:
Wintertodt (kills, rewards claimed), Tempoross (kills, reward permits actually claimed), Barbarian
Assault (high-level gambles), Gnome Restaurant (hard then easy deliveries), Hallowed Sepulchre
(Grand Hallowed Coffins opened), Mastering Mixology (orders fulfilled) and Soul Wars (Spoils of War
opened). The Revenants page shows the Slayer Kill Log's Revenants row (`slayer:kill-log`), so kills
made before the page was counted show too; that row includes the Revenant maledictus, and whether
live's page does is not recorded. Gnome Restaurant's page reads its own delivery varbits (11961/11960), so those are sent
with `collection-log:category-shown` rather than through the generic counts. Tempoross adopts the
old log tally (`clog.counts` for struct 2867) into `tempoross:permits-claimed` the first time the
new attribute is absent, so a pre-upgrade save keeps its successful pool claims. Content that keeps a different count answers first through
`collection-log:category-count`, so the plugin's own value wins (Barrows, CoX, ToB, ToA, Zulrah,
the Kalphite Queen, Guardians of the Rift, clue tiers and the pages above).

- **The log's own tally** (`clog.counts`) is the fallback for a category nobody answers for.
- **Page and item varbits:** every `collection_*_completed` page with a current category is sent
  0/1 at login and 1 when it completes (124 pages; The Fractured Archive has no completion varbit
  in this cache, and `collection_other_venators_completed` has no category). A page's slug is its
  varbit name without `collection_` and `_completed`, and the alias table maps it to the category
  (`other_motherlode` → Motherlode Mine, `bosses_zulrah` → Zulrah, `clues_easy` → Easy Treasure
  Trails, ...). An incomplete page is sent **0**, never left unset, because the category row's
  colour comes from this flag. The `collection_item_*` varbits are the obtained counts, clamped to
  each varbit's width, sent at login and after every obtain (repeat fills included), not only when
  a slot first fills.

From another plugin:

```js
api.emitCustomEvent("collection-log:obtain", { player, itemId, amount: 1 });   // ensure / silent optional
api.emitCustomEvent("collection-log:count", { player, category: "Barrows Chests", amount: 1 });
api.onCustomEvent("collection-log:category-count", (request) => {             // a kept count
  if (request.category === "Zulrah") request.count = kills(request.player);
});
api.onCustomEvent("collection-log:resolve", (request) => {                    // an item without a slot
  if (request.itemId === FINISHED) request.loggedId = PART;                   // shownId: another name in the line
});
api.onCustomEvent("collection-log:category-shown", ({ player, category }) => {
  if (category === "My page") player.getPacketSender().sendVarbit(MY_COUNT_VARBIT, myCount(player));
});
api.emitCustomEvent("collection-log:stored-count", { player, category: "Tempoross", count: null });
// -> count: the log's own fallback tally, used to adopt a pre-plugin counter (Tempoross claims).
```

**Admin command:**
- `::clog <item name|id> [amount]` obtains through the real path;
- `::clog count <category> <n>` sets a count;
- `::clog reset` clears the log, including every page and item varbit.

## The cache

| What | Where |
| --- | --- |
| Tabs | Structs 471–475: param 682 the name, 683 an enum of category key → category struct, 684 the tab index |
| A category | Struct param 689 the name, 690 an enum of position → item |

Our cache (revision 242) has 5 tabs, 125 categories and 1,738 distinct items. Live OSRS captures
can come from a different revision, so category keys may differ between the two. The client uses
the same cache as the server, so they always agree with each other.

The same item can exist under several cache ids: an unused or older copy can share its name and
cache definition with the one slot the log holds. An id that is not itself a log slot, whose name
belongs to exactly one slot and whose examine, price, weight, model, rendering, tradeability, note
link and wear slots match it, fills that slot (the old `Coal bag` 764 and `Gem bag` 766 fill 12019
and 12020); a noted copy fills its unnoted slot. An item with its own bank placeholder is a
released item in its own right, not a copy (a pet variant is the exception: it fills the base
pet's slot), and placeholders own nothing. A name shared by several slots (the many
`Chompy bird hat` ids) is left alone.

The client reads the log straight from its cache too. It used to override these enums and struct params with a bundled snapshot of an older cache (revision 235, `client/common/collectionlog/`). That put its categories one off from the cache, e.g. Zulrah at 53 instead of 54, so the snapshot was removed.

## From the captures

**Login** sends:
- `collection_count` (2943) and its maximum (2944);
- per tab, the count and maximum: bosses 4613/4614, raids 4615/4616, clues 4617/4618, minigames 4619/4620, other 4621/4622;
  - These count **items, not slots**: an item listed by several categories counts once, and in the earliest tab that has it. The five tab maximums always add up to 2944 (captured: 1699 = 332 + 67 + 611 + 257 + 432), and a first Abyssal dagger (Abyssal Sire and Slayer) raised 4613 and 2943 by one and left 4621 alone;
- `collection_count_highscores` (4612) and `collection_count_unsynced` (4848);
- the 12 recent items at varps 4623, 4625 … 4645, each followed by its day number (days since 27 February 2002, UTC);
- `option_collection_new_item` (varbit 11959) = the saved preference: 0 Off, 1 chat, 2 popup, 3 both (a new account starts at 3). All Settings rows 85 ("New addition notification") and 171 ("New addition popup") toggle its two bits (cache script 6716), and the client's whole varp 2856 transmission is kept so the bits survive relog without disturbing the other settings sharing that varp.

**Opening the log** (account summary, row 6):
1. the last category's items in `collection_transmit` (620);
2. `collection` (621) opened in the floater (161:18);
3. OP1 on the burger menu (621:73, slots 10–12), the A–Z, space, backspace and tab keys (621:42–70), the search buttons (621:75–76) and the open tab's category rows;
4. `collection_draw` (script 7797) `[tab, container, background, text, scrollbar, tab struct, category]`.

| Tab | Struct | Button | Container | Background | Text | Scrollbar |
| --- | --- | --- | --- | --- | --- | --- |
| Bosses | 471 | 621:4 | 10 | 11 | 12 | 13 |
| Raids | 472 | 621:5 | 14 | 15 | 16 | 23 |
| Clues | 473 | 621:6 | 24 | 32 | 33 | 25 |
| Minigames | 474 | 621:7 | 26 | 27 | 36 | 28 |
| Other | 475 | 621:8 | 29 | 34 | 35 | 30 |

**A category** (a row on the tab's background, sub = its key), in this order:
1. `collection_category_count` (varp 2048): the category's count, shown by cache script 2735 ("Zulrah kills: 1").
2. `collection_last_category` (varbit 6906).
3. The obtained items in 620, **packed from slot 0** in category order. Zulrah's scales are its 10th item but arrive in slot 0.
4. `collection_draw`.

**A tab** sets `collection_last_tab` (varbit 6905), resets to its first category and enables its rows.

**Search:** every key typed sends:
1. OP1 on the results (621:84, 0 to the global category total);
2. one `collection_delayed_transmit` (script 4100) `[item, count, global category number, category struct]` per obtained item and category. The global number is a category's key plus the key ranges of the tabs before it.

**A search result** (621:84, sub = that global category number) shows its category: its count (varp 2048), `collection_last_category`, `collection_last_tab` when the tab changes, OP1 on the keys and both search buttons, the new tab's rows when the tab changes, then the category's items and `collection_draw`.

**The burger menus** (621:73 and 908:7) are both built by cache script 7814: "View Log" on slot 10 and "Overview" on slot 12 (slot 11 is the Overview row's background, with no op).

**The overview** (908): the log's "Overview" (slot 12) sends `current_runeday` (varbit 9535, today's day number) if the client doesn't have it yet, closes 621 and opens 908 in the floater, with OP1 on 908:7 (10–12), 908:22 (0–4) and 908:21 (0). A latest item's Check-obtained (cache script 7810) prints "obtained today", "yesterday" or "N days ago" from varbit 9535 minus the item's day, and "recently" when that is negative. The overview's "View Log" (slot 10) and its section buttons reopen the log, the section buttons on that tab. Both close with `chatdefault_restoreinput` (script 2158).

**A new item:**

| When | What the server sends |
| --- | --- |
| The tick it's obtained | `collection_count_unsynced` + 1; `New item added to your collection log: <col=ff0000>{name}</col>`; `notification_display` (660) into the notifications slot (161:13) with script 3343 `["Collection Log", "New item:<br><br><col=ffffff>{name}</col>", -1]` |
| 5 ticks later | The total, highscore and tab counts, and the recent items shifted down |
| 13 ticks after the popup opened | The popup is closed |

A new entry has no sound or jingle of its own: rsprox 226/01683 t22-23 (Revenant ether, normal world 367) and rsprox.com 1f86153809d04363b7e19df79e79e102 t8290 (Hespori seed, rev 241, normal world 663) have the line and the popup and neither. What is heard in that tick belongs to what gave the item.

**When the popup opens.** Every recording with a "New item added to your collection log" line was checked: 1,140 lines in 464 recordings. In 914 of them a popup (660, script 3343) followed. Of those, 890 had no popup already showing, and in all 890 the popup came on the line's tick or one tick after it. Grouped by where the item came from (the tick's client input, then the line's neighbours):

| Where the item came from | Live: same tick | Live: 1 tick later | Ours before | Ours now |
| --- | --- | --- | --- | --- |
| A loc or NPC option in that tick (oploc, opnpc) | 3 | 71 | 71 match | 71 match |
| A kill's drop (kill count, drop line or ground drop), champion scrolls apart | about 26 | 349 | about 26 match | 349 match |
| A champion scroll (7 of 7, e.g. 242/920224 t350) | 7 | 0 | 7 match | 7 match |
| A raid chest's "found something special" (8 Theatre of Blood, 1 Chambers of Xeric) | 1 | 8 | 1 match | 9 match |
| A Treasure Trail reward casket | 70 | 0 | 70 match | 70 match |
| Another interface or inventory click (if_button, resume) | 68 | 4 | 68 match | 68 match |
| No client input, other | 117 | 157 | 117 match | about 201 match |
| Other (walk clicks, challenge timeboard, an item op) | 4 | 5 | 4 match | 4 match |

The rule now:
- **A tick after the line:** loot, meaning every `npc-drops:roll` (a kill's drop, and the reward rolls of Wintertodt, Tempoross, the Guardians of the Rift, the Gauntlet, the raids and the rest), the Theatre of Blood chest and salvage sorting (`popupLater` on `collection-log:obtain`; sorting 7 of 7 late, e.g. 242/900184 t875, 243/921434 t315), and an item handed over while a loc or NPC option is being handled (`api.inLocOrNpcInteraction(player)`). A roll, or one drop in it, opts out with `popupLater: false`. A drop with `logAnnounceAfter: n` (Nex's uniques) is logged at once and told n ticks later, after its "Valuable drop" line (234/00806 t1922).
- **On the line's tick:** everything else, including champion scrolls (`gateScrollDrops` marks the scroll it keeps), the Doom of Mokhaiotl's loot, skilling rolls and pets (Hespori seed, Rocky, rock golem), marks of grace, interface rewards (Treasure Trail caskets, the Rogues' Den crates, Kovac's reward) and random events.

**The Doom of Mokhaiotl's loot is logged when it is claimed, not on the kill.** All 7 recorded Doom lines (6 claims) come as the player confirms "Are you sure you want to claim your loot?", while the end-of-level interface (919) reopens on its claiming screen, after any number of levels: on the confirm's own tick in 235/03340 t3322, t4189 and t4711, 234/03285 t9700 and 237/01164 t661 (two lines), and one tick after it in 235/03342 (confirm t519, line t520). The popup comes on the line's tick for 5 of the 7; the Demon tear's in 234/03285 (t9731, behind three Combat Achievement popups) and in 237/01164 (t674, behind the waystone's) opens later, queued behind another popup. Its roll passes `collectionLog: false`, and the run logs its pile as it is kept (`keepLoot`: Claim & Leave, or leaving with the loot sent to the lobby's chest). Loot lost to a death is never logged. Ours asks the same question (popup 289, script 4212) and claims and logs on its Confirm, so the line comes on the confirm's tick. The Dom pet is not part of this: Pets takes it out of the delve's roll and logs it on the kill (`syncCollectionLog`). No recording shows the lobby-chest route or the Dom's line.

The line always stays on its own tick. Several items queue as ever, each popup a tick after its line. A player who leaves the world in that tick gets no popup; the item is logged either way.

The no-input row is estimated from the items' sources: 118 of its 157 late lines are loot or loc rewards, and 72 of its 117 same-tick lines are skilling, pets or interface rewards. In all, about 779 of the 890 now match, up from 364. About 111 are left that no rule we found separates:
- about 26 kill drops that came on the line's tick (the 7 champion scrolls are taken out of the earlier 33);
- about 73 in the no-input row, 38 of them items we could not place;
- 3 loc or NPC options on the line's tick;
- 4 interface clicks a tick later;
- 5 in the "Other" row.

**The Collection log book** (item 22711), as captured (rsprox local 1001237, rev 231): "Read" opens the log as above on the **next** tick (ticks 2185 and 2245, both one tick late); "Collections overview" opens the overview on the click's tick (tick 2197), sending `current_runeday` first. From the book there is no log to close, so no `if_closesub` or script 2158 comes before it; with the log already open it is closed first, as from the burger.

A boss category's **Combat Achievements button** (621:21) closes the log and opens that boss's Combat Achievements page (`combat-achievements:open`; [combat-achievements.md](combat-achievements.md)).

## Not modelled

- **The log's own "View Log" entry** (621:73 slot 10, the view already open): no capture shows it, so it does nothing.
- **The book's return to a POH bookcase** (captured in local 1001237 at tick 2251: `poh_larder_examine`, sound 1412, "You return the book to the bookcase."): left to Construction.
- **The worn book's options** ("Collection Log", "Collections Overview" on the equipment tab): no recording, so unhandled. Whether a later click cancels the book's one-tick Read is not captured either; ours doesn't.
- **`current_runeday` from the side journal's summary tab**, which live also sends; that tab is not part of the log.
- **The per-item varbits' unresolved symbols and `collection_other_venators_completed`** stay
  unsent: the cache names no current category or item for them.
- **Loot that doesn't go through `npc-drops:roll` yet:** additional reward sources, raids chests and clue caskets. Each needs a `collection-log:obtain` in a follow-up; unimplemented content has no acquisition route yet.
- **The remaining "opened" and "completed" counts:** boss pages (including Dagannoth Kings and The
  Mad Angel) and Last Man Standing's games played, wins and kills now answer (see "A category's
  count" above), but the other minigames' counters, including Soul Wars' spoils of war, still fall
  back to the log's own tally.
