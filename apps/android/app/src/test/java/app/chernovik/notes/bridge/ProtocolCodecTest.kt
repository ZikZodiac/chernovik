package app.chernovik.notes.bridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class ProtocolCodecTest {
    @Test
    fun decodesSelectionAndAckMessages() {
        val selection = ProtocolCodec.decode("""{"v":1,"type":"selection","anchor":12,"head":15}""")
        assertEquals(BridgeMessage.Selection(12, 15), selection)
        val ack = ProtocolCodec.decode("""{"v":1,"type":"ack","seq":7}""")
        assertEquals(BridgeMessage.Ack(7), ack)
    }

    @Test
    fun rejectsUnsupportedProtocolVersion() {
        assertThrows(IllegalArgumentException::class.java) {
            ProtocolCodec.decode("""{"v":2,"type":"ready"}""")
        }
    }

    @Test
    fun formsInitAndCommandsWithProtocolVersion() {
        val init = ProtocolCodec.init(emptyList(), 3, 5, 10, 1, "nonce")
        assert(init.contains("\"v\":1"))
        assert(init.contains("\"type\":\"init\""))
        assert(init.contains("\"nonce\":\"nonce\""))
        val command = ProtocolCodec.command("command", mapOf("name" to "bold"))
        assert(command.contains("\"v\":1"))
        assert(command.contains("\"name\":\"bold\""))
    }
}
