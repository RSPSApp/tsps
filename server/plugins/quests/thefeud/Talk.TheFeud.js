/**
 * The Feud's conversations, by stage, as the user's recording 243/930113 (revision 243) plays them; the ticks in the
 * comments are its own. The words are the Wiki's transcript pages (Script.TheFeud.js), and what the recording never
 * chose follows the Wiki alone. "Ours" marks the few answers neither gives.
 */
const { questStartMessage, giveReward } = require("../QuestRuntime");
const { ownsAnywhere, amountAnywhere } = require("../OwnedItems.Quests");
const { STAGE, GANG, URCHIN } = require("./State.TheFeud");
const S = require("./Script.TheFeud");

const { END, npcSays, playerSays, menu, run, pick, statement, box, openShop, mapSteps, replace, branchOf, optionOf, from, before,
  rejoin, spoken, textOf } = S;

const ALIS_WARES = "Ali's Discount Wares.";
const BAR = "The Asp & Snake Bar.";
const MIN_THIEVING = 30;
const SALARY = 500;
const KEBAB_PRICE = 3;
const SUPER_KEBAB_PRICE = 5;
const URCHIN_PRICE = 10;
/** RogueTrader sells the junk item: "a random item from Ali's Discount Wares" is its action. */
const JUNK_SALE = Object.freeze({ type: "action", action: "receive", text: "a random item from Ali's Discount Wares" });

module.exports = function createTalk(api, ids, state, script, hooks) {
  const { NPC, ITEM } = ids;
  const { Skill, ItemIdentifiers } = api.core;
  const { variant, branches, play } = script;

  const stageOf = (player) => state.getStage(player);
  const carried = (player, id) => player.getInventory().getAmount(id);
  const has = (player, id, amount = 1) => carried(player, id) >= amount;
  const owns = (player, id) => ownsAnywhere(api, player, id);
  const free = (player) => player.getInventory().getFreeSlots();
  const take = (player, id, amount = 1) => player.getInventory().deleteNumber(id, amount);
  const give = (player, id, amount = 1) => giveReward(player, id, amount);
  const advance = (from, to) => run((player) => state.advance(player, from, to));
  const setField = (field, value) => run((player) => state.set(player, field, value));
  /** Ours: the pages mark what is said without the coins as missing. */
  const noCoins = [run((player) => player.sendMessage("You don't have enough coins.")), END];

  /** `steps` with `extra` right ahead of the first line starting with `start`. */
  const ahead = (steps, start, ...extra) => [...before(steps, start), ...extra, ...from(steps, start)];

  // ------------------------------------------------------------------------------------------- Ali Morrisane

  /** "No, I'm really too busy./Okay." after a last line: he sells his junk first (every such talk, t211, t5920). */
  const wares = (onNo = []) => [JUNK_SALE, menu([
    { text: "No, I'm really too busy.", steps: [playerSays("No, I'm really too busy."), ...onNo] },
    { text: "Okay.", steps: [...onNo, openShop(ALIS_WARES)] },
  ])];
  const withWares = (steps, onNo) => mapSteps(steps, (step) =>
    step.type === "choice" && step.options[0]?.text === "No, I'm really too busy." ? wares(onNo) : undefined);

  function begin(player) {
    if (stageOf(player) !== STAGE.NOT_STARTED) return;
    state.setStage(player, STAGE.STARTED);
    player.sendMessage(questStartMessage(player, "The Feud"));
  }

  function aliStart(player) {
    const lowCombat = player.getSkillManager().getCombatLevel() < 40;
    const warning = branchOf(variant("getting-started"), "fUE8zu")?.find((step) => step.type === "message");
    const steps = replace(withWares(variant("getting-started")), {
      fUE8zu: lowCombat && warning ? [statement(warning.text)] : [],
    });
    return mapSteps(steps, (step) => {
      if (textOf(step).startsWith("Good day and welcome back to Al Kharid")) return [step, playerSays("Hello to you too.")]; // t119
      if (step.type !== "choice" || step.prompt !== "Start The Feud quest?") return undefined;
      return [{ ...step, options: step.options.map((option) => {
        const { hook, quest, ...rest } = option;
        if (!hook) return rest;
        return { ...rest, steps: [pick((who) => {
          // The Wiki: 30 Thieving, not boostable. Ours: the words, no source has them, and that a drained 30 won't do.
          const skills = who.getSkillManager();
          if (Math.min(skills.getMaxLevel(Skill.THIEVING), skills.getCurrentLevel(Skill.THIEVING)) < MIN_THIEVING) {
            who.sendMessage("You need a Thieving level of 30 to start this quest.");
            return [END];
          }
          begin(who);
          return rest.steps;
        })] };
      }) }];
    });
  }

  /** The reward talk (t5804-5925): the coins with their box, the junk again, and the quest done by either answer. */
  function aliFinish() {
    // The recording's ending is a later one than the Wiki's: 5854-5903.
    const steps = variant("reporting-back-to-ali-morrisane-talking-to-ali-morrisane");
    const paid = pick((player) => {
      if (state.get(player, "aliMoney")) return [];
      state.set(player, "aliMoney", 1);
      give(player, ITEM.COINS, SALARY);
      return [box(ITEM.COINS, "Ali Morrisane gives you 500 coins.")];
    });
    const talk = replace(before(steps, "I have my reasons."), { Nhv81S: paid });
    return [
      ...talk,
      npcSays("I have my reasons for not trading in Pollnivneach."),
      // One line over two chatboxes, played as two: NpcDialogues turns a page without asking whether the talk is still on.
      playerSays("No, now hang on, this seems to me like one of the strangest quests I have ever been involved with. I can't believe that a businessman of your standing wouldn't know of a competitor, especially if that competitor was"),
      playerSays("your own nephew!"),
      playerSays("So why did you really send me to Pollnivneach? Was it out of concern for the townspeople? I doubt it, you'd sell your grandmother if you could get a good price for her. What was the real reason?"),
      npcSays("You wound me! Is it so hard to believe that this old man has a heart?"),
      playerSays("Surely you didn't do all this to sell me a fake beard and headpiece."),
      npcSays("Ah, once again you underestimate me. I sold you far more than that."),
      playerSays("Well I did buy some other odds and ends off you.... no hang on! I get it now, you're in league with the Camel seller, the Kebab seller and the mayor, aren't you?"),
      npcSays("And many more besides!"),
      playerSays("So it was all a scam..."),
      npcSays("Come now, I prefer the term 'tourism'. Did you not enjoy your stay in Pollnivneach? Was there not action, intrigue and fun to be had? Didn't my colleagues deliver a fantastic adventure?"),
      playerSays("I must apologise for ever doubting you. You really are the greatest salesman in all of Gielinor."),
      npcSays("Now that we both agree on that, may I show you my wares?"),
      ...wares([run((player) => hooks.complete(player))]),
    ];
  }

  function aliMorrisane(event) {
    const { player } = event;
    if (event.npcId !== NPC.ALI_MORRISANE) return false;
    const stage = stageOf(player);
    if (stage >= STAGE.COMPLETE) return false; // RogueTrader's
    if (stage === STAGE.NOT_STARTED) return play(event, aliStart(player));
    if (stage === STAGE.MAYOR_TOLD) return play(event, aliFinish());
    return play(event, withWares(variant("asking-the-locals-talking-to-ali-morrisane-before-any-other-progress")));
  }

  // --------------------------------------------------------------------------------------------- Drunken Ali

  const BEERS = [
    "asking-the-locals-talking-to-drunken-ali-using-the-first-beer-on-him",
    "asking-the-locals-talking-to-drunken-ali-using-the-second-beer-on-him",
    "asking-the-locals-talking-to-drunken-ali-using-the-third-beer-on-him",
  ];

  function drunkenAli(event) {
    const stage = stageOf(event.player);
    if (stage === STAGE.NOT_STARTED) return play(event, variant("standard-dialogue-before-the-feud", "Drunken Ali"));
    if (stage >= STAGE.COMPLETE) return play(event, variant("standard-dialogue-after-the-feud", "Drunken Ali"));
    if (stage > STAGE.STARTED) return play(event, variant("asking-the-locals-talking-to-drunken-ali-after-the-third-beer"));
    const after = ["initial-dialogue", "after-the-first-beer", "after-the-second-beer"][state.get(event.player, "drink")] ?? "after-the-third-beer";
    return play(event, variant(`asking-the-locals-talking-to-drunken-ali-${after}`));
  }

  /** An item on Drunken Ali: a beer moves his story on with its talk's last line (t1054, 1066, 1085). */
  function itemOnDrunkenAli(event) {
    const { player, itemId } = event;
    if (itemId !== ITEM.BEER) return play(event, variant("when-using-any-other-item-on-drunken-ali", "Drunken Ali"));
    if (!has(player, ITEM.BEER)) return false;
    take(player, ITEM.BEER);
    event.npc?.performAnimation(new api.core.Animation(ids.SEQ.DRINK, 5)); // t1046, 1060, 1071
    if (stageOf(player) !== STAGE.STARTED) return play(event, variant("when-using-a-beer-on-drunken-ali", "Drunken Ali"));
    const drunk = Math.min(state.get(player, "drink"), BEERS.length - 1);
    const steps = variant(BEERS[drunk]);
    const last = drunk === 2 ? "What do you think?" : "I'd tell you more"; // t30182 of rsprox.com 32902c15 for the third
    return play(event, ahead(steps, last, run((who) => {
      if (state.get(who, "drink") === drunk) state.set(who, "drink", drunk + 1);
      if (drunk === 2) state.advance(who, STAGE.STARTED, STAGE.GANGS_KNOWN);
    })));
  }

  // ------------------------------------------------------------------------------------------------- Barman

  const BARMAN_PAGE = "Ali the Barman";
  const barmanAgain = () => menu([
    { text: "No thanks, I'm ok.", steps: [playerSays("No thanks, I'm ok. Thanks for your time."), END] },
    { text: "Yes, I'd like to talk about something else.", steps: [pick((player) => [barmanMenu(player)])] },
  ]);

  function barmanMenu(player) {
    const stage = stageOf(player);
    const page = variant("steps", BARMAN_PAGE);
    const topic = (text) => spoken(text, rejoin(optionOf(page, text), () => [barmanAgain()]));
    const options = [{ text: "Yes, I'd like a drink please.", steps: [openShop(BAR)] }];
    options.push(stage >= STAGE.MAYOR_TOLD
      ? spoken("What's going on in town?", optionOf(variant("reporting-back-to-ali-morrisane-talking-to-ali-the-barman"), "What's going on in town?"))
      : topic("What's going on in town?"));
    if (stage >= STAGE.POISON && stage < STAGE.MAYOR_TOLD) {
      const drink = topic("I'm looking for Traitorous Ali.");
      options.push({ ...drink, steps: [setField("drinkFound", 1), ...drink.steps] });
    }
    if (stage >= STAGE.STARTED && stage < STAGE.MAYOR_TOLD) options.push(topic("I'm looking for Ali from Pollnivneach."));
    options.push(topic("The 'Asp and Snake'? What a strange name for a bar."));
    if (stage >= STAGE.MAYOR_TOLD && state.get(player, "reportDrink") < 2) {
      if (state.get(player, "reportDrink") === 0) state.set(player, "reportDrink", 1); // with the menu (t6226)
      options.push(warnBarman(player));
    }
    return menu(options);
  }

  function warnBarman(player) {
    const text = "Could you tell Traitorous Ali that someone has poisoned his drink?";
    const name = stageOf(player) >= STAGE.COMPLETE ? "Faisal" : "Ali";
    const steps = mapSteps(optionOf(variant("reporting-back-to-ali-morrisane-talking-to-ali-the-barman"), text), (step) => {
      if (step.type !== "choice") return undefined;
      return [{ ...step, options: step.options.map((option) => ({ ...option, steps: [
        setField("reportDrink", 2),
        ...(option.text === "Thanks!"
          ? [run((who) => give(who, ITEM.BEER)), box(ITEM.BEER, `${name} the barman gives you a beer.`)]
          : option.steps),
      ] })) }];
    });
    return spoken(text, steps);
  }

  const barman = (event) => play(event, [
    playerSays("Hello there."), npcSays("Good day. Can I help you with anything?"), pick((player) => [barmanMenu(player)]),
  ]);

  // --------------------------------------------------------------------------------------------- Camel man

  const LOCALS = "asking-the-locals-talking-to-ali-the-camel-man";
  const OFFER = "acquiring-some-camels-talking-to-ali-the-camel-man";
  const WELCOME_BACK = "now-we-have-camels-talking-to-ali-the-camel-man-again";
  const CAMELS_FOR_SALE = "Are those camels around the side for sale?";

  const camelAgain = () => menu([
    { text: "Well yes, actually I would like to ask about something else.", steps: [pick((player) => [camelMenu(player)])] },
    { text: "No, but thanks for your time.", steps: [playerSays("No, but thanks for your time."), END] },
  ]);
  const camelTopic = (name, text) => spoken(text, rejoin(optionOf(variant(name), text), () => [camelAgain()]));

  function camelMenu(player) {
    const stage = stageOf(player);
    const looking = stage >= STAGE.STARTED ? [camelTopic(LOCALS, "I'm looking for Ali from Pollnivneach.")] : [];
    const town = camelTopic(LOCALS, "Tell me about this town.");
    const day = camelTopic(LOCALS, "Lovely day isn't it?");
    const store = camelTopic(LOCALS, "A discount camel store?");
    if (stage < STAGE.CAMELS_WANTED) return menu([store, town, day, camelTopic(LOCALS, CAMELS_FOR_SALE), ...looking]);
    if (stage === STAGE.CAMELS_WANTED) return menu([store, town, day, camelsForSale(), ...looking]);
    const rid = camelTopic(WELCOME_BACK, "I decided to get rid of the camels.");
    if (stage === STAGE.RECEIPTS) return menu([lostReceipt(), town, day, rid, ...looking]);
    return menu([store, town, day, rid, ...looking]);
  }

  function camelsForSale() {
    const steps = optionOf(variant(OFFER), CAMELS_FOR_SALE);
    return spoken(CAMELS_FOR_SALE, mapSteps(steps, (step) => {
      if (step.type !== "choice" || !step.options.some((option) => option.text.startsWith("What price"))) return undefined;
      const [about, price] = step.options;
      const priceMenu = price.steps.findIndex((inner) => inner.type === "choice");
      return [menu([
        { ...about, steps: rejoin(about.steps, () => [camelAgain()]) },
        { ...price, steps: [...price.steps.slice(0, priceMenu), offerMenu(null)] },
      ])];
    }));
  }

  /** The prices; the one just refused is left out (t1302, t1307, where the thousand has gained its comma). */
  function offerMenu(refused) {
    const refusedOffer = (key, text, answer) => ({ text, steps: [
      playerSays(text), npcSays(answer), playerSays("Perhaps I could make another offer?"), pick(() => [offerMenu(key)]),
    ] });
    const offers = [
      ["free", refusedOffer("free", "So can I have them for free then?", "Are you trying to be funny?")],
      ["200", refusedOffer("200", "Would 200 gold coins for the pair of them do?",
        "Pah! That might buy you a mangy, flea-infested sheep if you're lucky. Don't insult me.")],
      ["500", { text: "Would 500 gold coins for the pair of them do?", steps: [
        playerSays("Would 500 gold coins for the pair of them do?"), pick((player) => buyCamels(player, 500))] }],
      ["1000", { text: `Would ${refused === "200" ? "1,000" : "1000"} gold coins for the pair of them do?`, steps: [
        playerSays("Would 1,000 gold coins for the pair of them do?"), pick((player) => buyCamels(player, 1000))] }],
    ];
    return menu(offers.filter(([key]) => key !== refused).map(([, option]) => option));
  }

  /** Paid, two receipts and stage 4 on one tick with his line (t1316). */
  function buyCamels(player, price) {
    if (free(player) < 2) return branches("SckW-U");
    if (!has(player, ITEM.COINS, price)) return branches("uxwUE4");
    if (stageOf(player) !== STAGE.CAMELS_WANTED) return [END];
    take(player, ITEM.COINS, price);
    player.getInventory().adds(ITEM.RECEIPT, 1);
    player.getInventory().adds(ITEM.RECEIPT, 1);
    state.setStage(player, STAGE.RECEIPTS);
    return [
      npcSays(price === 500 ? "I suppose I can silence my moral objections for that." : "You are too generous. I would have sold them for half of that!"),
      box(ITEM.RECEIPT, `Ali the Discount Camel Seller gives you a receipt for the camels in return for ${price === 500 ? "500" : "1,000"} gold coins.`),
      npcSays("Here are the receipts for the camels, so that you can pick them up as soon as I get them in."),
      npcSays("Is there anything else I can help you with?"),
      camelAgain(),
    ];
  }

  function lostReceipt() {
    const text = "About those camels. I've lost the receipt. Can I have another?";
    const steps = optionOf(variant(WELCOME_BACK), text);
    const said = steps.filter((step) => typeof step.player === "string");
    return { text, steps: [...said, pick((player) => {
      const given = state.get(player, "compGangs") === 0 ? 0 : 1;
      const missing = 2 - given - amountAnywhere(api, player, ITEM.RECEIPT);
      if (missing <= 0) return branchOf(steps, "46-_RR");
      if (free(player) < missing) return branchOf(steps, "TLlnSM");
      for (let n = 0; n < missing; n++) player.getInventory().adds(ITEM.RECEIPT, 1);
      return branchOf(steps, "Ur8WRb").filter((step) => step.type === "line" || step.npc);
    })] };
  }

  function camelMan(event) {
    settleReceipts(event.player);
    const stage = stageOf(event.player);
    if (stage >= STAGE.MAYOR_TOLD) {
      const steps = variant("reporting-back-to-ali-morrisane-talking-to-ali-the-camel-man");
      return play(event, stage < STAGE.COMPLETE ? steps
        : mapSteps(steps, (step) => (step.player === "Hey Ali!" ? [playerSays("Hey Sami!")] : undefined))); // t6268
    }
    const hello = stage >= STAGE.RECEIPTS
      ? "Hello! Welcome back to my discount camel store. How are those camels getting along?"
      : "Welcome to my discount camel store. Can I help you with anything?";
    return play(event, [npcSays(hello), pick((player) => [camelMenu(player)])]);
  }

  // ------------------------------------------------------------------------------------------- Kebab seller

  const KEBAB_PAGE = "Ali the Kebab seller";
  const kebabAgain = () => menu([
    { text: "Yes, actually.", steps: [playerSays("Yes, thanks."), pick((player) => [kebabMenu(player)])] }, // t899
    { text: "No thanks, I'm good.", steps: [
      playerSays("No thanks, I'm good."), npcSays("Come back soon, I could do with a few more customers."), END] },
  ]);
  const elseLine = npcSays("Is there anything else I can do for you?");

  function buyKebab(player, item, price) {
    if (!has(player, ITEM.COINS, price)) return [playerSays("I seem to be short on coins. Sorry."), elseLine, kebabAgain()];
    take(player, ITEM.COINS, price);
    give(player, item);
    return [npcSays("Here you go."), playerSays("Thanks."), elseLine, kebabAgain()];
  }
  const standardKebab = (text) => ({ text, steps: [
    playerSays("I want a standard kebab, please."), npcSays("That will be three gold coins."),
    pick((player) => buyKebab(player, ItemIdentifiers.KEBAB, KEBAB_PRICE)),
  ] });
  const superKebab = (text) => ({ text, steps: [
    playerSays("Could I have one of those crazy hot kebabs of yours?"),
    npcSays("One super kebab coming up! Be careful, they really are as hot as they're made out to be."),
    playerSays("Sure, sure."),
    pick((player) => buyKebab(player, ItemIdentifiers.SUPER_KEBAB, SUPER_KEBAB_PRICE)),
  ] });
  const SAUCE = "Would you sell me that bottle of special kebab sauce?";

  function kebabSauce() {
    const steps = optionOf(variant("standard-dialogue", KEBAB_PAGE), SAUCE);
    const talk = steps.filter((step) => step.type !== "condition" && step.type !== "choice" && !textOf(step).startsWith("Is there anything else"));
    return spoken(SAUCE, [...talk, pick((player) => {
      if (free(player) < 1) return [...branchOf(steps, "Y8ytAH"), elseLine, kebabAgain()];
      if (owns(player, ITEM.RED_HOT_SAUCE)) return [elseLine, kebabAgain()]; // the Wiki: no second one; no source has his words
      give(player, ITEM.RED_HOT_SAUCE); // free, with his line (t924)
      return [...branchOf(steps, "tNA2KV").filter((step) => step.type !== "action"), elseLine, kebabAgain()];
    })]);
  }

  function kebabMenu(player) {
    const stage = stageOf(player);
    const page = variant("standard-dialogue", KEBAB_PAGE);
    // The recording's menu at stage 18 (t4256) is this short one, before and after the quest the long one; where it
    // changes between them is ours.
    if (stage >= STAGE.SNAKE_GIVEN && stage < STAGE.POISON_MADE) {
      return menu([standardKebab("I want a standard kebab, please."), superKebab("Could I have one of those crazy hot kebabs of yours?"), kebabSauce()]);
    }
    const difference = "What is the difference between the standard and the extra-hot kebab?";
    const run_ = "Listen I've got to run. I'll catch you later.";
    const answer = optionOf(page, difference);
    return menu([
      standardKebab("I want a standard kebab, please."),
      superKebab(stage >= STAGE.COMPLETE ? "Could I have an extra-hot kebab?" : "Could I have an extra-hot kebab please?"),
      kebabSauce(),
      spoken(difference, mapSteps(answer, (step) => (step.type === "choice" ? [menu([
        standardKebab("I want a kebab, please."),
        superKebab("Could I have an extra-hot kebab please?"),
        kebabSauce(),
        { text: run_, steps: optionOf(answer, run_) },
      ])] : undefined))),
      spoken("I need some information.", rejoin(optionOf(page, "I need some information."), () => [kebabAgain()])),
    ]);
  }

  function kebabSeller(event) {
    const steps = variant("standard-dialogue", KEBAB_PAGE);
    const greeting = steps.slice(0, steps.findIndex((step) => step.type === "choice"));
    // After the quest he is asked at once (t6350-6353); before it the player answers his long offer (t888).
    const opening = stageOf(event.player) >= STAGE.COMPLETE ? greeting.slice(0, 2) : [...greeting, playerSays("Yes, thanks.")];
    return play(event, [...opening, pick((player) => [kebabMenu(player)])]);
  }

  // --------------------------------------------------------------------------------------------- The gangs

  const attack = (event) => run((player) => {
    const { npc } = event;
    if (npc?.isRegistered?.() && !npc.isDyingFunction?.()) npc.getCombat().attack(player);
  });
  /** `steps` with the page's attack directions carried out. */
  const withAttack = (event, steps) => replace(steps, { ZIxERQ: [attack(event)], kQOnq0: [attack(event)], I5umWJ: [attack(event)] });

  /** What started the feud: each gang's bit once it has been heard, the second with the camel idea (t1141, t1187). */
  function askAboutFeud(event, gang) {
    const steps = variant(gang === GANG.BANDITS ? "asking-the-gangs-talking-to-a-bandit" : "asking-the-gangs-talking-to-a-menaphite-thug")
      .filter((step) => !String(step.player ?? "").startsWith("Maybe if I got both gangs"));
    return play(event, [...steps, pick((player) => {
      const heard = state.get(player, "talkGangs");
      if (stageOf(player) === STAGE.GANGS_KNOWN) {
        state.set(player, "talkGangs", heard | gang);
        if ((heard | gang) !== GANG.BOTH) return [];
        state.setStage(player, STAGE.CAMELS_WANTED);
      } // heard again he has the same idea (t1202)
      // After the bandit it is "goodwill" (rsprox.com 92150fad, t944; 9f684417, t937), after the thug "good will" (rsprox.com 32902c15, t30380).
      return [playerSays(`Maybe if I got both gangs a camel, I could use the mutual ${gang === GANG.BANDITS ? "goodwill" : "good will"} to find out what happened to Ali's nephew.`)];
    })]);
  }

  /** The page cuts the thug's answer into two lines; live says it in one (t1433), and the bandit's in two (t1452). */
  const joined = (steps, gang) => (gang === GANG.BANDITS ? steps : steps.flatMap((step, index) => {
    if (textOf(step) === "mercy.") return [];
    return textOf(steps[index + 1]) === "mercy." ? [{ ...step, text: `${textOf(step)} mercy.` }] : [step];
  }));

  /** Both receipts handed over and the talk left before its last line: the stage that line gives (t1454, t1457). */
  function settleReceipts(player) {
    if (state.get(player, "compGangs") === GANG.BOTH) state.advance(player, STAGE.RECEIPTS, STAGE.RECEIPTS_GIVEN);
  }
  const CAMELS_FAILED = "The camel approach doesn't seem to be working.";
  function handReceipt(event, gang) {
    const steps = variant(gang === GANG.BANDITS ? "now-we-have-camels-talking-to-a-bandit" : "now-we-have-camels-talking-to-a-menaphite-thug");
    const [none, some] = gang === GANG.BANDITS ? ["DISQTW", "s9HTiy"] : ["lwtOr1", "qd_-9p"];
    const handed = branchOf(steps, some);
    const message = handed.find((step) => step.type === "message").text;
    const answer = joined(handed.filter((step) => step.type !== "message" && !textOf(step).startsWith(CAMELS_FAILED)), gang);
    return play(event, [steps[0], pick((player) => {
      if (!has(player, ITEM.RECEIPT)) return branchOf(steps, none);
      const given = state.get(player, "compGangs") | gang;
      take(player, ITEM.RECEIPT);
      state.set(player, "compGangs", given);
      if (given !== GANG.BOTH) return [statement(message), ...answer];
      // With the last line of the second one, whichever gang that is (t1457; the bandits' in the recording).
      return [statement(message), ...answer, advance(STAGE.RECEIPTS, STAGE.RECEIPTS_GIVEN),
        ...variant("now-we-have-camels-talking-to-a-bandit").flatMap((step) => step.steps ?? []).filter((step) => textOf(step).startsWith(CAMELS_FAILED))];
    })]);
  }

  function thug(event) {
    const { player } = event;
    settleReceipts(player);
    const stage = stageOf(player);
    if (stage < STAGE.GANGS_KNOWN) return false;
    if (stage <= STAGE.CAMELS_WANTED) return askAboutFeud(event, GANG.MENAPHITES);
    if (stage === STAGE.RECEIPTS) {
      if ((state.get(player, "compGangs") & GANG.MENAPHITES) === 0) return handReceipt(event, GANG.MENAPHITES);
      // Ours: heard again with nothing new to give, his answer to the receipt.
      return play(event, joined(branchOf(variant("now-we-have-camels-talking-to-a-menaphite-thug"), "qd_-9p").filter((step) => step.type !== "message"), GANG.MENAPHITES));
    }
    if (stage === STAGE.RECEIPTS_GIVEN) return play(event, variant("joining-a-gang-talking-to-a-menaphite-thug"));
    if (stage === STAGE.TRAITOR && !state.get(player, "foundTrait")) {
      return play(event, ahead(variant("searching-for-the-traitor-talking-to-a-menaphite-thug"), "I suppose the name is", setField("foundTrait", 1)));
    }
    if (stage < STAGE.REPORTED || (stage === STAGE.REPORTED && !state.get(player, "menaBoss"))) {
      return play(event, variant("learning-to-steal-talking-to-a-menaphite-thug"));
    }
    return play(event, withAttack(event, variant(stage === STAGE.REPORTED
      ? "meeting-the-leader-talking-to-a-menaphite-thug" : "celebrating-your-victory-talking-to-a-menaphite-thug")));
  }

  function bandit(event) {
    const { player } = event;
    if (!hooks.isPollnivneachBandit(event)) return false;
    settleReceipts(player);
    const stage = stageOf(player);
    if (stage < STAGE.GANGS_KNOWN) return false;
    if (stage <= STAGE.CAMELS_WANTED) return askAboutFeud(event, GANG.BANDITS);
    if (stage === STAGE.RECEIPTS && (state.get(player, "compGangs") & GANG.BANDITS) === 0) return handReceipt(event, GANG.BANDITS);
    if (stage <= STAGE.RECEIPTS_GIVEN) return play(event, variant("joining-a-gang-talking-to-a-bandit"));
    if (stage <= STAGE.REPORTED) return play(event, variant("learning-to-steal-talking-to-a-bandit"));
    if (stage === STAGE.TOUGH_GUY_DEAD) {
      return play(event, variant(state.get(player, "talkVillager") ? "running-the-bandits-out-of-town-talking-to-a-bandit" : "celebrating-your-victory-talking-to-a-bandit"));
    }
    return play(event, withAttack(event, variant("finishing-up-talking-to-a-bandit")));
  }

  function cowardlyBandit(event) {
    const stage = stageOf(event.player);
    if (stage < STAGE.POCKET_JOB) return false;
    if (stage <= STAGE.REPORTED) return play(event, variant("learning-to-steal-talking-to-the-cowardly-bandit"));
    return play(event, variant(stage === STAGE.TOUGH_GUY_DEAD
      ? "celebrating-your-victory-talking-to-the-cowardly-bandit" : "finishing-up-talking-to-the-cowardly-bandit"));
  }

  // --------------------------------------------------------------------------------------- Ali the Operator

  const JOIN = "joining-a-gang-talking-to-ali-the-operator";
  const SOMETHING_ELSE = "Yes I'd like to ask you about something else.";
  const operatorAgain = () => menu([
    { text: SOMETHING_ELSE, steps: [playerSays(SOMETHING_ELSE), pick((player) => [operatorTopics(player)])] },
    { text: "No thanks.", steps: [playerSays("No thanks."), END] },
  ]);
  function operatorTopics(player) {
    const stage = stageOf(player);
    const early = stage < STAGE.RECEIPTS_GIVEN;
    const page = early ? variant("steps", "Ali the Operator") : variant(JOIN);
    const names = ["Tell me about yourself.", "Tell me about the other people in the town."];
    if (stage >= STAGE.STARTED && stage < STAGE.COMPLETE) names.push("I'm looking for Ali.");
    return menu(names.map((text) => spoken(text, rejoin(optionOf(page, text), () => [operatorAgain()]))));
  }
  const operatorSteps = (steps) => rejoin(steps, () => [operatorAgain()], () => [pick((player) => [operatorTopics(player)])]);

  const KEYS_BOX = "Ali the Operator hands you a set of keys.";
  const hasKeys = (player) => owns(player, ITEM.KEYS);

  function operatorJoins() {
    const yes = "Yes, of course, those bandits should be taught a lesson.";
    return mapSteps(operatorSteps(variant(JOIN)), (step) => (step.type === "choice" && step.options[0]?.text === yes
      ? [{ ...step, options: step.options.map((option) => (option.text === yes
        ? { ...option, steps: ahead(option.steps, "If you have any problems", advance(STAGE.RECEIPTS_GIVEN, STAGE.POCKET_JOB)) } : option)) }]
      : undefined));
  }

  function operatorBlackjack() {
    const steps = variant("pickpocketing-part-three-talking-to-ali-the-operator");
    const judge = pick((player) => {
      if (owns(player, ITEM.OAK_BLACKJACK)) return branchOf(steps, "Xi_BRp");
      if (free(player) < 1) {
        return branchOf(steps, "KY4SjA").map((step) => (step.type === "message" ? statement(step.text) : step));
      }
      give(player, ITEM.OAK_BLACKJACK);
      return [statement("Ali The Operator hands you a Blackjack made out of oak."), END];
    });
    return operatorSteps(replace(steps, { "KY4SjA": [judge], "Xi_BRp": [], r7Fk13: [] }));
  }

  /** The keys come with "You'll need a key to the front door, too." and the box after it (t2333). */
  function operatorBurglary() {
    const steps = variant("welcome-to-the-menaphites-talking-to-ali-the-operator");
    const key = "You'll need a key to the front door";
    const keyLine = steps.find((step) => textOf(step).startsWith(key));
    return [...before(steps, key), pick((player) => {
      if (free(player) < 1 && !hasKeys(player)) return [keyLine, ...branchOf(steps, "PS9Zkl")];
      if (state.advance(player, STAGE.POCKET_THREE, STAGE.BURGLARY) && !hasKeys(player)) give(player, ITEM.KEYS);
      return [keyLine, statement(KEYS_BOX), playerSays("Anything else?"), npcSays("No! Now get going.")];
    })];
  }

  function operatorStakeOut() {
    const steps = variant("staking-out-the-house-talking-to-ali-the-operator");
    const problem = branchOf(steps, "vKoALD");
    return operatorSteps([steps[0], steps[1], pick((player) => {
      if (hasKeys(player)) return operatorSteps(problem);
      give(player, ITEM.KEYS); // with his line (t2392)
      return [npcSays("So you've lost your keys then. It's lucky I keep a spare pair."), statement(KEYS_BOX), END];
    })]);
  }

  function operatorBreakIn(player) {
    const steps = variant("breaking-and-entering-talking-to-ali-the-operator");
    if (state.get(player, "mayorsDoor")) return operatorSteps(variant("breaking-and-entering-speaking-to-ali-the-operator-again"));
    return operatorSteps([steps[0], pick((who) => {
      if (hasKeys(who)) return [];
      give(who, ITEM.KEYS);
      return [playerSays("I've lost the keys you gave me."), npcSays("It's lucky I keep a spare pair."), statement(KEYS_BOX), END];
    }), ...steps.slice(2)]);
  }

  /** The jewels go with the box; the last job starts on the player's answer (t3272, t3290). */
  function operatorJewels() {
    const steps = variant("now-you-ve-stolen-the-jewels-talking-to-ali-the-operator");
    const job = branchOf(steps, "2sXVLI");
    return [...before(steps, "That man is a fool."), ...steps.filter((step) => textOf(step).startsWith("That man is a fool.")), pick((player) => {
      if (state.get(player, "givenJewels")) return jobSteps(job);
      if (!has(player, ITEM.JEWELS)) return branchOf(steps, "j-BBPh");
      take(player, ITEM.JEWELS, carried(player, ITEM.JEWELS));
      state.set(player, "givenJewels", 1);
      return [statement("You hand Ali the Operator the jewels."), ...jobSteps(job)];
    })];
  }
  /** The line is in two boxes (rsprox.com 32902c15, t31620 and t31623; 286705da, t388 and t391; fbaa54ea, t2320 and t2323). */
  const jobSteps = (job) => ahead(job.filter((step) => step.type !== "message"), "Aw! You can count on me",
    advance(STAGE.JEWELS, STAGE.TRAITOR), playerSays("You can count on me to find out."), playerSays("You can count on me to find out."));

  function operator(event) {
    const { player } = event;
    settleReceipts(player);
    const stage = stageOf(player);
    if (stage < STAGE.RECEIPTS_GIVEN) {
      const page = variant("steps", "Ali the Operator");
      return play(event, [...page.slice(0, page.findIndex((step) => step.type === "choice")), pick((who) => [operatorTopics(who)])]);
    }
    if (stage === STAGE.RECEIPTS_GIVEN) return play(event, operatorJoins());
    if (stage === STAGE.POCKET_JOB) return play(event, operatorSteps(variant("learning-to-steal-talking-to-ali-the-operator-again")));
    if (stage < STAGE.POCKET_TWO) return play(event, operatorSteps(variant("picking-another-pocket-talking-to-ali-the-operator")));
    if (stage < STAGE.POCKET_THREE) return play(event, operatorBlackjack());
    if (stage === STAGE.POCKET_THREE) return play(event, operatorBurglary());
    if (stage === STAGE.BURGLARY) return play(event, operatorStakeOut());
    if (stage === STAGE.STAKED_OUT) return play(event, operatorBreakIn(player));
    if (stage === STAGE.JEWELS) return play(event, operatorJewels());
    if (stage === STAGE.TRAITOR) {
      return play(event, operatorSteps(state.get(player, "foundTrait")
        ? ahead(variant("searching-for-the-traitor-talking-to-ali-the-operator-again"), "Stop, I don't want to know.", advance(STAGE.TRAITOR, STAGE.POISON))
        : variant("searching-for-the-traitor-talking-to-ali-the-operator")));
    }
    if (stage < STAGE.POISONED) return play(event, variant("planning-a-murder-talking-to-ali-the-operator"));
    if (stage === STAGE.POISONED) {
      // t4528: on "Excellent work!"
      return play(event, ahead(variant("reporting-the-deed-talking-to-ali-the-operator"), "Excellent work!", advance(STAGE.POISONED, STAGE.REPORTED)));
    }
    if (stage === STAGE.REPORTED) return play(event, variant("meeting-the-leader-talking-to-ali-the-operator"));
    return play(event, variant("celebrating-your-victory-talking-to-ali-the-operator"));
  }

  // ---------------------------------------------------------------------------------------- Ali the Hag

  const HAG_PLAN = "planning-a-murder-talking-to-ali-the-hag";
  const handSnake = () => replace(variant("planning-a-murder-talking-to-ali-the-hag-with-a-snake-basket-full"), { nEt0jL: (step) => [pick((who) => {
    if (stageOf(who) !== STAGE.POISON || !has(who, ITEM.BASKET_FULL)) return [END];
    take(who, ITEM.BASKET_FULL);
    state.setStage(who, STAGE.SNAKE_GIVEN);
    state.set(who, "hagList", 2);
    return [statement(step.text)];
  })] });
  function hag(event) {
    const { player } = event;
    const stage = stageOf(player);
    const intro = variant("standard-dialogue", "Ali the Hag");
    if (stage < STAGE.POISON) return play(event, intro);
    if (stage === STAGE.POISON) {
      if (state.get(player, "hagList") === 0) {
        const plan = [...ahead(variant(HAG_PLAN), "Sheesh! You'd make", setField("hagList", 1)), pick((who) => (!has(who, ITEM.BASKET_FULL) ? [] : [
          playerSays("Well then, I'm one step ahead of you, I have a venomous snake right here."),
          npcSays("You're not as useless as I thought. Hand it over!"),
          ...from(handSnake(), "I have the snake."),
        ]))]; // rsprox.com 32902c15, t32476
        // Not met before: the first half of her usual greeting comes first (t3608-3631).
        return play(event, state.get(player, "metWitch") ? plan
          : [...before(intro, "Now what do you want"), setField("metWitch", 1), ...from(plan, "Now what do you want")]);
      }
      if (!has(player, ITEM.BASKET_FULL)) return play(event, variant("planning-a-murder-talking-to-ali-the-hag-again"));
      return play(event, handSnake());
    }
    if (stage === STAGE.SNAKE_GIVEN) {
      if (!has(player, ITEM.DUNG)) return play(event, variant("planning-a-murder-talking-to-ali-the-hag-again-2"));
      return play(event, replace(variant("planning-a-murder-talking-to-ali-the-hag-with-ughthanki-dung"), { TiFd_S: (step) => [pick((who) => {
        if (stageOf(who) !== STAGE.SNAKE_GIVEN || !has(who, ITEM.DUNG)) return [END];
        take(who, ITEM.DUNG);
        give(who, ITEM.POISON);
        state.setStage(who, STAGE.POISON_MADE);
        return [statement(step.text)];
      })] }));
    }
    if (stage === STAGE.POISON_MADE) {
      const steps = variant("the-end-of-traitorous-ali-talking-to-ali-the-hag");
      return play(event, [...steps.slice(0, steps.findIndex((step) => step.type === "condition")), pick((who) => {
        if (owns(who, ITEM.POISON)) return branchOf(steps, "PJBV8l");
        const lost = branchOf(steps, "AM3jTo").filter((step) => step.type !== "action");
        return [...lost.slice(0, -1), run((w) => { if (!owns(w, ITEM.POISON)) give(w, ITEM.POISON); }), lost.at(-1)];
      })]);
    }
    if (stage >= STAGE.COMPLETE && !state.get(player, "witchBothered")) {
      const steps = variant("reporting-the-deed-talking-to-ali-the-hag");
      const usual = from(intro, "Now what do you want");
      return play(event, [...before(steps, "Have you good reason"), setField("witchBothered", 1), ...usual]); // t6158-6168
    }
    return play(event, variant("reporting-the-deed-talking-to-ali-the-hag"));
  }

  // ------------------------------------------------------------------------------- The mayor and the villagers

  function mayor(event) {
    const { player } = event;
    const stage = stageOf(player);
    if (stage === STAGE.NOT_STARTED) return play(event, variant("standard-dialogue-before-the-feud", "Ali the Mayor"));
    if (stage < STAGE.RECEIPTS_GIVEN) return play(event, variant("asking-the-locals-talking-to-ali-the-mayor"));
    if (stage < STAGE.JEWELS) return play(event, variant("joining-a-gang-talking-to-ali-the-mayor"));
    if (stage < STAGE.TOUGH_GUY_DEAD) return play(event, variant("now-you-ve-stolen-the-jewels-talking-to-ali-the-mayor"));
    if (stage === STAGE.TOUGH_GUY_DEAD) return play(event, variant("celebrating-your-victory-talking-to-ali-the-mayor"));
    if (stage === STAGE.CHAMPION_DEAD) {
      return play(event, ahead(variant("finishing-up-talking-to-ali-the-mayor"), "I think I may be able to help", advance(STAGE.CHAMPION_DEAD, STAGE.MAYOR_TOLD)));
    }
    if (stage === STAGE.MAYOR_TOLD) return play(event, variant("reporting-back-to-ali-morrisane-talking-to-ali-the-mayor"));
    return play(event, variant("after-the-feud", "Ali the Mayor"));
  }

  /** The villagers' two complaints; otherwise their usual chatter (the shared dialogues'). */
  function villager(event) {
    const { player } = event;
    if (hooks.isUnconscious(event.npc)) {
      event.handled = true;
      return void player.sendMessage("I can't talk to them. They're unconscious."); // t2287
    }
    const stage = stageOf(player);
    const talked = state.get(player, "talkVillager");
    const heard = (value) => run((who) => { state.set(who, "talkVillager", value); state.syncDerived(who); });
    if (stage === STAGE.TOUGH_GUY_DEAD && talked < 1) { // the bandit leader shows from here (t4827)
      return play(event, ahead(variant("celebrating-your-victory-talking-to-a-villager"), "If you're prepared to change", heard(1)));
    }
    if (stage === STAGE.CHAMPION_DEAD && talked < 2) { // the mayor is back (t5284)
      return play(event, ahead(variant("finishing-up-talking-to-a-villager"), "I wonder why I bother", heard(2)));
    }
    return false;
  }

  // ------------------------------------------------------------------------------------------ Street urchin

  const TELL_ME = "Yes tell me about...";
  const NEPHEW = "Ali Morrisane's nephew";
  const urchinAgain = () => menu([
    { text: TELL_ME, steps: [playerSays("Yes, tell me about..."), pick((player) => [urchinTopics(player)])] },
    { text: "No thanks.", steps: [...branches("nIVxya"), END] },
  ]);
  function urchinTopics(player) {
    const page = variant("asking-the-locals-talking-to-a-street-urchin");
    const stage = stageOf(player);
    const names = ["The Menaphites", "The bandits", "The Mayor", ...(stage >= STAGE.STARTED && stage < STAGE.COMPLETE ? [NEPHEW] : []), "The town"];
    return menu(names.map((text) => ({ text, steps: rejoin(optionOf(page, text), () => [urchinAgain()]) })));
  }

  /** Paying: ten coins with "Here you go, thanks." (t2022), or refusing him, which doubles it. */
  function urchinWantsPay() {
    const steps = variant("pickpocketing-part-three-talking-to-a-street-urchin-first-time-after-the-distraction");
    const pay = "Here you go, thanks.";
    return mapSteps(steps, (step) => {
      if (step.type !== "choice") return isJumpStep(step) ? [] : undefined;
      return [{ ...step, options: step.options.map((option) => ({ ...option, steps: option.text === pay
        ? [pick((player) => {
          if (!has(player, ITEM.COINS, URCHIN_PRICE)) return noCoins;
          take(player, ITEM.COINS, URCHIN_PRICE);
          state.set(player, "urchin", URCHIN.PAID);
          return [...option.steps.filter((inner) => !textOf(inner).startsWith("Well do you need")),
            npcSays("Do you need any other information?"), urchinAgain()];
        })]
        : ahead(option.steps, "You'll be sorry!", setField("urchin", URCHIN.REFUSED)) })) }];
    });
  }
  const isJumpStep = (step) => step.type === "jump" || step.type === "call";

  function urchinWantsDouble() {
    const steps = variant("pickpocketing-part-three-talking-to-a-street-urchin-after-denying-them-the-money-earlier");
    return [...steps.slice(0, steps.findIndex((step) => step.type === "condition")), pick((player) => {
      if (!has(player, ITEM.COINS, 2 * URCHIN_PRICE)) return noCoins;
      take(player, ITEM.COINS, 2 * URCHIN_PRICE);
      state.set(player, "urchin", URCHIN.PAID);
      return branchOf(steps, "9hcB0P");
    })];
  }

  function urchin(event) {
    const { player } = event;
    const stage = stageOf(player);
    if (event.npcId !== NPC.URCHIN) return false;
    // Rogue Trader's errand with him has been answered already (RogueTrader registers first).
    if (stage === STAGE.POCKET_ONE || stage === STAGE.DISTRACTED) return play(event, hooks.distraction(event)); // his money comes after the pocket
    if (stage < STAGE.POCKET_ONE) {
      const early = stage === STAGE.NOT_STARTED ? variant("before-the-feud", "Street urchin") : variant("asking-the-locals-talking-to-a-street-urchin");
      const opening = early.slice(0, early.findIndex((step) => step.type === "choice"));
      return play(event, [...opening, stage === STAGE.NOT_STARTED ? pick((who) => [urchinTopics(who)]) : urchinAgain()]);
    }
    const urchinState = state.get(player, "urchin");
    if (urchinState === URCHIN.UNPAID) return play(event, urchinWantsPay());
    if (urchinState === URCHIN.REFUSED) return play(event, urchinWantsDouble());
    if (stage >= STAGE.TOUGH_GUY_DEAD && stage < STAGE.COMPLETE) return play(event, variant("celebrating-your-victory-talking-to-a-street-urchin"));
    if (!state.get(player, "urchinAgain") && state.get(player, "closestVillager")) { // his second try has failed
      if (stage >= STAGE.COMPLETE) return play(event, variant("after-the-feud-after-failing-to-distract-again", "Street urchin"));
      return play(event, rejoin(variant("pickpocketing-part-three-talking-to-a-street-urchin-after-failing-the-distraction-again"), () => [urchinAgain()]));
    }
    return play(event, hooks.distractionAgain(event));
  }

  /** The Feud's own branch of the carpet talk, while Ali Morrisane's nephew is still news (the Wiki). */
  function rugMerchant(event) {
    const stage = stageOf(event.player);
    if (stage < STAGE.STARTED || stage > STAGE.CAMELS_WANTED) return false;
    return script.asWritten(event, "asking-the-locals-talking-to-the-rug-merchant");
  }

  return {
    aliMorrisane, drunkenAli, itemOnDrunkenAli, barman, camelMan, kebabSeller, thug, bandit, cowardlyBandit, operator, hag, mayor,
    villager, urchin, urchinAgain, rugMerchant, attack, begin,
  };
};
