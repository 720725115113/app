package com.superapp.core.filemanager

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.superapp.core.common.AppResult
import com.superapp.core.network.CompletedPartDto
import com.superapp.core.network.StorageObjectDto
import com.superapp.core.network.SuperAppApiService
import com.superapp.core.network.UploadCompleteRequestDto
import com.superapp.core.network.UploadInitRequestDto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.InputStream
import java.security.MessageDigest
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class R2UploadCoordinator @Inject constructor(
    private val api: SuperAppApiService,
    private val okHttpClient: OkHttpClient
) {
    suspend fun uploadBytes(
        fileName: String,
        contentType: String,
        category: String,
        bytes: ByteArray,
        folderId: String? = null
    ): AppResult<StorageObjectDto> = withContext(Dispatchers.IO) {
        try {
            val checksum = sha256Hex(bytes)
            val idempotencyKey = "and_up_${UUID.randomUUID()}"
            val initResp = api.initUpload(
                UploadInitRequestDto(
                    fileName = fileName,
                    contentType = contentType,
                    sizeBytes = bytes.size.toLong(),
                    checksumSha256 = checksum,
                    category = category,
                    folderId = folderId,
                    idempotencyKey = idempotencyKey,
                    multipart = bytes.size >= 16 * 1024 * 1024
                )
            )
            val init = initResp.data
                ?: return@withContext AppResult.Error(
                    initResp.error?.code ?: "UPLOAD_INIT_FAILED",
                    initResp.error?.message ?: "Failed to initialize upload"
                )

            if (init.uploadMode == "single" && init.uploadUrl != null) {
                val putReq = Request.Builder()
                    .url(init.uploadUrl!!)
                    .put(bytes.toRequestBody(contentType.toMediaTypeOrNull()))
                    .build()
                okHttpClient.newCall(putReq).execute().use { res ->
                    if (!res.isSuccessful) {
                        return@withContext AppResult.Error("R2_PUT_FAILED", "R2 upload failed: ${res.code}")
                    }
                }
                val completeResp = api.completeUpload(
                    UploadCompleteRequestDto(
                        objectId = init.objectId,
                        reservationId = init.reservationId
                    )
                )
                val obj = completeResp.data
                    ?: return@withContext AppResult.Error("UPLOAD_COMPLETE_FAILED", "Metadata commit failed")
                return@withContext AppResult.Success(obj)
            }

            val partSize = (init.partSizeBytes ?: (8L * 1024L * 1024L)).toInt()
            val completedParts = mutableListOf<CompletedPartDto>()
            for (target in init.partUrls) {
                val start = (target.partNumber - 1) * partSize
                val end = minOf(bytes.size, start + partSize)
                val slice = bytes.copyOfRange(start, end)
                val partReq = Request.Builder()
                    .url(target.uploadUrl)
                    .put(slice.toRequestBody("application/octet-stream".toMediaTypeOrNull()))
                    .build()
                okHttpClient.newCall(partReq).execute().use { res ->
                    if (!res.isSuccessful) {
                        return@withContext AppResult.Error("R2_PART_FAILED", "Part ${target.partNumber} failed: ${res.code}")
                    }
                    val etag = res.header("ETag")?.replace("\"", "") ?: ""
                    completedParts += CompletedPartDto(partNumber = target.partNumber, etag = etag)
                }
            }

            val completeResp = api.completeUpload(
                UploadCompleteRequestDto(
                    objectId = init.objectId,
                    reservationId = init.reservationId,
                    multipartUploadId = init.multipartUploadId,
                    parts = completedParts
                )
            )
            val obj = completeResp.data
                ?: return@withContext AppResult.Error("UPLOAD_COMPLETE_FAILED", "Multipart commit failed")
            AppResult.Success(obj)
        } catch (t: Throwable) {
            AppResult.Error("UPLOAD_EXCEPTION", t.message ?: "Unexpected upload failure", t)
        }
    }

    suspend fun uploadUri(
        context: Context,
        uri: Uri,
        category: String = "document",
        folderId: String? = null
    ): AppResult<StorageObjectDto> = withContext(Dispatchers.IO) {
        try {
            val resolver = context.contentResolver
            val mimeType = resolver.getType(uri) ?: "application/octet-stream"
            val fileName = resolveFileName(context, uri)
            val bytes = resolver.openInputStream(uri)?.use { it.readBytes() }
                ?: return@withContext AppResult.Error("READ_FAILED", "Could not read selected file")
            val resolvedCategory = when {
                category != "auto" -> category
                mimeType.startsWith("image/") -> "image"
                mimeType.startsWith("video/") -> "video"
                mimeType.startsWith("audio/") -> "music"
                else -> "document"
            }
            uploadBytes(
                fileName = fileName,
                contentType = mimeType,
                category = resolvedCategory,
                bytes = bytes,
                folderId = folderId
            )
        } catch (t: Throwable) {
            AppResult.Error("URI_UPLOAD_FAILED", t.message ?: "Failed to upload selected file", t)
        }
    }

    private fun resolveFileName(context: Context, uri: Uri): String {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val name = cursor.getString(idx)
                        if (!name.isNullOrBlank()) return name
                    }
                }
            }
        return "attachment_${System.currentTimeMillis()}"
    }

    fun sha256Hex(stream: InputStream): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(8192)
        var read = stream.read(buf)
        while (read > 0) {
            digest.update(buf, 0, read)
            read = stream.read(buf)
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }
}
