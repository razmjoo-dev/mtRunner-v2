package com.winlator.cmod.mt5

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.util.Log
import android.widget.Toast
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import androidx.preference.PreferenceManager
import com.winlator.cmod.MainActivity
import com.winlator.cmod.R
import com.winlator.cmod.container.Container
import com.winlator.cmod.container.ContainerManager
import com.winlator.cmod.core.ExeIconExtractor
import com.winlator.cmod.services.NotificationService
import com.winlator.cmod.ui.UiStrings
import com.winlator.cmod.ui.toast.ForegroundActivityTracker
import com.winlator.cmod.xenvironment.ImageFsInstaller
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException

/** The start screen: installed Windows programs as icons, their folders, and installing a new one. */
class Mt5HomeActivity : AppCompatActivity(), HomeActions {
    private var state by mutableStateOf(HomeState())
    private val iconCache = HashMap<String, Bitmap>()
    private var setupRunning = false

    private val installerPicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> if (uri != null) install(uri) }
    private val storagePermission = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { refresh() }
    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { startKeepAliveService() }

    override fun onCreate(savedInstanceState: Bundle?) {
        val preferences = PreferenceManager.getDefaultSharedPreferences(this)
        if (!preferences.contains("dark_mode")) preferences.edit().putBoolean("dark_mode", true).apply()
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        UiStrings.install(this)
        ForegroundActivityTracker.install(application)
        setContent { Mt5HomeScreen(state, this) }
    }

    override fun onResume() {
        super.onResume()
        if (state.stage == SetupStage.READY) refresh() else if (state.stage == SetupStage.CHECKING) startSetup()
    }

    // --- Setup -------------------------------------------------------------------------------

    private fun startSetup() {
        if (setupRunning) return
        when {
            !Mt5Runtime.systemFilesReady(this) -> installSystemFiles()
            Mt5Runtime.container(this) == null -> createContainer()
            else -> becomeReady()
        }
    }

    private fun installSystemFiles() {
        if (filesDir.usableSpace < Mt5Runtime.REQUIRED_SPACE) {
            state = state.copy(stage = SetupStage.NO_SPACE)
            return
        }
        setupRunning = true
        state = state.copy(stage = SetupStage.INSTALLING, progress = 0)
        ImageFsInstaller.installFromAssetsSilently(this, object : ImageFsInstaller.InstallationProgressListener {
            override fun onProgress(progress: Int) {
                state = state.copy(progress = progress)
            }

            override fun onFinished(success: Boolean) {
                setupRunning = false
                if (!success || !Mt5Runtime.systemFilesReady(this@Mt5HomeActivity)) state = state.copy(stage = SetupStage.FAILED)
                else if (Mt5Runtime.container(this@Mt5HomeActivity) == null) createContainer()
                else becomeReady()
            }
        })
    }

    private fun createContainer() {
        setupRunning = true
        state = state.copy(stage = SetupStage.CREATING_CONTAINER)
        try {
            Mt5Runtime.createContainer(this) { container ->
                setupRunning = false
                if (container == null) state = state.copy(stage = SetupStage.FAILED) else becomeReady()
            }
        } catch (e: Exception) {
            Log.e(TAG, "Container creation failed", e)
            setupRunning = false
            state = state.copy(stage = SetupStage.FAILED)
        }
    }

    private fun becomeReady() {
        state = state.copy(stage = SetupStage.READY)
        refresh()
        startKeepAliveService()
    }

    /** A foreground service stops Android from killing the terminal while another app is in front. */
    private fun startKeepAliveService() {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(MainActivity.NOTIFICATION_CHANNEL_ID, getString(R.string.app_name), NotificationManager.IMPORTANCE_LOW)
        )
        val allowed = Build.VERSION.SDK_INT < 33 || granted(Manifest.permission.POST_NOTIFICATIONS)
        val preferences = PreferenceManager.getDefaultSharedPreferences(this)
        if (allowed) {
            if (!NotificationService.isRunning()) startForegroundService(Intent(this, NotificationService::class.java))
        } else if (!preferences.getBoolean(PREF_ASKED_NOTIFICATIONS, false)) {
            preferences.edit().putBoolean(PREF_ASKED_NOTIFICATIONS, true).apply()
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    // --- Program list ------------------------------------------------------------------------

    private fun refresh() {
        if (state.stage != SetupStage.READY) return
        lifecycleScope.launch {
            val next = withContext(Dispatchers.IO) { load(state) }
            if (next == null) {
                // The last container was deleted in the engine settings.
                state = state.copy(stage = SetupStage.CHECKING, programs = emptyList())
                startSetup()
                return@launch
            }
            state = next.copy(busy = state.busy, stage = state.stage)
        }
    }

    private fun load(current: HomeState): HomeState? {
        val manager = ContainerManager(this)
        val active = Mt5Runtime.container(this, manager) ?: return null
        val programs = manager.containers.flatMap { container ->
            runCatching { Mt5Runtime.programs(container) }.onFailure { Log.e(TAG, "Cannot list programs of ${container.name}", it) }.getOrDefault(emptyList())
        }
        val icons = HashMap<String, Bitmap>()
        for (program in programs) {
            val cacheKey = "${program.exe.path}|${program.exe.lastModified()}"
            val icon = iconCache[cacheKey] ?: ExeIconExtractor.extractBitmap(program.exe)?.also { iconCache[cacheKey] = it }
            if (icon != null) icons[program.key] = icon
        }
        return current.copy(
            programs = programs,
            icons = icons,
            folders = folders(active, programs),
            containers = manager.containers.map { ContainerChoice(it.id, it.name) },
            containerId = active.id,
            runInBackground = Mt5Runtime.runInBackground(this),
            storageAccess = hasStorageAccess(),
        )
    }

    private fun folders(active: Container, programs: List<InstalledProgram>): List<FolderShortcut> {
        val driveC = File(Mt5Runtime.prefixOf(active), "drive_c")
        val list = ArrayList<FolderShortcut>()
        programs.filter { it.kind == ProgramKind.TERMINAL }.mapNotNull { program ->
            File(program.dataFolder ?: return@mapNotNull null, "MQL5").takeIf { it.isDirectory }?.let { program.name to it }
        }.let { terminals ->
            terminals.forEach { (name, folder) -> list += FolderShortcut(if (terminals.size > 1) "MQL5 · $name" else "MQL5", folder.path) }
        }
        list += FolderShortcut("C:", driveC.path)
        list += FolderShortcut("Program Files", File(driveC, "Program Files").path)
        File(driveC, "Installers").takeIf { it.isDirectory }?.let { list += FolderShortcut("Installers", it.path) }
        if (hasStorageAccess()) {
            list += FolderShortcut(getString(R.string.mt5_downloads), Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS).path)
        }
        return list.filter { File(it.path).isDirectory }
    }

    // --- Installing --------------------------------------------------------------------------

    override fun pickInstaller() {
        // Phones report many different types for .exe files, so every file is offered and checked afterwards.
        try {
            installerPicker.launch(arrayOf("*/*"))
        } catch (e: ActivityNotFoundException) {
            toast(R.string.mt5_no_file_picker)
        }
    }

    private fun install(uri: Uri) = withoutHiddenTerminal { installNow(uri) }

    private fun installNow(uri: Uri) {
        val container = Mt5Runtime.container(this) ?: return
        state = state.copy(busy = getString(R.string.mt5_copying_installer))
        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    val input = contentResolver.openInputStream(uri) ?: throw IOException("No data for $uri")
                    val file = input.use { InstallerFile.import(it, displayName(uri), Mt5Runtime.installersDir(container)) }
                    file?.let { Mt5Runtime.prepareInstaller(this@Mt5HomeActivity, container, it) }
                }
            }
            state = state.copy(busy = null)
            result.onSuccess { intent -> if (intent == null) toast(R.string.mt5_not_an_installer) else startActivity(intent) }
                .onFailure { Log.e(TAG, "Installer import failed", it); toast(R.string.mt5_copy_failed) }
        }
    }

    private fun displayName(uri: Uri): String? =
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
            ?: uri.lastPathSegment

    override fun openDownloadPage() = open(Intent(Intent.ACTION_VIEW, Uri.parse(DOWNLOAD_PAGE)), R.string.mt5_no_browser)

    // --- Programs and folders ------------------------------------------------------------------

    override fun openTrading() = startActivity(Intent(this, TradeActivity::class.java))

    /** One Wine at a time: a program with a window needs the hidden MetaTrader closed first. */
    private fun withoutHiddenTerminal(run: () -> Unit) {
        if (!HiddenTerminal.isActive) return run()
        AlertDialog.Builder(this)
            .setMessage(R.string.mt5_hidden_running)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(R.string.mt5_close_and_continue) { _, _ ->
                state = state.copy(busy = getString(R.string.mt5_closing_hidden))
                HiddenTerminal.stop(this) { runOnUiThread { state = state.copy(busy = null); run() } }
            }
            .show()
    }

    override fun launch(program: InstalledProgram) = withoutHiddenTerminal { launchNow(program) }

    private fun launchNow(program: InstalledProgram) {
        if (state.busy != null) return
        val container = ContainerManager(this).getContainerById(program.containerId) ?: return refresh()
        state = state.copy(busy = getString(R.string.mt5_starting, program.name))
        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) { runCatching { Mt5Runtime.prepareProgram(this@Mt5HomeActivity, container, program) } }
            state = state.copy(busy = null)
            result.onSuccess { startActivity(it) }.onFailure { Log.e(TAG, "Start failed", it); toast(R.string.mt5_start_failed) }
        }
    }

    override fun openWindowsDesktop() = withoutHiddenTerminal {
        Mt5Runtime.container(this)?.let { startActivity(Mt5Runtime.desktopIntent(this, it)) }
    }

    override fun openFolder(path: String) = openMain(R.id.main_menu_file_manager, path)
    override fun openFileManager() = openMain(R.id.main_menu_file_manager, null)
    override fun openSettings() = openMain(R.id.main_menu_containers, null)

    private fun openMain(menuItem: Int, path: String?) {
        startActivity(Intent(this, MainActivity::class.java).putExtra("selected_menu_item_id", menuItem).putExtra(MainActivity.EXTRA_FILE_MANAGER_PATH, path))
    }

    /** The app publishes its files to Android's own file browser, so other apps can copy EAs in and logs out. */
    override fun openInSystemFiles(path: String) {
        val uri = DocumentsContract.buildDocumentUri("$packageName.core.WinlatorFilesProvider", path)
        open(
            Intent(Intent.ACTION_VIEW).setDataAndType(uri, DocumentsContract.Document.MIME_TYPE_DIR)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION),
            R.string.mt5_no_phone_files,
        )
    }

    override fun copyPath(path: String) {
        getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("path", path))
        if (Build.VERSION.SDK_INT < 33) toast(R.string.mt5_path_copied)
    }

    override fun retrySetup() {
        state = state.copy(stage = SetupStage.CHECKING)
        startSetup()
    }

    override fun requestStorageAccess() = storagePermission.launch(STORAGE_PERMISSIONS)

    override fun selectContainer(id: Int) {
        Mt5Runtime.selectContainer(this, id)
        refresh()
    }

    override fun setRunInBackground(value: Boolean) {
        Mt5Runtime.setRunInBackground(this, value)
        state = state.copy(runInBackground = value)
    }

    private fun hasStorageAccess() = STORAGE_PERMISSIONS.all { granted(it) }

    private fun granted(permission: String) = ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

    private fun open(intent: Intent, errorMessage: Int) {
        try {
            startActivity(intent)
        } catch (e: Exception) {
            Log.w(TAG, "Cannot open $intent", e)
            toast(errorMessage)
        }
    }

    private fun toast(message: Int) = Toast.makeText(this, message, Toast.LENGTH_LONG).show()

    private companion object {
        const val TAG = "Mt5Home"
        const val DOWNLOAD_PAGE = "https://www.metatrader5.com/en/download"
        const val PREF_ASKED_NOTIFICATIONS = "mt5_asked_notifications"
        val STORAGE_PERMISSIONS = arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE)
    }
}
