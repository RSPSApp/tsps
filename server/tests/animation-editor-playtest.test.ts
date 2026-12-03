import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..');
test('animation playtests use one-use private clients and keep temporary rows out of public login data',async()=>{
    process.chdir(root);require('./helpers/isolated-plugin-runtime.cjs')('animation-playtest');process.env.CACHE_EDITOR_ENABLED='0';process.env.AGENT_MCP='0';
    const {CachePipeline}=await import('../src/main/typescript/elvarg/game/cache/CachePipeline');await CachePipeline.initialize(root);
    const {PluginManager}=await import('../src/main/typescript/elvarg/plugins/PluginManager'),api=(PluginManager as any).createApi('AnimationPlaytestRegression'),core=api.core;
    core.ObjectDefinition.init();core.RegionManager.init();
    const {GameConstants}=await import('../src/main/typescript/elvarg/game/GameConstants'),persistence=GameConstants.PLAYER_PERSISTENCE,touched=[];
    GameConstants.PLAYER_PERSISTENCE=new Proxy(persistence,{get(target,key){if(['load','encryptPassword','checkPassword'].includes(String(key)))return()=>{touched.push(key);throw new Error('Temporary client touched account authentication.');};const value=target[key];return typeof value==='function'?value.bind(target):value;}});
    const bridge=require('../plugins/tools/content-builders/AnimationWorkbench.ContentBuilders')(api);let player;
    try{
        const row={kind:'rig',id:53000,frameLengths:[10,10],loop:true,priority:5,channels:[{type:0,labels:[]},{type:1,labels:[0]}],frames:[[[0,0,0],[0,0,0]],[[0,0,0],[0,-15,0]]]};
        const session=bridge.operation({operation:'start',row,actor:{actorKind:'player',gender:'female',npcId:-1,equipment:Array(14).fill(-1)},duration:400});
        assert.ok(core.CacheDefinitions.getAuthoredAnimations(true).some(r=>r.id===session.sequenceId));assert.ok(!core.CacheDefinitions.getAuthoredAnimations().some(r=>r.id===session.sequenceId),'other logins must not receive private animation assets');
        const {connectHeadlessClient}=await import('../src/main/typescript/elvarg/net/NetworkBuilder'),connected=await connectHeadlessClient(session.credentials.username,session.credentials.password);assert.ok(connected.player,connected.error);player=connected.player;await new Promise(r=>setTimeout(r,0));
        assert.equal(player.getPrivateArea().getName(),'Animation studio playtest');assert.equal(player.getAttribute('bot-skip-persistence'),true);assert.equal(player.getAnimation().getId(),session.sequenceId);assert.deepEqual(touched,[]);
        bridge.operation({operation:'pause',id:session.id});assert.equal(player.getAnimation().getId(),65535);bridge.operation({operation:'resume',id:session.id});assert.equal(player.getAnimation().getId(),session.sequenceId);
        const reused=await connectHeadlessClient(session.credentials.username,session.credentials.password);assert.equal(reused.player,undefined);assert.deepEqual(touched,[]);
        bridge.operation({operation:'stop',id:session.id});assert.ok(!core.CacheDefinitions.getAuthoredAnimations(true).some(r=>r.id===session.sequenceId));assert.equal(player.getAttribute('bot-skip-persistence'),true);
    }finally{GameConstants.PLAYER_PERSISTENCE=persistence;bridge.stop();if(player){core.World.getPlayers().remove(player);core.TaskManager.cancelTasks(player);}}
});
