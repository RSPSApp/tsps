# Bank

## Messages (rsprox captures)

| Action | Message | Recordings |
| --- | --- | --- |
| Withdraw with no free inventory slot | `You don't have enough inventory space.` | 454, 3066 |
| Withdraw more unstackable items than there are free slots (the rest are taken) | `You don't have enough inventory space to withdraw that many.` | 4151, 3467 |
| Click the empty slot after the last tab | `To create a new tab, drag items from your bank onto this tab.` | 1059 |

Our code does not shorten a withdrawal of a stackable item or of a noted one, so those send neither message; I did not check that against a recording.

Not yet implemented, seen live: `Some of your items cannot be stored in the bank.` on Deposit inventory
(recording 717), and `Upgrade to a Jagex Account to unlock more bank space.` (recording 1636).

## The settings menu's tab display

The rows of the "Tab display" dropdown (12:121) are made by the client's script, so the client reports a click on one only once the server
has switched it on. Live does that with every opened bank: `IF_SETEVENTS` 12:121, rows 0 to 8, op 1 (rsprox.com, rev 243:
dbff7b29571e467592c9911016e068e9 tick 11, normal world 317, and d53cc6a96be24e9ea61626a998d9e92f tick 10, normal world 517).
`BankSettings` sends the same. Without it the choice changed in the client only and was gone at the next login.

## Items used on a bank

`objects/BankBooths` answers for a banker, and for every booth, chest, counter, table or animal that opens the bank:
one whose options, as the player sees it, have Bank, Use beside Collect, or (named booth or chest) Use or Collect. A shut one has none.

- A bank that turns the player away refuses items too. Its plugin answers `bank:booth-closed` { player, object, objectId, npc, item,
  closed, message, answered }: `closed`, with its own `message`, or `answered` when it has told the player itself. The Colosseum's
  chest below 2,000 Glory plays Minimus's line (4108 tick 266); the Crafting Guild's chest, the Cooks' Guild's booths on a
  free-to-play world and The Node's chest give the line their options give.
- The two questions below count only while the player still stands where they were asked, and the booth or chest is still there.
- A note: "Un-note the banknotes?" ("the banknote?" for one, 910944 tick 187) Yes|No, then as many as fit, with
  "The bank exchanges your banknotes for items." or "...your banknote for an item." (rsprox 1645, at a banker). Booths and chests do the same (Wiki, Bank note), Ultimate Ironmen included
  (Wiki, Ultimate Ironman Mode). No PIN is asked for.
- No room: the banker says "You don't have any inventory space." (1645). Ours: a booth or a chest shows it in a plain box.
- Any other unnoted item: the banker says "Hand me a banknote, and I'll try to convert it to an item."; a booth or a chest
  shows "Use a banknote on the bank to convert it to an item." (1647 tick 21; 4110 tick 49, a Colosseum bank).
- Bankers with a name of their own (Gnome banker, Nardah Banker, Jade, Emerald Benedict and the others with a banker's Bank and
  Collect) do all of this too and speak under their own name. Eniola and Odovacar, who charge to open the bank, are left alone:
  no source says whether they exchange notes.
- Coins and platinum tokens are exchanged for each other. With fewer than 1,000 coins: "You need at least 1,000 coins to exchange them
  for platinum tokens.", in a box at a booth or a chest (1647 tick 15), said by a banker (1646 tick 24).

## Bank space

`plugins/interface/BankSpace.plugin.js` with `plugins/interface/data/bank-space.json`. Core
(`Bank.ts`) holds one limit across every tab: it asks `bank:capacity` for it and counts
placeholders as slots. Each tab grows as needed, up to the client's 1410 slots. A full bank still
takes more of an item it already holds, and notes of it. Items moving between tabs, and a saved
bank holding more than the player's space, ignore the limit.

The capacity, from the [Wiki](https://oldschool.runescape.wiki/w/Bank):

- 900 slots for members, 400 free-to-play;
- +20 with a Bank PIN in effect (a pending one does not count);
- +40 as a Jagex Account. Neither Jagex Accounts nor the Authenticator exist here, so every
  account gets these 40; live's tooltip names only the Jagex Account;
- +50 per block bought from a Banker, up to 9 blocks: 1M, 2M, 5M, 10M, 20M, 50M, 100M, 200M
  and 500M coins (888M for all). The capture below confirms blocks 3-9.

An rsprox capture (rev 241) of a members account on a Jagex Account, with 2 blocks bought and no PIN:

| What | Live |
| --- | --- |
| Bank open | `bankmain:capacity` (12:8) set to `1040`; script 1495 with `Members' capacity: 900<br>+100 that you've purchased.<br>A banker can sell you up to 350 more.<br>Set a PIN for 20 more.<br>+40 as a Jagex Account.`, `bankmain:capacity_layer` (12:7), `bankmain:tooltip` (12:111) |
| Depositing into the full bank | `Set a Bank PIN to unlock more bank space.` |
| Banker, "I'd like to buy more bank slots." | `I can sell you up to 350 additional bank slots in sets of 50. How many are you interested in buying?`, then `menu_new` (947) opens in the main modal: scripts 2524 [-1, -1] and 9142 (`How many do you wish to purchase?`, the options joined by `\|`, 0, -1, 0, 0), events PAUSEBUTTON on 947:9 slots 0-512, and the chatbox closes |
| The list | `50 slots (5,000,000 coins)\|100 slots (15,000,000 coins)\|...\|350 slots (885,000,000 coins)\|\|Do I have any other options for extra bank space?\|(Cancel)`; a pick resumes 947:9 with its index |
| Picking 50 | `50 slots please.` then `Buying 50 additional bank slots will cost 5,000,000 coins. Be warned, this purchase is not reversible. Are you happy to proceed?` |
| 10M coins in the bank, none carried | `Oh... I don't seem to have enough money for that. Never mind.`: no Yes/No. The recording's bank coins didn't pay, but the Wiki transcript (Transcript:Banker) says they do and the server follows the Wiki: the inventory's coins pay first, then the bank's, and the refusal comes only when neither holds enough |
| 5M coins carried | Chat menu `Buy 50 bank slots for 5,000,000 coins?` with `Yes.\|No.`; `Yes, I'm happy with that.`; on continuing, the coins leave the inventory, `bank_extra_blocks_purchased` (varbit 13119) goes 2 -> 3, sound 2114 plays and the Banker says `Your additional bank slots have been added.` |

A second capture (3 blocks bought, a PIN just set and pending):

| What | Live |
| --- | --- |
| "Do I have any other options for extra bank space?" | The player says it (face 554), the Banker `I'm not supposed to tell you this, but you can obtain more bank space by setting up a PIN.` (593), then the offer again (568) and the list reopens |
| "(Cancel)" | The player says `Actually, I've changed my mind.` (575) and the conversation ends |
| The list's numbering | The client numbers only the lines with text (script 9143), so with 6 options "other options" resumes 6 and "(Cancel)" 7. Live's server counts the blank spacer, so it answers 6 with Cancel and 7 with "other options": the two swap. We number as the client does, so each line does what it says |
| Bank open, PIN pending (7 days) | Capacity `1090` and `Set a PIN for 20 more.`: a pending PIN doesn't count yet |

Not in the captures, so these follow the Wiki transcript or are guesses:

- "No." at the Yes/No uses the Wiki transcript's line.
- About half the generated Banker transcripts still offer slots "in sets of 40" (an older Wiki
  transcript). The plugin replaces that whole line with the captured one, which also fills in
  the slots for sale; `npc-dialogues.json` is unchanged.
- The tooltip with a PIN set (`+20 for having a Bank PIN.`) and on a free-to-play world
  (`Free-to-play capacity: 400`) is guessed. The lines for purchased slots and slots for sale
  are left out at 0.
- Live's full-bank message once a PIN is set: we keep `Not enough space in bank.`. Recording
  1636 has `Upgrade to a Jagex Account to unlock more bank space.`, which can't apply here.
- What the Banker says once all 9 blocks are bought: we still offer "up to 0", and the list
  holds only the other two options.
- The capture also raises `tracking_coins_lost` (varp 4513) by the price. This server doesn't
  track that, so it isn't sent.

## Deposit boxes with another name

Zul-Andra's chest (`snakeboss_bankchest`, 2196,3051; Wiki, oldid=14703191) and the Trahaearn mine's mine cart
(`prif_mine_wall_deposit`, 3308,12442; Wiki, oldid=15330048) work as a bank deposit box: Deposit opens it, and an item can be used on
them (`server/plugins/objects/BankDepositBooth.plugin.js`). I found neither on rsprox.net or rsprox.com (searched for the objects).

Zul-Andra's chest is only for a player who has offered to be Zulrah's sacrifice (Wiki, Zul-Andra, oldid=15402994). Before that, Zul-Urgish
says "You leave that alone, human. You not one of us." (Wiki, Transcript:Zul-Urgish, oldid=14869029), for Deposit and for an item used on it.

## The Bank PIN's rules

`plugins/interface/bankpin/`, tests in `server/tests/bank-pin.test.cjs`:

- **A new PIN** can't be four of the same digit or four in sequence, up or down ([Wiki](https://oldschool.runescape.wiki/w/Bank_PIN)).
  The keypad closes with a line saying so (ours: no source has live's words). A PIN set before this rule stays.
- **A first PIN** takes effect after 7 days, whatever the recovery delay, and the settings show the time left (rsprox
  240/911359 t34, 241/900121 t2687). Ironman setup's PIN is in effect at once, as live says there.
- **Deleting** the PIN, with it or through "I don't know it.", takes the recovery delay: 3 days (the recorded default) or 7.
- **Changing** it takes the recovery delay too, and the current PIN stays until then (Wiki, Transcript:Banker tutor, "How do
  I remove my PIN?"; no recording shows a change).
- Either can be cancelled from the settings until its time comes.
- **Setting a first PIN** asks "Do you really wish to set a PIN on your bank account?" in the settings' place; Yes opens the
  keypad in the same tick (240/911359 t23-25, 241/900121 t2665-2667). No goes back to the settings (ours: no recording has it).
- **While a first PIN is coming**, the first try at the bank or the Grand Exchange after a login asks "A PIN will be set in
  6 days, 20 hours, 46 minutes." Yes says "Your PIN is still pending." and opens it in the same tick (240/911360 t31-34,
  240/911362 t957-959); it isn't asked again until the next login, nor in the session the PIN was set in (241/900121 t2694).
  Closing it answers nothing, and the next try asks again (241/900125 t3392-3395). No cancels the PIN and shows the settings
  (the button's words are live's; what follows is ours). Deposit boxes and the other things the PIN guards don't ask: no
  recording has them.
- **Sound 1040** plays as the confirm keypad opens, when its entry matches (240/911359 t34, 241/900121 t2687) and on Yes to
  the question about a coming PIN (240/911360 t34, 240/911362 t959). Ironman
  setup's matching entry has none (241/900087 t857); that a changed PIN's plays it is ours.
- **Odovacar** (Tarn's Lair) takes his 100 coins as the bank or the collection box opens, so a keypad or a question that is
  closed, or answered No, costs nothing. Ours: no recording or Wiki text shows him with a PIN.
- **Defaults:** 3 days and "Lock after 5 minutes offline" (240/911359, 241/900121). They were 7 days and "Always lock", and a
  save left out a value equal to its default. A save from then has no `bank-pin:settings`: at its first login a player with a
  PIN, or one coming, gets the old value for each setting the save doesn't hold, and the mark is saved. Since then a picked
  value is always in the save.

## Bank tutorial (rsprox captures)

The "?" by the bank's title (`bankmain:bank_tut`; hidden by the bank setting `bank_hidebanktut`)
runs a 16-step screen highlight walkthrough, `plugins/interface/BankTutorial.plugin.js` on top of
`ScreenHighlight`. As rsprox.net recording 3937 (rev 236, ticks 1653-2665) shows it, and 3923
(rev 236) for the first step and a Close:

- The click switches to swap mode (`bank_insertmode` 0) and `hnt_hint_max_step` 16, closes the bank
  (`meslayer_close` 11, `highlight_noclick_clear` on `bankside:bankside_highlight`) and opens it
  again, then makes the inventory side unclickable (`highlight_noclick`, same component).
- The walkthrough mounts in `bankmain:bank_highlight` (12:108 in rev 242, 12:101 in rev 236):
  no `hnt_selected_hint`, text colour -1 and `highlight_textbox`'s fourth argument true. The
  boxes and texts are in `plugins/interface/data/bank-tutorial.json`.
- Finish (the last step's Continue) leaves `hnt_hint_step` on 15, closes the walkthrough and opens
  the bank again, with the player's own mode back (`bank_insertmode` 0 -> 1 for an insert player). Clicking the button again
  starts from step 0.
- Close (the walkthrough's X, `highlight_close_op` resuming `screenhighlight:pausebutton`) before
  the last step does the same as Finish (recording 3923, tick 42: Close on the first step,
  `hnt_hint_step` left as it was, `bank_insertmode` back, the bank opened again). `ScreenHighlight`
  ends a walkthrough on that resume only when it was shown with `closable: true` and emits
  `screen-highlight:cancelled`; the league ones keep ignoring it before Finish.

Ours: closing the bank, logging out or a server shutdown mid-walkthrough puts the player's own mode
back too, so none of those saves swap; no recording shows any. An autosave mid-walkthrough followed
by a crash still could (a window one walkthrough long).
