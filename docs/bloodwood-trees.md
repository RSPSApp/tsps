# Bloodwood trees

Vampyrium's trees that give [buckets of bloodwood sap](https://oldschool.runescape.wiki/w/Bucket_of_bloodwood_sap), for
sap-treated logs and seeking arrows ([fletching.md](fletching.md#bloodwood-sap-and-seeking-arrows)). Chopping one needs The
Blood Moon Rises completed, 77 Woodcutting (a boost counts), an axe and an empty bucket.

- **The six bloodwood trees:** `server/plugins/skills/woodcutting/Bloodwood.Woodcutting.js`. Three east of the Apsul
  Hunting Ground, three south of the Ruined Village. Each is every player's own: the map objects are multilocs.
- **The engorged bloodwood tree and the letvek:** `server/plugins/skills/woodcutting/EngorgedBloodwood.Woodcutting.js`.

I found no recording of any of this on rsprox.net, nor of the trees on rsprox.com, where the searches for the axe and the
sap timed out. Sources:

- Wiki: [Bloodwood tree](https://oldschool.runescape.wiki/w/Bloodwood_tree?oldid=15424248),
  [Axe (Bloodwood tree)](https://oldschool.runescape.wiki/w/Axe_(Bloodwood_tree)?oldid=15424322),
  [Engorged bloodwood tree](https://oldschool.runescape.wiki/w/Engorged_bloodwood_tree?oldid=15378948),
  [Letvek in a bucket](https://oldschool.runescape.wiki/w/Letvek_in_a_bucket) and its transcript, with their change logs.
- The cache: the trees' and buckets' forms, the varbits (`bloodwood_tree_*`, `afk_bloodwood_tree_*`,
  `equipment_activity_locked_temp`), NPCs 15733 (the bars) and 15734/15735 (the axe), headbars 83 and 84, and the
  sequences `human_felling_*` and `human_collect_sap`.
- Two RuneLite plugins that read the live varbits: Visual Bloodwood (Dazakio) and Bloodwood Hero (KeithIsSleeping), for
  the 3,800 long chopping bar, 110 sap, the wound that closes after 30, the tap that needs 10 of it gone, the two
  complaints (the axe not back far enough, from one pull-back or one made too early, and the axe held too long), and
  that a failed chop leaves the axe undrawn.

## The six trees

The map lets a player reach each tree from one tile only, the one its bucket stands on. South of the Ruined Village those
three tiles are 4 apart, as the Wiki says of the trees.

1. **Bucket.** The first click puts an empty bucket under the tree. It can't be taken back until it is full, and it stays
   there over a logout.
2. **Chop.** An axe appears over the player: an NPC on their tile that only they see. Two pull-backs, on one tick or two,
   then a click on the tree on a later tick is one chop, so the best pace is one chop every 2 ticks. The highest tier axe
   the player holds and can use shows in their hands, whatever they wield. Steps on the bar per chop at level 99:

   | Axe | Step | Chops | Felling axe |
   | --- | --- | --- | --- |
   | Adamant | 160 | 24 | 190, 20 chops |
   | Rune | 170 | 23 | 200, 19 chops |
   | Dragon | 175 | 22 | 205, 19 chops |
   | Crystal | 190 | 20 | 220, 18 chops |

   The numbers of chops are the Wiki's. A chop gives 29 to 31 XP, takes a crystal axe's charge one time in ten, and rolls
   for the beaver. Forester's rations are not used here, and there are no nests, leaves or Forestry events.
3. **Drain.** The open tree has 110 sap, one a tick. The wound closes after 30 and a tap opens it for another 30: 510, 510
   and 340 XP. Once 10 sap have run out, a tap on an open wound starts it again and pays again.
4. **Collect.** With the sap gone, a click on the tree or its bucket takes the full bucket. A player still standing where
   they last worked this tree swaps in their next empty bucket with the same click. With no room for the full bucket it
   stays where it is.

A step takes the axe away. Moving more than 15 tiles off, a teleport of any length, dying or logging out also undoes the
chopping and draining of every tree; the buckets stay.

## The engorged tree

One click chops: a roll every 4 ticks, 165 XP a success (the lumberjack outfit and Forester's rations both count here).
The bar fills by 40 with each roll and 100 more with each success, so it takes about 110 seconds with a crystal axe and
118 with a dragon axe at level 99, as the Wiki has it. With the bar full, the next click drains the tree into an empty
bucket over 75 ticks, without XP. The bar stays when the player walks off, dies or logs out.
Casting a teleport stops the work at once. A home or minigame teleport can't be cast during it, as at an ordinary tree.

After a full bucket there is a chance that a letvek crawls into another empty bucket in the pack. The engorged tree can't
be chopped while the player carries it. Release gives the bucket back; using a bucket of sap on it asks first, and Yes
leaves two empty buckets. It can't be banked.

## Ours

Nothing I found gives these:

1. Both failure messages' exact text. The plugins match only a part of each.
2. The lines for a missing quest, bucket or inventory space.
3. The axe is let go after 10 ticks.
4. What "too early" is for a pull-back: the tick of the chop itself. A tap that comes too early says nothing.
5. How often a chop gives 29, 30 or 31 XP: 50%, 30% and 20%, for the Wiki's average of 29.7.
6. The steps of bronze to mithril axes, and scaling every step by the level below 99.
7. The 15 tiles. The Wiki has "far enough".
8. One axe at a time: working another tree moves it there. Bloodwood Hero's comments describe one per tree being worked.
9. The tile of the bars, and the chop's animation, which is the axe's usual one.
10. No animation or sound for placing or taking a bucket.
11. Attacking takes the axe away.
12. The engorged tree's 40 and 100, its chances per axe, and its animation while draining. Forester's rations only add
    their 10% XP there. The Wiki's Bloodwood tree page also has them take about 10 seconds off, its Engorged bloodwood
    tree page doesn't.
13. Its bar stays over a logout and a death. The Wiki has only that it stays when the player leaves, marked as unconfirmed.
14. A letvek comes one time in ten, and which buckets come back.
15. Emptying a bucket of sap: the message and sound are the bucket of milk's.
16. Of two axes of the same tier, the felling axe is used.
17. A tap on a wound that is still open pays the full amount again. The Wiki has only that it pays more than 1,360 in all.

Neither tree counts for a "logs chopped" total.

Test: `node --test tests/bloodwood-trees.test.cjs`.
