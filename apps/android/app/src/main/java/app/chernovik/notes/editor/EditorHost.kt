package app.chernovik.notes.editor

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.database.sqlite.SQLiteException
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.RenderProcessGoneDetail
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import app.chernovik.notes.bridge.BridgeMessage
import app.chernovik.notes.bridge.ProtocolCodec
import app.chernovik.notes.store.JournalRules
import app.chernovik.notes.store.JournalStore
import org.json.JSONObject
import java.security.SecureRandom
import java.util.Locale

data class HostDiagnostics(
    val bridgeType: String,
    val webViewVersion: String,
    val webViewPackage: String,
    val packageName: String,
    val userAgent: String,
    val androidVersion: String,
    val model: String,
    val locale: String,
    val sqliteVersion: String,
)

class EditorHost(
    private val context: Context,
    val journal: JournalStore,
) {
    var onReady: ((String) -> Unit)? = null
    var onSelection: ((Int, Int) -> Unit)? = null
    var onScroll: ((Int) -> Unit)? = null
    var onComposition: ((String) -> Unit)? = null
    var onError: ((String) -> Unit)? = null
    var onFlushed: (() -> Unit)? = null
    var onSelfTestUpdated: (() -> Unit)? = null
    val events = EventBuffer()
    var webView: WebView? = null
        private set
    var bridgeType: String = "unavailable"
        private set
    var nonce: String = generateNonce()
        private set
    var ready = false
        private set
    var selfTestResult: JSONObject = JSONObject().put("status", "not-run")

    private var replyProxy: JavaScriptReplyProxy? = null
    private var pendingInit: String? = null
    private var selfTestStage: String? = null
    private var selfTestExpectedLength = 0
    private var selfTestExpectedHash = ""
    private var selfTestStartedAt = 0L
    private val mainHandler = Handler(Looper.getMainLooper())

    private fun generateNonce(): String {
        val bytes = ByteArray(16)
        SecureRandom().nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }

    class EventBuffer {
        private val entries = ArrayDeque<String>(200)
        @Synchronized
        fun add(value: String) {
            if (entries.size >= 200) entries.removeFirst()
            entries.addLast(value)
        }
        @Synchronized
        fun snapshot(): List<String> = entries.toList()
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun createWebView(onRenderGone: (String) -> Unit = {}): WebView {
        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .setHttpAllowed(true)
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
            .build()

        val webView = WebView(context)
        this.webView = webView
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER)
        webView.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100
            setSupportZoom(false)
            domStorageEnabled = true
            cacheMode = WebSettings.LOAD_NO_CACHE
        }
        webView.isVerticalScrollBarEnabled = true
        webView.isHorizontalScrollBarEnabled = false
        WebView.setWebContentsDebuggingEnabled(appDebug(context))

        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                if (url == ASSET_URL) {
                    pendingInit?.let(::send)
                    pendingInit = null
                }
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                !request.url.toString().startsWith("https://appassets.androidplatform.net/")

            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url.toString()
                if (!url.startsWith("https://appassets.androidplatform.net/assets/")) {
                    events.add("BLOCKED_EXTERNAL:${url.take(200)}")
                    return WebResourceResponse("text/plain", "UTF-8", null)
                }
                val response = assetLoader.shouldInterceptRequest(request.url)
                if (url.endsWith("/assets/editor-assets/index.html")) {
                    val template = context.assets.open("editor-assets/index.html").bufferedReader().use { it.readText() }
                    val html = template.replace("__CSP_NONCE__", nonce)
                    return WebResourceResponse("text/html", "UTF-8", html.byteInputStream())
                }
                return response
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                val reason = if (detail.didCrash()) "crash" else "gone"
                events.add("RENDER_PROCESS_$reason")
                onRenderGone(reason)
                return true
            }
        }

        installBridge(webView)
        return webView
    }

    private fun appDebug(context: Context): Boolean =
        try {
            val flags = context.packageManager.getApplicationInfo(context.packageName, 0).flags
            (flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }

    private fun installBridge(webView: WebView) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            bridgeType = "WebMessageListener"
            try {
                WebViewCompat.addWebMessageListener(
                    webView,
                    "ChernovikAndroid",
                    setOf("https://appassets.androidplatform.net"),
                    object : WebViewCompat.WebMessageListener {
                        override fun onPostMessage(
                            view: WebView,
                            message: WebMessageCompat,
                            sourceOrigin: android.net.Uri,
                            isMainFrame: Boolean,
                            replyProxy: JavaScriptReplyProxy,
                        ) {
                            if (!isMainFrame || sourceOrigin.toString() != ASSET_ORIGIN) return
                            this@EditorHost.replyProxy = replyProxy
                            receive(message.data ?: "")
                        }
                    },
                )
                return
            } catch (error: Throwable) {
                events.add("BRIDGE_FALLBACK:${error.javaClass.simpleName}")
            }
        }
        bridgeType = "JavascriptInterface"
        webView.addJavascriptInterface(JavascriptBridge(), "ChernovikAndroid")
    }

    private inner class JavascriptBridge {
        @JavascriptInterface
        fun postMessage(raw: String) {
            mainHandler.post { receive(raw) }
        }
    }

    private fun receive(raw: String) {
        try {
            val message = ProtocolCodec.decode(raw)
            when (message) {
                is BridgeMessage.Ready -> {
                    ready = true
                    onReady?.invoke(raw)
                    events.add("READY")
                    handleSelfTestReady(message)
                }
                is BridgeMessage.Update -> journal.executor.execute {
                    try {
                        journal.append("prototype", message.seq, message.bytes)
                        mainHandler.post {
                            send(ProtocolCodec.command("ack", mapOf("seq" to message.seq)))
                        }
                    } catch (error: SQLiteException) {
                        mainHandler.post {
                            reportError("Не удалось сохранить обновление: ${error.message}")
                        }
                    }
                }
                is BridgeMessage.Selection -> onSelection?.invoke(message.anchor, message.head)
                is BridgeMessage.Scroll -> onScroll?.invoke(message.scrollTop)
                is BridgeMessage.Composition -> {
                    onComposition?.invoke(message.phase)
                    events.add("COMPOSITION_${message.phase.uppercase(Locale.ROOT)}")
                }
                is BridgeMessage.Flushed -> {
                    events.add("FLUSHED")
                    onFlushed?.invoke()
                }
                is BridgeMessage.Snapshot -> journal.executor.execute {
                    try {
                        journal.replaceWithSnapshot("prototype", message.bytes)
                        mainHandler.post { send(ProtocolCodec.command("snapshotAck")) }
                    } catch (error: SQLiteException) {
                        mainHandler.post {
                            reportError("Не удалось сжать журнал: ${error.message}")
                        }
                    }
                }
                is BridgeMessage.Error -> {
                    onError?.invoke(message.message)
                    events.add("ERROR:${message.message}")
                }
                is BridgeMessage.Unknown -> events.add("UNKNOWN:${message.type}")
                is BridgeMessage.Ack -> Unit
                is BridgeMessage.Ping -> mainHandler.post {
                    send(ProtocolCodec.command("ack", mapOf("seq" to message.seq)))
                }
                is BridgeMessage.SelfTestBridgeResult -> {
                    runJournalSelfTest(message.json)
                }
                is BridgeMessage.SelfTestCheckpoint -> {
                    selfTestExpectedLength = message.textLength
                    selfTestExpectedHash = message.textHash
                    selfTestResult.put(
                        "insert20k",
                        JSONObject()
                            .put("insertedChars", 20_000)
                            .put("documentChars", message.textLength)
                            .put("journalAcked", true)
                            .put("textHash", message.textHash),
                    )
                    selfTestStage = "restart"
                    onSelfTestUpdated?.invoke()
                    reloadFromJournal()
                }
                is BridgeMessage.SelfTestCompacted -> {
                    val matches = message.textLength == selfTestExpectedLength &&
                        message.textHash == selfTestExpectedHash
                    selfTestResult.put(
                        "compression",
                        JSONObject()
                            .put("textHashBefore", selfTestExpectedHash)
                            .put("textHashAfter", message.textHash)
                            .put("textMatches", matches),
                    )
                    if (!matches) {
                        failSelfTest("Snapshot text differs before/after compaction")
                    } else {
                        selfTestStage = "compact-restart"
                        reloadFromJournal()
                    }
                }
                is BridgeMessage.SelfTestFailure -> failSelfTest(message.message)
            }
        } catch (error: Throwable) {
            val text = error.message ?: "invalid bridge message"
            events.add("BRIDGE_ERROR:$text")
            onError?.invoke(text)
        }
    }

    fun send(message: String) {
        val quoted = JSONObject.quote(message)
        mainHandler.post {
            val proxy = replyProxy
            if (proxy != null) {
                proxy.postMessage(message)
            } else {
                webView?.evaluateJavascript("window.dispatchEvent(new MessageEvent('message',{data:$quoted}))", null)
            }
        }
    }

    fun load(
        initialUpdates: List<String>,
        selectionAnchor: Int,
        selectionHead: Int,
        scrollTop: Int,
        nextSeq: Int,
    ) {
        nonce = generateNonce()
        replyProxy = null
        ready = false
        pendingInit = ProtocolCodec.init(
            initialUpdates,
            selectionAnchor,
            selectionHead,
            scrollTop,
            nextSeq,
            nonce,
        )
        webView?.loadUrl(ASSET_URL)
    }

    fun exec(commandName: String) =
        send(ProtocolCodec.command("command", mapOf("name" to commandName)))

    fun setTheme(theme: String) =
        send(ProtocolCodec.command("setTheme", mapOf("theme" to theme)))

    fun setSelection(anchor: Int, head: Int) =
        send(ProtocolCodec.command("setSelection", mapOf("anchor" to anchor, "head" to head)))

    fun focus() = send(ProtocolCodec.command("focus"))

    fun flush() = send(ProtocolCodec.command("flush"))

    fun postDelayedUntilFlush(timeoutMs: Long = 500) {
        mainHandler.postDelayed({
            if (!ready) events.add("FLUSH_TIMEOUT")
        }, timeoutMs)
    }

    fun compact() = send(ProtocolCodec.command("compact"))

    fun sendInsert(text: String) =
        send(ProtocolCodec.command("insertText", mapOf("text" to text)))

    fun runSelfTest() {
        selfTestStartedAt = System.currentTimeMillis()
        selfTestStage = "bridge"
        selfTestResult = JSONObject().put("status", "running")
        onSelfTestUpdated?.invoke()
        send(ProtocolCodec.command("selfTest"))
    }

    private fun runJournalSelfTest(bridgeJson: String) {
        val bridge = JSONObject(bridgeJson)
        journal.executor.execute {
            try {
                journal.clear(SELF_TEST_NOTE_ID)
                val started = System.nanoTime()
                repeat(1_000) { index ->
                    journal.append(SELF_TEST_NOTE_ID, index + 1, ByteArray(50) { index.toByte() })
                }
                val elapsedMs = (System.nanoTime() - started) / 1_000_000.0
                journal.clear(SELF_TEST_NOTE_ID)
                mainHandler.post {
                    selfTestResult.put("bridge", bridge)
                    selfTestResult.put(
                        "writes1000By50Bytes",
                        JSONObject().put("updates", 1_000).put("bytesEach", 50).put("ms", elapsedMs),
                    )
                    selfTestStage = "insert"
                    onSelfTestUpdated?.invoke()
                    send(
                        ProtocolCodec.command(
                            "selfTestInsert",
                            mapOf("text" to "ё".repeat(20_000)),
                        ),
                    )
                }
            } catch (error: SQLiteException) {
                mainHandler.post { failSelfTest("SQLite self-test failed: ${error.message}") }
            }
        }
    }

    private fun handleSelfTestReady(message: BridgeMessage.Ready) {
        when (selfTestStage) {
            "restart" -> {
                val matches = message.textLength == selfTestExpectedLength &&
                    message.textHash == selfTestExpectedHash
                selfTestResult.put(
                    "restartRecovery",
                    JSONObject()
                        .put("textMatches", matches)
                        .put("expectedHash", selfTestExpectedHash)
                        .put("actualHash", message.textHash),
                )
                if (!matches) {
                    failSelfTest("WebView reload did not restore expected text")
                } else {
                    selfTestStage = "compression"
                    send(ProtocolCodec.command("compact"))
                }
                onSelfTestUpdated?.invoke()
            }
            "compact-restart" -> {
                val matches = message.textLength == selfTestExpectedLength &&
                    message.textHash == selfTestExpectedHash
                selfTestResult.put(
                    "compression",
                    JSONObject()
                        .put("textHashBefore", selfTestExpectedHash)
                        .put("restoredTextMatches", matches)
                        .put("restoredHash", message.textHash),
                )
                if (matches) {
                    selfTestResult.put("status", "passed")
                    selfTestResult.put("durationMs", System.currentTimeMillis() - selfTestStartedAt)
                    events.add("SELFTEST_COMPLETE")
                    selfTestStage = null
                    onSelfTestUpdated?.invoke()
                } else {
                    failSelfTest("Compacted journal reload did not restore expected text")
                }
            }
        }
    }

    private fun reloadFromJournal() {
        journal.executor.execute {
            try {
                val entries = journal.loadAll("prototype")
                val nextSeq = JournalRules.nextSequence(entries)
                val updates = entries.map { ProtocolCodec.encodeBase64(it.bytes) }
                mainHandler.post {
                    load(updates, 0, 0, 0, nextSeq)
                }
            } catch (error: SQLiteException) {
                mainHandler.post { failSelfTest("Could not reload journal: ${error.message}") }
            }
        }
    }

    private fun failSelfTest(message: String) {
        selfTestResult.put("status", "failed").put("error", message)
        selfTestStage = null
        events.add("SELFTEST_FAILED:$message")
        onSelfTestUpdated?.invoke()
    }

    private fun reportError(message: String) {
        events.add("ERROR:$message")
        onError?.invoke(message)
    }

    fun clearJournal() {
        journal.executor.execute { journal.clear("prototype") }
    }

    fun diagnostics(): HostDiagnostics {
        val packageInfo = WebViewCompat.getCurrentWebViewPackage(context)
        val webViewPackage = packageInfo?.packageName ?: "unknown"
        val webViewVersion = packageInfo?.versionName ?: "unsupported"
        return HostDiagnostics(
            bridgeType = bridgeType,
            webViewVersion = webViewVersion,
            webViewPackage = webViewPackage,
            packageName = context.packageName,
            userAgent = webView?.settings?.userAgentString ?: "",
            androidVersion = "${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})",
            model = "${Build.MANUFACTURER} ${Build.MODEL}",
            locale = Locale.getDefault().toLanguageTag(),
            sqliteVersion = journal.sqliteVersion(),
        )
    }

    fun destroy() {
        webView?.destroy()
        webView = null
    }

    companion object {
        private const val ASSET_ORIGIN = "https://appassets.androidplatform.net"
        private const val ASSET_URL = "$ASSET_ORIGIN/assets/editor-assets/index.html"
        private const val SELF_TEST_NOTE_ID = "__self_test__"
    }
}
