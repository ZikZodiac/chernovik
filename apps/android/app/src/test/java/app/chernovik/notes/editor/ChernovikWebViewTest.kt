package app.chernovik.notes.editor

import android.view.inputmethod.EditorInfo
import org.junit.Assert.assertEquals
import org.junit.Test

class ChernovikWebViewTest {
    @Test
    fun addsInlineImeFlagsWithoutReplacingExistingOptions() {
        val existingOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING

        assertEquals(
            existingOptions or EditorInfo.IME_FLAG_NO_FULLSCREEN or EditorInfo.IME_FLAG_NO_EXTRACT_UI,
            inlineImeOptions(existingOptions),
        )
    }
}
