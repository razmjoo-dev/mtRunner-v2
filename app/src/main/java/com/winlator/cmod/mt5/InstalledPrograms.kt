package com.winlator.cmod.mt5

import java.io.File
import java.util.Locale

enum class ProgramKind { TERMINAL, EDITOR, OTHER, UNINSTALLER }

data class InstalledProgram(
    val containerId: Int,
    val name: String,
    val exe: File,
    val windowsPath: String,
    val arguments: String,
    val kind: ProgramKind,
    /** Folder holding MQL5, logs and config. Only set for MetaTrader programs. */
    val dataFolder: File?,
) {
    val folder: File get() = exe.parentFile!!
    val windowsFolder: String get() = windowsPath.substringBeforeLast('\\')
    val key: String get() = "$containerId|${windowsPath.lowercase(Locale.ROOT)}|$arguments"
}

/**
 * Lists the programs installed in one Wine prefix. Installers register themselves with `.lnk` files on
 * the desktop and in the Start menu, so those come first; Program Files is then checked for programs
 * without a link (for example a copied, portable MetaTrader folder).
 */
class InstalledPrograms(private val containerId: Int, private val prefix: File, private val drives: Map<Char, File> = emptyMap()) {
    private val driveC = File(prefix, "drive_c")

    fun scan(): List<InstalledProgram> {
        val found = LinkedHashMap<String, InstalledProgram>()
        for (dir in linkDirs()) {
            dir.walkTopDown().maxDepth(6).filter { it.isFile && it.extension.equals("lnk", true) }.sorted().forEach { lnk ->
                val link = ShellLink.parse(lnk) ?: return@forEach
                if (!link.targetPath.endsWith(".exe", true)) return@forEach
                val exe = resolve(link.targetPath) ?: return@forEach
                if (exe.startsWith(File(driveC, "windows"))) return@forEach
                val program = create(lnk.nameWithoutExtension, exe, link.arguments)
                found.putIfAbsent(program.key, program)
            }
        }

        val linkedFolders = found.values.map { it.folder }.toSet()
        for (root in listOf("Program Files", "Program Files (x86)")) {
            File(driveC, root).listFiles { f -> f.isDirectory && f.name.lowercase(Locale.ROOT) !in WINE_FOLDERS }.orEmpty().sorted().forEach { folder ->
                if (folder !in linkedFolders) unlinkedPrograms(folder).forEach { found.putIfAbsent(it.key, it) }
            }
        }
        return found.values.sortedWith(compareBy({ it.kind }, { it.name.lowercase(Locale.ROOT) }))
    }

    /** Maps `C:\Dir\File` to a file, ignoring case like Windows does. Null when it does not exist. */
    fun resolve(windowsPath: String): File? {
        if (windowsPath.length < 3 || windowsPath[1] != ':') return null
        val letter = windowsPath[0].uppercaseChar()
        var current = if (letter == 'C') driveC else drives[letter] ?: return null
        for (part in windowsPath.substring(2).split('\\', '/')) {
            if (part.isEmpty() || part == ".") continue
            if (part == "..") return null
            val exact = File(current, part)
            current = if (exact.exists()) exact
            else current.listFiles { f -> f.name.equals(part, true) }?.firstOrNull() ?: return null
        }
        return current.takeIf { it.isFile }
    }

    fun toWindowsPath(file: File): String {
        val inC = file.relativeToOrNull(driveC)?.path?.takeUnless { it.startsWith("..") }
        if (inC != null) return "C:\\" + inC.replace('/', '\\')
        for ((letter, root) in drives) {
            val path = file.relativeToOrNull(root)?.path?.takeUnless { it.startsWith("..") } ?: continue
            return "$letter:\\" + path.replace('/', '\\')
        }
        return "Z:" + file.path.replace('/', '\\')
    }

    private fun linkDirs(): List<File> {
        val users = File(driveC, "users").listFiles { f -> f.isDirectory }.orEmpty().sorted()
        val desktops = users.map { File(it, "Desktop") }
        val menus = users.map { File(it, "AppData/Roaming/Microsoft/Windows/Start Menu") } +
            File(driveC, "ProgramData/Microsoft/Windows/Start Menu")
        // users/xuser and its alias can be the same folder.
        return (desktops + menus).filter { it.isDirectory }.distinctBy { it.canonicalPath }
    }

    private fun unlinkedPrograms(folder: File): List<InstalledProgram> {
        val executables = folder.listFiles { f -> f.isFile && f.extension.equals("exe", true) }.orEmpty()
        val metaTrader = executables.filter { kindOf(it.name) in setOf(ProgramKind.TERMINAL, ProgramKind.EDITOR) }
        if (metaTrader.isNotEmpty()) {
            return metaTrader.map { create(if (kindOf(it.name) == ProgramKind.TERMINAL) folder.name else "MetaEditor", it, "") }
        }
        val main = executables.filter { kindOf(it.name) == ProgramKind.OTHER }.maxByOrNull { it.length() } ?: return emptyList()
        return listOf(create(folder.name, main, ""))
    }

    private fun create(name: String, exe: File, arguments: String): InstalledProgram {
        val kind = if (name.startsWith("uninstall", true)) ProgramKind.UNINSTALLER else kindOf(exe.name)
        val dataFolder = if (kind == ProgramKind.TERMINAL || kind == ProgramKind.EDITOR) dataFolderOf(exe.parentFile!!) else null
        return InstalledProgram(containerId, name, exe, toWindowsPath(exe), arguments, kind, dataFolder)
    }

    /**
     * MetaTrader keeps MQL5 next to the program when it may write there, otherwise under
     * AppData\Roaming\MetaQuotes\Terminal\<id>, where origin.txt names the install folder.
     */
    private fun dataFolderOf(installFolder: File): File {
        // Looked for first: the install folder has an MQL5 folder too once the hidden terminal ran there.
        val origin = toWindowsPath(installFolder)
        return File(driveC, "users").listFiles().orEmpty().asSequence()
            .flatMap { File(it, "AppData/Roaming/MetaQuotes/Terminal").listFiles().orEmpty().asSequence() }
            .firstOrNull { File(it, "MQL5").isDirectory && readOrigin(File(it, "origin.txt")).equals(origin, true) }
            ?: installFolder
    }

    private fun readOrigin(file: File): String? =
        if (file.isFile && file.length() < 4096) file.readText(Charsets.UTF_16).trim().trimEnd('\\') else null

    companion object {
        // Created by Wine itself in every prefix.
        private val WINE_FOLDERS = setOf("common files", "internet explorer", "windows media player", "windows nt", "windows defender")

        fun kindOf(exeName: String): ProgramKind {
            val name = exeName.lowercase(Locale.ROOT)
            return when {
                name == "terminal64.exe" || name == "terminal.exe" -> ProgramKind.TERMINAL
                name == "metaeditor64.exe" || name == "metaeditor.exe" -> ProgramKind.EDITOR
                name.startsWith("unins") -> ProgramKind.UNINSTALLER
                else -> ProgramKind.OTHER
            }
        }
    }
}
