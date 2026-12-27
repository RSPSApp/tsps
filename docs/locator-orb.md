# Locator orb

Dragon Slayer II's orb, kept after the quest to bring a player's Hitpoints down
(Wiki: [Locator orb](https://oldschool.runescape.wiki/w/Locator_orb)). The code is `feelLocatorOrb` in
`server/plugins/quests/quests/DragonSlayerII.Quest.js`.

What Feel does, from rsprox captures (140 Feels in 8 recordings, revisions 224 to 243; seven on normal worlds, 2510 on a PvP world):

- Everything comes on the click's own tick: sound 1202 (`history_key_warm`) at once, the hit, and
  "The locator orb is unstable and hurts you as you use it." as a filterable (spam) message.
- The hit is 10 with one of the hurt voices 518-521 at delay 20 (rsprox local 1003256 ticks 90-122). It never takes
  the last Hitpoint. At 1 Hitpoint it is a 0 with the block sound at delay 20, 511 with nothing worn
  (426 ticks 1088-1089, 2510 ticks 841-923).
- A tick answers one Feel. 426 (ticks 1074-1108) has 28 clicks, up to four a tick, and 13 answers, never two in a tick.
  The extra clicks are not kept for later.

Ours, with no recording:

- The two lines given while the Morytania key piece is looked for. They are sent filterable too: the Wiki's Dragon
  Slayer II guide tells players who don't see the orb's message to change their game chat filter.
- The hit is limited as it lands, so another hit on the same tick can't make the orb kill.
