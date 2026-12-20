package app.chernovik.notes.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.view.ViewGroup
import android.webkit.WebView
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import app.chernovik.notes.R
import app.chernovik.notes.editor.EditorHost
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun ChernovikApp(host: EditorHost) {
    var diagnosticsVisible by remember { mutableStateOf(false) }
    ChernovikTheme {
        if (diagnosticsVisible) {
            DiagnosticsScreen(
                host = host,
                onBack = { diagnosticsVisible = false },
            )
        } else {
            EditorScreen(
                host = host,
                onDiagnostics = { diagnosticsVisible = true },
            )
        }
    }
}

@Composable
private fun EditorScreen(host: EditorHost, onDiagnostics: () -> Unit) {
    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = app.chernovik.notes.ui.tokens.ChernovikSpacing.Space2)
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(app.chernovik.notes.ui.tokens.ChernovikSpacing.Space2),
        ) {
            CommandButton(stringResource(R.string.action_bold)) { host.exec("bold") }
            CommandButton(stringResource(R.string.action_italic)) { host.exec("italic") }
            CommandButton(stringResource(R.string.action_heading)) { host.exec("heading1") }
            CommandButton(stringResource(R.string.action_list)) { host.exec("bulletList") }
            CommandButton(stringResource(R.string.action_checklist)) { host.exec("checklist") }
            CommandButton(stringResource(R.string.action_undo)) { host.exec("undo") }
            CommandButton(stringResource(R.string.action_redo)) { host.exec("redo") }
            CommandButton(stringResource(R.string.action_theme)) { host.setTheme(if (System.currentTimeMillis() % 2 == 0L) "dark" else "light") }
            CommandButton(stringResource(R.string.action_diagnostics)) { onDiagnostics() }
        }
        AndroidView(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .imePadding(),
            factory = {
                host.webView ?: host.createWebView()
            },
            update = { webView ->
                webView.layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                )
            },
        )
    }
}

@Composable
private fun CommandButton(label: String, onClick: () -> Unit) {
    OutlinedButton(onClick = onClick) { Text(label) }
}

@Composable
private fun DiagnosticsScreen(host: EditorHost, onBack: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    var reportVersion by remember { mutableStateOf("") }
    val info = host.diagnostics()
    val size = hostSize(host)
    val report = buildReport(context, host, info, size)
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(app.chernovik.notes.ui.tokens.ChernovikSpacing.Space4),
        verticalArrangement = Arrangement.spacedBy(app.chernovik.notes.ui.tokens.ChernovikSpacing.Space2),
    ) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(app.chernovik.notes.ui.tokens.ChernovikSpacing.Space2)) {
                OutlinedButton(onClick = onBack) { Text(stringResource(R.string.action_back)) }
                OutlinedButton(onClick = {
                    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    clipboard.setPrimaryClip(ClipData.newPlainText("Chernovik G1 report", report))
                }) { Text(stringResource(R.string.action_copy_report)) }
            }
        }
        item { Text("Пакет: ${info.packageName}") }
        item { Text("WebView: ${info.webViewVersion}") }
        item { Text("User-Agent: ${info.userAgent}") }
        item { Text("Android: ${info.androidVersion}") }
        item { Text("Устройство: ${info.model}") }
        item { Text("Язык: ${info.locale}") }
        item { Text("SQLite: ${info.sqliteVersion}") }
        item { Text("Мост: ${info.bridgeType}") }
        item { Text("Журнал: ${size.first} строк, ${size.second} байт") }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(app.chernovik.notes.ui.tokens.ChernovikSpacing.Space2)) {
                Button(onClick = { host.sendInsert("Прототип: русские буквы — Кириллица Ёё Йй. ".repeat(500)) }) { Text(stringResource(R.string.action_insert_20k)) }
                Button(onClick = { host.sendInsert("AБВГд".repeat(10_000)) }) { Text(stringResource(R.string.action_insert_50k)) }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(app.chernovik.notes.ui.tokens.ChernovikSpacing.Space2)) {
                OutlinedButton(onClick = { host.clearJournal() }) { Text(stringResource(R.string.action_clear_journal)) }
                OutlinedButton(onClick = { host.compact() }) { Text(stringResource(R.string.action_compact)) }
                OutlinedButton(onClick = {
                    host.runSelfTest()
                    reportVersion = "started"
                }) { Text(stringResource(R.string.action_self_test)) }
            }
        }
        item { Text("Самотест: $reportVersion") }
        items(host.events.snapshot()) { event -> Text(event) }
    }
}

private fun hostSize(host: EditorHost): Pair<Int, Long> = host.journal.size("prototype")

private fun buildReport(
    context: Context,
    host: EditorHost,
    info: app.chernovik.notes.editor.HostDiagnostics,
    size: Pair<Int, Long>,
): String {
    val root = JSONObject()
    root.put("device", JSONObject()
        .put("package", info.packageName)
        .put("android", info.androidVersion)
        .put("model", info.model)
        .put("locale", info.locale))
    root.put("webview", JSONObject()
        .put("package", info.webViewVersion)
        .put("userAgent", info.userAgent)
        .put("bridge", info.bridgeType))
    root.put("sqlite", JSONObject()
        .put("version", info.sqliteVersion)
        .put("journalRows", size.first)
        .put("journalBytes", size.second))
    val events = JSONArray()
    host.events.snapshot().forEach(events::put)
    root.put("events", events)
    root.put("selfTest", host.selfTestResult)
    return root.toString(2)
}
