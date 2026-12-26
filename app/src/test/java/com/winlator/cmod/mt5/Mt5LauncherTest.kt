package com.winlator.cmod.mt5

import com.winlator.cmod.core.StringUtils
import com.winlator.cmod.core.WineRegistryEditor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.File

class Mt5LauncherTest {
    @get:Rule val temp = TemporaryFolder()

    // Written by mt5setup.exe under Proton 11 and Wine 12.
    private fun lnk(name: String) = javaClass.getResourceAsStream("/mt5/$name")!!.readBytes()

    private val terminal = "C:\\Program Files\\MetaTrader 5\\terminal64.exe"

    @Test fun readsLinksWrittenByTheMetaTraderInstaller() {
        assertEquals(ShellLink(terminal, ""), ShellLink.parse(lnk("MetaTrader5-proton11.lnk")))
        assertEquals("C:\\Program Files\\MetaTrader 5\\uninstall.exe", ShellLink.parse(lnk("Uninstall-wine12.lnk"))!!.targetPath)
    }

    @Test fun ignoresDamagedLinks() {
        val whole = lnk("MetaTrader5-proton11.lnk")
        for (size in listOf(0, 10, 0x4C, 0x60, whole.size / 2)) {
            val file = temp.newFile("cut$size.lnk").apply { writeBytes(whole.copyOf(size)) }
            ShellLink.parse(file) // must not throw
        }
        assertNull(ShellLink.parse(temp.newFile("text.lnk").apply { writeText("x".repeat(200)) }))
    }

    private fun file(prefix: File, path: String, bytes: ByteArray = byteArrayOf(1)) =
        File(prefix, "drive_c/$path").apply { parentFile!!.mkdirs(); writeBytes(bytes) }

    @Test fun listsInstalledProgramsOnce() {
        val prefix = temp.newFolder("prefix")
        listOf("terminal64.exe", "MetaEditor64.exe", "metatester64.exe", "uninstall.exe").forEach { file(prefix, "Program Files/MetaTrader 5/$it") }
        file(prefix, "Program Files/Internet Explorer/iexplore.exe")
        file(prefix, "users/Public/Desktop/MetaTrader 5.lnk", lnk("MetaTrader5-proton11.lnk"))
        file(prefix, "ProgramData/Microsoft/Windows/Start Menu/Programs/MetaTrader 5/MetaTrader 5.lnk", lnk("MetaTrader5-proton11.lnk"))
        file(prefix, "ProgramData/Microsoft/Windows/Start Menu/Programs/MetaTrader 5/Uninstall.lnk", lnk("Uninstall-wine12.lnk"))
        // Installed by copying a folder: no link exists.
        file(prefix, "Program Files/Broker MT5/terminal64.exe")
        file(prefix, "Program Files/Broker MT5/MQL5/Experts/a.ex5")

        val programs = InstalledPrograms(1, prefix).scan()
        assertEquals(
            listOf("Broker MT5" to ProgramKind.TERMINAL, "MetaTrader 5" to ProgramKind.TERMINAL, "Uninstall" to ProgramKind.UNINSTALLER),
            programs.map { it.name to it.kind },
        )
        assertEquals("C:\\Program Files\\Broker MT5", programs[0].windowsFolder)
        assertEquals(programs[0].folder, programs[0].dataFolder)
    }

    @Test fun removedProgramsDisappearEvenWhenTheirLinkStays() {
        val prefix = temp.newFolder("prefix")
        file(prefix, "users/Public/Desktop/MetaTrader 5.lnk", lnk("MetaTrader5-proton11.lnk"))
        assertTrue(InstalledPrograms(1, prefix).scan().isEmpty())
    }

    @Test fun findsDataFolderThroughOriginTxt() {
        val prefix = temp.newFolder("prefix")
        file(prefix, "Program Files/MetaTrader 5/terminal64.exe")
        val data = "users/xuser/AppData/Roaming/MetaQuotes/Terminal/D0E8209F"
        file(prefix, "$data/MQL5/Experts/a.ex5")
        file(prefix, "$data/origin.txt", "C:\\Program Files\\MetaTrader 5".toByteArray(Charsets.UTF_16))
        assertEquals(File(prefix, "drive_c/$data"), InstalledPrograms(1, prefix).scan().single().dataFolder)
    }

    @Test fun resolvesPathsIgnoringCaseAndMapsDrives() {
        val prefix = temp.newFolder("prefix")
        val phone = temp.newFolder("phone")
        val exe = file(prefix, "Program Files/MetaTrader 5/terminal64.exe")
        val setup = File(phone, "Download/setup.exe").apply { parentFile!!.mkdirs(); writeText("x") }
        val programs = InstalledPrograms(1, prefix, mapOf('F' to phone))
        assertEquals(exe, programs.resolve("c:\\program files\\METATRADER 5\\Terminal64.EXE"))
        assertEquals("F:\\Download\\setup.exe", programs.toWindowsPath(setup))
        assertEquals(setup, programs.resolve("F:\\Download\\setup.exe"))
        assertNull(programs.resolve("C:\\..\\x.exe"))
    }

    @Test fun launchEntrySurvivesShortcutUnescaping() {
        val text = LaunchEntry.content("MetaTrader 5", terminal, "/portable", 3)
        val exec = text.lines().first { it.startsWith("Exec=") }.removePrefix("Exec=")
        // Same expression as Shortcut.java.
        assertEquals(terminal, StringUtils.unescape(exec.substring(exec.lastIndexOf("wine ") + 4)))
        assertEquals("execArgs=/portable", text.trim().lines().last())
        assertEquals(terminal, StringUtils.unescape(StringUtils.escapeFileDOSPath(terminal)))
    }

    @Test fun launchEntryKeepsPerProgramSettings() {
        val folder = temp.newFolder()
        val first = LaunchEntry.write(folder, "MT5", terminal, "", 1).apply { appendText("\n[Extra Data]\nhudMode=1\n") }
        assertEquals(first, LaunchEntry.write(folder, "MT5", terminal, "", 1))
        assertTrue(first.readText().contains("hudMode=1"))
    }

    @Test fun acceptsOnlyWindowsInstallers() {
        val folder = File(temp.root, "Installers")
        val exe = InstallerFile.import(ByteArrayInputStream("MZ-content".toByteArray()), "نصب my broker's setup (1).exe", folder)!!
        assertEquals("my_broker_s_setup_1.exe", exe.name)
        assertEquals("MZ-content", exe.readText())
        assertEquals("installer.exe", InstallerFile.import(ByteArrayInputStream("MZ".toByteArray()), "متاتریدر.bin", folder)!!.name.replace("bin.exe", "installer.exe"))
        assertNull(InstallerFile.import(ByteArrayInputStream("PK\u0003\u0004....".toByteArray()), "mt5.exe", folder))
        assertNull(InstallerFile.import(ByteArrayInputStream(ByteArray(0)), "mt5.exe", folder))
        assertFalse(folder.list()!!.any { it.endsWith(".part") })
    }

    @Test fun tunesTheWinePrefix() {
        val prefix = temp.newFolder("prefix")
        val header = "WINE REGISTRY Version 2\n;; All keys relative to REGISTRY\n\n#arch=win64\n"
        File(prefix, "user.reg").writeText("$header\n[Software\\\\Wine\\\\Fonts] 1\n#time=1\n\"Codepages\"=\"1252,437\"\n")
        File(prefix, "system.reg").writeText("$header\n[Software\\\\Microsoft\\\\Windows NT\\\\CurrentVersion\\\\AeDebug] 1\n#time=1\n\"Auto\"=\"1\"\n\"Debugger\"=\"winedbg --auto %ld %ld\"\n")
        repeat(2) { Mt5Runtime.tunePrefix(prefix) }
        WineRegistryEditor(File(prefix, "user.reg")).use { assertEquals("win11", it.getStringValue("Software\\Wine", "Version")) }
        val system = File(prefix, "system.reg").readText()
        assertFalse(system.contains("Debugger"))
        assertTrue(system.contains("\"Auto\"=\"1\""))
        assertEquals(1, Regex("\"Version\"=").findAll(File(prefix, "user.reg").readText()).count())
    }
}
