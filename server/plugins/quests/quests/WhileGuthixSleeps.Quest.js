/**
 * OSRS Wiki While Guthix Sleeps and bundled transcript; cache quest DB endstate 900. The journal is the Wiki's
 * Transcript:While Guthix Sleeps/Journal (data/while-guthix-sleeps-journal.json); no recording opens it.
 */
module.exports = function registerWhileGuthixSleeps(api) {
  const { registerQuest, startTranscript } = require('../QuestRuntime');
  const JOURNAL = require('../data/while-guthix-sleeps-journal.json');
  const { Location, Skill, PrivateArea, Boundary, HitDamage, HitMask, PrayerHandler, World } = api.core;
  const PAGE = 'While Guthix Sleeps';
  const ASSASSINS_ATTRIBUTE = 'while-guthix-sleeps:assassins-defeated';
  const SHIRT_ATTRIBUTE = 'while-guthix-sleeps:shirt-paid';
  const BROAV_ATTRIBUTE = 'while-guthix-sleeps:broav-trained';
  const TRAIL_ATTRIBUTE = 'while-guthix-sleeps:broav-trail';
  const IVY = 13510, THAERISK = 13511, ASSASSINS = [13514,13515], LAUNDERER = 13516;
  const HUNTER = 1504, BROAV = 13518;
  const DIRTY_SHIRT = 29521, UNCONSCIOUS_BROAV = 29518, TRAINED_BROAV = 29519;
  const COINS = 995, FUNGUS = 2970;
  const TAVERLEY_UP = 53347, TAVERLEY_DOWN = 53348;
  const BROKEN_TABLE = 53277, CLOSED_TABLE = 53278, OPEN_TABLE = 53279;
  const CHAROS = 6465;
  const ATTRIBUTES = [ASSASSINS_ATTRIBUTE, SHIRT_ATTRIBUTE, BROAV_ATTRIBUTE, TRAIL_ATTRIBUTE];
  const sessions = new WeakMap();
  const val = (p,k) => Number(p.getAttribute(k)) || 0;
  const held = (p,id) => p.getInventory().contains(id);
  const stage = p => quest.getStage(p);
  const advance = (p,s) => { if(stage(p)<s) quest.setStage(p,s); };
  // The chasm, the temple and its demons are open once the quest is done, and to a Raging Echoes character
  // without it (Wiki, Raging Echoes League: "the only requirement is a Sapphire Lantern").
  const open = p => stage(p)>=900 || leagueOf(p)===5;
  const leagueOf = p => { const request={player:p,league:null}; api.emitCustomEvent('league:profile',request); return request.league; };
  const play = (p,id,variant,select) => startTranscript(api,p,id,PAGE,variant,select);
  const equipped = (p,id) => p.getEquipment().getItems().some(i=>i?.getId()===id);
  function give(p,id,amount=1) {
    if (held(p,id)) return true;
    if (!p.getInventory().getFreeSlots()) { p.sendMessage('You need a free inventory space.'); return false; }
    p.getInventory().adds(id,amount); return true;
  }
  function requirement(p) {
    const skills = [[Skill.THIEVING,72],[Skill.MAGIC,67],[Skill.AGILITY,66],[Skill.FARMING,65],[Skill.HERBLORE,65],[Skill.HUNTER,62]];
    if(skills.some(([s,l])=>p.getSkillManager().getMaxLevel(s)<l)||(Number(p.getAttribute('quest.points'))||0)<180) return false;
    if(p.getSkillManager().getMaxLevel(Skill.ATTACK)+p.getSkillManager().getMaxLevel(Skill.STRENGTH)<130
      &&p.getSkillManager().getMaxLevel(Skill.ATTACK)<99&&p.getSkillManager().getMaxLevel(Skill.STRENGTH)<99) return false;
    return ['defender_of_varrock','the_path_of_glouphrie','fight_arena','dream_mentor','hand_in_the_sand','wanted','temple_of_the_eye','tears_of_guthix','nature_spirit','a_tail_of_two_cats'].every(key=>{
      const request={player:p,key,complete:false};api.emitCustomEvent('quest:is-complete',request);return request.complete;
    });
  }
  // The journal shows the Wiki's section (numbered as on its page) for the state live's quest value (varbit 9653,
  // progress.native) stands for; Quest Helper's questStates name the step each value waits on. Live 10-21 are Movario's
  // base, told apart by the notes. Ours, where TSPS keeps nothing to tell the Wiki's sections apart: section 8 (the broav's
  // seven-tick sniff) is never shown; 29 (Idria told of the four heroes) shows as 28, 36 (Hazelmere's arrival, inside the
  // talk that sets 400) as 35, 41 (Silif found) as 40, 43 (Silif spoken to in his cell) as 42, 62 and 63 (the scene at
  // the Stone) as 61; live 780 (the temple's door open) shows as 59; the McGrubor's Wood fight (15) is the private area or
  // a mercenary down; 31 and 32 follow the serum held; 54 is 53 once out of the catacombs.
  const SECTION_OF={2:2,3:3,4:4,5:6,6:7,8:9,9:9,23:14,25:16,26:17,30:18,31:19,35:20,36:22,37:23,38:24,39:26,40:27,41:28,42:30,44:33,420:33,440:34,450:35,465:37,470:38,480:39,490:40,500:40,510:40,
    520:42,530:44,540:46,550:47,570:47,580:48,590:49,597:50,610:51,620:52,630:53,670:55,690:56,710:57,740:58,760:59,780:59,800:60,840:61,880:64,890:65,900:66};
  const STATES=new Map(JOURNAL.states.map(s=>[s.section,s.paragraphs]));
  const NOTES=[29525,29526], SERUM=29532, SUPER_SERUM=29531, CATACOMBS_WEST_X=4096;
  function journalSection(p){
    const s=stage(p),flag=k=>val(p,'while-guthix-sleeps:'+k),owns=id=>api.core.Bank.owns(p,id);
    if(s>=100&&s<200){const notes=NOTES.filter(owns).length;return notes<2?10+notes:flag('in-base')?12:13;}
    const section=SECTION_OF[progress.native(s,p)];
    if(section===4)return val(p,SHIRT_ATTRIBUTE)>=2?5:4;
    if(section===14)return p.getPrivateArea()||flag('mercenaries-defeated')?15:14;
    if(section===20)return flag('free-seed')?21:20;
    if(section===24)return flag('farm-chat')?25:24;
    if(section===30)return owns(SUPER_SERUM)?32:owns(SERUM)?31:30;
    if(section===44)return flag('silif-fed')?44:45;
    if(section===53)return p.getLocation().getX()<CATACOMBS_WEST_X?54:53;
    return section;
  }
  // Ours: the Wiki's paragraphs are broken to the journal's font (p12_full) and width, as Priest in Peril's recording sets them;
  // all but the latest paragraph (with the list under it) are struck out, as are the heroes already recruited, and on
  // completion every paragraph, with "QUEST COMPLETE!" in red after a blank line (Priest in Peril, Curse of Arrav).
  const JOURNAL_FONT=495, JOURNAL_WIDTH=350, QUEST_COMPLETE='QUEST COMPLETE!', RECRUIT_LIST='I still need to recruit the following people:';
  /** The bits of while-guthix-sleeps:recruits (Fellowship.WhileGuthixSleeps.js, FIRST then SECOND). */
  const RECRUIT_ORDER=['Turael','Mazchna','Duradel','Cyrisus','Ghommal','Harrallak Menarous','Sloane'];
  const wrapped=new Map();
  const lines=text=>{let l=wrapped.get(text);if(!l)wrapped.set(text,l=api.core.ChatTextLayout.colouredLines(text,JOURNAL_WIDTH,JOURNAL_FONT));return l;};
  const struck=text=>lines(text).map(l=>'<str>'+l);
  function journal(p){
    // Ours: before the quest, the Wiki's start sentence and requirements, uncoloured; live opens the overview instead.
    if(!stage(p)){const {start,requirements}=JOURNAL.beforeStarting;return [...lines(start),...requirements.flatMap(({label,items})=>['',label,...items])];}
    const texts=STATES.get(journalSection(p)).map(i=>JOURNAL.paragraphs[i]),list=texts.indexOf(RECRUIT_LIST),now=list>=0?list-1:texts.length-1;
    const recruits=val(p,'while-guthix-sleeps:recruits');
    return texts.flatMap((text,i)=>{
      if(text===QUEST_COMPLETE)return ['','<col=ff0000>'+text];
      if(RECRUIT_ORDER.includes(text))return recruits&(1<<RECRUIT_ORDER.indexOf(text))?struck(text):lines(text);
      return i<now?struck(text):lines(text);
    });
  }
  let progress;
  const quest = registerQuest(api, {
    combatNpcIds: () => ASSASSINS,
    key:'while_guthix_sleeps',name:PAGE,varpId:4092,varbitId:9653,varbitValue:(s,p)=>progress.native(s,p),startedValue:1,completionValue:900,questPoints:5,
    xpRewards:[{skillId:Skill.THIEVING.getIndex(),amount:80000,label:'Thieving'},{skillId:Skill.FARMING.getIndex(),amount:75000,label:'Farming'},
      {skillId:Skill.HERBLORE.getIndex(),amount:75000,label:'Herblore'},{skillId:Skill.HUNTER.getIndex(),amount:50000,label:'Hunter'}],
    // rsprox 226/1696 tick 2314: the temple access on two lines, then XP.
    otherRewards:['Ancient Guthixian Temple','Access'],rewardOrder:['other','xp'],
    onReward: reward,
    buildJournal: journal,
  });
  progress = require('../wgs/Progress.WhileGuthixSleeps')({api,quest,stage,held,val,ATTRIBUTES});
  const { mark } = progress;
  function reward(p) {
    for(const [skill,xp]of [[Skill.THIEVING,80000],[Skill.FARMING,75000],[Skill.HERBLORE,75000],[Skill.HUNTER,50000]])p.getSkillManager().addExperience(skill,xp);
  }
  function ivy({player,npcId}) {
    if(!stage(player)&&!requirement(player)){player.sendMessage('You do not yet meet the requirements for While Guthix Sleeps.');return true;}
    play(player,npcId,stage(player)>=200?'forming-a-fellowship-talking-to-ivy-sophista':stage(player)?'the-crux-eqal-talking-to-ivy-sophista-talking-to-ivy-again':'the-crux-eqal-talking-to-ivy-sophista');return true;
  }
  function thaerisk({player,npcId}) {
    const s=stage(player);
    if(s>=900){play(player,npcId,'post-quest-dialogue-talking-to-thaerisk');return true;}
    if(s>=300)return false;
    let v=s===0?'the-crux-eqal-talking-to-thaerisk-before-starting-the-quest':s<30?'the-crux-eqal-talking-to-thaerisk-after-starting-the-quest':s<40?'the-crux-eqal-talking-to-thaerisk-after-killing-the-assassins':'the-crux-eqal-talking-to-thaerisk-after-killing-the-assassins-talking-to-thaerisk-again';
    if(s>=100)v=held(player,29525)&&held(player,29526)?'forming-a-fellowship-talking-to-thaerisk-with-movario-s-notes':'forming-a-fellowship-talking-to-thaerisk-without-movario-s-notes';
    if(s>=200)v='forming-a-fellowship-talking-to-thaerisk-with-movario-s-notes-talking-to-thaerisk-again';
    play(player,npcId,v);return true;
  }
  function launderer({player,npcId}) {
    if(stage(player)>=900){const after={page:'Khazard Launderer',variant:'standard-dialogue-after-while-guthix-sleeps'};startTranscript(api,player,npcId,after.page,after.variant);return true;}
    if(stage(player)<40||stage(player)>=200)return false;
    if(val(player,SHIRT_ATTRIBUTE)&&!held(player,DIRTY_SHIRT))give(player,DIRTY_SHIRT);
    play(player,npcId,val(player,SHIRT_ATTRIBUTE)?'monitoring-movario-talking-to-the-khazard-launderer-talking-to-the-khazard-launderer-again':'monitoring-movario-talking-to-the-khazard-launderer');return true;
  }
  function harrallak({player,npcId}) {
    if(stage(player)<900)return false;
    startTranscript(api,player,npcId,'Harrallak Menarous','after-completing-while-guthix-sleeps');return true;
  }
  function hunter({player,npcId}) {
    if(npcId!==HUNTER||stage(player)<40||stage(player)>=200)return false;
    play(player,npcId,held(player,UNCONSCIOUS_BROAV)?'monitoring-movario-talking-to-the-hunting-expert-with-a-broav':'monitoring-movario-talking-to-the-hunting-expert');return true;
  }
  function start({player,hook}) {if(hook==='quest:while-guthix-sleeps:start'&&!stage(player)&&requirement(player))advance(player,10);}
  // wgs_movario_vis (varbit 10809) shows Movario and Darve: 1 in Dorgesh-Kaan, 2 at the Chasm of Tears rim. rsprox: 1 at
  // login once Temple of Ikov is complete (1441, 1694, 1698, 1843); 0 on Thaerisk's Fight Arena line (1698 tick 998); 2 on
  // "I can work with that. I'll head over there right away." (1698 tick 6602); 0 after "Is the Stone." (1696: the line at
  // tick 1801, the varbit at 1804), here once the player continues past it. At login the value comes from TSPS's stages
  // 40, 700 and 850, which follow those lines (Ours: 700 and 850 are set a line or a scene later than live's values, as
  // TSPS's stages are its own).
  const MOVARIO_VISIBLE = 10809;
  function movarioVisible(p){
    const s=stage(p);
    if(s>=850)return 0;
    if(s>=700)return 2;
    if(s>=40)return 0;
    const request={player:p,key:'temple_of_ikov',complete:false};api.emitCustomEvent('quest:is-complete',request);
    return request.complete?1:0;
  }
  const showMovario=(p,value=movarioVisible(p))=>p.getPacketSender().sendVarbit(MOVARIO_VISIBLE,value);
  function questChanged({player,key}){if(key==='while_guthix_sleeps'||key==='temple_of_ikov')showMovario(player);}
  function line(e) {
    const {player,text,npcId}=e;
    if(npcId===THAERISK&&stage(player)===30&&text==='According to our spies, Movario has hired a member of the Khazard Army called Darve to act as his bodyguard. As such, I\'d recommend you begin at the Fight Arena.'){showMovario(player,0);e.after=()=>advance(player,40);}
    if(stage(player)>=650&&stage(player)<700&&text==='I can work with that. I\'ll head over there right away.')showMovario(player,2);
    if(stage(player)>=800&&stage(player)<850&&text==='Is the Stone.'){const after=e.after;e.after=()=>{after?.();showMovario(player,0);};}
    if(npcId===THAERISK&&stage(player)>=100&&stage(player)<200&&text.startsWith('Head for the hidden entrance to the temple at McGrubor'))e.after=()=>advance(player,200);
  }
  function action(e) {
    const {player,stepId,npcId}=e;
    // rsprox 226/01698 tick 1869: the notes are shown in a two-item box of both volumes (interface 11).
    if(stepId==='GcUzSs'&&npcId===THAERISK)e.box={items:NOTES};
    if(stepId==='c_eyt5'&&npcId===THAERISK&&stage(player)<30)ambush(player);
    if(stepId==='Ydfl3K'&&npcId===LAUNDERER&&!val(player,SHIRT_ATTRIBUTE)&&player.getInventory().getAmount(COINS)>=500){player.getInventory().deleteNumber(COINS,500);mark(player,SHIRT_ATTRIBUTE,1);}
    if(stepId==='B-CCWE'&&npcId===LAUNDERER){mark(player,SHIRT_ATTRIBUTE,2);give(player,DIRTY_SHIRT);}
    if(stepId==='yDZ8x8'&&npcId===HUNTER){give(player,FUNGUS);mark(player,progress.BAIT,1);}
    if(stepId==='bti8GZ'&&npcId===HUNTER&&held(player,UNCONSCIOUS_BROAV)){player.getInventory().deleteNumber(UNCONSCIOUS_BROAV,1);give(player,TRAINED_BROAV);mark(player,BROAV_ATTRIBUTE,1);}
  }
  function condition({player,stepId,pages,text}) {
    if(!pages?.some(p=>p.page.replace(/^Transcript:/,'')===PAGE))return;
    const known={'-FdFB2':true,'CrWVlN':false,'eX5ZCW':true,'ty1vnJ':false,'MTSYQB':player.getInventory().getAmount(COINS)<500,'XDhCSl':player.getInventory().getAmount(COINS)>=500,'fybOZL':!player.getInventory().getFreeSlots(),'eg19BN':equipped(player,CHAROS)};
    if(stepId in known)return known[stepId];
    if(text?.includes('sided with Lucien'))return false;
    if(text?.includes('sided with the Guardians of Armadyl'))return true;
  }
  // Movario's and Darve's Talk-to (Transcript:Movario, Transcript:Darve): "If the player is wearing the pendant of Lucien:"
  // and "If the player is wearing the Ring of Charos(a):" guard two of their options.
  const PENDANT_OF_LUCIEN = 86;
  const DORGESH_CONDITIONS = {w5yVxO:PENDANT_OF_LUCIEN,D75ZYy:PENDANT_OF_LUCIEN,ie1Eqy:CHAROS,'_34s-5':CHAROS};
  function dorgeshCondition({player,stepId}){if(stepId in DORGESH_CONDITIONS)return equipped(player,DORGESH_CONDITIONS[stepId]);}
  class AssassinArea extends PrivateArea {
    constructor(p){super([new Boundary(2907,2920,3445,3458,1)]);this.player=p;this.ticks=0;this.special=0;this.assassins=[];}
    isMulti(){return true;}
    process(mobile){
      if(mobile!==this.player)return;
      this.ticks++;
      const [first,second]=this.assassins, p=this.player;
      // Thaerisk's scripted damage has no player killer, so it emits no NPC death event.
      this.assassins.forEach((n,i)=>{if(n&&(n.getHitpoints()<=0||n.getArea?.()===null||(n.getIndex&&(n.getIndex()<0||World.getNpcs().get(n.getIndex())!==n))))p.setAttribute(ASSASSINS_ATTRIBUTE,val(p,ASSASSINS_ATTRIBUTE)|(1<<i));});
      if((val(p,ASSASSINS_ATTRIBUTE)&3)===3&&stage(p)<30){p.setAttribute(ASSASSINS_ATTRIBUTE,3);advance(p,30);p.sendMessage('Both assassins have been defeated. Speak to Thaerisk.');}
      for(const n of this.assassins)if(n?.getHitpoints()>0)n.getCombat().getLastAttack().reset();
      if(second?.getHitpoints()>0&&this.ticks%5===0)second.getCombat().getHitQueue().addPendingDamage([new HitDamage(15,HitMask.RED)]);
      if(first?.getHitpoints()>0&&this.ticks%5===0){
        if(this.ticks%20===0){first.forceChat('Now!');this.special=this.ticks+2;}
        strike(p,p.getPrayerActive()[PrayerHandler.PROTECT_FROM_MISSILES]?0:Math.floor(Math.random()*17));
      }
      if(this.special===this.ticks&&second?.getHitpoints()>0){second.forceChat('Nothing personal, adventurer!');strike(p,p.getPrayerActive()[PrayerHandler.PROTECT_FROM_MELEE]?0:25+Math.floor(Math.random()*29));}
    }
    postLeave(mobile,logout){if(mobile===this.player){for(const n of this.assassins)if(n)api.removeNpc(n);if(this.ally)api.removeNpc(this.ally);sessions.delete(this.player);}super.postLeave(mobile,logout);}
  }
  /** Damage of a trap or a mishap; `strike` is a monster's. */
  function hit(p,n){if(n>0)p.getCombat().getHitQueue().addPendingDamage([new HitDamage(n,HitMask.RED)]);}
  function strike(p,n){if(n>0)p.getCombat().getHitQueue().addPendingDamage([new HitDamage(n,HitMask.RED).markAttack()]);}
  function ambush(player){
    if(sessions.has(player))return;
    const area=new AssassinArea(player);sessions.set(player,area);area.enter(player);
    const ally=api.spawnNpc({id:THAERISK,x:2913,y:3451,z:1,wanderRadius:0,owner:player,ownerOnly:true});area.enter(ally);area.ally=ally;
    ASSASSINS.forEach((id,i)=>{if(val(player,ASSASSINS_ATTRIBUTE)&(1<<i))return;const n=api.spawnNpc({id,x:2913+i*3,y:3450+i,z:1,wanderRadius:0,owner:player,ownerOnly:true});n.setMaxHitpoints(275).setHitpoints(275).setScriptedMovement(true);area.enter(n);area.assassins[i]=n;});
  }
  function killed({npc,killer}){
    if(!ASSASSINS.includes(npc.getId()))return;
    const player=npc.getOwner?.()||killer?.getAsPlayer?.();if(!player||!sessions.has(player))return;
    const bit=1<<ASSASSINS.indexOf(npc.getId());player.setAttribute(ASSASSINS_ATTRIBUTE,val(player,ASSASSINS_ATTRIBUTE)|bit);
    if(val(player,ASSASSINS_ATTRIBUTE)===3){advance(player,30);player.sendMessage('Both assassins have been defeated. Speak to Thaerisk.');}
  }
  function ladder({player,objectId}){
    if(![TAVERLEY_UP,TAVERLEY_DOWN].includes(objectId))return false;
    player.moveTo(new Location(2914,3450,objectId===TAVERLEY_UP?1:0));return true;
  }
  function replace(player,id,tile,type=10,face=0){const area=player.getPrivateArea();if(!area)throw Error('Quest scenery must belong to a private area');let old=api.core.ObjectManager.objectsAt(new Location(...tile)).find(o=>o.getPrivateArea()===area&&o.getType()===type);if(!old){const placed=(api.core.MapObjects.mapObjects.get(api.core.MapObjects.getHash(...tile))||[]).find(o=>o.getType()===type);if(placed)old=new api.core.GameObject(placed.getId(),placed.getLocation(),type,placed.getFace(),area);}if(old)api.core.ObjectManager.deregister(old,true);const o=new api.core.GameObject(id,new Location(...tile),type,face,area);api.core.ObjectManager.register(o,true);return o;}
  const BROAV_SCENT_TICKS=7;
  const sniffing=new WeakSet();
  function track(event){
    const {player,itemId,target:npc}=event;
    if(itemId!==DIRTY_SHIRT||npc?.getId()!==BROAV||npc.getOwner?.()!==player)return false;
    const p=player.getLocation();
    if(Math.abs(p.getX()-2519)>15||Math.abs(p.getY()-3249)>15){event.handled=true;player.sendMessage('The broav cannot pick up a scent here. Try the ruined building near the battlefield.');return true;}
    if(val(player,TRAIL_ATTRIBUTE))return false;
    event.handled=true;
    if(sniffing.has(player))return true;
    // rsprox 226/01698.txt:32945-33145: the sniff line with wgs_player_gives_clothes and wgs_broav_clothes_scent, then 7 ticks
    // later "The broav seems to have found something interesting..." with the table varbit. The shirt is kept until the descent.
    // The broav doesn't move: it stays on (2518,3248) from the sniff to the descent, with no walk (226/01698.txt:32944-33924).
    const {Animation,CacheDefinitions,TaskManager,CountdownTask}=api.core;
    player.performAnimation(new Animation(CacheDefinitions.getSeqId('wgs_player_gives_clothes')));
    npc.performAnimation?.(new Animation(CacheDefinitions.getSeqId('wgs_broav_clothes_scent')));
    player.sendMessage('You let the broav sniff the dirty shirt...');
    sniffing.add(player);
    TaskManager.submit(new CountdownTask(player,BROAV_SCENT_TICKS,()=>{
      sniffing.delete(player);
      if(val(player,TRAIL_ATTRIBUTE))return;
      mark(player,TRAIL_ATTRIBUTE,1);player.getPacketSender().sendVarbit(10840,1);
      player.sendMessage('The broav seems to have found something interesting...');
    }));
    return true;
  }
  function table({player,objectId,definition}){
    objectId=definition?.id??objectId;
    if(![BROKEN_TABLE,CLOSED_TABLE,OPEN_TABLE].includes(objectId))return false;
    if(!val(player,TRAIL_ATTRIBUTE))return true;
    // One search finds the trapdoor and opens it: the table varbit goes 1 -> 3 (226/01698).
    if(objectId===BROKEN_TABLE){
      mark(player,TRAIL_ATTRIBUTE,3);player.getPacketSender().sendVarbit(10840,3);
      player.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder().add(new api.core.StatementDialogue(0,'You search the broken table and find a trapdoor beneath it which you open.')));
    }
    if(objectId===CLOSED_TABLE){mark(player,TRAIL_ATTRIBUTE,3);player.getPacketSender().sendVarbit(10840,3);}
    // The dirty shirt leaves the inventory at the descent (226/01698.txt, tick 1416).
    if(objectId===OPEN_TABLE){player.getInventory().deleteNumber(DIRTY_SHIRT,1);advance(player,100);api.emitCustomEvent('wgs:enter-movario',{player});}
    return true;
  }
  function login({player}){player.getPacketSender().sendVarbit(10840,val(player,TRAIL_ATTRIBUTE));showMovario(player);}
  const context={api,quest,stage,open,advance,held,give,val,play,replace,hit,strike,mark,progress,ATTRIBUTES};
  require('../wgs/Movario.WhileGuthixSleeps')(context);
  require('../wgs/Fellowship.WhileGuthixSleeps')(context);
  require('../wgs/DarkSquall.WhileGuthixSleeps')(context);
  require('../wgs/Surok.WhileGuthixSleeps')(context);
  require('../wgs/Alliance.WhileGuthixSleeps')(context);
  require('../wgs/Chasm.WhileGuthixSleeps')(context);
  require('../wgs/Temple.WhileGuthixSleeps')(context);
  require('../wgs/Stone.WhileGuthixSleeps')(context);
  require('../wgs/Rewards.WhileGuthixSleeps')(context);
  for(const key of ATTRIBUTES)api.persistAttribute(key,undefined,{boundToPlace:key==='while-guthix-sleeps:in-base'});
  api.onNpcInteraction('Ivy Sophista',{'Talk-to':ivy});
  api.onNpcInteraction('Thaerisk',{'Talk-to':thaerisk});
  api.onNpcInteraction('Khazard Launderer',{'Talk-to':launderer});
  api.onNpcInteraction('Hunting expert',{'Talk-to':hunter});
  api.onNpcInteraction('Harrallak Menarous',{'Talk-to':harrallak});
  api.onObjectInteraction('Ladder',{'Climb-up':ladder,'Climb-down':ladder});
  api.onObjectInteraction('Broken table',{Search:table});
  api.onObjectInteraction('Trapdoor table',{Open:table});
  api.onObjectInteraction('Trapdoor',{'Climb-down':table});
  api.onItemOnNpc(track,{noted:false});
  api.onNpcDeath(killed);
  api.onNpcDialogueCondition(condition);
  api.onNpcDialogueCondition(dorgeshCondition);
  api.onCustomEvent('npc-dialogue:hook',start);
  api.onCustomEvent('npc-dialogue:line',line);
  api.onCustomEvent('npc-dialogue:action',action);
  api.onCustomEvent('hunter:broav-trained',({player})=>{if(stage(player)>=40&&stage(player)<200)mark(player,BROAV_ATTRIBUTE,1);});
  api.onPlayerLogin(login);
  api.onCustomEvent('player:bootstrap-complete',({player})=>showMovario(player));
  api.onCustomEvent('quest:stage-changed',questChanged);
};
