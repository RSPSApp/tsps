# Ruff puppy follow-up parity

The complete `Obtain_Interact_Abandon_puppy` recording is revision 240.1. The relevant post-quest route spans ticks 160–248: adoption, dropping the puppy, Pet, Guess age, pickup, another drop, and Release. The source recording and account metadata remain local.

`Puppies.Quests.js` attaches to A Ruff Situation's existing quest handle. Chase only opens adoption after completion. It uses native interface 227, enum 5845, breed table 132, selection varps 5732/5733 and unlock varp 5734. The cache owns breed order, preview models, colours, and which breeds need rescuing; locked breeds can be previewed but cannot be adopted through a forged confirmation. Labrador, Pug and Spaniel are free unlocks. Colour models map to the actual follower and item, including colours whose NPC order differs from their preview order.

The recorded Labrador adoption uses Chase's two opening lines, the 200-coin quote, objectbox 193 with No/Yes, then the item handover. Payment and inventory capacity are checked again when Yes is chosen. Closing the window, declining, replaying a button, or replacing the question cannot charge coins or award another puppy.

The shared Pets registry now recognises all 36 real puppy forms without bank placeholders or Probita insurance. Drop, pickup, owner checks, logout and login use the existing pet lifecycle. Native follower varp 447 packs the NPC id and index; 448 carries its inventory item. An absent follower clears both to -1, whose low 16 bits remain 65535 for the client's existing index reader.

The captured follower actions are represented as follows:

- Interact opens the native `Pet. / Guess age. / Release.` menu.
- Pet plays animation 827 and, one tick later, sounds 652 and 12122. Choosing Pet through the menu adds the captured tick before the animation.
- Guess age uses player expression 554, then objectbox 193 with the puppy item and its real age in the recorded message (at zero minutes, the recorded text exactly).
- Pickup uses animation 827 and sound 2582 delayed 20 cycles. Drop uses sound 2739 and clears the player animation.
- Release requires the No/Yes objectbox and all three recorded conversation lines, using expression 610 and the puppy's real chathead. The following tick removes the same owned follower, clears its saved follower state, plays sound 652 and reports that the puppy ran away. A stale release cannot remove a replacement pet.

`server/tests/p2p-ruff-puppies.test.cjs` tests native widget flags and selections, unlock and forged-button guards, exact payment timing, capacity, real colour mappings, duplicate pickup, relog restoration, timed Pet and age interfaces, and the full release path. It runs alongside the existing pet tests.

The shelter's additional stray-dog rescue activities are also outside this recorded route. Integrated native client checks exercised Chase's Talk-to and Adopt actions, all-breed selector, native Confirm and No/Yes payment, the exact200-coin exchange, drop, pickup, Pet, interaction menu and three-line Release. Closing the preceding chatbox uses PacketSender's current-cache mount rather than the older recording's child567. The native world Labrador now renders correctly after widening the shared NPC spawn type field from14 to16bits. Full OSRS visual comparison remains outstanding.

## Growing up and food

The recording has no meal, no hunger and no grown dog. Public recordings show grown dogs following and digging, but none found has a meal, a hungry puppy or a grown dog's menu. `server/plugins/npcs/pets/Dogs.Pets.js` and `DogFood.Pets.js` follow the OSRS Wiki's [Puppy](https://oldschool.runescape.wiki/w/Puppy), [Dog](https://oldschool.runescape.wiki/w/Dog) and [Alan's bones](https://oldschool.runescape.wiki/w/Alan%27s_bones), and [Talk:Puppy](https://oldschool.runescape.wiki/w/Talk:Puppy) for the client's varbits.

- A puppy ages only while it follows its owner. Varbit 15900 `puppy_growth_tracker` is its age in minutes and 15901 `puppy_fed_timer` the minutes since its last meal. Both go up one a minute, stop at 30 unfed minutes and stand still while the player is logged out, as the talk page read them. A meal sets only the second back to 0.
- Red messages come at 15, 25 and 30 minutes without food. At 30 the puppy stops growing until it is fed. It never runs away.
- After 180 minutes each of the 36 puppies becomes the dog of its own breed and coat (NPCs 16361-16396, items 34431-34501), found by the cache names (`husky_grey_puppy`, `husky_grey`; the one exception is `labrador_choco_puppy`, `labrador_brown`). The dog follows, is picked up, digs for clue steps and is stored in the menagerie like the pets that already did.
- A used item feeds once: foods that heal, eggs, bones and Guthix rest, a pie with its dish, one cabbage from a sack. What upsets a stomach, potions, and everything else are refused with the Wiki's lines and kept. `server/plugins/npcs/data/dog-food.json` lists what upsets it. Alan's bones are asked about first.
- A transformed player's puppy does not age. A puppy is not lost on death. A dog is lost on an unsafe one (Dog, Loss; "including TOA wipes", [Talk:Dog](https://oldschool.runescape.wiki/w/Talk:Dog), 7 October 2026) and stays on a safe one. Unsafe is every death that costs a Hardcore Ironman the status ([ironman.md](ironman.md)), in the Theatre of Blood, the Tombs of Amascut, the Fractured Archive and The Blood Moon Rises among them; one in the Chambers of Xeric is safe. Ours: the dog goes even if the party survives the death, and at a logout from the Theatre or the Tombs that counts as such a death.
- The two numbers are saved per puppy item as `pets:puppies`.

Ours, unsourced: the line at the change, the varbits at 0 afterwards, the feeding animation and "You feed your puppy.", the item box for the refusals other than the upset stomach, the dog's wording of the lines the Wiki gives for a puppy, the dog's menu (the puppy's without Guess age), potatoes from a sack, and that a puppy also waits while its owner is dead or where followers are hidden. A player can own several puppies here where live allows one, so two of one coat share an age.

`server/tests/puppies-grow-up.test.cjs` plays these with real clicks and ticks. `server/tests/grown-dog-raid-death.test.cjs` plays deaths and a lost connection in the Theatre of Blood. Not built: Chase's rules (one puppy at a time, none for somebody with a grown dog in the inventory or bank, and taking a dog back), the puppy lost on going free-to-play, the Mysterious Stranger's trade for blood runes, the catspeak amulet's line, running two tiles a tick, digging from the dog's own tile (the Wiki lets it stand on a beginner to hard clue's tile in its owner's place; here the owner stands there) and digging up Clue-seeker event items.
