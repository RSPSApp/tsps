"use strict";
const C = require("./Context.Hunter"), { H } = C;
const tasks = require("../data/rumour-data.json"), loot = require("../data/sack-loot.json");
// The league areas (their ids by key), so a league character only gets a rumour whose creature lives in an area they unlocked.
const AREA_IDS = Object.fromEntries(Object.entries(require("../../modes/data/league-areas.json").areas).map(([id, area]) => [area.key, Number(id)]));
const ATTRIBUTE = "hunter.rumours";
const pendingSacks = new WeakMap();
// Every sack plays this as it opens, on the tick the loot arrives.
const SACK_OPEN_SOUND = 59;
// Wiki (Quetzin): the expert and master sacks both roll the pet at 1 in 1,000.
const QUETZIN_SACK_CHANCE = 1000;
/** Wiki (Quetzin), citing the news post of 12 August 2026: fifteen times more common at 200 million Hunter experience. */
const MAX_XP = 200000000, MAX_XP_PET_BONUS = 15;
function state(player) {
  let s = player.getAttribute(ATTRIBUTE);
  if (!s || typeof s !== "object" || Array.isArray(s)) player.setAttribute(ATTRIBUTE, s = { assignments: {}, active: null, completed: 0, outfit: 0 });
  return s;
}
function masters() {
  const N = H.core.NpcIdentifiers;
  return [[N.HUNTMASTER_GILMAN_NOVICE_,46,"basic",50],[N.GUILD_HUNTER_CERVUS_ADEPT_,57,"adept",50],
    [N.GUILD_HUNTER_ORNUS_ADEPT_,57,"adept",50],[N.GUILD_HUNTER_ACO_EXPERT_,72,"expert",55],
    [N.GUILD_HUNTER_TECO_EXPERT_,72,"expert",55],[N.GUILD_HUNTER_WOLF_MASTER_,91,"master",60]];
}
/** League rule (Wiki "League region(s)"): a rumour needs one of its regions unlocked. Main characters and rumours with no regions are always open. */
function leagueOpen(player, task) {
  if (!task.regions?.length) return true;
  const profile = { player, league: null };
  H.api?.emitCustomEvent?.("league:profile", profile);
  if (profile.league == null) return true;
  const areas = { player, unlocked: [] };
  H.api?.emitCustomEvent?.("league:areas", areas);
  return task.regions.some(key => areas.unlocked.includes(AREA_IDS[key]));
}
function eligible(player, task) {
  const N = H.core.NpcIdentifiers;
  return leagueOpen(player, task) && player.getSkillManager().getMaxLevel(H.core.Skill.HUNTER) >= task.level
    && (!["CHINCHOMPA","CARNIVOROUS_CHINCHOMPA","EMBERTAILED_JERBOA"].includes(task.npc) || C.questComplete(player,"eagles_peak"))
    && (task.npc !== "SWAMP_LIZARD" || C.questComplete(player,"priest_in_peril"))
    && (task.npc !== "HERBIBOAR" || C.questComplete(player,"bone_voyage") && player.getSkillManager().getMaxLevel(H.core.Skill.HERBLORE) >= 31)
    // Wiki (Hunters' Rumours): the goats ask for the quest and for the Sailing level that reaches Wyrmscraig.
    && (task.npc !== "WYRMSCRAIG_GOAT" || C.questComplete(player,"sheep_herder") && player.getSkillManager().getMaxLevel(H.core.Skill.SAILING) >= 62)
    && (Number.isInteger(N[task.npc]) || task.npc === "RAZOR_BACKED_KEBBIT");
}
// The six hunters' first names, in masters() order. They sign the status message ("Aco was the source of the rumour.").
const HUNTER_NAMES = ["Gilman", "Cervus", "Ornus", "Aco", "Teco", "Wolf"];
// How a hunter offers a rumour, from rsprox captures 1108/1115 (Cervus, Aco). {creature} is the lowercase creature name.
const OFFERS = [
  "There's been rumours of a rare {creature} coming in. Once you find it, bring back {part}.",
  "I've heard rumours of a strange {creature} that you could check out for me. Once you find it, bring back {part}.",
  "Could you check out the validity of this report for me? Someone thinks they've seen an odd {creature}. Once you find it, bring back {part}.",
  "We've got rumours circling about an odd {creature}. You can follow up on that if you'd like? Once you find it, bring back {part}.",
  "We've got reports of a slightly different {creature} in the local population. Once you find it, bring back {part}.",
  "Looks like we need some information on a unique specimen amongst the local {creature} population. Once you find it, bring back {part}.",
];
const TOO_LOW = "I don't think you'd be able to hunt the creatures on my list. Rumour has it you're not the most experienced hunter.";
const NEEDS_VERITY = "Looks like you could do with talking to Verity first, given you're new to this whole business.";
// The master tier (masters() index 5, Wolf) needs At First Light.
const MASTER = 5;
const NO_PERMISSION = "Sorry, but I don't have permission to share information with you.";
const NEEDS_AT_FIRST_LIGHT = "You need to complete At First Light in order to access Master Tier Hunters' Rumours.";
const CHATNEU2 = 589;
/** How the hunters word the part: fur, claws, hooves, wings, horn and tail are captured; feathers, ear and tooth follow the same pattern (unverified). */
function partPhrase(itemName) {
  const name = itemName.toLowerCase();
  if (/fur|fluff|tuft/.test(name)) return "some of its fur";
  if (/claw/.test(name)) return "one of its claws";
  if (/hoof/.test(name)) return "one of its hooves";
  if (/wing/.test(name)) return "one of its wings";
  if (/horn/.test(name)) return "its horn";
  // Feathers before tail: the wagtail's "Tailfeathers" is not a tail. The tail, ear and tooth phrases follow the pattern (tail is captured).
  if (/feather/.test(name)) return "some of its feathers";
  if (/tail/.test(name)) return "its tail";
  if (/ear/.test(name)) return "one of its ears";
  if (/tooth|teeth/.test(name)) return "one of its teeth";
  return `its ${name}`;
}
function say(player, npcId, text) {
  const { DialogueChainBuilder, NpcDialogue, EndDialogue } = H.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, npcId, text), new EndDialogue(1)));
}
function target(task) {
  const part = H.core.ItemDefinition.forId(H.core.ItemIdentifiers[task.part]).getName();
  // Only the goat has a proper name in it (Transcript:Guild Hunter Teco: "a slightly different Wyrmscraig goat").
  const creature = task.npc === "WYRMSCRAIG_GOAT" ? task.name : task.name.toLowerCase();
  return { creature, part: partPhrase(part) };
}
/**
 * Wolf without At First Light (rsprox 1695, normal world 367, Hunter 99: Rumour at tick 5307, his line at 5311 with
 * chatneu2, the box at 5314). Ours: below level 91 as well, he gives the level refusal first.
 */
function refuseWithoutAtFirstLight(player, npcId) {
  const { DialogueChainBuilder, NpcDialogue, StatementDialogue, EndDialogue } = H.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, npcId, NO_PERMISSION, undefined, CHATNEU2), new StatementDialogue(1, NEEDS_AT_FIRST_LIGHT), new EndDialogue(2)));
}
/** "Rumour" on a guild hunter: hand in a found part (the next click offers another), else offer or remind. */
function assign(player, index, npcId = masters()[index][0]) {
  const s = state(player), master = masters()[index], current = s.assignments[index];
  if (!s.unlocked) { say(player, npcId, NEEDS_VERITY); return; }
  if (player.getSkillManager().getMaxLevel(H.core.Skill.HUNTER) < master[1]) { say(player, npcId, TOO_LOW); return; }
  if (index === MASTER && !C.questComplete(player,"at_first_light")) { refuseWithoutAtFirstLight(player, npcId); return; }
  if (current) {
    const task = tasks[current.task], part = H.core.ItemIdentifiers[task.part];
    s.active = index;
    if (!(current.found && player.getInventory().contains(part))) {
      // Captured wording (rsprox 1104, Gilman), including its "a" before a vowel.
      const { creature, part: phrase } = target(task);
      say(player, npcId, `You're hunting for me at the moment. This rumour was about a ${creature}. You'll need to bring back ${phrase}.`);
      return;
    }
    const I = H.core.ItemIdentifiers, sack = I[`HUNTERS_LOOT_SACK_${master[2].toUpperCase()}_`];
    // Content may raise the sacks handed over ("minigame:points" { player, minigame, points }).
    const sacks = { player, minigame: "hunters-rumours", points: 1 };
    H.api.emitCustomEvent("minigame:points", sacks);
    if (!C.exchange(player, [[part,1]], [[sack,sacks.points]])) { player.getInventory().full(); return; }
    // Content may change the rumour's XP ("hunter:rumour-reward" { player, tier, xp }, a league relic's double).
    const reward = { player, tier: master[2], xp: (player.getSkillManager().getMaxLevel(H.core.Skill.HUNTER)+5)*master[3] };
    H.api?.emitCustomEvent?.("hunter:rumour-reward", reward);
    player.getSkillManager().addExperiences(H.core.Skill.HUNTER,reward.xp);
    s.completed++; s.previous = current.task; delete s.assignments[index];
    player.sendMessage(`You have completed <col=ff3045>${s.completed}</col> rumours for the Hunter Guild.`);
    // "hunter:rumour-completed" { player, completed }: one more (a league's "Complete 10 Hunter Rumours").
    H.api?.emitCustomEvent?.("hunter:rumour-completed", { player, completed: s.completed });
    say(player, npcId, "Thanks for that. I'll mark off that report for you. Would you like another rumour?");
    return;
  }
  const blocked = Object.values(s.assignments).map(a=>a.task);
  const pool = tasks.map((task,i)=>[task,i]).filter(([task,i])=> task.masters.includes(index) && eligible(player,task)
    && !blocked.includes(i) && (s.repeat !== false || i !== s.previous));
  if (!pool.length) { player.sendMessage("No eligible rumours remain. Switch hunters or clear your assignments with Gilman."); return; }
  const [task,id] = pool[C.roll(0,pool.length-1)];
  s.assignments[index] = { task:id, count:0, found:false }; s.active = index;
  const { creature, part } = target(task);
  say(player, npcId, OFFERS[C.roll(0,OFFERS.length-1)].replace("{creature}", creature).replace("{part}", part));
}
function interact({player,npcId,npc}) {
  const index=masters().findIndex(m=>m[0]===npcId);
  if(index<0)return false;
  if (!C.nearby(player,npc)) return true;
  if(index===0) C.choose(player,[["Request or complete a rumour",()=>assign(player,index,npcId)],
    ["Clear all my rumours",()=>C.choose(player,[["Yes, clear all assignments",()=>{const s=state(player);s.assignments={};s.active=null;}],["Keep my assignments",()=>{}]],npc)]],npc);
  else assign(player,index,npcId);
  return true;
}
/** The "Rumour" op: straight to the offer or hand-in, with no menu even on Gilman (rsprox 1108: op 3, one dialogue). */
function rumour({player,npcId,npc}) {
  const index=masters().findIndex(m=>m[0]===npcId);
  if(index<0)return false;
  if(C.nearby(player,npc))assign(player,index,npcId);
  return true;
}
// Guild Scribe Verity's introduction (rsprox 1104 and 1695). The "Yes please." / "No thanks." menu's wording is a guess: only "Yes please." was captured.
const VERITY_GREETING = "Oh, hello there newcomer. I'm Guild Scribe Verity. Do you need me to explain the work we do here?";
const VERITY_TUTORIAL = [
  ["player", "Yes please."],
  ["npc", "So it's nice and simple. Just chat to any of the hunters in here to help them out. They're all following reports that I've split up amongst them."],
  ["player", "Reports?"],
  ["npc", "Indeed. There are all sorts of interesting creatures to hunt out there. Sometimes we get reports of a particularly unique example. When that happens, one of the hunters will set out to find it."],
  ["npc", "If you do decide to take a job from any of the hunters, they'll tell you what type of creature they're looking into. Hunt that creature until you encounter the unique specimen."],
  ["npc", "Once you've caught it, bring some proof back to the hunter that sent you out in the first place. I'm sure they'll reward you for your time."],
  ["player", "I see. Thanks for the information."],
];
/** One chain of NPC and player pages; "then" runs after the last page is dismissed. */
function converse(player, npcId, lines, then) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, ActionDialogue, EndDialogue } = H.core;
  const chain = new DialogueChainBuilder();
  lines.forEach(([who, text], i) => chain.add(who === "npc" ? new NpcDialogue(i, npcId, text) : new PlayerDialogue(i, text)));
  chain.add(then ? new ActionDialogue(lines.length, { execute: then }) : new EndDialogue(lines.length));
  player.getDialogueManager().startDialogues(chain);
}
function explain(player, npcId) {
  converse(player, npcId, VERITY_TUTORIAL, () => { state(player).unlocked = true; });
}
function introduce(player, npcId) {
  const { DialogueChainBuilder, NpcDialogue, OptionDialogue } = H.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, npcId, VERITY_GREETING),
    new OptionDialogue(1, {
      executeOption(option) {
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) === 1) explain(player, npcId);
        else state(player).unlocked = true;
      },
    }, "Yes please.", "No thanks."),
  ));
}
/** Talk-to or Rumour-settings: the introduction until she has given it, then the consecutive-rumours menu. */
function verity({player,npc,npcId}) {
  if(!C.nearby(player,npc))return true;
  const s=state(player);
  if(!s.unlocked){introduce(player,npcId);return true;}
  C.choose(player,[["Allow consecutive rumours",()=>{s.repeat=true;player.sendMessage("Consecutive rumours enabled.");}],
    ["Avoid consecutive rumours",()=>{s.repeat=false;player.sendMessage("Consecutive rumours disabled.");}],
    ["Check my rumour",()=>check({player})],
    ["Explain Hunters' Rumours again",()=>explain(player,npcId)]],npc);
  return true;
}
function check({player}) {
  const s=state(player), a=s.assignments[s.active];
  if(a){const {creature,part}=target(tasks[a.task]);
    player.sendMessage(`Your current rumour target is ${/^[aeiou]/.test(creature)?"an":"a"} ${creature}. You'll need to bring back ${part}. ${HUNTER_NAMES[s.active]} was the source of the rumour.`);}
  else player.sendMessage("You have no active Hunter rumour.");
  return true;
}
// The rare part line, in the game's green, with its jingle.
const PART_FOUND = "<col=229628>You find a rare piece of the creature! You should take it back to the Hunter Guild.";
const PART_DROPPED = "<col=229628>You find a rare piece of the creature! Though without space in your inventory, it drops to the ground.";
const PITY_FULL = "Free an inventory slot to receive the rare creature part on your next catch.";
const PART_SOUND = 2655, PART_DESPAWN_TICKS = 200;
/** "hunter:success": a trap that rolls its part ahead of its dismantle lines (Traps) says so with `partRolled`. */
function success(event) { if(!event.partRolled)rollPart(event); }
/** Counts a catch of the rumour's creature and rolls its rare part. */
function rollPart({player,npcId,method,creature}) {
  if(method === "herbiboar-tracking")return;
  const s=state(player),a=s.assignments[s.active];if(!a)return;
  const task=tasks[a.task];if(creature ? task.npc!==creature : H.core.NpcIdentifiers[task.npc]!==npcId || npcId===undefined)return;
  a.count++;
  const part=H.core.ItemIdentifiers[task.part],I=H.core.ItemIdentifiers;
  if(tasks.some(t=>player.getInventory().contains(I[t.part])))return;
  const category=method==="herbiboar"?"herbiboar": ["orange","red","black","swamp","tecu"].includes(method)?"net":method;
  const rates={bird:[20,40,38],box:[50,100,94],butterfly:[40,80,76],deadfall:[15,30,28],falconry:[10,20,18],net:[25,50,46],pit:[15,30,28],tracking:[15,30,28],herbiboar:[7,14,12],goat:[48,96,90]};
  const rate=rates[category];if(!rate)return;
  const outfit=C.outfit(player),pity=a.count>=rate[outfit?2:1];
  if(!pity&&Math.random()>=(outfit?1.05:1)/rate[0])return;
  const room=C.exchange(player,[],[[part,1]]);
  // A pity part needs a free slot: with a full inventory it is lost and comes again on the next catch.
  // Ours: the line that says so (live's wording is unknown).
  if(!room&&pity){player.sendMessage(PITY_FULL);return;}
  // Without room the part lands under the player, theirs alone, for 200 ticks.
  if(!room)H.core.ItemOnGroundManager.registerLocation(player,new H.core.Item(part,1),player.getLocation().clone(),player.getPrivateArea(),{goesGlobal:false,despawnDelay:PART_DESPAWN_TICKS});
  a.found=true;
  player.sendMessage(room?PART_FOUND:PART_DROPPED);
  player.getPacketSender().sendSound(PART_SOUND,1,0);
}
function owns(player,id) {
  // A zero-count bank placeholder/search mirror is not another owned kit.
  if(player.getInventory().getAmount(id)>0||player.getEquipment().getAmount(id)>0||Array.from({length:H.core.Bank.TOTAL_BANK_TABS},(_,tab)=>tab===H.core.Bank.BANK_SEARCH_TAB_INDEX?null:player.getBank(tab)).some(bank=>bank?.getAmount(id)>0))return true;
  // A reclaimable kit is still owned; receiving another must not duplicate it on retrieval.
  const grave={player,grave:null,office:[]};H.api.emitCustomEvent("gravestones:state",grave);
  if([...(grave.grave?.items??[]),...grave.office].some(item=>item?.id===id&&item.amount>0))return true;
  const retrieval={player,items:[]};H.api.emitCustomEvent("item-retrieval:items",retrieval);
  return retrieval.items.some(item=>item.itemId===id&&item.amount>0);
}
function cascade(player, skill, rows) {
  const l=C.level(player,skill);
  for(const[id,low,high,required=1]of rows)if(l>=required&&Math.random()<C.probability(low,high,l))return id;
  return rows.at(-1)[0];
}
/** The loot sacks' rare rolls: their row on a league's Boosted drops page, and their 1-in-n. */
const RARES_SOURCE="Hunter rumours",RARE_CHANCE=50;
function sackRewards(player,tier) {
  const I=H.core.ItemIdentifiers,s=state(player),rows=loot[tier],rewards=[];
  // Content may change the sack's loot rolls ("hunter:sack-rolls" { player, tier, rolls }, a league relic's double); not its rare rolls.
  const request={player,tier,rolls:({basic:5,adept:7,expert:9,master:11})[tier]};
  H.api?.emitCustomEvent?.("hunter:sack-rolls",request);
  for(let i=0;i<request.rolls;i++) {
    const count=rows.length+(tier==='basic'?1:2),which=C.roll(0,count-1);
    let id,amount;
    if(which<rows.length){const r=rows[which];id=I[r[0]];if(r[4])id=H.core.ItemDefinition.forId(id).getNoteId();amount=C.roll(r[2],r[3]);}
    else {amount=4;id=which===rows.length?cascade(player,H.core.Skill.WOODCUTTING,[[I.MAGIC_LOGS,-60,60,50],[I.YEW_LOGS,-50,90,36],[I.MAHOGANY_LOGS,-40,130,24],[I.MAPLE_LOGS,0,160],[I.TEAK_LOGS,999,999]]):
      cascade(player,H.core.Skill.HERBLORE,[[I.GRIMY_LANTADYME,-30,60,34],[I.GRIMY_CADANTINE,-10,70,13],[I.GRIMY_KWUARM,10,85],[I.GRIMY_AVANTOE,20,100],[I.GRIMY_IRIT_LEAF,30,115],[I.GRIMY_RANARR_WEED,10,170],[I.GRIMY_TARROMIN,70,-20],[I.GRIMY_HARRALANDER,999,999]]);id=H.core.ItemDefinition.forId(id).getNoteId();}
    rewards.push([id,amount]);
  }
  if(tier!=='basic') {
    // The rares are each 1 in 50; a league's boosted drops ("drops:chance", source "Hunter rumours") make them likelier.
    const boost=id=>C.dropMultiplier(player,RARES_SOURCE,id);
    if(!s.enhanced&&C.roll(1,RARE_CHANCE)<=boost(I.ENHANCED_QUETZAL_WHISTLE_BLUEPRINT))rewards.push([I.ENHANCED_QUETZAL_WHISTLE_BLUEPRINT,1]);
    if(s.enhanced&&['expert','master'].includes(tier)&&!s.perfected&&C.roll(1,RARE_CHANCE)<=boost(I.PERFECTED_QUETZAL_WHISTLE_BLUEPRINT))rewards.push([I.PERFECTED_QUETZAL_WHISTLE_BLUEPRINT,1]);
    if(!owns(player,I.HUNTSMANS_KIT)&&C.roll(1,RARE_CHANCE)<=boost(I.HUNTSMANS_KIT))rewards.push([I.HUNTSMANS_KIT,1]);
    const piece=[I.GUILD_HUNTER_HEADWEAR,I.GUILD_HUNTER_TOP,I.GUILD_HUNTER_LEGS,I.GUILD_HUNTER_BOOTS][s.outfit%4];
    if(C.roll(1,RARE_CHANCE)<=boost(piece))rewards.push([piece,1]);
  }
  // Wiki (Hunters' Rumours): the torn enhanced blueprint at 100 rumours comes "from any hunters' loot sack", the torn
  // perfected one at 250 "from any expert or master hunters' loot sack".
  if(s.completed>=100&&!s.enhanced&&!s.tornEnhanced)rewards.push([I.TORN_ENHANCED_QUETZAL_WHISTLE_BLUEPRINT,1]);
  if(['expert','master'].includes(tier)&&s.completed>=250&&!s.perfected&&!s.tornPerfected)rewards.push([I.TORN_PERFECTED_QUETZAL_WHISTLE_BLUEPRINT,1]);
  return rewards;
}
function open({player,itemId}) {
  const I=H.core.ItemIdentifiers,tier=Object.keys(loot).find(t=>I[`HUNTERS_LOOT_SACK_${t.toUpperCase()}_`]===itemId);
  if(!tier)return false;
  if(!player.getInventory().contains(itemId))return true;
  let pending=pendingSacks.get(player);if(!pending)pendingSacks.set(player,pending=new Map());
  if(!pending.has(itemId))pending.set(itemId,sackRewards(player,tier));
  // An unsuccessful opening retains its rolls. Recheck kit ownership at delivery too:
  // another sack may have supplied one since this reward was rolled. Keep every other roll.
  const rewards=pending.get(itemId).filter(([id])=>id!==I.HUNTSMANS_KIT||!owns(player,id));
  if(!C.exchange(player,[[itemId,1]],rewards)){player.getInventory().full();return true;}
  player.getPacketSender().sendSound(SACK_OPEN_SOUND, 1, 0);
  for(const[id,amount]of rewards)H.api.emitCustomEvent("collection-log:obtain",{player,itemId:id,amount});
  const s=state(player);
  for(const[id]of rewards){if(id===I.ENHANCED_QUETZAL_WHISTLE_BLUEPRINT)s.enhanced=true;if(id===I.PERFECTED_QUETZAL_WHISTLE_BLUEPRINT)s.perfected=true;
    if(id===I.TORN_ENHANCED_QUETZAL_WHISTLE_BLUEPRINT)s.tornEnhanced=true;if(id===I.TORN_PERFECTED_QUETZAL_WHISTLE_BLUEPRINT)s.tornPerfected=true;
    if([I.GUILD_HUNTER_HEADWEAR,I.GUILD_HUNTER_TOP,I.GUILD_HUNTER_LEGS,I.GUILD_HUNTER_BOOTS].includes(id))s.outfit++;}
  pending.delete(itemId);
  H.api.emitCustomEvent("hunter:sack-opened",{player,tier}); // a league's "Open an Adept Hunter's Loot Sack"
  if(['expert','master'].includes(tier)){
    // Pets applies the 200M bonus only to a rate it works out from petBase, so a finished petChance carries its own.
    const petChance=QUETZIN_SACK_CHANCE/(player.getSkillManager().getExperience(H.core.Skill.HUNTER)>=MAX_XP?MAX_XP_PET_BONUS:1);
    H.api.emitCustomEvent("hunter:success",{player,skill:H.core.Skill.HUNTER,npcId:H.core.NpcIdentifiers.QUETZIN,method:"rumour-sack",petChance});
  }
  return true;
}
/** `hunter:rumours-completed` { player, completed }: how many rumours the player has finished. */
function completedCount(request){if(request?.player)request.completed=state(request.player).completed|0;}
/**
 * Guildmaster Apatura offers one milestone at a time: the tattered request note at 50 rumours, the
 * guild history excerpt at 100, and her key at 150. Her note is in the chest that key opens
 * (docs/key-chests.md). Each is given once, when its hand-over line plays. Declining leaves it for the
 * next talk, or for the bookshelf upstairs (searchLoreShelf).
 */
const MILESTONE_CONDITION=/^If the player has completed (\d+) Hunters' Rumours:$/;
const MILESTONES=[
  {count:50,stepId:"_BmTcK",item:"TATTERED_REQUEST_NOTE"},
  {count:100,stepId:"EMkU6G",item:"GUILD_HISTORY_EXCERPT"},
  {count:150,stepId:"TKJl35",item:"APATURAS_KEY"},
];
function milestoneRow(count){return MILESTONES.find(row=>row.count===count);}
function milestoneClaimed(player,row){
  const s=state(player);
  if(s.milestones?.[row.count]===true)return true;
  const itemId=H.core.ItemIdentifiers[row.item];
  if(itemId!=null&&owns(player,itemId)){if(!s.milestones||typeof s.milestones!=="object")s.milestones={};s.milestones[row.count]=true;return true;}
  return false;
}
function milestoneCondition({player,npcId,text}){
  if(npcId!==H.core.NpcIdentifiers.GUILDMASTER_APATURA||!player)return null;
  const match=MILESTONE_CONDITION.exec(String(text??"").trim());
  if(!match)return null;
  const row=milestoneRow(Number(match[1]));
  if(!row)return false;
  if(milestoneClaimed(player,row))return false;
  return (state(player).completed|0)>=row.count;
}
function milestoneReward(event){
  if(event?.kind!=="message"||event.handled||!event.player)return;
  const row=MILESTONES.find(entry=>entry.stepId===event.stepId);
  if(!row||event.npcId!==H.core.NpcIdentifiers.GUILDMASTER_APATURA)return;
  const itemId=H.core.ItemIdentifiers[row.item];
  if(itemId==null||milestoneClaimed(event.player,row))return;
  if(event.player.getInventory().isFull()){event.player.getInventory().full();event.end=true;return;}
  event.player.getInventory().adds(itemId,1);
  const s=state(event.player);
  if(!s.milestones||typeof s.milestones!=="object")s.milestones={};
  s.milestones[row.count]=true;
}
/**
 * Search on her bookshelf upstairs: what the player has done the rumours for and doesn't own. She sends a player who turns a
 * paper down there, and the Destroy text of both papers and of the key names it (Wiki, oldid=15255841, 15192448, 15192384 and
 * 15192332). Ours: one of them a search, the oldest first, and the lines, which follow the chest's "You take a note from the chest."
 */
function searchLoreShelf({player,objectId}){
  const {CacheDefinitions,ItemIdentifiers,DialogueChainBuilder,ItemStatementDialogue,EndDialogue}=H.core;
  if(objectId!==CacheDefinitions.getLocId("hg_loreshelf"))return false;
  const row=MILESTONES.find(({count,item})=>(state(player).completed|0)>=count&&!owns(player,ItemIdentifiers[item]));
  if(!row){player.sendMessage("You search the bookshelf but find nothing of interest.");return true;}
  if(player.getInventory().isFull()){player.getInventory().full();return true;}
  const itemId=ItemIdentifiers[row.item];
  player.getInventory().adds(itemId,1);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new ItemStatementDialogue(0,itemId,`You take a ${row.item==="APATURAS_KEY"?"key":"note"} from the bookshelf.`),new EndDialogue(1)));
  return true;
}
/**
 * `hunter:verity-introduction` { player, done?, introduced }: whether Verity has explained the rumours to the player,
 * and with `done: true` marks it so. At First Light's first Verity talk is that explanation (live: after the quest
 * she greets "Nilsal, hunter.", not a newcomer; the user's rev 243 capture ticks 243-258 and 1352).
 */
function verityIntroduction(request){
  if(!request?.player)return;
  const s=state(request.player);
  if(request.done===true)s.unlocked=true;
  request.introduced=s.unlocked===true;
}
module.exports={rollPart,ATTRIBUTE,state,VERITY_TUTORIAL,masters,interact,rumour,partPhrase,OFFERS,verity,check,success,open,assign,sackRewards,tasks,completedCount,milestoneCondition,milestoneReward,searchLoreShelf,verityIntroduction};
