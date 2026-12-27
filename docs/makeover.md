# The makeover interface

`server/plugins/npcs/Makeover.plugin.js` runs the makeover interface (516 `makeover`) that clothes,
hair and shoe providers open, and wires Thessalia's "Makeover" option (Varrock clothes shop,
npc `thessalia` 534 shown as `thessalia_normal` 10477), plus the Haircut and Shave options and canonical
Talk-to branches of the three hairdressers: the Falador Hairdresser (1305), Emma in the Varrock salon
(`hairdresser_boutique` 12116) and Sonalo in Cam Torum (`cam_torum_shop_barber` 13042). `openMakeover(player, type)` is exported
for other providers; a provider in another plugin emits `makeover:open` `{ player, category }` with a `TYPES` key
("HAIR", "FACIAL_HAIR", ...) and reads `handled` back.

Sources:
- rsprox captures (<https://rsprox.net/database>):
  - Thessalia's Makeover option, her Talk-to makeover branch and the burger menu: recording 3219, rev 232;
  - the Cam Torum barber's haircut (item clicks, Confirm): recording 1098, rev 237;
  - the Falador hairdresser (hat refusal, haircut, shave): recording 3241, rev 233;
  - Emma (Haircut opening hair, Haircut in a max hood refused with the objectbox): recording 3220, rev 232;
    Sonalo's Haircut (type 0) and Shave (type 1): recording 1098, rev 237 (Leagues V);
  - the burger menu from the Makeover Mage, and the shoes/wristwear categories: recording 1552, rev 224;
  - Yrsa's shoes message: recording 102, rev 227;
  - the POH oak shaving stand's Haircut and the shaving stands' and dressers' Preen menu: recording 2610, rev 229;
- client scripts in the [pinned osrs-dumps](https://github.com/Joshua-F/osrs-dumps/tree/6e5033af6215963581a51b348f452320ff18f0f6/script):
  `makeover_init` (6776), `makeover_draw_items` (7072), `makeover_draw_item` (7073), `makeover_draw_colours` (7077),
  `makeover_create_dropdown` (7084), `makeover_draw_select_button` (7068); config `dump.enum` / `dump.dbrow` / `dump.dbtable`;
- the OSRS Wiki: [Thessalia's Makeovers](https://oldschool.runescape.wiki/w/Thessalia%27s_Makeovers).

## Thessalia's Makeover option (rec 3219)

op4 opens the chat menu `chatbox_multi_init ["A makeover is free!", "Change your top.|Change your bottoms.|Change your wristwear.|Cancel."]`.
The three choices open the interface on category 3 (top), 5 (bottoms) and 7 (wristwear). Cancel closes.
There is no refusal: the Wiki says equipment can be worn, the change just isn't visible under it.

## Opening a category

On the same tick, in this order:
- `varp makeover_colour` (3789) to the category's current colour (not for wristwear, which has none);
- `varbit makeover_interface_type` (4130) to the category;
- `varp makeover_hair` (3788) to the current style;
- `if_opensub` main modal `makeover`;
- `if_setevents` OP1 on `makeover:item_area` 0..(styles x 5), `makeover:colours` 0..(colours x 2) when the
  category has colours, `makeover:select` 0..10, `makeover:select_and_close` 0..10, `makeover:burger_menu_frame` 10..24;
- the chat menu closes.

From the next tick, and every tick while open, `map_anim makeover_changing_booth_idle` (2372) plays on the player's tile.
The capture is one player's view; the plugin sends it to every viewer (`sendGlobalGraphic`).

Captured ranges match the cache: top 0..100 / 0..58, arms 0..85 / 0..58, legs 0..110 / 0..58, hair 0..285 / 0..60,
facial hair 0..75 / 0..60, shoes 0..10 / 0..12, wristwear 0..10.

## Categories (makeover_init)

| type | name | style enum (int -> dbrow) | colour enum | appearance slot | colour slot |
| --- | --- | --- | --- | --- | --- |
| 0 | Hair | 496 `hair_styles` (57) | 890 (30) | head | hair |
| 1 | Facial hair | 2630 `facial_hair_styles` (15) | 890 | beard | hair |
| 2 | Body types | - | - | opens `makeover_mage` (205) live | |
| 3 | Top | 5495 `torso_styles` (20) | 789 (29) | chest | torso |
| 4 | Arms | 5496 `sleeve_styles` (17) | 789 | arms | torso |
| 5 | Legs | 5497 `legging_styles` (22) | 791 (29) | legs | legs |
| 6 | Shoes | 5498 `shoe_styles` (2) | 5290 (6) | feet | feet |
| 7 | Wristwear | 5499 `hand_styles` (2) | none | hands | |

Each style row gives `player_kit_id_type_a` / `player_kit_id_type_b`; the player's body type picks one.

## Clicks

- **Style** (`item_area`): the client makes 5 components per style, so style = slot / 5 (rec 1098: slots 15, 20, 25 set
  `makeover_hair` 3, 4, 5). The server previews it on the player's own appearance (an appearance update follows each click).
- **Colour** (`colours`): 2 components per colour, colour = slot / 2; sets `makeover_colour` and previews.
- **Apply** (`select`) and **Confirm** (`select_and_close`) keep the preview; Confirm also closes. Confirm messages:
  hair "You get a fresh, new haircut!", facial hair "You get a nice, clean trim!", shoes "You get a nice, new pair of shoes!".
  No capture shows a message for the clothes categories, so none is sent. No capture uses Apply.
- **Close** (close_modal): an appearance update follows (rec 3219), so the unkept preview is put back.
- **Burger menu** (`burger_menu_frame`): slot = 10 + 2 x type (Hair 10 ... Wristwear 24), from any provider. The server
  closes and reopens the interface on that category (if_closesub then if_opensub, rec 3219/1552).
- **Hat:** switching to hair or facial hair while wearing a head item closes the interface and shows the objectbox
  "You should take off your hat if you want to get a haircut!" with the worn item (rec 3219: max hood; rec 3241).

## Approximations

- `makeover_hair` on opening: live sends values that are not the style index (32 for a top list of 20), and the client
  compares it with a style's first component id. The plugin sends style x 5 so the worn style is highlighted.
- Body types: live opens `makeover_mage` (205); the plugin hands over to the Makeover Mage's designer (679) with the
  custom event `makeover-mage:open`.
- Switching category starts from the kept look: an unapplied preview is dropped, as the appearance update on the
  live switch suggests.

## Other providers

The Falador hairdresser (`hairdresser` 1305) opens type 0 / 1 through Haircut / Shave or Talk-to
"I'd like a haircut please." / "I'd like a shave please." (rec 3241). His generated head-equipment
conditions use the same actual head-slot check as the interface; the two existing transcript
actions open the selected category after closing the dialogue. No generated dialogue is edited.
Native Player/ClientConnection checks cover both routes, worn/removed helmets, preview cancellation
and Confirm. These are offline checks, not a live browser playthrough.

The player-owned house's oak shaving stand and dressers open type 0 through Haircut and through
Preen's "Change hair", and type 1 through Shave and Preen's "Change facial hair" (rec 2610, the same
open as the hairdressers'). Construction emits `makeover:open`; see docs/construction.md, "Bedroom
mirrors".

Yrsa type 6 still needs its own registration and the dialogue lines from its capture (rec 102).
Thessalia's Talk-to branch ("I'd like to change my top please." etc., rec 3219) is still the transcript dialogue and
does not open the interface.


## Demonic red skin

Skin colour 13 is the client palette's packed HSL 918, the cache swatch `#550602` (enum 998 index 13). The designer offers it only while `league_6_red_skin_unlocked` (varbit 13334) is set, the same gate as the cache's `[proc,makeover_unlockedcolour]`. A Halloween unlock does not set it. The browser designer is built before cache load creates `VarManager`, so it reads the live manager when the skin arrows are clicked.

The unnoted demonic skin contract (item 33302) has Read, which plays the Wiki transcript: the player's lines, then the contract's item box, "To unlock demonic skin, give this contract to the Makeover Mage southwest of Falador.", with the mage's name in dark blue. Carrying that unnoted contract, Talk-to plays the Makeover Mage transcript variant `demonic-skin-contract` ("Ask about Demonic Skin." / "Talk about makeovers."). "Talk about makeovers." opens the ordinary makeover talk. Asking about Demonic Skin shows the contract's item box before "Unlock Demonic Skin" / "Cancel.". Confirming "Unlock Demonic Skin" consumes one contract, sets the saved unlock, sends the varbit, and says "You've unlocked Demonic Skin! You can now choose red skin whenever you visit the makeover mage." The generated dialogue dump leaves that last line unavailable; the plugin fills it. A noted contract does not open the branch. Land of the Goblins still owns Talk-to at the mage recipe stages.

The contract is sold by the Leagues Reward Shop from the cache stock.

## Saved pronouns

The Makeover Mage's designer and All Settings > Pronouns share the saved
`appearance:pronouns` attribute: 0 He/him, 1 She/her, 2 They/them. Old saves without
an explicit choice keep the choice matching their existing body type; selecting
pronouns or opening the designer retains that choice independently of subsequent body changes.

Revision-241 cache evidence: setting 387 is struct 994 with enum 5500. Designer
`player_design:pronouns_buttons` (679:78) sends slots 1..3. Script
[6046](https://github.com/Joshua-F/osrs-dumps/blob/6e5033af6215963581a51b348f452320ff18f0f6/script/%5Bclientscript%2Cscript6046%5D.cs2)
creates that dropdown through the native settings scripts. Script
[settings_pronouns](https://github.com/Joshua-F/osrs-dumps/blob/6e5033af6215963581a51b348f452320ff18f0f6/script/%5Bproc%2Csettings_pronouns%5D.cs2)
transmits varbit 10988 (settings_tracking, varp 2855 bits 24..25). Both native option clicks and browser varp transmissions update the same state.
The designer consumes only its local appearance controls; its other native ops
reach the server. Local colour/body previews retain the independent pronoun choice.
Login and reopening the designer restore that setting.

The native appearance block carries a separate `textGender` byte after its three
action strings (`../runescape-client/Player.java`, `read`). The browser preserves
that byte for clientscript opcodes 4123/4124, as the deob's `Huffman.java` does.
Opcode 4105 still follows the body type and now reads its alternatives in their
native stack order. Server transcript alternatives likewise use the saved
pronouns, including neutral alternatives when the transcript provides one;
authored dialogue without alternatives is unchanged.

Behaviour: [OSRS Wiki, Gender](https://oldschool.runescape.wiki/w/Gender) and
[Settings](https://oldschool.runescape.wiki/w/Settings). Pronouns can be changed
through either interface without changing the character's body.

## Hairdressers

Haircut (op4) opens category 0 and Shave (op5) category 1, the same tick, from all three
hairdressers; a worn head item gives the hat objectbox instead (rec 3220, 3241). Their Talk-to
transcripts end in "open_interface Hairstyles" actions whose step ids tell hair from facial hair,
and the "wearing an item on their head" conditions read the head slot.

Emma and her sister Suzie (`tailor_boutique` 12117) are spawned where rec 3220 adds them
(Emma at 3256,3462, from where she wanders; Suzie at 3261,3462). The Wiki's map puts both on 3258,3463.
Sonalo is spawned where rec 1098 adds him, 1454,9554 on plane 1 (he wanders 1450-1454, 9554-9558);
the Wiki's 1455,9556 is behind his shop's wall, where every option answered "I can't reach that!".
