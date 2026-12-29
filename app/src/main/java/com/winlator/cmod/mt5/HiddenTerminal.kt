package com.winlator.cmod.mt5

import android.annotation.SuppressLint
import android.content.Context
import android.os.FileObserver
import android.util.Log
import com.winlator.cmod.container.Container
import com.winlator.cmod.container.ContainerManager
import com.winlator.cmod.contents.ContentsManager
import com.winlator.cmod.core.ContainerSessionGate
import com.winlator.cmod.core.EnvVars
import com.winlator.cmod.core.ProcessHelper
import com.winlator.cmod.core.WineInfo
import com.winlator.cmod.core.WineUtils
import com.winlator.cmod.services.NotificationService
import com.winlator.cmod.xenvironment.ImageFs
import com.winlator.cmod.xenvironment.XEnvironment
import com.winlator.cmod.xenvironment.components.GuestProgramLauncherComponent
import androidx.preference.PreferenceManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * MetaTrader with no window at all, for the trading page: Wine runs with its "null" display driver, so
 * there is no X server and nothing to show. It belongs to the app's process, not to a screen.
 */
@SuppressLint("StaticFieldLeak") // Only the application context is kept.
object HiddenTerminal {
    interface Listener {
        fun onState(json: String)
        fun onLive(json: String)
        fun onAnswer(id: String)
    }

    private const val TAG = "HiddenTerminal"
    private const val PREF_TERMINAL = "mt5_trade_terminal"
    private const val PREF_LOGIN = "mt5_trade_login"
    private const val PREF_SERVER = "mt5_trade_server"
    /** The first start on a phone translates all of MetaTrader's code. */
    private const val START_LIMIT_MS = 300_000L

    private enum class Phase { STOPPED, STARTING, RUNNING }

    private class Session(val container: Container, val files: BridgeFiles, val config: File, val journal: Journal) {
        val startedAt = System.currentTimeMillis()
        var environment: XEnvironment? = null
        var observer: FileObserver? = null
        var watch: ScheduledFuture<*>? = null
        var lastLive = ""
        var ended = false
    }

    // Everything below is changed on this one thread.
    private val worker = Executors.newSingleThreadScheduledExecutor { Thread(it, "HiddenTerminal") }
    @Volatile private var phase = Phase.STOPPED
    @Volatile private var session: Session? = null
    @Volatile private var problem = ""
    @Volatile private var journal: List<String> = emptyList()
    @Volatile private var terminals: List<InstalledProgram> = emptyList()
    @Volatile var listener: Listener? = null

    @JvmStatic
    val isActive: Boolean get() = phase != Phase.STOPPED

    /** Looks for installed terminals and tells the page. */
    fun refresh(context: Context) {
        val app = context.applicationContext
        worker.execute {
            terminals = ContainerManager(app).containers.flatMap { container ->
                runCatching { Mt5Runtime.programs(container) }.getOrDefault(emptyList())
            }.filter { it.kind == ProgramKind.TERMINAL && it.exe.name.equals("terminal64.exe", true) }.distinctBy { it.exe.path }
            // Left behind when the app was closed while MetaTrader started: it can hold the password.
            if (phase == Phase.STOPPED) terminals.forEach { File(it.exe.path.substringBefore("/drive_c/") + "/drive_c/mt5/start.ini").delete() }
            tell(app)
            session?.lastLive?.takeIf { it.isNotEmpty() }?.let { listener?.onLive(it) }
        }
    }

    fun state(context: Context): String {
        val prefs = PreferenceManager.getDefaultSharedPreferences(context)
        return JSONObject()
            .put("phase", phase.name.lowercase())
            .put("terminals", JSONArray(terminals.map { JSONObject().put("key", it.key).put("name", it.name).put("path", it.windowsPath) }))
            .put("terminal", prefs.getString(PREF_TERMINAL, "").orEmpty().takeIf { key -> terminals.any { it.key == key } } ?: "")
            .put("login", prefs.getString(PREF_LOGIN, ""))
            .put("server", prefs.getString(PREF_SERVER, ""))
            .put("problem", problem)
            .put("journal", JSONArray(journal))
            .toString()
    }

    private fun tell(context: Context) = listener?.onState(state(context))

    fun post(text: String): String = session?.takeIf { phase == Phase.RUNNING }?.files?.let { files ->
        runCatching { files.post(text) }.onFailure { Log.e(TAG, "Request not written", it) }.getOrNull()
    } ?: ""

    fun answer(id: String): ByteArray? = session?.files?.takeAnswer(id)

    fun start(context: Context, terminalKey: String, login: Login) {
        val app = context.applicationContext
        worker.execute {
            if (phase != Phase.STOPPED) return@execute
            problem = ""
            journal = emptyList()
            val program = terminals.find { it.key == terminalKey }
            val container = program?.let { ContainerManager(app).getContainerById(it.containerId) }
            if (program == null || container == null) return@execute fail(app, "no_terminal")
            if (!ContainerSessionGate.start(container.id)) return@execute fail(app, "busy")
            PreferenceManager.getDefaultSharedPreferences(app).edit()
                .putString(PREF_TERMINAL, terminalKey).putString(PREF_LOGIN, login.account).putString(PREF_SERVER, login.server).apply()
            phase = Phase.STARTING
            val files = BridgeFiles(program.folder)
            val config = File(Mt5Runtime.prefixOf(container), "drive_c/mt5/start.ini")
            val started = Session(container, files, config, Journal(program.folder))
            session = started
            tell(app)
            try {
                NotificationService.holdCpu(app)
                files.clear()
                val symbol = files.install({ name -> app.assets.open("mt5bridge/$name").use { it.readBytes() } }, HOST_FILES)
                Mt5Runtime.copyKnownServers(program)
                Mt5Runtime.tunePrefix(Mt5Runtime.prefixOf(container))
                Mt5Runtime.setWindowsHidden(Mt5Runtime.prefixOf(container), true)
                config.parentFile!!.mkdirs()
                config.writeText(BridgeFiles.startConfig(login, symbol))
                watchFiles(app, started)
                launch(app, started, program)
                started.watch = worker.scheduleWithFixedDelay({ runCatching { check(app, started) }.onFailure { Log.e(TAG, "Check failed", it) } }, 1, 1, TimeUnit.SECONDS)
            } catch (e: Exception) {
                Log.e(TAG, "MetaTrader could not be started", e)
                end(app, started, "start_failed")
            }
        }
    }

    private fun launch(app: Context, session: Session, program: InstalledProgram) {
        val container = session.container
        val contents = ContentsManager(app).apply { syncContents() }
        val wine = WineInfo.fromIdentifier(app, contents, container.wineVersion)
        val imageFs = ImageFs.find(app)
        imageFs.setWinePath(wine.path)
        ContainerManager(app).activateContainer(container)
        WineUtils.createDosdevicesSymlinks(container)

        val env = EnvVars()
        env.putAll(container.envVars)
        env.put("LC_ALL", container.getLC_ALL())
        env.put("WINEPREFIX", imageFs.wineprefix)
        env.put("WINEDEBUG", "-all")
        if (!env.has("WINEESYNC")) env.put("WINEESYNC", "1")
        if (!env.has("WINE_FAST_YIELD")) env.put("WINE_FAST_YIELD", "1")

        val launcher = GuestProgramLauncherComponent(contents, contents.getProfileByEntryName(container.wineVersion), null)
        launcher.container = container
        launcher.setWineInfo(wine)
        launcher.setGuestExecutable(command(program.windowsPath))
        launcher.setBindingPaths(container.drivesIterator().map { it[1] }.toTypedArray())
        launcher.setBox64Preset(container.box64Preset)
        launcher.setFEXCorePreset(container.getFEXCorePreset())
        launcher.setEnvVars(env)
        launcher.setTerminationCallback { worker.execute { end(app, session, "exited") } }
        session.environment = XEnvironment(app, imageFs).apply {
            addComponent(launcher)
            startEnvironmentComponents()
        }
    }

    /** ProcessHelper splits at spaces but for those after a backslash; no quotes, they would reach Wine as they are. */
    internal fun command(windowsPath: String): String =
        "wine explorer /desktop=mt5,1280x720 ${windowsPath.replace(" ", "\\ ")} /portable /config:C:\\mt5\\start.ini"

    @Suppress("DEPRECATION") // The File constructor needs Android 10.
    private fun watchFiles(app: Context, session: Session) {
        session.observer = object : FileObserver(session.files.answers.path, CLOSE_WRITE or MOVED_TO) {
            override fun onEvent(event: Int, path: String?) {
                when {
                    path == "live.json" -> worker.execute { readLive(app, session) }
                    path != null && path.endsWith(".res") -> listener?.onAnswer(path.removeSuffix(".res"))
                }
            }
        }.also { it.startWatching() }
    }

    private fun readLive(app: Context, session: Session) {
        if (session.ended) return
        val text = runCatching { session.files.live.readText() }.getOrDefault("")
        if (text.isEmpty() || text == session.lastLive) return
        session.lastLive = text
        if (phase == Phase.STARTING) {
            phase = Phase.RUNNING
            // MetaTrader read it when it started; the password does not stay on the phone in plain text.
            session.config.delete()
            tell(app)
        }
        listener?.onLive(text)
    }

    /** Once a second: what a missed file event left unread, the journal until MetaTrader is connected, and the time limit. */
    private fun check(app: Context, session: Session) {
        if (session.ended) return
        readLive(app, session)
        if (!session.lastLive.contains("\"connected\":true")) {
            val lines = session.journal.lines()
            if (lines != journal) {
                journal = lines
                tell(app)
            }
        }
        if (phase == Phase.STARTING && System.currentTimeMillis() - session.startedAt > START_LIMIT_MS) end(app, session, "no_answer")
    }

    /** Closes MetaTrader; [done] runs when Wine is gone and its folder can be used again. */
    fun stop(context: Context, done: () -> Unit = {}) {
        val app = context.applicationContext
        worker.execute {
            session?.let { end(app, it, "") }
            done()
        }
    }

    private fun end(app: Context, session: Session, why: String) {
        if (session.ended) return
        session.ended = true
        session.watch?.cancel(false)
        session.observer?.stopWatching()
        if (phase == Phase.RUNNING && why.isEmpty()) {
            // Closing on its own, MetaTrader saves its settings and the account.
            runCatching { session.files.post("op=quit\n") }
            waitForWine(6_000)
        }
        session.environment?.stopEnvironmentComponents()
        ProcessHelper.terminateAllWineProcesses()
        waitForWine(2_000)
        ProcessHelper.killAllWineProcesses()
        waitForWine(1_000)
        session.config.delete()
        ContainerSessionGate.stop(session.container.id)
        NotificationService.releaseCpu()
        this.session = null
        fail(app, why)
    }

    private fun waitForWine(limitMs: Long) {
        val until = System.currentTimeMillis() + limitMs
        while (System.currentTimeMillis() < until && ProcessHelper.listRunningWineProcesses().isNotEmpty()) Thread.sleep(100)
    }

    private fun fail(app: Context, why: String) {
        problem = why
        phase = Phase.STOPPED
        tell(app)
    }

    private val HOST_FILES = listOf("Bases/symbols.custom.dat", "Bases/Custom/history/BRIDGE/2024.hcc", "Bases/Custom/history/BRIDGE/2026.hcc")
}
