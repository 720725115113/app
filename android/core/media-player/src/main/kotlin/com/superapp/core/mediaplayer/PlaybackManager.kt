package com.superapp.core.mediaplayer

import android.content.Context
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Dual-mode Media3 player supporting Direct HTTP Range MP4/MP3 streaming
 * as well as adaptive HLS playlists (.m3u8).
 */
@Singleton
class PlaybackManager @Inject constructor(
    @ApplicationContext private val context: Context
) {
    val player: ExoPlayer by lazy {
        val audioAttrs = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()
        ExoPlayer.Builder(context)
            .setAudioAttributes(audioAttrs, true)
            .setHandleAudioBecomingNoisy(true)
            .build()
    }

    fun playDirectRangeOrHls(
        title: String,
        artist: String?,
        directUrl: String?,
        hlsMasterUrl: String?
    ) {
        val targetUri = hlsMasterUrl ?: directUrl ?: return
        val item = MediaItem.Builder()
            .setUri(targetUri)
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(title)
                    .setArtist(artist)
                    .build()
            )
            .build()
        player.setMediaItem(item)
        player.prepare()
        player.play()
    }

    fun setRepeatAll(enabled: Boolean) {
        player.repeatMode = if (enabled) Player.REPEAT_MODE_ALL else Player.REPEAT_MODE_OFF
    }

    fun setShuffle(enabled: Boolean) {
        player.shuffleModeEnabled = enabled
    }
}
