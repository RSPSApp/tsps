const content = /* ANIMATION_CONTENT */ null;
function start(api) {
    const cache=api.core.CacheDefinitions;
    if(typeof cache.registerAuthoredAnimations!=='function')throw new Error('Install a TSPS host with rig animation support before enabling this animation.');
    api.core.encodeContentData('server',[{key:'customAnimations',rows:[content.row]}]);
    cache.registerAuthoredAnimations([content.row],content.source);
    api.log?.(`Animation ${content.name} ready as sequence ${content.row.id}.`);
}
function stop(api) { api.core.CacheDefinitions.registerAuthoredAnimations([],content.source); }
module.exports={name:'ANIMATION_PLUGIN_NAME',category:'@ Ghost Plugins @',description:'Authored player or creature animation.',register(api){api.onServerStartup(start.bind(null,api));api.onServerShutdown(stop.bind(null,api));}};
