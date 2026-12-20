package app.chernovik.notes.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.view.ViewGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.runtime.key
import app.chernovik.notes.R
import app.chernovik.notes.editor.EditorHost
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun ChernovikApp(host: EditorHost, renderGeneration: Int, unsupportedWebView: String?) {
    var diagnosticsVisible by remember { mutableStateOf(false) }
    ChernovikTheme {
        if (diagnosticsVisible) {
            DiagnosticsScreen(
                host = host,
                onBack = { diagnosticsVisible = false },
            )
        } else {
            if (unsupportedWebView == null) {
                EditorScreen(
                    host = host,
                    renderGeneration = renderGeneration,
                    onDiagnostics = { diagnosticsVisible = true },
                )
            } else {
                Text(unsupportedWebView)
            }
        }
    }
}

@Composable
private fun EditorScreen(host: EditorHost, renderGeneration: Int, onDiagnostics: () -> Unit) {
    var isDark by remember { mutableStateOf(false) }
    Column(modifier = Modifier.fillMaxSize().statusBarsPadding()) {
        key(renderGeneration) {
            AndroidView(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                factory = {
                    requireNotNull(host.webView) { "WebView host not initialized" }
                },
                update = { webView ->
                    webView.layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                    )
                },
            )
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding(),
            horizontalArrangement = Arrangement.spacedBy(app.chernovik.notes.ui.tokens.ChernovikSpacing.Space2),
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .padding(start = app.chernovik.notes.ui.tokens.ChernovikSpacing.Space2)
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
                CommandButton(stringResource(R.string.action_theme)) {
                    isDark = !isDark
                    host.setTheme(if (isDark) "dark" else "light")
                }
            }
            CommandButton(stringResource(R.string.action_diagnostics)) { onDiagnostics() }
        }
    }
}

@Composable
private fun CommandButton(label: String, onClick: () -> Unit) {
    OutlinedButton(onClick = onClick) { Text(label) }
}

@Composable
private fun DiagnosticsScreen(host: EditorHost, onBack: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    var reportVersion by remember { mutableStateOf(host.selfTestResult.optString("status")) }
    var reportJson by remember { mutableStateOf(host.selfTestResult.toString(2)) }
    DisposableEffect(host) {
        host.onSelfTestUpdated = {
            reportVersion = host.selfTestResult.optString("status")
            reportJson = host.selfTestResult.toString(2)
        }
        onDispose { host.onSelfTestUpdated = null }
    }
    val info = host.diagnostics()
    val size = hostSize(host)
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
                    clipboard.setPrimaryClip(
                        ClipData.newPlainText(
                            "Chernovik G1 report",
                            buildReport(host, info, hostSize(host)),
                        ),
                    )
                }) { Text(stringResource(R.string.action_copy_report)) }
            }
        }
        item { Text(stringResource(R.string.diagnostic_package, info.packageName)) }
        item { Text(stringResource(R.string.diagnostic_webview, info.webViewPackage, info.webViewVersion)) }
        item { Text(stringResource(R.string.diagnostic_user_agent, info.userAgent)) }
        item { Text(stringResource(R.string.diagnostic_android, info.androidVersion)) }
        item { Text(stringResource(R.string.diagnostic_device, info.model)) }
        item { Text(stringResource(R.string.diagnostic_locale, info.locale)) }
        item { Text(stringResource(R.string.diagnostic_sqlite, info.sqliteVersion)) }
        item { Text(stringResource(R.string.diagnostic_bridge, info.bridgeType)) }
        item { Text(stringResource(R.string.diagnostic_journal, size.first, size.second)) }
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(app.chernovik.notes.ui.tokens.ChernovikSpacing.Space2),
            ) {
                Button(
                    modifier = Modifier.weight(1f),
                    onClick = { host.sendInsert("Прототип: русские буквы — Кириллица Ёё Йй. ".repeat(500)) },
                ) { Text(stringResource(R.string.action_insert_20k)) }
                Button(
                    modifier = Modifier.weight(1f),
                    onClick = { host.sendInsert("AБВГд".repeat(10_000)) },
                ) { Text(stringResource(R.string.action_insert_50k)) }
            }
        }
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(app.chernovik.notes.ui.tokens.ChernovikSpacing.Space2),
            ) {
                OutlinedButton(
                    modifier = Modifier.weight(1f),
                    onClick = { host.clearJournal() },
                ) { Text(stringResource(R.string.action_clear_journal)) }
                OutlinedButton(
                    modifier = Modifier.weight(1f),
                    onClick = { host.compact() },
                ) { Text(stringResource(R.string.action_compact)) }
                OutlinedButton(
                    modifier = Modifier.weight(1f),
                    onClick = { host.runSelfTest() },
                ) { Text(stringResource(R.string.action_self_test)) }
            }
        }
        item { Text(stringResource(R.string.diagnostic_self_test, reportVersion)) }
        item { Text(reportJson) }
        items(host.events.snapshot()) { event -> Text(event) }
    }
}

private fun hostSize(host: EditorHost): Pair<Int, Long> = host.journal.size("prototype")

private fun buildReport(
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
        .put("package", info.webViewPackage)
        .put("version", info.webViewVersion)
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
