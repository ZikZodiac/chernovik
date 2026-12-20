package app.chernovik.notes.bridge

import java.util.Base64
import java.util.regex.Pattern

const val PROTOCOL_VERSION = 1
const val MAX_MESSAGE_BYTES = 1024 * 1024

sealed interface BridgeMessage {
    data class Ack(val seq: Int) : BridgeMessage
    data class Update(val seq: Int, val bytes: ByteArray) : BridgeMessage
    data class Selection(val anchor: Int, val head: Int) : BridgeMessage
    data class Scroll(val scrollTop: Int) : BridgeMessage
    data class Composition(val phase: String) : BridgeMessage
    data class Ready(val textLength: Int, val textHash: String) : BridgeMessage
    data class Snapshot(val bytes: ByteArray) : BridgeMessage
    data class Flushed(val dummy: Boolean = true) : BridgeMessage
    data class Error(val message: String) : BridgeMessage
    data class Ping(val seq: Int, val bytes: ByteArray) : BridgeMessage
    data class SelfTestBridgeResult(val json: String) : BridgeMessage
    data class SelfTestCheckpoint(val textLength: Int, val textHash: String) : BridgeMessage
    data class SelfTestCompacted(val textLength: Int, val textHash: String) : BridgeMessage
    data class SelfTestFailure(val message: String) : BridgeMessage
    data class Unknown(val type: String) : BridgeMessage
}

object ProtocolCodec {
    private fun escape(value: String): String =
        value.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n")

    private fun number(raw: String, key: String, fallback: Int = -1): Int {
        val pattern = Pattern.compile("\"${Pattern.quote(key)}\"\\s*:\\s*(-?[0-9]+)")
        val matcher = pattern.matcher(raw)
        return if (matcher.find()) matcher.group(1)?.toIntOrNull() ?: fallback else fallback
    }

    private fun string(raw: String, key: String): String {
        val pattern = Pattern.compile("\"${Pattern.quote(key)}\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"")
        val matcher = pattern.matcher(raw)
        if (!matcher.find()) return ""
        val value = matcher.group(1) ?: ""
        return value.replace("\\\"", "\"").replace("\\n", "\n").replace("\\\\", "\\")
    }

    private fun type(raw: String): String = string(raw, "type")

    fun decode(raw: String): BridgeMessage {
        val version = number(raw, "v")
        require(version == PROTOCOL_VERSION) { "Unsupported protocol version: $version" }
        return when (val messageType = type(raw)) {
            "update" -> BridgeMessage.Update(number(raw, "seq").also {
                require(it >= 1) { "Invalid update seq" }
            }, decodeBase64(string(raw, "update")))
            "ack" -> BridgeMessage.Ack(number(raw, "seq"))
            "selection" -> BridgeMessage.Selection(number(raw, "anchor"), number(raw, "head"))
            "scroll" -> BridgeMessage.Scroll(number(raw, "scrollTop"))
            "composition" -> BridgeMessage.Composition(string(raw, "phase"))
            "ready" -> BridgeMessage.Ready(number(raw, "textLength"), string(raw, "textHash"))
            "snapshot" -> BridgeMessage.Snapshot(decodeBase64(string(raw, "update")))
            "flushed" -> BridgeMessage.Flushed()
            "error" -> BridgeMessage.Error(string(raw, "message"))
            "ping" -> BridgeMessage.Ping(number(raw, "seq"), decodeBase64(string(raw, "payload")))
            "selfTestBridgeResult" -> BridgeMessage.SelfTestBridgeResult(string(raw, "json"))
            "selfTestCheckpoint" -> BridgeMessage.SelfTestCheckpoint(
                number(raw, "textLength"),
                string(raw, "textHash"),
            )
            "selfTestCompacted" -> BridgeMessage.SelfTestCompacted(
                number(raw, "textLength"),
                string(raw, "textHash"),
            )
            "selfTestFailure" -> BridgeMessage.SelfTestFailure(string(raw, "message"))
            else -> BridgeMessage.Unknown(messageType)
        }
    }

    fun init(
        updates: List<String>,
        selectionAnchor: Int,
        selectionHead: Int,
        scrollTop: Int,
        nextSeq: Int,
        nonce: String,
    ): String {
        val values = updates.joinToString(",", transform = { "\"${escape(it)}\"" })
        return """{"v":$PROTOCOL_VERSION,"type":"init","updates":[$values],"selectionAnchor":$selectionAnchor,"selectionHead":$selectionHead,"scrollTop":$scrollTop,"nextSeq":$nextSeq,"nonce":"${escape(nonce)}"}"""
    }

    fun command(type: String, fields: Map<String, Any> = emptyMap(), nonce: String = ""): String {
        val body = fields.entries.joinToString(",") { (key, value) ->
            val encoded = when (value) {
                is Number -> value.toString()
                is Boolean -> value.toString()
                else -> "\"${escape(value.toString())}\""
            }
            "\"${escape(key)}\":$encoded"
        }
        val nonceField = if (nonce.isEmpty()) "" else ",\"nonce\":\"${escape(nonce)}\""
        val fieldsJson = if (body.isEmpty()) "" else ",$body"
        return """{"v":$PROTOCOL_VERSION,"type":"${escape(type)}"$fieldsJson$nonceField}"""
    }

    fun decodeBase64(value: String): ByteArray {
        val bytes = Base64.getDecoder().decode(value)
        require(bytes.size <= MAX_MESSAGE_BYTES) { "Message exceeds $MAX_MESSAGE_BYTES bytes" }
        return bytes
    }

    fun encodeBase64(bytes: ByteArray): String =
        Base64.getEncoder().encodeToString(bytes)
}
