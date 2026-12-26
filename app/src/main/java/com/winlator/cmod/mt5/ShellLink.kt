package com.winlator.cmod.mt5

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** The part of a Windows `.lnk` file the launcher needs: what it starts, and with which arguments. */
data class ShellLink(val targetPath: String, val arguments: String) {
    companion object {
        private const val HEADER_SIZE = 0x4C
        private const val MAX_SIZE = 1024 * 1024
        private const val HAS_ID_LIST = 0x01
        private const val HAS_LINK_INFO = 0x02
        private const val HAS_NAME = 0x04
        private const val HAS_RELATIVE_PATH = 0x08
        private const val HAS_WORKING_DIR = 0x10
        private const val HAS_ARGUMENTS = 0x20
        private const val IS_UNICODE = 0x80

        fun parse(file: File): ShellLink? {
            if (!file.isFile || file.length() < HEADER_SIZE || file.length() > MAX_SIZE) return null
            return runCatching { parse(file.readBytes()) }.getOrNull()
        }

        /** Null when the link has no local path. Malformed input throws and [parse] turns that into null. */
        fun parse(bytes: ByteArray): ShellLink? {
            val data = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
            if (data.getInt(0) != HEADER_SIZE) return null
            val flags = data.getInt(0x14)
            var offset = HEADER_SIZE
            if (flags and HAS_ID_LIST != 0) offset += 2 + u16(data, offset)

            var target = ""
            if (flags and HAS_LINK_INFO != 0) {
                val size = data.getInt(offset)
                val headerSize = data.getInt(offset + 4)
                val unicodeOffset = if (headerSize >= 0x24) data.getInt(offset + 0x1C) else 0
                val ansiOffset = data.getInt(offset + 0x10)
                target = when {
                    unicodeOffset > 0 -> utf16z(data, offset + unicodeOffset)
                    ansiOffset > 0 -> ansiz(data, offset + ansiOffset)
                    else -> ""
                }
                offset += size
            }

            val unicode = flags and IS_UNICODE != 0
            var arguments = ""
            for (flag in intArrayOf(HAS_NAME, HAS_RELATIVE_PATH, HAS_WORKING_DIR, HAS_ARGUMENTS)) {
                if (flags and flag == 0) continue
                val count = u16(data, offset)
                val length = if (unicode) count * 2 else count
                if (flag == HAS_ARGUMENTS) {
                    arguments = String(bytes, offset + 2, length, if (unicode) Charsets.UTF_16LE else Charsets.ISO_8859_1)
                }
                offset += 2 + length
            }
            return if (target.isBlank()) null else ShellLink(target, arguments.trim('\u0000', ' '))
        }

        private fun u16(data: ByteBuffer, offset: Int) = data.getShort(offset).toInt() and 0xFFFF

        private fun ansiz(data: ByteBuffer, start: Int): String {
            var end = start
            while (data.get(end) != 0.toByte()) end++
            return String(data.array(), start, end - start, Charsets.ISO_8859_1)
        }

        private fun utf16z(data: ByteBuffer, start: Int): String {
            var end = start
            while (data.getShort(end) != 0.toShort()) end += 2
            return String(data.array(), start, end - start, Charsets.UTF_16LE)
        }
    }
}
