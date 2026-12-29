package com.winlator.cmod.mt5

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Looper
import com.winlator.cmod.MainActivity
import com.winlator.cmod.WinlatorApplication
import com.winlator.cmod.XServerDisplayActivity
import com.winlator.cmod.container.Container
import com.winlator.cmod.container.ContainerManager
import com.winlator.cmod.container.Shortcut
import com.winlator.cmod.core.GPUInformation
import com.winlator.cmod.core.WineInfo
import com.winlator.cmod.xenvironment.ImageFs
import com.winlator.cmod.xenvironment.ImageFsInstaller
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import java.io.ByteArrayInputStream
import java.io.File
import java.time.Duration

/** libwinlator.so is an Android ARM library and cannot load on the build machine. */
@Implements(GPUInformation::class)
class ShadowGPUInformation {
    companion object {
        @JvmStatic @Suppress("FunctionName", "unused") @Implementation fun __staticInitializer__() = Unit
        @JvmStatic @Implementation fun getRenderer(driver: String?, context: Context?): String = "Adreno (TM) 740"
    }
}

/** Drives the real start screen against a small fake Wine installation. */
@RunWith(RobolectricTestRunner::class)
@Config(
    sdk = [33], application = WinlatorApplication::class,
    shadows = [ShadowGPUInformation::class], instrumentedPackages = ["com.winlator.cmod.core"],
)
class Mt5HomeActivityTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private lateinit var prefix: File

    @Before fun fakeInstallation() {
        val root = ImageFs.find(app).rootDir
        File(root, "opt/${WineInfo.MAIN_WINE_VERSION.identifier()}/bin").mkdirs()
        ImageFs.find(app).createImgVersionFile(ImageFsInstaller.LATEST_VERSION.toInt())
        val home = File(root, "home/xuser-1").apply { mkdirs() }
        File(home, ".container").writeText("""{"id":1,"name":"MetaTrader 5"}""")
        prefix = File(home, ".wine")
        File(prefix, "drive_c/Program Files/MetaTrader 5/MQL5").mkdirs()
        File(prefix, "drive_c/Program Files/MetaTrader 5/terminal64.exe").writeText("MZ")
        File(prefix, "drive_c/users/Public/Desktop").mkdirs()
        File(prefix, "drive_c/users/Public/Desktop/MetaTrader 5.lnk").writeBytes(javaClass.getResourceAsStream("/mt5/MetaTrader5-proton11.lnk")!!.readBytes())
        for (reg in listOf("user.reg", "system.reg")) File(prefix, reg).writeText("WINE REGISTRY Version 2\n\n#arch=win64\n")
        app.getSharedPreferences("${app.packageName}_preferences", 0).edit().putBoolean("mt5_asked_notifications", true).commit()
    }

    private fun home(): ActivityController<Mt5HomeActivity> = Robolectric.buildActivity(Mt5HomeActivity::class.java).setup().also { settle() }

    private fun settle() = repeat(30) { Thread.sleep(20); shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(50)) }

    private fun nextStart(activity: Mt5HomeActivity, target: Class<*>): Intent {
        while (true) {
            val intent = shadowOf(activity).nextStartedActivity ?: throw AssertionError("${target.simpleName} was not started")
            if (intent.component?.className == target.name) return intent
        }
    }

    private fun state(activity: Mt5HomeActivity): HomeState =
        Mt5HomeActivity::class.java.getDeclaredMethod("getState").apply { isAccessible = true }.invoke(activity) as HomeState

    private fun programStartedBy(intent: Intent): Shortcut {
        val container: Container = ContainerManager(app).getContainerById(intent.getIntExtra("container_id", 0))
        return Shortcut(container, File(intent.getStringExtra("shortcut_path")!!))
    }

    @Test fun showsAndStartsAnInstalledProgram() {
        val activity = home().get()
        val state = state(activity)
        assertEquals(SetupStage.READY, state.stage)
        assertEquals(listOf("MetaTrader 5"), state.programs.map { it.name })
        assertTrue(state.folders.any { it.label == "MQL5" })

        activity.launch(state.programs.single()); settle()
        assertEquals("C:\\Program Files\\MetaTrader 5\\terminal64.exe", programStartedBy(nextStart(activity, XServerDisplayActivity::class.java)).path)
        assertTrue(File(prefix, "user.reg").readText().contains("\"Version\"=\"win11\""))
    }

    @Test fun installsAFilePickedFromPhoneStorage() {
        val activity = home().get()
        val uri = Uri.parse("content://phone/documents/my mt5setup.exe")
        shadowOf(app.contentResolver).registerInputStream(uri, ByteArrayInputStream("MZ installer".toByteArray()))
        activity.pickInstaller()
        val picker = shadowOf(activity).nextStartedActivityForResult
        assertEquals(Intent.ACTION_OPEN_DOCUMENT, picker.intent.action)
        shadowOf(activity).receiveResult(picker.intent, -1, Intent().setData(uri)); settle()

        assertEquals("C:\\Installers\\my_mt5setup.exe", programStartedBy(nextStart(activity, XServerDisplayActivity::class.java)).path)
        assertEquals("MZ installer", File(prefix, "drive_c/Installers/my_mt5setup.exe").readText())
    }

    @Test fun opensAProgramFolderInTheFileManager() {
        val activity = home().get()
        activity.openFolder(state(activity).programs.single().folder.path)
        val intent = nextStart(activity, MainActivity::class.java)
        assertTrue(intent.getStringExtra(MainActivity.EXTRA_FILE_MANAGER_PATH)!!.endsWith("drive_c/Program Files/MetaTrader 5"))
    }
}
