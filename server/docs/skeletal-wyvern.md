# Skeletal wyverns (issue 4191)

`plugins/bosses/SkeletalWyvern.plugin.js` gives NPCs 465-468 a bite/tail swipe (melee, max 13), an iceball
(ranged, max 13, 6 tiles) and an icy breath (5 tiles, max 50, shield 10, Protect from Magic 20, and a 6.6 s
freeze that stops moving and attacking). Source: the OSRS wiki Skeletal_Wyvern, Strategies and Dragonfire pages.
Animations/graphics are the cache's WYVERN_SKELETON_* ids (seq 2985/2986/2988/2989, spotanim 499-502).
The breath's damage table and freeze live in `plugins/bosses/wyvern/IcyBreath.Wyvern.js`, shared with the Fossil
Island wyverns (docs/fossil-wyverns.md).

The freeze rules are shared and described in docs/fossil-wyverns.md: never with an ancient wyvern shield, 1 in 7
with another breath shield (Mod Ash, via the Wiki's Skeletal_Wyvern/Strategies), otherwise the Magic accuracy roll
against the player's Magic defence (the Wiki says Magic defence decides; the formula is a guess). It lands a tick
after the breath with "You've been frozen!", drops the player's target and refuses attacks with "You're frozen and
can't move!"; the shield and prayer lines are spam messages. These come from Fossil Island wyvern recordings
(rsprox 3038, 1843, 1857); the breath is the same attack.

rsprox.net has skeletal wyvern recordings (NPC search 465-468: recording 465, rev 233, 23-59 matches per id;
362, rev 230, 1-21; 678, rev 229, 1 for 465). They were not read for this page: this machine has no rsprox
transcriber. Until someone reads them these stay guesses: attack choice odds (melee range
50% bite, 25% each ranged; beyond it iceball/breath alternate, iceball only past 5 tiles), launch/impact graphic
heights and projectile timing copied from the KBD.
