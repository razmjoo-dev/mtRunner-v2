package com.winlator.cmod.mt5

import com.winlator.cmod.core.ProcessHelper
import com.winlator.cmod.core.WineRegistryEditor
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE, application = android.app.Application::class)
class HiddenTerminalTest {
    @get:Rule val temp = TemporaryFolder()

    @Test fun commandKeepsSpacesAndHasNoQuotes() {
        // Exactly the arguments a real terminal was started with without a display.
        assertArrayEquals(
            arrayOf("wine", "explorer", "/desktop=mt5,1280x720", "C:\\Program Files\\MetaTrader 5\\terminal64.exe", "/portable", "/config:C:\\mt5\\start.ini"),
            ProcessHelper.splitCommand(HiddenTerminal.command("C:\\Program Files\\MetaTrader 5\\terminal64.exe")),
        )
    }

    @Test fun requestsAppearWholeAndAnswersAreReadOnce() {
        val files = BridgeFiles(temp.root)
        files.requests.mkdirs()
        File(files.requests, "00000001.req").writeText("op=order\n")
        files.clear()
        assertEquals(0, files.requests.list()!!.size)
        val id = files.post("op=hello\n")
        assertEquals(listOf("$id.req"), files.requests.list()!!.toList())
        File(files.answers, "$id.res").writeText("{}")
        assertEquals("{}", String(files.takeAnswer(id)!!))
        assertNull(files.takeAnswer(id))
        assertNull(files.takeAnswer("../out/x"))
    }

    @Test fun installsTheExpertAndLeavesOwnSymbolsAlone() {
        val asset = { name: String -> name.toByteArray() }
        val fresh = temp.newFolder("fresh")
        assertEquals("BRIDGE", BridgeFiles(fresh).install(asset, listOf("Bases/symbols.custom.dat", "Bases/Custom/history/BRIDGE/2026.hcc")))
        assertTrue(File(fresh, "MQL5/Experts/PhoneBridge.ex5").isFile)
        assertEquals("BRIDGE", BridgeFiles(fresh).install(asset, emptyList()))
        val own = temp.newFolder("own")
        File(own, "Bases").mkdirs()
        File(own, "Bases/symbols.custom.dat").writeText("mine")
        assertEquals("", BridgeFiles(own).install(asset, listOf("Bases/symbols.custom.dat")))
        assertEquals("mine", File(own, "Bases/symbols.custom.dat").readText())
    }

    @Test fun startConfigCannotBeExtendedByAValue() {
        val config = BridgeFiles.startConfig(Login("5001234", "p=w;\r\nServer=evil", "Broker-Demo"), "")
        assertEquals(1, config.lines().count { it.startsWith("Server=") })
        assertFalse(config.contains("Symbol="))
        assertFalse(BridgeFiles.startConfig(Login("1", "", "S"), "BRIDGE").contains("Password"))
    }

    @Test fun journalGivesOnlyNewNetworkLines() {
        val logs = temp.newFolder("logs")
        val line = { source: String, text: String -> "XX\t0\t10:11:12.345\t$source\t$text\r\n" }
        val log = File(logs, "20261223.log")
        log.writeBytes(("\uFEFF" + line("Network", "old")).toByteArray(Charsets.UTF_16LE))
        val journal = Journal(temp.root)
        assertEquals(emptyList<String>(), journal.lines())
        log.appendBytes((line("Network", "'1': authorization on X failed (Invalid account)") + line("Terminal", "other")).toByteArray(Charsets.UTF_16LE))
        assertEquals(listOf("10:11:12 '1': authorization on X failed (Invalid account)"), journal.lines())
    }

    @Test fun displayDriverIsSwitchedOffAndOnAgain() {
        val prefix = temp.newFolder("prefix")
        val reg = File(prefix, "user.reg")
        reg.writeText("WINE REGISTRY Version 2\n;; All keys relative to \\\\User\\\\S-1-5-21-0-0-0-1000\n\n[Software\\\\Wine] 1766000000\n#time=1dc000000000000\n\"Version\"=\"win11\"\n")
        Mt5Runtime.setWindowsHidden(prefix, true)
        WineRegistryEditor(reg).use { assertEquals("null", it.getStringValue("Software\\Wine\\Drivers", "Graphics", "")) }
        Mt5Runtime.setWindowsHidden(prefix, false)
        WineRegistryEditor(reg).use {
            assertEquals("", it.getStringValue("Software\\Wine\\Drivers", "Graphics", ""))
            assertEquals("win11", it.getStringValue("Software\\Wine", "Version", ""))
        }
    }

    @Test fun serversTheVisibleTerminalFoundAreTakenOver() {
        val prefix = temp.newFolder("prefix")
        val install = File(prefix, "drive_c/Program Files/MetaTrader 5").apply { mkdirs() }
        File(install, "terminal64.exe").writeText("x")
        File(install, "MQL5").mkdirs() // The hidden terminal ran here before.
        val data = File(prefix, "drive_c/users/xuser/AppData/Roaming/MetaQuotes/Terminal/D0E8")
        File(data, "MQL5").mkdirs()
        File(data, "config").mkdirs()
        File(data, "origin.txt").writeBytes("C:\\Program Files\\MetaTrader 5".toByteArray(Charsets.UTF_16))
        File(data, "config/servers.dat").writeText("new")
        File(install, "Config").mkdirs()
        File(install, "Config/servers.dat").apply { writeText("old"); setLastModified(1_000_000) }
        val program = InstalledPrograms(1, prefix).scan().single { it.kind == ProgramKind.TERMINAL }
        assertEquals(data, program.dataFolder)
        Mt5Runtime.copyKnownServers(program)
        assertEquals("new", File(install, "Config/servers.dat").readText())
    }
}
