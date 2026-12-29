package com.winlator.cmod.mt5

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import java.io.File

/** Saves a picture the trading page made, where the phone's gallery finds it. */
object Pictures {
    private const val FOLDER = "mtRunner"

    /** Returns where the file went, or "" when it could not be written. Called off the main thread. */
    fun save(context: Context, name: String, base64: String): String {
        val bytes = try {
            Base64.decode(base64.substringAfter(','), Base64.DEFAULT)
        } catch (e: IllegalArgumentException) {
            return ""
        }
        val file = name.replace(Regex("[^A-Za-z0-9._-]"), "_")
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, file)
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                    put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/$FOLDER")
                }
                val resolver = context.contentResolver
                val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return ""
                resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: return ""
                "${Environment.DIRECTORY_PICTURES}/$FOLDER/$file"
            } else {
                // Before Android 10 the gallery's own folders need a permission; the app's folder on the card does not.
                val folder = File(context.getExternalFilesDir(Environment.DIRECTORY_PICTURES), FOLDER).apply { mkdirs() }
                File(folder, file).also { it.writeBytes(bytes) }.path
            }
        } catch (e: Exception) {
            ""
        }
    }
}
