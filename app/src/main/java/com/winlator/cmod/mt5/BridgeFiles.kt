package com.winlator.cmod.mt5

import java.io.File
import java.io.RandomAccessFile
import java.nio.charset.Charset
import java.util.concurrent.atomic.AtomicInteger

/** What the trading page asked MetaTrader to log in with. */
data class Login(val account: String, val password: String, val server: String)

/**
 * The files the app and the expert advisor talk through, inside a terminal that runs with /portable:
 * requests in `MQL5/Files/bridge/in`, answers and `live.json` in `out`.
 */
class BridgeFiles(private val terminal: File) {
    private val bridge = File(terminal, "MQL5/Files/bridge")
    val requests = File(bridge, "in")
    val answers = File(bridge, "out")
    val live = File(answers, "live.json")
    private val next = AtomicInteger((System.currentTimeMillis() / 1000 % 50_000_000).toInt())

    /** Empties what an earlier run left: an old request must not be run, nor an old answer be read. */
    fun clear() {
        for (folder in listOf(requests, answers)) {
            folder.mkdirs()
            folder.listFiles()?.forEach { it.delete() }
        }
    }

    /** Hands a request over whole, by renaming it into place; returns its number. */
    fun post(text: String): String {
        val id = "%08d".format(java.util.Locale.ROOT, next.incrementAndGet())
        val part = File(requests, "$id.tmp")
        part.writeText(text)
        if (part.renameTo(File(requests, "$id.req"))) return id
        part.delete()
        return ""
    }

    /** An answer is read once. */
    fun takeAnswer(id: String): ByteArray? {
        if (!ID.matches(id)) return null
        val file = File(answers, "$id.res")
        return if (file.isFile) file.readBytes().also { file.delete() } else null
    }

    /**
     * Puts the expert advisor and the symbol its chart shows into the terminal; returns that symbol.
     * [asset] opens a file of the app's `mt5bridge` folder.
     */
    fun install(asset: (String) -> ByteArray, hostFiles: List<String>): String {
        for (name in listOf("PhoneBridge.ex5", "PhoneBridge.mq5")) {
            val file = File(terminal, "MQL5/Experts/$name")
            val content = asset(name)
            if (!file.isFile || !file.readBytes().contentEquals(content)) {
                file.parentFile!!.mkdirs()
                file.writeBytes(content)
            }
        }
        val symbols = File(terminal, "Bases/symbols.custom.dat")
        if (symbols.isFile) {
            // Symbols of the user's own are left alone; MetaTrader then opens its default chart.
            return if (File(terminal, "Bases/Custom/history/$HOST_SYMBOL").isDirectory) HOST_SYMBOL else ""
        }
        for (name in hostFiles) File(terminal, name).apply { parentFile!!.mkdirs() }.writeBytes(asset(name))
        return HOST_SYMBOL
    }

    companion object {
        const val HOST_SYMBOL = "BRIDGE"
        private val ID = Regex("\\d{8}")

        /** The start-up settings MetaTrader reads once. It can hold the password: delete it when MetaTrader is up. */
        fun startConfig(login: Login, symbol: String): String {
            fun line(name: String, value: String) = if (value.isEmpty()) "" else "$name=${value.replace(Regex("[\\r\\n]+"), "")}\r\n"
            return "[Common]\r\n" + line("Login", login.account) + line("Password", login.password) + line("Server", login.server) +
                "KeepPrivate=1\r\nNewsEnable=0\r\n" +
                "[Experts]\r\nEnabled=1\r\nAllowLiveTrading=1\r\nAllowDllImport=0\r\nAccount=0\r\nProfile=0\r\n" +
                "[StartUp]\r\nExpert=PhoneBridge\r\n" + line("Symbol", symbol) + "Period=H1\r\n"
        }
    }
}

/** The end of MetaTrader's own journal, from where it stood when this was made. */
class Journal(terminal: File) {
    private val folder = File(terminal, "logs")
    private val sizes = files().associate { it.name to it.length() }

    private fun files() = folder.listFiles { file -> DAY.matches(file.name) }?.sortedBy { it.name }.orEmpty()

    /** The latest lines on the network and the start, without their codes. */
    fun lines(most: Int = 12): List<String> = files().flatMap { file ->
        val from = sizes[file.name] ?: 0
        val size = (file.length() - from).coerceIn(0, MOST_BYTES).toInt() and 1.inv()
        if (size == 0) return@flatMap emptyList()
        val bytes = ByteArray(size)
        val read = RandomAccessFile(file, "r").use {
            it.seek(file.length() / 2 * 2 - size)
            it.read(bytes)
        }
        String(bytes, 0, read.coerceAtLeast(0), UTF_16LE).removePrefix("\uFEFF").lines()
    }.mapNotNull { line ->
        val parts = line.split('\t')
        if (parts.size < 5 || parts[3] !in SOURCES) null else "${parts[2].substringBefore('.')} ${parts.drop(4).joinToString(" ")}"
    }.takeLast(most)

    private companion object {
        val DAY = Regex("\\d{8}\\.log")
        val UTF_16LE: Charset = Charsets.UTF_16LE
        val SOURCES = setOf("Network", "Startup", "Experts", "LiveUpdate")
        const val MOST_BYTES = 200_000L
    }
}
