package com.superapp.core.designsystem

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color

object WhatsAppColors {
    val TealDark = Color(0xFF008069)
    val Green = Color(0xFF25D366)
    val GreenSoft = Color(0xFFD9FDD3)
    val ChatWallpaper = Color(0xFFEFEAE2)
    val IncomingBubble = Color(0xFFFFFFFF)
    val OutgoingBubble = Color(0xFFD9FDD3)
    val BlueTick = Color(0xFF53BDEB)
    val GrayTick = Color(0xFF667781)
    val TextPrimary = Color(0xFF000000)
    val TextSecondary = Color(0xFF3B4A54)
    val SurfaceWhite = Color(0xFFFFFFFF)
    val BackgroundLight = Color(0xFFF7F8FA)
    val Divider = Color(0xFFE9EDEF)
    val UnreadBadge = Color(0xFF25D366)
    val ChipSelected = Color(0xFFD9FDD3)
    val ChipUnselected = Color(0xFFF0F2F5)
    val DangerRed = Color(0xFFD92D20)
}

private val WhatsAppLightColors = lightColorScheme(
    primary = WhatsAppColors.TealDark,
    onPrimary = Color.White,
    primaryContainer = WhatsAppColors.GreenSoft,
    onPrimaryContainer = Color.Black,
    secondary = WhatsAppColors.Green,
    onSecondary = Color.White,
    secondaryContainer = WhatsAppColors.ChipSelected,
    onSecondaryContainer = Color.Black,
    tertiary = Color(0xFF027EB5),
    onTertiary = Color.White,
    background = WhatsAppColors.SurfaceWhite,
    onBackground = Color.Black,
    surface = WhatsAppColors.SurfaceWhite,
    onSurface = Color.Black,
    surfaceVariant = WhatsAppColors.ChipUnselected,
    onSurfaceVariant = Color.Black,
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color(0xFFF8FAFC),
    surfaceContainer = WhatsAppColors.ChipUnselected,
    surfaceContainerHigh = Color(0xFFE9EDEF),
    surfaceContainerHighest = Color(0xFFDDE3E7),
    outline = Color(0xFF54656F),
    outlineVariant = WhatsAppColors.Divider,
    error = WhatsAppColors.DangerRed,
    onError = Color.White
)

@Composable
fun SuperAppTheme(
    darkTheme: Boolean = false,
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = WhatsAppLightColors
    ) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = WhatsAppColors.SurfaceWhite,
            contentColor = Color.Black,
            content = content
        )
    }
}
