package com.superapp.core.designsystem

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val DarkColors = darkColorScheme(
    primary = Color(0xFF4FA3FF),
    secondary = Color(0xFF38D9A9),
    tertiary = Color(0xFFFFB74D),
    background = Color(0xFF0A0F1A),
    surface = Color(0xFF121A2A)
)

private val LightColors = lightColorScheme(
    primary = Color(0xFF005AC1),
    secondary = Color(0xFF006D5B),
    tertiary = Color(0xFF9C4100),
    background = Color(0xFFF8FAFF),
    surface = Color(0xFFFFFFFF)
)

@Composable
fun SuperAppTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content
    )
}
