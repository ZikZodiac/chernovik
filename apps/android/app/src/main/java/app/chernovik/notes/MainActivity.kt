package app.chernovik.notes

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import app.chernovik.notes.ui.ChernovikApp
import app.chernovik.notes.editor.EditorHost
import app.chernovik.notes.store.JournalStore
import app.chernovik.notes.bridge.ProtocolCodec

class MainActivity : ComponentActivity() {
    private lateinit var journal: JournalStore
    private lateinit var host: EditorHost
    private var selectionAnchor = 0
    private var selectionHead = 0
    private var scrollTop = 0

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
        setContent {
            ChernovikApp(host)
        }
        host.createWebView { reason ->
            host.events.add("RENDER_PROCESS_$reason")
        }
        restoreAndLoad()
    }

    private fun restoreAndLoad() {
        selectionAnchor = journal.getState("selection_anchor")?.toIntOrNull() ?: 0
        selectionHead = journal.getState("selection_head")?.toIntOrNull() ?: selectionAnchor
        scrollTop = journal.getState("scroll_top")?.toIntOrNull() ?: 0
        val updates = journal.loadAll("prototype").map { ProtocolCodec.encodeBase64(it.bytes) }
        host.load(updates, selectionAnchor, selectionHead, scrollTop)
    }

    override fun onPause() {
        host.flush()
        host.postDelayedUntilFlush()
        journal.setState("selection_anchor", selectionAnchor.toString())
        journal.setState("selection_head", selectionHead.toString())
        journal.setState("scroll_top", scrollTop.toString())
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        restoreAndLoad()
    }

    override fun onDestroy() {
        if (isFinishing) host.destroy()
        super.onDestroy()
    }
}
