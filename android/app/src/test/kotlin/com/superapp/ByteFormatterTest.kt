package com.superapp

import com.superapp.core.common.ByteFormatter
import org.junit.Assert.assertEquals
import org.junit.Test

class ByteFormatterTest {
    @Test
    fun formatsBytesToGigabytes() {
        val nineGb = 9L * 1024L * 1024L * 1024L
        assertEquals("9.00 GB", ByteFormatter.formatBytes(nineGb))
    }
}
