package app.chernovik.notes

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import app.chernovik.notes.bridge.ProtocolCodec
import app.chernovik.notes.editor.EditorHost
import app.chernovik.notes.store.JournalStore
import app.chernovik.notes.ui.ChernovikApp
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.webkit.WebViewCompat

class MainActivity : ComponentActivity() {
    private lateinit var journal: JournalStore
    private lateinit var host: EditorHost
    private var selectionAnchor = 0
    private var selectionHead = 0
    private var scrollTop = 0
    private var renderGeneration by mutableIntStateOf(0)
    private var unsupportedWebView: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        journal = JournalStore(this)
        host = EditorHost(this, journal)
        host.onSelection = { anchor, head ->
            selectionAnchor = anchor
            selectionHead = head
        }
        host.onScroll = { scrollTop = it }
        val webViewPackage = WebViewCompat.getCurrentWebViewPackage(this)
        val webViewVersion = webViewPackage?.versionName ?: "unknown"
        val chromiumMajor = webViewVersion.substringBefore('.').toIntOrNull()
        if (chromiumMajor == null || chromiumMajor < 90) {
            unsupportedWebView = getString(
                app.chernovik.notes.R.string.unsupported_webview,
                webViewVersion,
                webViewPackage?.packageName ?: "unknown",
            )
        } else {
            createEditorWebView()
        }
        setContent {
            ChernovikApp(host, renderGeneration, unsupportedWebView)
        }
        if (unsupportedWebView == null) restoreAndLoad()
    }

    private fun restoreAndLoad() {
        selectionAnchor = journal.getState("selection_anchor")?.toIntOrNull() ?: 0
        selectionHead = journal.getState("selection_head")?.toIntOrNull() ?: selectionAnchor
        scrollTop = journal.getState("scroll_top")?.toIntOrNull() ?: 0
        val entries = journal.loadAll("prototype")
        val updates = entries.map { ProtocolCodec.encodeBase64(it.bytes) }
        host.load(
            updates,
            selectionAnchor,
            selectionHead,
            scrollTop,
            app.chernovik.notes.store.JournalRules.nextSequence(entries),
        )
    }

    private fun createEditorWebView() {
        host.createWebView { reason ->
            runOnUiThread {
                host.events.add("RENDER_PROCESS_$reason")
                host.destroy()
                createEditorWebView()
                restoreAndLoad()
                renderGeneration += 1
            }
        }
    }

    override fun onPause() {
        host.flush()
        host.postDelayedUntilFlush()
        journal.setState("selection_anchor", selectionAnchor.toString())
        journal.setState("selection_head", selectionHead.toString())
        journal.setState("scroll_top", scrollTop.toString())
        super.onPause()
    }

    override fun onDestroy() {
        host.destroy()
        super.onDestroy()
    }
}
