package app.chernovik.notes.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import app.chernovik.notes.ui.tokens.ChernovikColors

@Composable
fun ChernovikTheme(content: @Composable () -> Unit) {
    val isDarkTheme = isSystemInDarkTheme()
    val palette = if (isDarkTheme) ChernovikColors.dark else ChernovikColors.light
    val colorScheme = if (isDarkTheme) {
        darkColorScheme(
            primary = palette.accentSolid,
            onPrimary = palette.textOnAccent,
            primaryContainer = palette.accentMuted,
            onPrimaryContainer = palette.accentPrimaryText,
            secondary = palette.accentPrimary,
            background = palette.bgCanvas,
            onBackground = palette.textPrimary,
            surface = palette.bgSurface,
            onSurface = palette.textPrimary,
            surfaceVariant = palette.bgSubtle,
            onSurfaceVariant = palette.textSecondaryStrong,
            outline = palette.borderControl,
            error = palette.error,
            onError = palette.textOnAccent,
        )
    } else {
        lightColorScheme(
            primary = palette.accentSolid,
            onPrimary = palette.textOnAccent,
            primaryContainer = palette.accentMuted,
            onPrimaryContainer = palette.accentPrimaryText,
            secondary = palette.accentPrimary,
            background = palette.bgCanvas,
            onBackground = palette.textPrimary,
            surface = palette.bgSurface,
            onSurface = palette.textPrimary,
            surfaceVariant = palette.bgSubtle,
            onSurfaceVariant = palette.textSecondaryStrong,
            outline = palette.borderControl,
            error = palette.error,
            onError = palette.textOnAccent,
        )
    }

    MaterialTheme(
        colorScheme = colorScheme,
        content = content,
    )
}

internal data class ColorSample(
    val label: Int,
    val color: Color,
)
