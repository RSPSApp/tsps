# Light sources: putting out and dropping your last light

Plugins: `server/plugins/items/LightSources.plugin.js` (torch, candles, candle lanterns, mining
helmet), `server/plugins/items/OilLights.plugin.js` (oil lamp and lanterns) and
`server/plugins/world/Darkness.plugin.js` (the dark areas and the last-light rule).
Tests: `server/tests/light-sources.test.cjs`.

The Darkness plugin owns the last-light check for both Drop and Extinguish. Disabling it
leaves the item actions available without that restriction. This is a local plugin setting.

## Captured (rsprox captures, local 1000134-1000140, rev 226, Lumbridge Swamp Caves)

- **Candle lantern, Extinguish** (lit white 4531 -> unlit 4529): "You extinguish the lantern." as
  a spam line, the item changes in its slot (1000134 ticks 365, 575, 599; 1000135; 1000140).
  The black one (4534 -> 4532) was not captured and is put out the same way.
- **Candle lantern, light** (tinderbox on unlit white 4529 -> lit 4531): "You light the lantern."
  as a spam line and synth 3226 on the click tick, no sequence (1000134 ticks 438, 585, 780, 1144;
  1000135 tick 221; 1000140 tick 763). The black one (4532 -> 4534) was not captured and is lit the
  same way.
- **Last light, Extinguish:** with nothing else lit in the caves, the item stays lit and a game
  message says why:
  - candle lantern: "Extinguishing the lantern would leave you without a light source."
    (1000134 ticks 341, 347, 354);
  - lit black candle: "Extinguishing the candle would leave you without a light source."
    (1000134 tick 370). The white candle uses the same line.
- **Last light, Drop:** "Dropping that would leave you without a light source." as a game
  message; the candle stays in its slot and no drop sound plays (1000134 tick 372).
- With a second light carried, the lantern goes out normally (1000134 tick 365, a lit black
  candle carried).

## The mining helmet

- **Light** (tinderbox on unlit 5014 -> lit 5013): "You light the helmet's lamp." as a spam line and synth 3226, no
  sequence (rsprox 1843 tick 5193; 910365 ticks 16998, 17118, 17130 and 17141).
- **Extinguish** (5013 -> 5014): "You extinguish the helmet." as a spam line, no sound (910365 ticks 17001, 17121, 17133
  and 17144).
- **Below 65 Firemaking:** "You need a Firemaking level of 65 to light a mining helmet." as a game message (910228 tick
  17195).
- Lit, it lights a dark area from the inventory as well as worn (Wiki: Mining helmet).
- Extinguish on a carried helmet that is the last light in the dark does nothing, without a word, as for the torch and
  the oil lamp: its line was not captured (Ours). Drop is refused with the line captured for the candle.

## The lamp oil still

Recorded at Miltog's still in Dorgesh-Kaan (rsprox 3189 ticks 1390-1901, rev 232) and at the Chemist's in
Rimmington (468 ticks 5536-5545, rev 233; 3308 ticks 399-402, rev 234, a sapphire lantern).

Swamp tar goes on the still, then the empty lamp or lantern goes on the still. Tar used straight on a lantern
does not fuel it (Wiki: Lamp oil; #7871).

- Empty lamp or lantern, no oil: "You will have to make some oil in the still first." (game message).
- Tar: "You refine some swamp tar into lamp oil." (game message in Dorgesh-Kaan, spam in Rimmington), one tar used, varbit 281 becomes 1.
- Tar with oil already in: "There is already oil in the still." in Dorgesh-Kaan, "There is already lamp oil in the
  still." in Rimmington (game messages), no tar used.
- Filling: "You put some oil in the lamp." or "You put some oil in the lantern." (spam), varbit 281 becomes 0.

The still uses the selected inventory slot. A replacement of the same kind during the walk
cancels that use and preserves the oil. This is a local inventory safeguard.

## Ours

- The emerald lantern fills with the other lanterns' line (not captured).
- The two stills share their oil: tar refined at one fills a lamp at the other. Inferred from the single varbit (281)
  that both set and clear, and that shows the Rimmington still as full; no recording carries oil between them.
- The black candle lantern's lighting line and sound are the white one's (not captured).
- The lit emerald lantern (9065 -> 9064) is put out with the candle lantern's lines ("You
  extinguish the lantern." spam, and its refusal as the last light): its own were not captured.
- The lit bug lantern (7053 -> 7051) is put out with that spam line too. It gives no light in the dark (Wiki),
  so it is never refused as the last light.
- The oil, bullseye and sapphire lanterns use the candle lantern's refusal line; they share its
  "You extinguish the lantern." line, but their refusal was not captured.
- The lit torch and the oil lamp refuse putting out the last light silently: their lines were not
  captured.
- Drop refusal covers every carried light source (the Darkness plugin's carried list); only the
  candle was captured, and its line names no item.
