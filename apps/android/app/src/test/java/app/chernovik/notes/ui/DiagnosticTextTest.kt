package app.chernovik.notes.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class DiagnosticTextTest {
    @Test
    fun createsExactlyTheRequestedDiagnosticTextLength() {
        assertEquals(20_000, diagnosticText(20_000).length)
        assertEquals(50_000, diagnosticText(50_000).length)
        assertEquals(0, diagnosticText(0).length)
    }
}
