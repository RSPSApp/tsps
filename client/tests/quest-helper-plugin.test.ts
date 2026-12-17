import { strict as assert } from "node:assert";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { WorldMapPointManager } from "@runelite/client/ui/overlay/worldmap/WorldMapPointManager";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { CLIENT_TOKEN } from "@runelite/client/plugins/PluginInjector";
import { ClientToolbar } from "@runelite/client/ui/ClientToolbar";
import { GameTick, PluginMessage, GameStateChanged } from "@runelite/api/events";
import { GameState } from "@runelite/api/GameState";
import { QuestHelperPlugin } from "../game/plugins/questhelper/QuestHelperPlugin";
import { TileHighlightManager } from "../game/highlights/TileHighlightManager";
import { Inventory } from "../rs/inventory/Inventory";
import { state as network } from "../network/serverConnection/state";
import { parsePluginMessage } from "../common/network/PluginMessage";
import {hintArrow} from '../game/HintArrow';
import { retainedInventory } from "../game/sync/InventoryStopTransmit";
async function main(){
    Object.assign(globalThis,{WebSocket:{OPEN:1}}); const requests:any[]=[];
    network.socket={readyState:1,send:(bytes:Uint8Array)=>requests.push(parsePluginMessage(bytes.subarray(3)).data)} as any;
    network.lastSkillsState={combatLevel:3,totalLevel:1,byId:new Map([[0,{id:0,baseLevel:1,currentLevel:1,xp:0,boost:0,virtualLevel:1}]])};
    const bus=new EventBus(),config=new ConfigManager(bus),manager=new PluginManager(bus,config);
    const player:any={getAllActiveIndices:()=>[],getIndexForServerId:()=>0,getLevel:()=>0,getAnimActionSeqId:()=>-1,getAnimMovementSeqId:()=>-1,getRotation:()=>0,getInteractionIndex:()=>-1};
    const bank = new Inventory(1410);
    const client:any={stateMachine:{getState:()=>30},localPlayerName:"A",getControlledPlayerMovementTile:()=>({tileX:3200,tileY:3200}),controlledPlayerServerId:1,playerEcs:player,tileHighlightManager:new TileHighlightManager(),varManager:{values:new Int32Array(1),customVarbits:new Map(),varbitLoader:{load:()=>undefined},varpChangeListeners:new Set()},inventory:new Inventory(),equipment:new Inventory(14),bankInventory:bank,lastKnownBank:retainedInventory(bank),npcEcs:{forEachActive:()=>{},mutationListeners:new Set()},renderer:{getLocIdsAtTileAllLevels:()=>[],canvas:{width:765,height:503}},groundItems:{getAllStacks:()=>[],mutationListeners:new Set()},widgetManager:{rootInterface:-1,interfaceParents:new Map(),getAllGroupRoots:()=>[],groupLoadedListeners:new Set(),interfaceClosedListeners:new Set()}};
    manager.getInjector().provide(CLIENT_TOKEN,client);manager.getInjector().provide(WorldMapPointManager,new WorldMapPointManager());manager.loadCorePlugins([QuestHelperPlugin]); const plugin=manager.getPlugin(QuestHelperPlugin)!;
    assert.equal(manager.isEnabled(QuestHelperPlugin),false,"Quest Helper is off until enabled: it needs the local bridge (tools/quest-helper-bridge)");
    await manager.setPluginEnabled(QuestHelperPlugin,false);bus.post(new GameTick());assert.equal(requests.length,0);
    await manager.setPluginEnabled(QuestHelperPlugin,true);assert.equal(manager.getInjector().get<ClientToolbar>(ClientToolbar).getNavigations().length,1);
    network.lastRunEnergyState={weight:2.5} as any;client.inputManager={mouseX:42,mouseY:43};client.playerEcs.getAppearance=()=>({gender:1});
    plugin.selectQuest("cook");bus.post(new GameTick());const request=requests.find(x=>x.type==="evaluate");assert.ok(request);assert.equal(request.snapshot.bank,undefined,"unknown bank must be omitted");
    assert.equal(request.snapshot.localPlayer.gender,1);assert.equal(request.snapshot.localPlayer.combatLevel,3);assert.equal(request.snapshot.weight,2.5);assert.deepEqual(request.snapshot.geometry.mouse,{x:42,y:43});
    const response={type:"result",protocol:1,session:request.session,sequence:request.sequence,questKey:"cook",sourceCommit:"abc",status:"active",activeStep:{id:"talk",text:["Talk"],targets:[{kind:"tile",x:3200,y:3200,plane:0}],requirements:[],dialogueChoices:[],widgets:[],overlays:[]},panels:[],diagnostics:[]};
    bus.post(new PluginMessage("quest-helper",response));assert.equal(plugin.getState().result?.status,"active");assert.equal(client.tileHighlightManager.getRenderEntries().length,1);
    assert.equal(hintArrow.type,0,"an active guide leaves the game's yellow hint arrow alone");assert.deepEqual(plugin.widgetOverlays().map(o=>o.constructor.name).filter(n=>n.includes("Arrow")),["QuestHelperWorldArrowOverlay","QuestHelperMinimapArrowOverlay"],"and draws RuneLite's own world and minimap arrows");
    // DetailedQuestStep.onGameTick: currentRender = (currentRender + 1) % 4, so the arrows flash on two ticks, off two.
    {const seen:number[]=[];for(let i=0;i<4;i++){seen.push((plugin as any).arrowRender);bus.post(new GameTick());}assert.deepEqual(seen.map(v=>(v-seen[0]+4)%4),[0,1,2,3],"every game tick advances the arrow flash");}
    // RuneLite moves the guide on every game tick: once an answer is in, the very next tick (0.6s) evaluates again.
    bus.post(new GameTick());const next=requests.filter(x=>x.type==="evaluate").at(-1);assert.equal(next.sequence,request.sequence+1,"the next tick sends a fresh evaluation, with no one-second wait");
    bus.post(new PluginMessage("quest-helper",{...response,sequence:next.sequence}));assert.equal(plugin.getState().result?.status,"active");
    // Logging in, the skills packet can trail the first game ticks: that is a wait, not an error to reconnect from.
    {const skills=network.lastSkillsState;network.lastSkillsState=undefined;bus.post(new GameTick());assert.equal(plugin.getState().status,"Waiting for server skill state.");assert.equal(plugin.getState().failed,false,"waiting for skills offers no Reconnect");network.lastSkillsState=skills;}
    {const tile=client.getControlledPlayerMovementTile;client.getControlledPlayerMovementTile=()=>undefined;bus.post(new GameTick());assert.equal(plugin.getState().status,"Local player state is unavailable.");assert.equal(plugin.getState().failed,false,"nor does a player not placed yet");client.getControlledPlayerMovementTile=tile;}
    for(const listener of client.npcEcs.mutationListeners)listener({kind:"despawn",index:7});Object.assign(client,{npcTypeLoader:{load:()=>({id:10,name:"Guide",combatLevel:4})}});Object.assign(client.npcEcs,{getNpcTypeId:()=>10,getServerState:()=>({tileX:3200,tileY:3200,plane:0}),isLinked:()=>true,getServerId:()=>42,getSeqId:()=>-1,getRotation:()=>0,getInteractionIndex:()=>-1});for(const listener of client.npcEcs.mutationListeners)listener({kind:"appearance",index:7});const nativeNow=Date.now;Date.now=()=>nativeNow()+2000;for(const listener of client.groundItems.mutationListeners)listener({kind:"quantity",oldQuantity:3,stack:{itemId:1944,quantity:2,tile:{x:3200,y:3200,level:0}}});bus.post(new GameTick());Date.now=nativeNow;assert.equal(requests.filter(x=>x.type==="evaluate").at(-1).events.find((event:any)=>event.type==="itemQuantityChanged").oldQuantity,3);
    assert.equal(requests.filter(x=>x.type==="evaluate").at(-1).events.find((event:any)=>event.type==="npcDespawned").ecsIndex,7);
    assert.equal(requests.filter(x=>x.type==="evaluate").at(-1).events.find((event:any)=>event.type==="npcChanged").oldId,10);
    // Sections the server says it holds are named by digest on the next tick; the rest stay in full.
    const held=requests.filter(x=>x.type==="evaluate").at(-1);assert.match(held.snapshot.digests.objects,/^[0-9a-f]{16}$/);assert.deepEqual(held.snapshot.objects,[]);assert.equal(held.snapshot.reuse,undefined);
    bus.post(new PluginMessage("quest-helper",{...response,sequence:held.sequence,cached:{objects:held.snapshot.digests.objects,widgets:held.snapshot.digests.widgets}}));assert.equal(plugin.getState().result?.status,"active");
    Date.now=()=>nativeNow()+4000;bus.post(new GameTick());Date.now=nativeNow;const reused=requests.filter(x=>x.type==="evaluate").at(-1);assert.notEqual(reused,held);
    assert.equal(reused.snapshot.objects,undefined);assert.equal(reused.snapshot.widgets,undefined);assert.deepEqual(reused.snapshot.reuse,{objects:held.snapshot.digests.objects,widgets:held.snapshot.digests.widgets});
    assert.ok(reused.snapshot.digests.itemDefinitions,"a section the server did not acknowledge is still sent in full");assert.ok(reused.snapshot.itemDefinitions);
    assert.deepEqual(plugin.getSnapshot()?.objects,[],"the overlays keep the full snapshot");
    bus.post(new PluginMessage("quest-helper",{type:"error",protocol:1,session:reused.session,sequence:reused.sequence,code:"QUEST_HELPER_REUSE_STALE",message:"Quest Helper snapshot reuses objects the server does not hold"}));
    assert.equal(plugin.getState().result?.status,"active","a stale reuse keeps the guide shown until the full resend answers");assert.equal(plugin.getState().status,"Guided route active");
    Date.now=()=>nativeNow()+6000;bus.post(new GameTick());Date.now=nativeNow;const resent=requests.filter(x=>x.type==="evaluate").at(-1);assert.deepEqual(resent.snapshot.objects,[],"after an error every section goes in full again");assert.equal(resent.snapshot.reuse,undefined);
    bus.post(new PluginMessage("quest-helper",{type:"error",protocol:1,session:resent.session,sequence:resent.sequence,code:"QUEST_HELPER_UNAVAILABLE",message:"bridge down"}));assert.equal(plugin.getState().result,null,"any other error still clears the guide");assert.equal(plugin.getState().status,"bridge down");
    plugin.selectQuest("sheep");assert.equal(client.tileHighlightManager.getRenderEntries().length,0);assert.equal(hintArrow.type,0,"switching quests immediately clears navigation");bus.post(new PluginMessage("quest-helper",response));assert.equal(plugin.getState().result,null);assert.equal(hintArrow.type,0,"stale responses cannot restore an arrow");
    assert.equal(config.getConfiguration("questhelper","selectedQuest"),"sheep");
    // QuestManager.handleVarbitChanged -> shutDownQuest: a quest finished while helped closes and the list comes back.
    {Date.now=()=>nativeNow()+8000;bus.post(new GameTick());Date.now=nativeNow;const sheep=requests.filter(x=>x.type==="evaluate").at(-1);assert.equal(sheep.questKey,"sheep");
    bus.post(new PluginMessage("quest-helper",{...response,questKey:"sheep",session:sheep.session,sequence:sheep.sequence,status:"complete",activeStep:{...response.activeStep,text:["Quest completed!"]}}));
    assert.equal(plugin.getState().selected,"sheep","a quest opened when already finished stays open on \"Quest completed!\"");
    Date.now=()=>nativeNow()+10000;bus.post(new GameTick());Date.now=nativeNow;const last=requests.filter(x=>x.type==="evaluate").at(-1);assert.notEqual(last,sheep);
    bus.post(new PluginMessage("quest-helper",{...response,questKey:"sheep",session:last.session,sequence:last.sequence,status:"closed",activeStep:null}));
    assert.equal(plugin.getState().selected,"","the helper shut down");assert.equal(plugin.getState().result,null);assert.equal(config.getConfiguration("questhelper","selectedQuest"),"");
    plugin.selectQuest("sheep");}
    bus.post(new GameStateChanged(GameState.LOGIN_SCREEN));assert.equal(client.varManager.varpChangeListeners.size,0);assert.equal(plugin.getState().result,null);assert.equal(hintArrow.type,0);
    client.localPlayerName="B";bus.post(new GameTick());const current=requests.filter(x=>x.type==="evaluate").at(-1);assert.notEqual(current.session,request.session);bus.post(new PluginMessage("quest-helper",response));assert.equal(plugin.getState().result,null);
    await manager.setPluginEnabled(QuestHelperPlugin,false);assert.equal(manager.getInjector().get<ClientToolbar>(ClientToolbar).getNavigations().length,0);assert.equal(client.varManager.varpChangeListeners.size,0);assert.equal(client.tileHighlightManager.getRenderEntries().length,0);assert.equal(hintArrow.type,0);
    network.socket=null as any;network.lastSkillsState=undefined;network.lastRunEnergyState=undefined;console.log("quest helper native lifecycle, preference and network isolation passed");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
