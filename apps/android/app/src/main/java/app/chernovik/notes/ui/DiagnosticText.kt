package app.chernovik.notes.ui

private const val DIAGNOSTIC_TEXT_PATTERN = "Прототип: русские буквы — Кириллица Ёё Йй. "

internal fun diagnosticText(length: Int): String {
    require(length >= 0) { "Diagnostic text length must not be negative" }
    if (length == 0) return ""
    val repeats = (length + DIAGNOSTIC_TEXT_PATTERN.length - 1) / DIAGNOSTIC_TEXT_PATTERN.length
    return DIAGNOSTIC_TEXT_PATTERN.repeat(repeats).take(length)
}
