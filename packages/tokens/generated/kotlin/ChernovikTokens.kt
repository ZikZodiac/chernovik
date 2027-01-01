package app.chernovik.notes.ui.tokens

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

object ChernovikColors {
    data class Palette(
        val bgCanvas: Color,
        val bgSurface: Color,
        val bgSubtle: Color,
        val bgNavigation: Color,
        val bgList: Color,
        val bgEditor: Color,
        val navItemSelected: Color,
        val cardHover: Color,
        val cardPressed: Color,
        val textPrimary: Color,
        val textSecondary: Color,
        val textSecondaryStrong: Color,
        val accentPrimary: Color,
        val accentPrimaryText: Color,
        val accentHover: Color,
        val accentHoverText: Color,
        val accentMuted: Color,
        val searchHighlightBg: Color,
        val searchHighlightText: Color,
        val accentSolid: Color,
        val accentSolidHover: Color,
        val accentSolidPressed: Color,
        val borderSubtle: Color,
        val borderControl: Color,
        val textOnAccent: Color,
        val success: Color,
        val successMuted: Color,
        val warning: Color,
        val warningMuted: Color,
        val error: Color,
        val errorMuted: Color,
        val info: Color,
        val infoMuted: Color,
        val tagRed: Color,
        val tagOrange: Color,
        val tagYellow: Color,
        val tagGreen: Color,
        val tagBlue: Color,
        val tagPurple: Color,
        val tagPink: Color,
        val tagTeal: Color
    )

    val light = Palette(
        bgCanvas = Color(0xFFFAF9F6),
        bgSurface = Color(0xFFFFFFFF),
        bgSubtle = Color(0xFFF0EEE9),
        bgNavigation = Color(0xFFF6F1EB),
        bgList = Color(0xFFFBF6EF),
        bgEditor = Color(0xFFFAF6F1),
        navItemSelected = Color(0xFFF8D3CA),
        cardHover = Color(0xFFFAECE5),
        cardPressed = Color(0xFFF9E2DB),
        textPrimary = Color(0xFF242321),
        textSecondary = Color(0xFF6B6862),
        textSecondaryStrong = Color(0xFF6D6B66),
        accentPrimary = Color(0xFFE54E50),
        accentPrimaryText = Color(0xFFCE262A),
        accentHover = Color(0xFFC94145),
        accentHoverText = Color(0xFFC3373C),
        accentMuted = Color(0xFFFBE8E5),
        searchHighlightBg = Color(0xFFFFE4A3),
        searchHighlightText = Color(0xFF242321),
        accentSolid = Color(0xFFC94145),
        accentSolidHover = Color(0xFFB53A3E),
        accentSolidPressed = Color(0xFFA93337),
        borderSubtle = Color(0xFFE5E1DA),
        borderControl = Color(0xFF85817A),
        textOnAccent = Color(0xFFFFFFFF),
        success = Color(0xFF1E7040),
        successMuted = Color(0xFFE6F4EC),
        warning = Color(0xFF8F5409),
        warningMuted = Color(0xFFFFF2D8),
        error = Color(0xFFBF2F2F),
        errorMuted = Color(0xFFFCE8E7),
        info = Color(0xFF2D6C92),
        infoMuted = Color(0xFFE7F2F8),
        tagRed = Color(0xFF9E3030),
        tagOrange = Color(0xFF9A4A00),
        tagYellow = Color(0xFF805D00),
        tagGreen = Color(0xFF267442),
        tagBlue = Color(0xFF285D9B),
        tagPurple = Color(0xFF693F9E),
        tagPink = Color(0xFFA13669),
        tagTeal = Color(0xFF176C68),
    )

    val dark = Palette(
        bgCanvas = Color(0xFF1D1D1B),
        bgSurface = Color(0xFF272724),
        bgSubtle = Color(0xFF32322E),
        bgNavigation = Color(0xFF1E1D1B),
        bgList = Color(0xFF1A1917),
        bgEditor = Color(0xFF191916),
        navItemSelected = Color(0xFF552D2A),
        cardHover = Color(0xFF232220),
        cardPressed = Color(0xFF2B2B28),
        textPrimary = Color(0xFFEAE9E4),
        textSecondary = Color(0xFFA3A199),
        textSecondaryStrong = Color(0xFF9C9A92),
        accentPrimary = Color(0xFFE54E50),
        accentPrimaryText = Color(0xFFE9797A),
        accentHover = Color(0xFFF06B6D),
        accentHoverText = Color(0xFFF17375),
        accentMuted = Color(0xFF4A2A29),
        searchHighlightBg = Color(0xFF5A4425),
        searchHighlightText = Color(0xFFEAE9E4),
        accentSolid = Color(0xFFC94145),
        accentSolidHover = Color(0xFFB53A3E),
        accentSolidPressed = Color(0xFFA93337),
        borderSubtle = Color(0xFF3A3935),
        borderControl = Color(0xFF807D76),
        textOnAccent = Color(0xFFFFFFFF),
        success = Color(0xFF55B87A),
        successMuted = Color(0xFF243B2F),
        warning = Color(0xFFE6A94A),
        warningMuted = Color(0xFF44351F),
        error = Color(0xFFF1786B),
        errorMuted = Color(0xFF4A2929),
        info = Color(0xFF69A8D1),
        infoMuted = Color(0xFF263B49),
        tagRed = Color(0xFFFF8A80),
        tagOrange = Color(0xFFFFB66D),
        tagYellow = Color(0xFFFFE17A),
        tagGreen = Color(0xFF77D88B),
        tagBlue = Color(0xFF83B5FF),
        tagPurple = Color(0xFFC5A0FF),
        tagPink = Color(0xFFFF98C6),
        tagTeal = Color(0xFF6FD4CA),
    )
}

object ChernovikTagColorPalette {
    data class Entry(val canonical: String, val light: Color, val dark: Color)

    val entries = listOf(
        Entry("#E55353", Color(0xFF9E3030), Color(0xFFFF8A80)),
        Entry("#E58A3A", Color(0xFF9A4A00), Color(0xFFFFB66D)),
        Entry("#D6B33D", Color(0xFF805D00), Color(0xFFFFE17A)),
        Entry("#58A66C", Color(0xFF267442), Color(0xFF77D88B)),
        Entry("#5689CC", Color(0xFF285D9B), Color(0xFF83B5FF)),
        Entry("#9270C7", Color(0xFF693F9E), Color(0xFFC5A0FF)),
        Entry("#D86D9B", Color(0xFFA13669), Color(0xFFFF98C6)),
        Entry("#42A79F", Color(0xFF176C68), Color(0xFF6FD4CA)),
    )
}

object ChernovikSpacing {
    val Space1 = 4.dp
    val Space2 = 8.dp
    val Space3 = 12.dp
    val Space4 = 16.dp
    val Space6 = 24.dp
    val Space8 = 32.dp
    val Space10 = 40.dp
    val Space12 = 48.dp
    val HeaderHeight = 52.dp
    val HeaderPaddingTop = 8.dp
    val HeaderControlSize = 36.dp
    val Space16 = 64.dp
    val SaveStatusCompactBreakpoint = 384.dp
    val EditorContentMaxWidth = 760.dp
    val EditorListMarkerWidth = 36.dp
    val EditorHeadingBefore = 32.dp
    val EditorHeadingAfter = 8.dp
    val EditorSubheadingBefore = 24.dp
    val EditorSubheadingAfter = 8.dp
    val EditorListBlockSpacing = 16.dp
    val EditorCodeBlockPadding = 8.dp
}

object ChernovikRadius {
    val RadiusXs = 4.dp
    val RadiusSm = 6.dp
    val RadiusMd = 9.dp
    val RadiusLg = 12.dp
    val RadiusFull = 999.dp
}

object ChernovikStroke {
    val Hairline = 1.dp
    val SelectionIndicator = 3.dp
}

object ChernovikOpacity {
    const val DialogBackdrop = 0.32f
    const val FadeEnd = 0.01f
    const val Hidden = 0f
}

object ChernovikLayer {
    const val RetainedContent = 1
    const val Overlay = 2
    const val Notification = 3
}

object ChernovikFont {
    const val Sans = "Inter"
    const val Mono = "JetBrains Mono"
    const val FallbackSans = "sans-serif"
    const val FallbackMono = "monospace"
    const val SansWeightRange = "100 900"
    const val MonoWeightRange = "100 800"
}

object ChernovikType {
    val H1Size = 30.sp
    val H1LineHeight = 37.5.sp
    val H2Size = 24.sp
    val H2LineHeight = 31.2.sp
    val H3Size = 19.sp
    val H3LineHeight = 25.65.sp
    val H4Size = 18.sp
    val H4LineHeight = 27.sp
    val H56Size = 16.sp
    val H56LineHeight = 25.6.sp
    val BodySize = 16.sp
    val BodyLineHeight = 25.6.sp
    val BodySmallSize = 14.sp
    val BodySmallLineHeight = 21.sp
    val CaptionSize = 12.sp
    val CaptionLineHeight = 16.8.sp
    val CodeSize = 14.sp
    val CodeLineHeight = 21.sp
}

object ChernovikMotion {
    const val HoverMillis = 100
    const val PanelMillis = 200
    const val EditorMillis = 220
    const val SearchOpenMillis = 240
    const val SearchCloseMillis = 190
    const val SearchContentDelayMillis = 50
    val easing = CubicBezierEasing(0.2f, 0f, 0f, 1f)
    val easingLinear = LinearEasing
    val easingEmphasized = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)
}
