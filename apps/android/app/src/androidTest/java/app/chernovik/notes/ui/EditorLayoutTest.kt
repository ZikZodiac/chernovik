package app.chernovik.notes.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import org.junit.Assert.assertFalse
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class EditorLayoutTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun editorCompositionStaysAttachedWhenLandscapeImeLayoutChanges() {
        var landscapeIme by mutableStateOf(false)
        var editorDisposed = false

        composeRule.setContent {
            EditorLayout(
                landscapeIme = landscapeIme,
                editor = { modifier ->
                    DisposableEffect(Unit) {
                        onDispose { editorDisposed = true }
                    }
                    Box(modifier.fillMaxSize().testTag("editor"))
                },
                commandBar = { modifier ->
                    Box(modifier.testTag("command-bar"))
                },
            )
        }

        composeRule.onNodeWithTag("editor").assertIsDisplayed()
        composeRule.runOnIdle { landscapeIme = true }
        composeRule.onNodeWithTag("editor").assertIsDisplayed()
        composeRule.runOnIdle { assertFalse(editorDisposed) }
    }

    @Test
    fun sideCutoutInsetIsMirroredAcrossEditor() {
        composeRule.setContent {
            Box(Modifier.size(width = 300.dp, height = 200.dp).testTag("layout-root")) {
                EditorLayout(
                    landscapeIme = false,
                    safeDrawingInsets = WindowInsets(left = 48, top = 0, right = 0, bottom = 0),
                    editor = { modifier ->
                        Box(modifier.fillMaxSize().testTag("editor"))
                    },
                    commandBar = { modifier ->
                        Box(modifier.testTag("command-bar"))
                    },
                )
            }
        }

        val rootBounds = composeRule.onNodeWithTag("layout-root").fetchSemanticsNode().boundsInRoot
        val editorBounds = composeRule.onNodeWithTag("editor").fetchSemanticsNode().boundsInRoot

        assertEquals(48f, editorBounds.left, 0.5f)
        assertEquals(editorBounds.left, rootBounds.right - editorBounds.right, 0.5f)
    }
}
