package app.chernovik.notes.store

import org.junit.Assert.assertEquals
import org.junit.Test

class JournalRulesTest {
    @Test
    fun nextSequenceStartsAtOneAndIncreasesMonotonically() {
        assertEquals(1, JournalRules.nextSequence(emptyList()))
        assertEquals(8, JournalRules.nextSequence(listOf(JournalEntry(3, ByteArray(1)), JournalEntry(7, ByteArray(1)))))
    }
}
