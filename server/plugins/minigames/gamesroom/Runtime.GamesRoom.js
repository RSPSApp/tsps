'use strict';
const { GAMES } = require('./Games.GamesRoom');
const Rules = require('./Rules.GamesRoom');
const Screen = require('./Interface.GamesRoom');
const Tables = require('./Tables.GamesRoom');
const Access = require('./Access.GamesRoom');
const Seating = require('./Seating.GamesRoom');
const RuneSquares = require('./Interface.RuneSquares.GamesRoom');
const Spectator = require('./Spectator.GamesRoom');
const RANK_ATTRIBUTES = Object.fromEntries(Object.keys(GAMES).map(game => [game, `games-room:${game}-rank`]));
const { gone } = require('../../world/ScopedTalks');
const CHAT = (162 << 16) | 568;
const prompts = new WeakMap();
const SETTINGS_ATTRIBUTE = 'games-room:settings';
const SECONDS = [15,30,60,120];
const PIECES = ['firerune','waterrune','earthrune','airrune','mindrune','bodyrune','naturerune','chaosrune','lawrune','cosmicrune','bloodrune','soulrune'];
const TIMES = ['15seconds','30seconds','1minute','2minutes'];
// Current Wiki audio metadata identifies these jingles; all three archives are
// present in the active rev241 cache (musicJingles index). Symbols are anonymous.
// /w/Draw_(Burthorpe_Games_Room), /w/Defeat..._(Burthorpe_Games_Room),
// /w/Victory!_(Burthorpe_Games_Room) on oldschool.runescape.wiki.
const RESULT_JINGLES = { draw: 108, defeat: 109, victory: 110 };
const menus = new Map(), matches = new Map(), invitations = new Map(), results = new Map();
/**
 * Live post-game pairings: player -> {opponent, room}. Set when a game ends with both players placed in its
 * ground-floor room; cleared when either leaves that room or starts another match. Without one, anyone can be
 * challenged (a player who walks into the room through its door is not paired).
 */
const postGamePairs = new Map();
const pendingReturns = new Map();
let api, core, area;
function now() { return core.World.getProcessCycle(); }
function ticks(seconds) { return Math.ceil(seconds*1000/core.GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE); }
function rank(player,game) {
  const n=player.getAttribute(RANK_ATTRIBUTES[game],1000);
  return Number.isInteger(n)?Math.max(1,Math.min(60000,n)):1000;
}
function settings(player) {
  const s=player.getAttribute(SETTINGS_ATTRIBUTE,null);
  return {piece:Number.isInteger(s?.piece)&&s.piece>=1&&s.piece<=12?s.piece:1,
    seconds:SECONDS.includes(s?.seconds)?s.seconds:30,ranked:s?.ranked!==false};
}
function inRoom(player) {
  return !!player&&!gone(player)&&!player.isLeavingWorld?.()&&area.getBoundaries().some(b=>b.inside(player.getLocation()));
}
/**
 * `answering`: a chatbox answer first closes the player's own window (settings, price checker, bank), so that window
 * does not make them busy. A trade or a duel has somebody else in it and still does.
 */
function available(player,answering=false) {
  if(core.Server.isShuttingDown()||!inRoom(player)||matches.has(player)||pendingReturns.has(player)||core.CombatFactory.inCombat(player))return false;
  if(player.isNeedsPlacement()||player.isTeleportingReturn()||player.getForceMovement()!=null)return false;
  const status=player.getStatus(), {NONE,TRADING,DUELING}=core.PlayerStatus;
  if(answering)return status!==TRADING&&status!==DUELING;
  if(status!==NONE)return false;
  return player.getInterfaceId()<=0||Screen.current(player);
}
/** Whether a challenge can be asked in the chatbox without replacing somebody else's box, menu or prompt. */
function chatFree(player) {
  const sender=player.getPacketSender(), box=sender.getSubInterfaceAt(CHAT), prompt=prompts.get(player);
  if(sender.hasInputPrompt()||player.getDialogueManager().isActive())return false;
  return !box||!!prompt&&sender.getChatboxOwner()===prompt&&box===prompt.mount;
}
/** Whether someone is there to answer a challenge ("player:can-answer"). */
function canAnswer(player) {
  const query={player,canAnswer:true};
  api.emitCustomEvent('player:can-answer',query);
  return query.canAnswer;
}
function pairValid(a,b,answering=false) {
  const aRoom=a&&Access.roomGame(a.getLocation()),bRoom=b&&Access.roomGame(b.getLocation());
  return a!==b&&canAnswer(b)&&!Spectator.viewOf(a)&&!Spectator.viewOf(b)&&available(a)&&available(b,answering)&&aRoom===bRoom&&a.getLocation().getZ()===b.getLocation().getZ()&&a.getLocation().getDistance(b.getLocation())<=16
    &&[[a,b],[b,a]].every(([p,q])=>{const pair=livePair(p);return !pair||pair.opponent===q;});
}
/**
 * Wiki (Burthorpe Games Room): "at the end of each game, the player is placed in a room in which they can only
 * challenge their opponent" to another match of that game. The ground-floor rooms are those (gameRoom); the
 * upstairs experienced rooms keep challenges open among their players (ours: the Wiki only names a rank to enter).
 */
function postGameRoom(player) {
  const location=player.getLocation();
  return location.getZ()===0&&Access.roomGame(location)!=null;
}
function clearPair(player) {
  const pair=postGamePairs.get(player);if(!pair)return;
  postGamePairs.delete(player);
  if(postGamePairs.get(pair.opponent)?.opponent===player)postGamePairs.delete(pair.opponent);
}
/** Whether a game sent the player to that ground-floor room, or will once nothing holds them on the stool any more. */
function inGameRoom(player,game) {
  const match=pendingReturns.get(player);
  if(match)return inRoom(player)&&match.game===game&&match.allocation.seats[0].getZ()===0;
  return inRoom(player)&&postGameRoom(player)&&Access.roomGame(player.getLocation())===game;
}
/** The pairing only holds while both players are still in the room the game sent them to. */
function livePair(player) {
  const pair=postGamePairs.get(player);if(!pair)return null;
  const stays=p=>inGameRoom(p,pair.room);
  if(stays(player)&&stays(pair.opponent))return pair;
  clearPair(player);return null;
}
function invitation(a,b) { return invitations.get(a)?.get(b); }
function closePrompt(inv) {
  if(!inv||prompts.get(inv.to)!==inv)return;
  prompts.delete(inv.to);
  const sender=inv.to.getPacketSender();
  if(sender.getChatboxOwner()===inv&&sender.getSubInterfaceAt(CHAT)===inv.mount) {
    core.MultiChatboxPrompt.forget(inv.to);
  }
  sender.closeChatboxFor(inv,inv.mount);
}
function showPrompt(inv) {
  const sender=inv.to.getPacketSender();
  const beforeSelect=()=>{
    if(validInvitation(inv,true))return true;
    removeInvitation(inv);
    return false;
  };
  const shown=sender.withChatboxOwner(inv,()=>core.MultiChatboxPrompt.showPrompt('GamesRoom',inv.to,
    'Accept this game challenge?', ['Accept',()=>accept(inv),'Decline',()=>decline(inv)],beforeSelect));
  if(shown) {
    inv.mount=sender.getSubInterfaceAt(CHAT);
    Screen.remember(inv.mount);
    prompts.set(inv.to,inv);
  }
}
function validInvitation(inv,answering=false) {
  return invitation(inv.from,inv.to)===inv && inv.fromReady() && inv.toReady() && pairValid(inv.from,inv.to,answering);
}
function removeInvitation(inv) {
  const list=invitations.get(inv.from);
  if(list?.get(inv.to)!==inv)return false;
  closePrompt(inv);
  if(menus.get(inv.to)?.inv===inv) {menus.delete(inv.to);Screen.close(inv.to);}
  list.delete(inv.to);if(!list.size)invitations.delete(inv.from);return true;
}
function cancelInvitations(player) {
  for(const [from,list] of invitations) {
    for(const inv of list.values())if(from===player||inv.to===player)removeInvitation(inv);
    if(!list.size)invitations.delete(from);
  }
}

function selection(player,target) {
  closePrompt(prompts.get(player));
  const room=Access.roomGame(player.getLocation());
  const menu={target,game:room??'draughts',stage:'selection',settings:settings(player)};
  menus.set(player,menu);results.delete(player);
  if(room)options(player,menu);else drawSelection(player,menu);
}
function drawSelection(player,{target,game}) {
  Screen.showSelection(player,GAMES[game].id,
    Object.fromEntries(Object.keys(GAMES).map(game=>[game,[rank(player,game),rank(target,game)]])));
}
function options(player,menu) { menu.stage='options';Screen.showOptions(player,menu.game,menu.settings); }
function playerOption(event) {
  if(event.option!==4||!inRoom(event.player))return;
  event.handled=true;
  const {player,target}=event;
  if(!pairValid(player,target)) {player.sendMessage('That player is unavailable for a game.');return;}
  const incoming=invitation(target,player);
  if(incoming)return accept(incoming);
  selection(player,target);
}
function route(event) {
  if(event.option===4&&inRoom(event.player))playerOption(event);
}
function issue(player,menu) {
  const room=Access.roomGame(player.getLocation());
  if(!pairValid(player,menu.target)||(room&&room!==menu.game)) {
    menus.delete(player);
    Screen.close(player);
    player.sendMessage('That player is unavailable for a game.');
    return;
  }
  player.setAttribute(SETTINGS_ATTRIBUTE,{...menu.settings});
  const previous=invitation(player,menu.target);
  if(previous)removeInvitation(previous);
  const inv={from:player,to:menu.target,fromReady:Screen.watch(player),toReady:Screen.watch(menu.target),game:menu.game,settings:{...menu.settings},created:now()};
  let list=invitations.get(player);if(!list)invitations.set(player,list=new Map());list.set(menu.target,inv);
  menus.delete(player);Screen.close(player);
  player.sendMessage(`You challenge ${menu.target.getDisplayName()} to ${GAMES[menu.game].title}.`);
  menu.target.sendMessage(`${player.getDisplayName()} challenges you to ${GAMES[menu.game].title}. Choose Challenge on that player to accept.`);
  ask(inv);
}
/**
 * Someone reading another box or window keeps it and is asked once it closes (processPlayer). A Games Room window
 * leaves the chatbox free, so the question comes beside a game menu or the result of the previous game.
 */
function ask(inv) {
  const player=inv.to,free=player.getInterfaceId()<=0||Screen.current(player);
  inv.waiting=!free||!chatFree(player);
  if(!inv.waiting)showPrompt(inv);
}
function decline(inv) {
  if(removeInvitation(inv))inv.from.sendMessage(`${inv.to.getDisplayName()} declined your challenge.`);
}
function accept(inv) {
  if(invitation(inv.from,inv.to)!==inv)return;
  if(!validInvitation(inv)) {removeInvitation(inv);return;}
  closePrompt(prompts.get(inv.to));
  inv.waiting=false; // Accepted with the Challenge option before its question came.
  const chosen=settings(inv.to);
  if(chosen.piece===inv.settings.piece)chosen.piece=inv.settings.piece===1?2:1;
  const menu={target:inv.from,game:inv.game,stage:'accept',settings:{...inv.settings,piece:chosen.piece},inv};
  menus.set(inv.to,menu);
  Screen.showOptions(inv.to,inv.game,menu.settings,{recipient:true});
}
function start(inv,recipientSettings) {
  if(!validInvitation(inv)) {removeInvitation(inv);return;}
  if(recipientSettings.piece===inv.settings.piece) {inv.to.sendMessage('Please choose a different rune from your opponent.');return;}
  // The ordinary lobby spans both planes. Only an experienced challenge-room
  // invitation uses upstairs tables (pinned reference challengeroom flag).
  const plane=Access.roomGame(inv.from.getLocation())===inv.game&&inv.from.getLocation().getZ()===1?1:0;
  for(const player of pendingReturns.keys())checkReturn(player);
  const allocation=Tables.allocate(inv.game,plane);
  if(!allocation) {inv.to.sendMessage('There are no free tables for a game.');return;}
  removeInvitation(inv);
  const players=[inv.from,inv.to],state=Rules.create(inv.game);
  state.turn=Math.random()<0.5?0:1;
  const match={game:inv.game,players,state,allocation,seats:allocation.seats,settings:{seconds:inv.settings.seconds,ranked:inv.settings.ranked,
    pieces:[inv.settings.piece,recipientSettings.piece]},drawOffer:null,selected:new Map(),deadline:now()+ticks(inv.settings.seconds),turns:0};
  for(const p of players) {cancelInvitations(p);menus.delete(p);results.delete(p);clearPair(p);Screen.close(p);p.getPacketSender().sendInterfaceRemoval();RuneSquares.roomOverlay(p,false);}
  for(const p of players)matches.set(p,match);
  for(const [side,p] of players.entries()) {p.getMovementQueue().reset();core.TaskManager.cancelWalkToTasks(p.getIndex());p.moveTo(match.seats[side].clone());Screen.showMatch(p,match);}
  Seating.seat(match);
}
// A lost board ends the turn immediately. Keep the table reserved while
// another movement owner holds either player on the assigned stool.
function checkReturn(player,leaving=false) {
  const match=pendingReturns.get(player);
  if(!match)return;
  const seat=match.seats[match.players.indexOf(player)];
  if(!leaving&&player.isRegistered()&&!player.isLeavingWorld?.()&&player.getLocation().equals(seat)) {
    if(gone(player)||player.getMovementQueue().isMovementBlocked())return;
    player.moveTo(Access.gameRoom(match.game,seat.getZ()));
    // A hold can outlast the game, with the result already up.
    if(results.get(player)===match)Screen.rewatch(player);
  }
  pendingReturns.delete(player);
  if(!match.players.some(p=>pendingReturns.get(p)===match))match.allocation.release();
}
function finish(match,winner,reason,{departing=null,returnDeparting=false,absent=[],stopping=false}={}) {
  if(match.finished)return;
  match.finished=true;match.state.result={winner,reason};
  Spectator.refresh(match);
  Seating.release(match);
  for(const p of match.players)pendingReturns.set(p,match);
  // Four completed turns before ranking comes only from the historical reference.
  // It prevents instant-resign rank transfers; current capture confirmation is absent.
  // Runeversi reuses this existing rating policy; its formula and four-turn
  // threshold are not established by a current Runeversi recording.
  if(match.settings.ranked&&winner!=null&&match.turns>=4) {
    const w=match.players[winner],l=match.players[1-winner],wr=rank(w,match.game),lr=rank(l,match.game),delta=Rules.rankChange(wr,lr);
    w.setAttribute(RANK_ATTRIBUTES[match.game],Math.min(60000,wr+delta));l.setAttribute(RANK_ATTRIBUTES[match.game],Math.max(1,lr-delta));
  }
  for(const p of match.players) {if(matches.get(p)===match)matches.delete(p);match.selected.delete(p);}
  for(const p of match.players) {
    checkReturn(p,p===departing&&!returnDeparting);
    if(stopping)p.sendMessage('The game is a draw.');
    if(stopping||p===departing||absent.includes(match.players.indexOf(p)))continue;
    if(Screen.owns(p,Screen.group(match.game))) {results.set(p,match);Screen.showResult(p,match);}
    p.sendMessage(winner==null?'The game is a draw.':p===match.players[winner]?'You win!':'You lose.');
    p.getPacketSender().sendJingle(winner==null?RESULT_JINGLES.draw:p===match.players[winner]?RESULT_JINGLES.victory:RESULT_JINGLES.defeat,0);
    p.getPacketSender().sendConfig(core.CacheDefinitions.getVarpId(`boardgames_${match.game}_rank`),rank(p,match.game));
  }
  const [x,y]=match.players;
  // A player who closed the board is returned to the room too; one who left the area or logged out is not.
  if(!stopping&&!absent.length&&(!departing||returnDeparting)&&[x,y].every(p=>inGameRoom(p,match.game))) {
    clearPair(x);clearPair(y);
    postGamePairs.set(x,{opponent:y,room:match.game});postGamePairs.set(y,{opponent:x,room:match.game});
  }
}
function leave(player) {
  // Still held on the stool after the game: the logout's save takes the room the game would have sent them to.
  const held=pendingReturns.get(player),seat=held?.seats[held.players.indexOf(player)];
  checkReturn(player,true);
  if(seat&&player.getLocation().equals(seat))player.moveTo(Access.gameRoom(held.game,seat.getZ()));
  RuneSquares.roomOverlay(player,false);
  Spectator.leave(player, true);
  const asked=menus.get(player)?.inv;if(asked)decline(asked);
  Screen.close(player);
  cancelInvitations(player);menus.delete(player);results.delete(player);clearPair(player);
  const match=matches.get(player);if(match)finish(match,1-match.players.indexOf(player),'Opponent left the game.',{departing:player});
}
function pairValidForMatch(match) {
  return invalidSides(match).length===0;
}
function invalidSides(match) {
  return match.players.flatMap((p,side)=>!inRoom(p)||!Screen.current(p)||!p.getLocation().equals(match.seats[side])?[side]:[]);
}
function interrupted(match) {
  const departed=invalidSides(match);
  if(!departed.length)return false;
  for(const side of departed)Screen.close(match.players[side]);
  finish(match,departed.length===1?1-departed[0]:null,'Player left the game.',{absent:departed});
  return true;
}
function move(player,match,move) {
  const side=match.players.indexOf(player);
  if(!pairValidForMatch(match)||!Rules.play(match.state,side,move))return false;
  Seating.moved(match,player);
  match.selected.clear();match.drawOffer=null;
  if(match.state.forced==null||match.state.result)match.turns++;
  match.deadline=now()+ticks(match.settings.seconds);
  for(const p of match.players)Screen.refreshMatch(p,match);
  Spectator.refresh(match);
  if(match.state.result)finish(match,match.state.result.winner,match.state.result.reason);
  return true;
}
function click(event) {
  if(event.groupId!=null&&event.groupId!==(event.buttonId>>>16))return;
  if(event.childId!=null&&event.childId!==(event.buttonId&0xffff))return;
  const {player,buttonId}=event,group=buttonId>>>16;
  const supported=[core.CacheDefinitions.getInterfaceId('boardgames_challenge'),...Object.keys(GAMES).flatMap(game=>[Screen.group(game),Screen.optionsGroup(game)])];
  if(!supported.includes(group)||!Screen.owns(player,group))return;
  event.handled=true;
  if((event.opId??event.action)!==1)return;
  if(event.slot!=null&&event.slot!==-1&&event.slot!==0xffff&&buttonId!==Screen.component('boardgames_draughts:boardinv'))return;
  if(!Screen.current(player)||Spectator.click(event))return;
  const is=name=>buttonId===Screen.component(name),match=matches.get(player);
  if(match&&group===Screen.group(match.game)) {
    if(interrupted(match))return;
    const prefix=`boardgames_${match.game}`;
    if(is(`${prefix}:resign`))return finish(match,1-match.players.indexOf(player),'Resigned.');
    if(is(`${prefix}:offer_draw`)) {
      if(match.drawOffer&&match.drawOffer!==player)return finish(match,null,'Draw agreed.');
      match.drawOffer=player;for(const p of match.players)Screen.refreshMatch(p,match);
      Spectator.refresh(match);return;
    }
    if(match.game==='runesquares') {
      const edge=RuneSquares.decode(buttonId);
      if(edge)return move(player,match,edge);
    } else if(match.game==='runelink') {
      for(let col=0;col<7;col++)if(is(`${prefix}:column${col}`))return move(player,match,{column:col});
    } else if(match.game==='runeversi') {
      for(let to=0;to<64;to++)if(is(`${prefix}:square_${to}`))return move(player,match,{to});
    } else if(is(`${prefix}:boardinv`)&&Number.isInteger(event.slot)&&event.slot>=0&&event.slot<64&&match.players[match.state.turn]===player) {
      const from=match.selected.get(player),to=event.slot;
      if(from!==undefined&&move(player,match,{from,to}))return;
      if(Rules.legalMoves(match.state).some(m=>m.from===to)) {match.selected.set(player,to);Screen.refreshMatch(player,match);}
    }
    return;
  }
  if(results.has(player)&&is(`boardgames_${results.get(player).game}:close`)) {results.delete(player);Screen.close(player);return;}
  const menu=menus.get(player);if(!menu)return;
  if(menu.stage==='selection'&&group===core.CacheDefinitions.getInterfaceId('boardgames_challenge')) {
    const chosen=Object.keys(GAMES).find(game=>is(`boardgames_challenge:${game}`));
    if(chosen)menu.game=chosen;
    else if(is('boardgames_challenge:select'))return options(player,menu);
    else return;
    player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId('boardgames_game'),GAMES[menu.game].id);return;
  }
  if((menu.stage==='options'||menu.stage==='accept')&&group===Screen.optionsGroup(menu.game)) {
    const prefix=`boardgames_${menu.game}_options`,piece=PIECES.findIndex(n=>is(`${prefix}:${n}`)),time=TIMES.findIndex(n=>is(`${prefix}:${n}`));
    if(piece>=0)menu.settings.piece=piece+1;
    else if(time>=0&&menu.stage!=='accept')menu.settings.seconds=SECONDS[time];
    else if(is(`${prefix}:ranked`)&&menu.stage!=='accept')menu.settings.ranked=!menu.settings.ranked;
    else if(is(`${prefix}:challenge`))return menu.stage==='accept'?start(menu.inv,menu.settings):issue(player,menu);
    else return;
    player.setAttribute(SETTINGS_ATTRIBUTE,{...menu.settings});Screen.redrawOptions(player,menu.game,menu.settings,{recipient:menu.stage==='accept'});
  }
}
function closed({player,interfaceId}) {
  if(Screen.tracked(player,interfaceId))Screen.close(player);
  Spectator.closed({player,interfaceId});
  const match=matches.get(player);
  if(match&&interfaceId===Screen.group(match.game))return finish(match,1-match.players.indexOf(player),'Game closed.',{departing:player,returnDeparting:true});
  const menu=menus.get(player);
  if(menu&&interfaceId===(menu.stage==='selection'?core.CacheDefinitions.getInterfaceId('boardgames_challenge'):Screen.optionsGroup(menu.game))) {menus.delete(player);if(menu.inv)decline(menu.inv);}
  const result=results.get(player);if(result&&interfaceId===Screen.group(result.game))results.delete(player);
}
function opened({player,groupId,targetUid}) {
  if(targetUid!==core.CacheDefinitions.getComponentId('toplevel_osrs_stretch:mainmodal'))return;
  if(!Screen.tracked(player,groupId))Screen.close(player);
  Spectator.opened({player,groupId,targetUid});
  const match=matches.get(player);
  const result=results.get(player);
  if(result&&groupId!==Screen.group(result.game))results.delete(player);
  if(match&&groupId!==Screen.group(match.game))finish(match,1-match.players.indexOf(player),'Game replaced.',{departing:player,returnDeparting:true});
  const menu=menus.get(player);
  if(menu&&groupId!==(menu.stage==='selection'?core.CacheDefinitions.getInterfaceId('boardgames_challenge'):Screen.optionsGroup(menu.game))) {
    menus.delete(player);if(menu.inv)decline(menu.inv);
  }
}
function logout({player}) {leave(player);}
function bootstrap({player}) {
  for(const game of Object.keys(GAMES))player.getPacketSender().sendConfig(core.CacheDefinitions.getVarpId(`boardgames_${game}_rank`),rank(player,game));
}
function processPlayer(player) {
  checkReturn(player);
  Spectator.process(player);
  if(!player.isPlayer())return;
  RuneSquares.roomOverlay(player,Access.roomGame(player.getLocation())==='runesquares'&&!matches.has(player));
  livePair(player);
  const menu=menus.get(player);
  if(menu&&!Screen.current(player)) {
    menus.delete(player);Screen.close(player);
    if(menu.inv)decline(menu.inv);
  }
  if(results.has(player)&&!Screen.current(player)) {results.delete(player);Screen.close(player);}
  for(const list of invitations.values())for(const inv of [...list.values()])if((inv.from===player||inv.to===player)&&!validInvitation(inv)) {
    // Someone who leaves the world at the options has declined, whoever's turn finds out first.
    if(menus.get(inv.to)?.inv===inv&&!inRoom(inv.to))decline(inv);else removeInvitation(inv);
  }
  // A question that was answered, closed or replaced no longer keeps the next challenger waiting.
  const shown=prompts.get(player);
  if(!shown||player.getPacketSender().getSubInterfaceAt(CHAT)!==shown.mount)for(const list of invitations.values()) {
    const inv=list.get(player);
    if(inv?.waiting) {ask(inv);break;}
  }
  const match=matches.get(player);if(!match)return;
  if(interrupted(match))return;
  Seating.process(match,player,now());
  if(match.players[match.state.turn]===player&&now()>=match.deadline) {
    // Runeversi uses the existing legal random auto-move policy too. The cache
    // establishes its clock choices, but its timeout policy is not captured.
    const auto=Rules.chooseAutoMove(match.state);if(auto)move(player,match,auto);
  }
}
function ready({player}) {
  const match=matches.get(player);
  if(match&&!interrupted(match))Screen.showMatch(player,match);
  Spectator.redraw(player);
  const menu=menus.get(player), result=results.get(player);
  if(menu&&Screen.current(player)) {
    if(menu.stage==='selection')drawSelection(player,menu);
    else Screen.showOptions(player,menu.game,menu.settings,{recipient:!!menu.inv});
  }
  if(result&&Screen.current(player)) {
    Screen.showMatch(player,result);
    Screen.showResult(player,result,true);
  }
  const inv=prompts.get(player);
  if(inv&&!validInvitation(inv))removeInvitation(inv);
  else if(inv&&player.getPacketSender().getSubInterfaceAt(CHAT)===inv.mount)showPrompt(inv);
  if(inRoom(player))RuneSquares.roomOverlay(player,Access.roomGame(player.getLocation())==='runesquares'&&!match,true);
}
// A persisted character has no table reservation. Autosaves must not move
// either live player or disturb a death or teleport in progress.
function snapshot({player,save}) {
  const match=matches.get(player)??pendingReturns.get(player);
  if(!match||gone(player)||player.isLeavingWorld?.())return;
  const seat=match.seats[match.players.indexOf(player)];
  if(save.getPosition().equals(seat))save.setPosition(Access.gameRoom(match.game,seat.getZ()));
}
function shutdown() {
  Spectator.shutdown();
  RuneSquares.closeOverlays();
  for(const list of invitations.values())for(const inv of list.values())removeInvitation(inv);
  for(const player of [...menus.keys(),...results.keys()])Screen.close(player);
  for(const match of new Set(matches.values())) {
    for(const player of match.players)Screen.close(player);
    finish(match,null,'Server shutdown.',{stopping:true});
  }
  menus.clear();results.clear();postGamePairs.clear();
}
function matchAt(object) {
  return [...new Set(matches.values())].find(match=>GAMES[match.game].spectatable&&!match.finished&&match.allocation.playingTable===object);
}
function prepareViewer(player) { cancelInvitations(player);menus.delete(player);results.delete(player); }
function attach(pluginApi) {
  api=pluginApi;core=api.core;Screen.configure(core);Tables.configure(core);Seating.configure(core);RuneSquares.configure(core);
  Access.attach(api,{rank});
  Spectator.attach(api,{available,matchAt,prepare:prepareViewer});
  class GamesRoomArea extends core.Area {
    postEnter(p) {if(p.isPlayer()){Access.enforce(p);p.getPacketSender().sendPlayerOption(4,'Challenge',false);}}
    postLeave(p) {if(p.isPlayer()){leave(p);p.getPacketSender().sendPlayerOption(4,'null',false);}}
    process(p) {if(!p.isPlayer()||!Access.enforce(p))processPlayer(p);}
  }
  // Reference region34,77, confirmed against the active Games Room map.
  area=new GamesRoomArea([new core.Boundary(2176,2239,4928,4991,0),new core.Boundary(2176,2239,4928,4991,1)]);
  for(const attribute of Object.values(RANK_ATTRIBUTES))api.persistAttribute(attribute,1000);
  api.persistAttribute(SETTINGS_ATTRIBUTE,{piece:1,seconds:30,ranked:true});
  api.registerArea(area);api.onPlayerOption(playerOption);api.onCustomEvent('player:option-route',route);api.onInterfaceActionClick(click);
  api.onPlayerLogout(logout);api.onCustomEvent('interface:closed',closed);api.onCustomEvent('interface:opened',opened);api.onCustomEvent('player:bootstrap-complete',bootstrap);
  api.onCustomEvent('gameframe:ready',ready);
  api.onCustomEvent('player:input',Screen.input);
  api.onPlayerDisconnect(logout);
  api.onCustomEvent('persistence:snapshot',snapshot);
  api.onServerShutdown(shutdown);
}
module.exports={attach,invitation,matchOf:p=>matches.get(p),leave,areaOf:()=>area};
