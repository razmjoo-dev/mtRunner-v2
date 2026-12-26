package com.winlator.cmod.mt5

import java.io.File
import java.io.InputStream
import java.io.OutputStream

/** Checks and naming for the installer the user picks from phone storage. */
object InstallerFile {
    enum class Type { EXE, MSI }

    /** Decides by content: files from messengers and browsers often have a wrong or missing extension. */
    fun typeOf(head: ByteArray): Type? = when {
        head.size >= 2 && head[0] == 'M'.code.toByte() && head[1] == 'Z'.code.toByte() -> Type.EXE
        head.size >= 8 && MSI_MAGIC.indices.all { head[it] == MSI_MAGIC[it] } -> Type.MSI
        else -> null
    }

    /**
     * A name that is safe in a Wine command line: ASCII, no spaces or quotes, with the extension that
     * matches the content.
     */
    fun safeName(displayName: String?, type: Type): String {
        val base = (displayName ?: "").substringAfterLast('/').substringAfterLast('\\')
            .let { if (it.endsWith(".exe", true) || it.endsWith(".msi", true)) it.dropLast(4) else it }
            .replace(Regex("[^A-Za-z0-9._-]+"), "_").trim('_', '.', '-').take(60)
        return base.ifEmpty { "installer" } + if (type == Type.EXE) ".exe" else ".msi"
    }

    /** Copies [input] to [folder]; returns null when it is not a Windows installer. */
    fun import(input: InputStream, displayName: String?, folder: File, onProgress: (Long) -> Unit = {}): File? {
        val head = ByteArray(8)
        var filled = 0
        while (filled < head.size) {
            val n = input.read(head, filled, head.size - filled)
            if (n < 0) break
            filled += n
        }
        val type = typeOf(head.copyOf(filled)) ?: return null
        if (!folder.isDirectory && !folder.mkdirs()) throw java.io.IOException("Cannot create $folder")
        val target = File(folder, safeName(displayName, type))
        val partial = File(folder, target.name + ".part")
        try {
            partial.outputStream().use { out ->
                out.write(head, 0, filled)
                copy(input, out, filled.toLong(), onProgress)
            }
            if (target.exists()) target.delete()
            if (!partial.renameTo(target)) throw java.io.IOException("Cannot create $target")
        } finally {
            partial.delete()
        }
        return target
    }

    private fun copy(input: InputStream, out: OutputStream, start: Long, onProgress: (Long) -> Unit) {
        val buffer = ByteArray(256 * 1024)
        var total = start
        while (true) {
            val n = input.read(buffer)
            if (n < 0) return
            out.write(buffer, 0, n)
            total += n
            onProgress(total)
        }
    }

    private val MSI_MAGIC = intArrayOf(0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1).map { it.toByte() }.toByteArray()
}
