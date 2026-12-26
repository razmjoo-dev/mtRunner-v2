package com.winlator.cmod.mt5

import java.io.File
import java.security.MessageDigest

/** Writes the `.desktop` file XServerDisplayActivity reads to know which Windows program to start. */
object LaunchEntry {
    /**
     * Shortcut.java unescapes the Exec value twice, so a backslash must be written four times to come
     * back as one. Spaces need no escaping.
     */
    fun escape(windowsPath: String): String = windowsPath.replace("\\", "\\\\\\\\")

    fun content(name: String, windowsPath: String, arguments: String, containerId: Int): String = buildString {
        append("[Desktop Entry]\n")
        append("Name=").append(name.replace('\n', ' ')).append('\n')
        append("Exec=env WINEPREFIX=\"/home/xuser-").append(containerId).append("/.wine\" wine ")
            .append(escape(windowsPath)).append('\n')
        append("Type=Application\n")
        append("container_id:").append(containerId).append('\n')
        if (arguments.isNotBlank()) append("\n[Extra Data]\nexecArgs=").append(arguments.trim()).append('\n')
    }

    /**
     * One stable file per program: the in-session side panel stores per-program settings in it, so an
     * existing file is kept.
     */
    fun write(folder: File, name: String, windowsPath: String, arguments: String, containerId: Int): File {
        val id = MessageDigest.getInstance("SHA-1").digest("$windowsPath|$arguments".toByteArray())
            .take(8).joinToString("") { "%02x".format(it) }
        folder.mkdirs()
        val file = File(folder, "$containerId-$id.desktop")
        if (!file.isFile) file.writeText(content(name, windowsPath, arguments, containerId))
        return file
    }
}
