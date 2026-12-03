const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),{randomBytes,randomUUID}=require('node:crypto');
module.exports=function createAnimationWorkbench(api){
    const directory=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-animation-bridge-')),socket=path.join(directory,'bridge.sock'),token=randomBytes(32).toString('hex'),sessions=new Map();
    function dispose(s){if(!sessions.delete(s.id))return;clearInterval(s.timer);api.core.CacheDefinitions.registerAuthoredAnimations([],s.source);s.ticket.close();s.area?.destroy();}
    function play(s){if(!s.player)return;s.player.performAnimation(new api.core.Animation(s.row.id));s.lastPlay=Date.now();}
    function initialize(s,player){const {PrivateArea,Boundary,Location,Item,Appearance}=api.core;s.player=player;player.setAttribute('bot-skip-persistence',true);
        class AnimationArea extends PrivateArea{canTrade(){return false;}canTeleport(){return false;}isMulti(){return true;}getName(){return 'Animation studio playtest';}allowSummonPet(){return false;}}
        s.area=new AnimationArea([0,1,2,3].map(z=>new Boundary(0,16383,0,16383,z)));s.area.enter(player);player.moveTo(new Location(3222,3218,0));
        if(s.actor.actorKind==='npc')player.setNpcTransformationId(s.actor.npcId);
        else {player.getAppearance().setLook(Appearance.GENDER,s.actor.gender==='female'?1:0);player.getAppearance().set();for(let slot=0;slot<s.actor.equipment.length;slot++)if(s.actor.equipment[slot]>=0)player.getEquipment().set(slot,new Item(s.actor.equipment[slot],1));player.getEquipment().refreshItems();}
        queueMicrotask(()=>{player.getPacketSender().sendContentData('animation-test',[{key:'customAnimations',rows:[s.row]}]);api.emitCustomEvent('account:skip-onboarding',{player});play(s);});
        s.timer=setInterval(()=>{if(s.loop&&Date.now()-s.lastPlay>=s.duration)play(s);},100);s.timer.unref();
    }
    function snapshot(s){return {id:s.id,connected:!!s.player,isolated:true,sequenceId:s.row.id,duration:s.duration,playing:s.loop,actorKind:s.actor.actorKind};}
    function operation(input){
        if(input.operation==='start'){
            if(sessions.size>=2)throw new Error('Close an existing Animation Studio playtest first.');
            const used=new Set(api.core.CacheDefinitions.getAuthoredAnimations(true).map(row=>row.id));let id=62999;while(used.has(id)&&id>=62000)id--;if(id<62000)throw new Error('No temporary animation IDs remain.');
            const row={...input.row,id},session={id:randomUUID(),row,source:`animation-test:${randomUUID()}`,actor:input.actor,duration:input.duration,loop:true,lastSeen:Date.now()};
            api.core.CacheDefinitions.registerAuthoredAnimations([row],session.source,'private');
            try{session.ticket=api.core.TransientClients.issue(player=>initialize(session,player),()=>dispose(session));sessions.set(session.id,session);}catch(error){api.core.CacheDefinitions.registerAuthoredAnimations([],session.source);throw error;}
            return {...snapshot(session),credentials:{username:session.ticket.username,password:session.ticket.password}};
        }
        const s=sessions.get(input.id);if(!s)throw new Error('This animation playtest has ended.');s.lastSeen=Date.now();
        if(input.operation==='stop'){dispose(s);return {ended:true};}
        if(input.operation==='replay')play(s);
        if(input.operation==='pause'){s.loop=false;s.player?.performAnimation(new api.core.Animation(65535));}
        if(input.operation==='resume'){s.loop=true;play(s);}
        return snapshot(s);
    }
    const server=http.createServer(async(req,res)=>{try{if(req.method!=='POST'||req.headers.authorization!==`Bearer ${token}`)throw new Error('Unauthorized local editor request.');let size=0,text='';for await(const chunk of req){size+=chunk.length;if(size>1024*1024)throw new Error('Animation playtest request is too large.');text+=chunk;}const result=operation(JSON.parse(text));res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result));}catch(error){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));}});
    server.listen(socket,()=>fs.chmodSync(socket,0o600));const retention=setInterval(()=>{for(const s of sessions.values())if(Date.now()-s.lastSeen>20*60000)dispose(s);},60000);retention.unref();
    return {socket,token,operation,stop(){clearInterval(retention);for(const s of [...sessions.values()])dispose(s);server.close(()=>fs.rmSync(directory,{recursive:true,force:true}));}};
};
