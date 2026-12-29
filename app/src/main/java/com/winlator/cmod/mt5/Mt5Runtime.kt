package com.winlator.cmod.mt5

import android.content.Context
import android.content.Intent
import androidx.preference.PreferenceManager
import com.winlator.cmod.XServerDisplayActivity
import com.winlator.cmod.box64.Box64Preset
import com.winlator.cmod.container.Container
import com.winlator.cmod.container.ContainerManager
import com.winlator.cmod.contents.ContentsManager
import com.winlator.cmod.core.DefaultVersion
import com.winlator.cmod.core.OpenGLDriverDefaults
import com.winlator.cmod.core.WineInfo
import com.winlator.cmod.core.WineRegistryEditor
import com.winlator.cmod.core.WineRuntimeGuard
import com.winlator.cmod.fexcore.FEXCorePreset
import com.winlator.cmod.xenvironment.ImageFs
import com.winlator.cmod.xenvironment.ImageFsInstaller
import org.json.JSONObject
import java.io.File

/** Connects the launcher screen to the Winlator engine: system files, container, prefix and start-up. */
object Mt5Runtime {
    const val REQUIRED_SPACE = 3_000_000_000L
    private const val PREF_CONTAINER = "mt5_container_id"
    private const val DRIVERS_KEY = "Software\\Wine\\Drivers"
    private const val PREF_BACKGROUND = "mt5_run_in_background"

    fun systemFilesReady(context: Context): Boolean {
        val imageFs = ImageFs.find(context)
        return imageFs.isValid && imageFs.version >= ImageFsInstaller.LATEST_VERSION && WineRuntimeGuard.isBundledMainInstalled(context)
    }

    /** The container new programs are installed into. */
    fun container(context: Context, manager: ContainerManager = ContainerManager(context)): Container? {
        val id = prefs(context).getInt(PREF_CONTAINER, 0)
        return manager.getContainerById(id) ?: manager.containers.firstOrNull()
    }

    fun selectContainer(context: Context, id: Int) = prefs(context).edit().putInt(PREF_CONTAINER, id).apply()

    @JvmStatic
    fun runInBackground(context: Context): Boolean = prefs(context).getBoolean(PREF_BACKGROUND, true)

    fun setRunInBackground(context: Context, value: Boolean) = prefs(context).edit().putBoolean(PREF_BACKGROUND, value).apply()

    /** Must be called on the main thread; [done] gets null when the container could not be created. */
    fun createContainer(context: Context, done: (Container?) -> Unit) {
        val manager = ContainerManager(context)
        val contents = ContentsManager(context).apply { syncContents() }
        val data = JSONObject().apply {
            put("name", "MetaTrader 5")
            put("screenSize", Container.DEFAULT_SCREEN_SIZE)
            put("envVars", Container.DEFAULT_ENV_VARS)
            put("graphicsDriver", Container.DEFAULT_GRAPHICS_DRIVER)
            put("graphicsDriverConfig", Container.DEFAULT_GRAPHICSDRIVERCONFIG)
            put("rendererNative", false)
            put("rendererPresentMode", "fifo")
            put("dxwrapper", Container.DEFAULT_DXWRAPPER)
            put("dxwrapperConfig", Container.DEFAULT_DXWRAPPERCONFIG)
            put("audioDriver", Container.DEFAULT_AUDIO_DRIVER)
            put("emulator", "FEXCore")
            put("wincomponents", Container.DEFAULT_WINCOMPONENTS)
            put("drives", Container.DEFAULT_DRIVES)
            put("box64Version", DefaultVersion.WOWBOX64)
            put("box64Preset", Box64Preset.COMPATIBILITY)
            put("fexcoreVersion", DefaultVersion.FEXCORE)
            // MetaTrader is protected, multi-threaded code: strict memory ordering before speed.
            put("fexcorePreset", FEXCorePreset.COMPATIBILITY)
            put("wineVersion", WineInfo.MAIN_WINE_VERSION.identifier())
        }
        OpenGLDriverDefaults.initialize(context, data)
        manager.createContainerAsync(data, contents) { created ->
            if (created != null) selectContainer(context, created.id)
            done(created)
        }
    }

    fun prefixOf(container: Container) = File(container.rootDir, ".wine")

    fun installersDir(container: Container) = File(prefixOf(container), "drive_c/Installers")

    fun programs(container: Container): List<InstalledProgram> = scanner(container).scan()

    private fun scanner(container: Container): InstalledPrograms {
        val drives = LinkedHashMap<Char, File>()
        for (drive in container.drivesIterator()) {
            val letter = drive.getOrNull(0)?.firstOrNull()?.uppercaseChar() ?: continue
            drives[letter] = File(drive.getOrNull(1) ?: continue)
        }
        return InstalledPrograms(container.id, prefixOf(container), drives)
    }

    /**
     * Settings current MetaTrader builds expect. Repeated before every start because Wine restores its
     * defaults when it updates the prefix. Only call while the container is not running.
     */
    fun tunePrefix(prefix: File) {
        // MetaTrader 5 build 6416 was tested as Windows 11. This value wins over the CurrentVersion keys.
        WineRegistryEditor(File(prefix, "user.reg")).use { it.setStringValue("Software\\Wine", "Version", "win11") }
        // Reported to trigger the "A debugger has been found running" refusal of MetaTrader.
        WineRegistryEditor(File(prefix, "system.reg")).use {
            it.setCreateKeyIfNotExist(false)
            it.removeValue("Software\\Microsoft\\Windows NT\\CurrentVersion\\AeDebug", "Debugger")
            it.removeValue("Software\\Wow6432Node\\Microsoft\\Windows NT\\CurrentVersion\\AeDebug", "Debugger")
        }
    }

    /**
     * With the "null" driver Wine draws nothing and needs no X server: for the hidden MetaTrader. Every
     * session with a window takes it off again. Only call while the container is not running.
     */
    @JvmStatic
    fun setWindowsHidden(prefix: File, hidden: Boolean) {
        WineRegistryEditor(File(prefix, "user.reg")).use {
            if (hidden) it.setStringValue(DRIVERS_KEY, "Graphics", "null")
            else if (it.getStringValue(DRIVERS_KEY, "Graphics", "") == "null") it.removeValue(DRIVERS_KEY, "Graphics")
        }
    }

    /**
     * The hidden MetaTrader keeps its data in its own folder (/portable). The servers its visible twin
     * found (its "open an account" search) are taken over, so it can log in to those brokers too.
     */
    fun copyKnownServers(program: InstalledProgram) {
        val visible = program.dataFolder ?: return
        val from = File(configOf(visible), "servers.dat")
        val folder = configOf(program.folder)
        val to = File(folder, "servers.dat")
        if (visible == program.folder || !from.isFile || (to.isFile && to.lastModified() >= from.lastModified())) return
        folder.mkdirs()
        from.copyTo(to, overwrite = true)
        to.setLastModified(from.lastModified())
    }

    /** MetaTrader writes the name in either case, which matters on this file system. */
    private fun configOf(folder: File): File =
        folder.listFiles { file -> file.isDirectory && file.name.equals("config", true) }?.firstOrNull() ?: File(folder, "Config")

    /** Blocking file work; call off the main thread. */
    fun prepareProgram(context: Context, container: Container, program: InstalledProgram): Intent =
        prepare(context, container, program.name, program.windowsPath, program.arguments)

    /** Blocking file work; call off the main thread. */
    fun prepareInstaller(context: Context, container: Container, installer: File): Intent {
        val windowsPath = scanner(container).toWindowsPath(installer)
        return if (installer.extension.equals("msi", true)) {
            prepare(context, container, installer.name, "C:\\windows\\system32\\msiexec.exe", "/i $windowsPath")
        } else {
            prepare(context, container, installer.name, windowsPath, "")
        }
    }

    fun desktopIntent(context: Context, container: Container): Intent =
        Intent(context, XServerDisplayActivity::class.java).putExtra("container_id", container.id)

    private fun prepare(context: Context, container: Container, name: String, windowsPath: String, arguments: String): Intent {
        tunePrefix(prefixOf(container))
        val entry = LaunchEntry.write(File(context.filesDir, "mt5/launch"), name, windowsPath, arguments, container.id)
        return desktopIntent(context, container)
            .putExtra("shortcut_path", entry.absolutePath)
            .putExtra("shortcut_name", name)
    }

    private fun prefs(context: Context) = PreferenceManager.getDefaultSharedPreferences(context)
}
