import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
import {CachePipeline} from '../../../server/src/main/typescript/elvarg/game/cache/CachePipeline';
import {CacheDefinitions} from '../../../server/src/main/typescript/elvarg/game/cache/CacheDefinitions';
const root=path.resolve(import.meta.dirname,'../../..'),require=createRequire(path.join(root,'server/package.json'));
test('quest registration event appends native journal rows and tracks progress without borrowing a native varp',async()=>{
    await CachePipeline.initialize(path.join(root,'server'));
    const Q=require(path.join(root,'server/plugins/quests/QuestRuntime.js')),events=new Map(),attrs=new Map(),configs:any[]=[],appends:any[]=[],bits=new Map();
    const api:any=new Proxy({core:{CacheDefinitions},persistAttribute:()=>{},onCustomEvent:(key,handler)=>events.set(key,handler),emitCustomEvent:(key,event)=>events.get(key)?.(event)},{get:(target:any,key)=>target[key]??(()=>{})});
    Q.registerQuestWidgets(api);assert.ok(events.has('quest:register'));
    const definition={key:'editor-journal-check',name:'Quest Editor journal check',questPoints:2,completionValue:3,list:{members:[0],difficulty:[0],length:[1],startcoord:[(3222<<14)|3218]},buildJournal:()=>['Speak to the courier.']},request:any={definition,quest:null};events.get('quest:register')(request);assert.equal(typeof request.startDialogue,'function');assert.equal(typeof request.giveReward,'function');assert.equal(request.quest.key,definition.key);
    const sender:any=new Proxy({sendConfig:(...args)=>{configs.push(args);return sender;},sendContentData:(_key,rows)=>{appends.push(...rows);return sender;},sendVarbit:(id,value)=>{bits.set(id,value);return sender;},isSubInterfaceOpen:()=>false,getVarp:()=>0,getVarbit:()=>0},{get:(target,key)=>target[key]??(()=>sender)}),player={getPacketSender:()=>sender,getAttribute:key=>attrs.get(key),setAttribute:(key,value)=>attrs.set(key,value)};
    request.quest.setStage(player,2);assert.equal(request.quest.getStage(player),2);assert.ok(configs.every(([id])=>Number.isInteger(id)),'custom quests must never send undefined varp IDs');assert.ok(appends.some(dataset=>dataset.key==='dbRowAppends'&&dataset.rows.some(row=>row.questStage===2)));request.quest.complete(player,{scroll:false,announce:false});assert.equal(bits.get(6347),1,'completion totals include an appended quest with attribute-only progress');assert.equal(attrs.get('quest.points'),2);assert.throws(()=>events.get('quest:register')({definition,quest:null}),/already registered/);
});

test('the journal script uses custom quest progress and falls back to the cache for other rows', async () => {
    const {Cs2Vm} = await import('../../../client/rs/cs2/Cs2Vm');
    const {Script} = await import('../../../client/rs/cs2/Script');
    const {Opcodes} = await import('../../../client/rs/cs2/Opcodes');
    const {loadFromPayload, questJournalScriptOverrides} = await import('../../../client/common/gamemode/GamemodeContentStore');
    const send = rows => loadFromPayload({gamemodeId:'journal-test', datasets:[{key:'dbRowAppends',rows}]});
    const native = Object.assign(new Script(), {id:4024, intArgCount:1, localIntCount:1,
        instructions:Int32Array.of(Opcodes.ICONST, Opcodes.RETURN), intOperands:Int32Array.of(7,0)});
    const vm = new Cs2Vm({intLookupOverrides:questJournalScriptOverrides, loadScript:() => native,
        widgetManager:{beginBatch(){}, endBatch(){}, flushBatch(){}}} as any);
    function stage(id) {
        vm.execute(Object.assign(new Script(), {id:1, instructions:Int32Array.of(Opcodes.ICONST, Opcodes.INVOKE, Opcodes.RETURN),
            intOperands:Int32Array.of(id,4024,0)}));
        assert.equal(vm.lastError, null);
        assert.equal(vm.intStackSize, 1);
        return vm.intStack[0];
    }
    try {
        send([{tableId:0,rowId:65536,columns:{},questStage:0}, {tableId:2,rowId:65537,columns:{},questStage:3}]);
        assert.equal(stage(65536), 0);
        assert.equal(stage(65537), 7);
        assert.equal(stage(12), 7);
        send([]);
        assert.equal(stage(65536), 7);
    } finally { send([]); }
});
