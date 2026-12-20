package app.chernovik.notes.editor

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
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
import app.chernovik.notes.store.JournalStore
import org.json.JSONObject
import java.security.SecureRandom
import java.util.Locale

data class HostDiagnostics(
    val bridgeType: String,
    val webViewVersion: String,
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
    val events = EventBuffer()
    var webView: WebView? = null
        private set
    var bridgeType: String = "unavailable"
        private set
    var nonce: String = generateNonce()
        private set
    var ready = false
        private set
    var selfTestResult: org.json.JSONObject = org.json.JSONObject()

    private var replyProxy: JavaScriptReplyProxy? = null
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
                }
                is BridgeMessage.Update -> journal.executor.execute {
                    journal.append("prototype", message.seq, message.bytes)
                    mainHandler.post {
                        send(ProtocolCodec.command("ack", mapOf("seq" to message.seq)))
                    }
                }
                is BridgeMessage.Selection -> onSelection?.invoke(message.anchor, message.head)
                is BridgeMessage.Scroll -> onScroll?.invoke(message.scrollTop)
                is BridgeMessage.Composition -> {
                    onComposition?.invoke(message.phase)
                    events.add("COMPOSITION_${message.phase.uppercase(Locale.ROOT)}")
                }
                is BridgeMessage.Flushed -> onFlushed?.invoke()
                is BridgeMessage.Snapshot -> journal.executor.execute {
                    journal.replaceWithSnapshot("prototype", message.bytes)
                    mainHandler.post { send(ProtocolCodec.command("snapshotAck")) }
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
                is BridgeMessage.SelfTestResult -> {
                    selfTestResult = org.json.JSONObject(message.json)
                    events.add("SELFTEST_COMPLETE")
                }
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

    fun load(initialUpdates: List<String>, selectionAnchor: Int, selectionHead: Int, scrollTop: Int) {
        nonce = generateNonce()
        val url = "https://appassets.androidplatform.net/assets/editor-assets/index.html"
        webView?.loadUrl(url)
        webView?.postDelayed({
            send(ProtocolCodec.init(initialUpdates, selectionAnchor, selectionHead, scrollTop, nonce))
        }, 300)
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
        mainHandler.postDelayed({ events.add("FLUSH_TIMEOUT") }, timeoutMs)
    }

    fun compact() = send(ProtocolCodec.command("compact"))

    fun sendInsert(text: String) =
        send(ProtocolCodec.command("insertText", mapOf("text" to text)))

    fun runSelfTest() = send(ProtocolCodec.command("selfTest"))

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
}
