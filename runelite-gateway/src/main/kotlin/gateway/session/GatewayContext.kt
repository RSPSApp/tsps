package gateway.session

import gateway.cache.ArchivedDefinitions
import gateway.cache.Cache
import gateway.cache.EnumTypes
import gateway.cache.InterfaceComponents
import gateway.cache.NpcTypes
import gateway.cache.ObjTypes
import gateway.cache.VarTypes
import gateway.config.GatewayConfig
import gateway.login.LoginBroker
import gateway.up.UpdatePlayerModel
import io.netty.buffer.ByteBufAllocator
import net.rsprot.compression.provider.HuffmanCodecProvider
import net.rsprot.protocol.api.GameConnectionHandler
import net.rsprot.protocol.api.login.GameLoginResponseHandler
import net.rsprot.protocol.loginprot.incoming.util.AuthenticationType
import net.rsprot.protocol.loginprot.incoming.util.LoginBlock
import net.rsprot.protocol.loginprot.outgoing.LoginResponse
import net.rsprot.crypto.xtea.XteaKey

/** What every session shares: config, the cache and rsprot's codec providers. */
class GatewayContext(
    val config: GatewayConfig,
    val cache: Cache,
    val huffman: HuffmanCodecProvider,
    /** The revision tsps checks LOGIN against: the cache's. */
    val revision: Int,
    /** The definitions tsps adds to the cache, which every client is served. */
    private val archived: () -> ArchivedDefinitions.Result,
    val allocator: ByteBufAllocator = ByteBufAllocator.DEFAULT,
) {
    val objs = ObjTypes(cache) { archived().objs }
    val npcTypes = NpcTypes(cache)
    val components = InterfaceComponents(cache)
    val vars = VarTypes(cache) { archived().varbits }
    val enums = EnumTypes(cache)
    val identKitCount = UpdatePlayerModel.identKitCount(cache)
    /** Built last: it binds its port, so a cache read failing above cannot leave the port held. */
    val loginUtilities = if (config.loginUtilitiesPort > 0) {
        LoginBroker(config.tspsUrl, revision, config.loginUtilitiesPort, allowLoopbackProxy = config.loginUtilitiesTrustLoopbackProxy)
    } else null
}

/** rsprot's login callbacks: each login gets a [GatewaySession]. */
class GatewayConnections(private val context: GatewayContext) : GameConnectionHandler<GatewaySession> {
    override fun onLogin(
        responseHandler: GameLoginResponseHandler<GatewaySession>,
        block: LoginBlock<AuthenticationType>,
    ) {
        GatewaySession(context, responseHandler, block).start()
    }

    /** tsps has no session resumption yet; the client falls back to a fresh login. */
    override fun onReconnect(
        responseHandler: GameLoginResponseHandler<GatewaySession>,
        block: LoginBlock<XteaKey>,
    ) {
        responseHandler.writeFailedResponse(LoginResponse.ConnectFail)
    }
}
