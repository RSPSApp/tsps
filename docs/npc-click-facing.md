# Facing an NPC once its shop or bank opens

A shop or the bank opened by an NPC (its Trade or Bank option, or the last line of its Talk-to) leaves the player
facing the tile the NPC was on: the player no longer follows the NPC when it walks off, while the interface is open or
after it closes.

## What live sends

**From the NPC's option.** Per click, in rsprox.net revisions 238 and 239 and rsprox.com revisions 241 and 242 (the
first revision with decoded facing blocks is 238):

1. The click tick: a face-the-NPC block (`facing npc`), as the player walks up or stands beside it.
2. The tick after the interface opens (`if_opensub` of the shop or bank): one `facing angle` block, the direction of the NPC's
   tile at that moment. With a locked bank PIN the first interface is the keypad (`bankpin_keypad`), and the angle comes the tick
   after that, before the PIN is answered and the bank opens.
3. Nothing else until the player walks away, which sends `facing type=reset`.

Of 639 NPC clicks that opened a shop or the bank in those revisions (an option, no dialogue, no other click or walk before the
interface), 612 show the face-the-NPC block followed by the angle, 11 show the angle alone, 10 end in a fixed tile (`facing
coord`, a shop whose NPC stands behind a counter) and 6 show the face-the-NPC block and nothing else in the 4 ticks after the
open. The angle comes one tick after the interface opens in 606 of the 623 clicks that have one. The other 17: 13 are banker clicks
with a locked PIN, where the angle comes one tick after the keypad opens (all 13), and 4 come two ticks after the interface. No click shows a face-the-NPC block after its angle in the 20 ticks that
follow the open (before the next click or walk). Examples: rsprox.net [4249](https://rsprox.net/download/4249) t23-27,
[4269](https://rsprox.net/download/4269) t38-42, [4287](https://rsprox.net/download/4287) t2080-2081.

The gateway sends one facing block per player per tick, so the angle replaces the face-the-NPC target: the client stops
tracking the NPC.

**From a dialogue.** Three Talk-to dialogues in those revisions end in a shop: Fortunato's twice (rsprox.com, rev 242,
[82ff82a5](https://rsprox.com/recordings/82ff82a5edc74a4eadcdd4629179d92a/?from=643&to=690#t680), and rev 241,
[d9f9946d](https://rsprox.com/recordings/d9f9946d29f5480cb840e58bbc5e2c43/?from=667&to=708#t698)) and Ali Morrisane's
([f25e2442](https://rsprox.com/recordings/f25e24421fd04274975bcbc9cc9dfa95/?from=22727&to=22818#t22808), rev 241). The click
sends the face-the-NPC block, and the dialogue then turns the player to the NPC's tile (`facing coord`) as it goes on. When the
shop opens nothing more is sent, and nothing re-aims at the NPC in the 20 ticks after. Either way the player ends up facing
the NPC's tile, not the NPC.

## What tsps did

`walkToEntity` sets the interaction on the NPC on the click and on every step, and nothing ever cleared it (it ended only at the
player's next walk). The click also sets the face tile, but on the same tick as the interaction, where the gateway lets the
interaction win, so the angle never went out. Dialogues set no facing of their own, so a shop opened from one kept the same
interaction. The player turned with the NPC for as long as it stayed in view.

## The rule

`ShopManager.open` and `Bank.open`, when they open the interface (not on a redraw of one already open), call
`Mobile.settleFacingOnInteractingNpc()`. With a locked PIN the bank opens only after the answer, so the Bank PIN plugin makes the
same call when the keypad opens (not when a lockout refuses it). If the player is turned to an NPC they are not fighting,
`settleFacingOn(npc)` waits one tick, drops the interaction and sets the face tile to the NPC's tile as it is then, which goes out as a single angle. An
interaction set in between by anything else (a walk, another click) is left alone. Every route to a shop or the bank goes through
these calls: the NPC's option, a dialogue line, a plugin.

## Left out

- During a Talk-to dialogue live re-sends `facing coord` on the NPC's tile with each line, and tsps keeps the interaction instead,
  so the player follows an NPC that walks off mid-dialogue. Not changed here: once a shop opens the result is the same.
- A shop that ends on a fixed tile in live (`facing coord`, the 10 counter shops above) gets the angle on the NPC's tile on
  tsps. The tile live picks is often not the NPC's. Of four such clicks read in full, the Ardougne spice seller's faces a 2x2
  area on the tile north of the NPC ([c16ac862](https://rsprox.com/recordings/c16ac862f61549bda93b1ec202095cef/?from=6979&to=6987#t6986),
  rsprox.com rev 241), a Slayer master's a 2x2 area five tiles off ([511dd8a4](https://rsprox.com/recordings/511dd8a444d9442187f90274b542e21d/?from=107&to=112#t111),
  rev 242), Elid's general store the tile south of the NPC ([a128bf22](https://rsprox.com/recordings/a128bf223a16415d910d2f8688b9081e/?from=96&to=98#t97),
  rev 241), and only a banker's the NPC's own tile ([cc6a4a26](https://rsprox.com/recordings/cc6a4a2672314297acebaf9ca2ffc030/?from=44&to=45#t44),
  rev 242). On tsps the player there turns a little differently, but no longer follows the NPC.
  Where live's tile comes from was not worked out, so it is not copied.
- A shop opened from a dialogue gets the angle a tick after it opens, where live sends nothing more at that point (its last
  `facing coord` came with the dialogue). The player faces the NPC's tile either way.
- NPC options that open no interface (Pickpocket, a fishing spot's Net) or an interface other than a shop or the bank: the same
  rule may hold, but no sample was read. Unchanged.
- The `facing type=reset` live sends when the player next walks: with the angle already in place it changes nothing on screen.
