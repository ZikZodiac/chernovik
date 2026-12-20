package app.chernovik.spikes

import android.app.Activity
import android.os.Bundle
import android.os.Debug
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import com.dokar.quickjs.binding.function
import com.dokar.quickjs.quickJs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import java.security.SecureRandom

class MainActivity : Activity() {
    private val activityStartedAt = SystemClock.elapsedRealtimeNanos()
    private val secureRandom = SecureRandom()
    private lateinit var database: SpikeDatabase
    private var webView: WebView? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        deleteDatabase(SpikeDatabase.DATABASE_NAME)
        database = SpikeDatabase(this)
        database.writableDatabase

        when (intent.getStringExtra("mode") ?: "webview") {
            "webview" -> startWebView()
            "quickjs" -> startQuickJs()
            else -> fail("Mode must be 'webview' or 'quickjs'.")
        }
    }

    override fun onDestroy() {
        webView?.apply {
            stopLoading()
            removeJavascriptInterface("ChernovikSpikeHost")
            destroy()
        }
        database.close()
        super.onDestroy()
    }

    private fun startWebView() {
        val assetLoader =
            WebViewAssetLoader.Builder()
                .addPathHandler(
                    "/assets/",
                    WebViewAssetLoader.AssetsPathHandler(this),
                )
                .build()
        val view =
            WebView(this).apply {
                alpha = 0f
                layoutParams = android.widget.FrameLayout.LayoutParams(1, 1)
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = false
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                webViewClient =
                    object : androidx.webkit.WebViewClientCompat() {
                        override fun shouldInterceptRequest(
                            view: WebView,
                            request: android.webkit.WebResourceRequest,
                        ) = assetLoader.shouldInterceptRequest(request.url)
                    }
                webChromeClient =
                    object : WebChromeClient() {
                        override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                            Log.i(
                                TAG,
                                "WebView ${message.messageLevel()}: ${message.message()}",
                            )
                            return true
                        }
                    }
                addJavascriptInterface(SpikeJsHost(), "ChernovikSpikeHost")
            }
        webView = view
        setContentView(view)
        view.loadUrl("https://appassets.androidplatform.net/assets/index.html")
    }

    private fun startQuickJs() {
        Thread(
            {
                try {
                    val coreScript = readAsset("core.js")
                    val benchmarkScript = readAsset("benchmark.js")
                    val result =
                        runBlocking(Dispatchers.IO) {
                            quickJs {
                                function("spikeSqlCall") { args: Array<Any?> ->
                                    database.call(args.single() as String)
                                }
                                function("spikeEngineReady") { _: Array<Any?> ->
                                    engineReadyMs()
                                }
                                function("spikeNow") { _: Array<Any?> ->
                                    SystemClock.elapsedRealtimeNanos() / 1_000_000.0
                                }
                                function("spikeRandomWords") { args: Array<Any?> ->
                                    val count =
                                        (args.single() as? Number)?.toInt()
                                            ?: error("Random word count must be numeric.")
                                    require(count >= 0)
                                    buildString(count * 8) {
                                        repeat(count) {
                                            append(
                                                secureRandom
                                                    .nextInt()
                                                    .toUInt()
                                                    .toString(16)
                                                    .padStart(8, '0'),
                                            )
                                        }
                                    }
                                }
                                function("spikeMemory") { _: Array<Any?> ->
                                    memoryJson()
                                }
                                function("spikeFinish") { args: Array<Any?> ->
                                    report(args.single() as String)
                                    true
                                }
                                evaluate<Boolean>(
                                    """
                                    globalThis.ChernovikSpikeHost = {
                                      call: spikeSqlCall,
                                      engineReady: spikeEngineReady,
                                      finish: spikeFinish,
                                      memory: spikeMemory
                                    };
                                    if (typeof globalThis.crypto === 'undefined') {
                                      globalThis.crypto = {
                                        getRandomValues(array) {
                                          const words = spikeRandomWords(array.length);
                                          for (let index = 0; index < array.length; index += 1) {
                                            array[index] = parseInt(words.slice(index * 8, index * 8 + 8), 16);
                                          }
                                          return array;
                                        }
                                      };
                                    }
                                    globalThis.cherSpikeNow = () => spikeNow();
                                    true;
                                    """.trimIndent(),
                                    filename = "spike-host.js",
                                )
                                evaluate<Boolean>(
                                    "$coreScript\ntrue;",
                                    filename = "core.js",
                                )
                                evaluate<Boolean>(
                                    "$benchmarkScript\ntrue;",
                                    filename = "benchmark.js",
                                )
                                evaluate<String>(
                                    "ChernovikBenchmark.run('quickjs')",
                                    filename = "benchmark-run.js",
                                )
                            }
                        }
                    Log.i(TAG, "QUICKJS_RESULT $result")
                } catch (error: Exception) {
                    fail("QuickJS benchmark failed: ${error.message}")
                }
            },
            "quickjs-spike",
        ).start()
    }

    private fun readAsset(name: String): String =
        assets.open(name).bufferedReader(Charsets.UTF_8).use { it.readText() }

    private fun engineReadyMs(): Double =
        (SystemClock.elapsedRealtimeNanos() - activityStartedAt) / 1_000_000.0

    private fun memoryJson(): String {
        val info = Debug.MemoryInfo()
        Debug.getMemoryInfo(info)
        val runtime = Runtime.getRuntime()
        return JSONObject()
            .put("javaHeapUsedBytes", runtime.totalMemory() - runtime.freeMemory())
            .put("nativeHeapAllocatedBytes", Debug.getNativeHeapAllocatedSize())
            .put("processPssKb", info.totalPss)
            .toString()
    }

    private fun report(result: String) {
        Log.i(TAG, "SPIKE_RESULT $result")
        runOnUiThread { finish() }
    }

    private fun fail(message: String) {
        Log.e(TAG, message)
        runOnUiThread { finish() }
    }

    private inner class SpikeJsHost {
        @android.webkit.JavascriptInterface
        fun call(request: String): String = database.call(request)

        @android.webkit.JavascriptInterface
        fun engineReady(): Double = engineReadyMs()

        @android.webkit.JavascriptInterface
        fun memory(): String = memoryJson()

        @android.webkit.JavascriptInterface
        fun finish(result: String) = report(result)
    }

    private companion object {
        const val TAG = "ChernovikSpike"
    }
}
