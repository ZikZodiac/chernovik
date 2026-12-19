package app.chernovik.notes.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import app.chernovik.notes.BuildConfig
import app.chernovik.notes.R
import app.chernovik.notes.ui.tokens.ChernovikColors
import app.chernovik.notes.ui.tokens.ChernovikRadius
import app.chernovik.notes.ui.tokens.ChernovikSpacing

@Composable
fun ChernovikApp() {
    ChernovikTheme {
        val palette = if (isSystemInDarkTheme()) ChernovikColors.dark else ChernovikColors.light
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = MaterialTheme.colorScheme.background,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(ChernovikSpacing.Space4),
                verticalArrangement = Arrangement.spacedBy(ChernovikSpacing.Space3),
            ) {
                Text(
                    text = stringResource(R.string.app_name),
                    style = MaterialTheme.typography.headlineMedium,
                )
                Text(
                    text = stringResource(R.string.build_flavor, BuildConfig.STORE),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    text = stringResource(R.string.color_samples_title),
                    style = MaterialTheme.typography.titleMedium,
                )
                ColorSamples(palette.samples())
            }
        }
    }
}

@Composable
private fun ColorSamples(samples: List<ColorSample>) {
    LazyColumn(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(ChernovikSpacing.Space2),
    ) {
        items(samples) { sample ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(ChernovikSpacing.Space3),
            ) {
                Box(
                    modifier = Modifier
                        .size(ChernovikSpacing.Space12)
                        .clip(RoundedCornerShape(ChernovikRadius.RadiusSm))
                        .background(sample.color),
                )
                Text(
                    text = stringResource(sample.label),
                    color = MaterialTheme.colorScheme.onBackground,
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        }
    }
}

private fun ChernovikColors.Palette.samples(): List<ColorSample> = listOf(
    ColorSample(R.string.color_canvas, bgCanvas),
    ColorSample(R.string.color_surface, bgSurface),
    ColorSample(R.string.color_subtle, bgSubtle),
    ColorSample(R.string.color_text_primary, textPrimary),
    ColorSample(R.string.color_text_secondary, textSecondaryStrong),
    ColorSample(R.string.color_accent, accentSolid),
    ColorSample(R.string.color_link, accentPrimaryText),
    ColorSample(R.string.color_success, success),
    ColorSample(R.string.color_warning, warning),
    ColorSample(R.string.color_error, error),
    ColorSample(R.string.color_info, info),
)
