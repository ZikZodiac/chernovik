package app.chernovik.notes

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import org.junit.Rule
import org.junit.Test

class MainActivityTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    @Test
    fun editorScreenShowsCommandBar() {
        composeRule.onNodeWithText("Жирный").assertIsDisplayed()
        composeRule.onNodeWithText("Диагностика").assertIsDisplayed()
    }
}
