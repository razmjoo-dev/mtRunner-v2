package com.winlator.cmod.mt5

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * The chart as an MCP server (Streamable HTTP, JSON answers) on the phone's loopback address, for an assistant on the
 * same phone (nanoMuse). Only the trading screen runs it, while it is open: the tools are the chart's own (see
 * `trade-ui/src/mcp.ts`), which read the chart and change what it shows; none places an order. Every request must carry
 * the token: `Authorization: Bearer <token>`, kept on the phone and shown on the page's "دستیار" sheet.
 */
object McpServer {
    const val PORT = 8765
    private const val PREFS = "mt5_mcp"
    private const val MAX_BODY = 256 * 1024
    private const val CALL_TIMEOUT_SECONDS = 15L
    private const val PROTOCOL = "2025-03-26"

    private val pending = ConcurrentHashMap<String, CompletableFuture<String>>()

    @Volatile private var tools: JSONArray = JSONArray()
    @Volatile private var server: ServerSocket? = null

    /** The chart's page: the tools it offers, as a JSON array (sent once, when the page starts). */
    fun setTools(json: String) {
        tools = JSONArray(json)
    }

    /** The chart's page: the answer of a tool call (`reqId` as the call gave it). */
    fun complete(reqId: String, json: String) {
        pending.remove(reqId)?.complete(json)
    }

    /** The address and the token, as JSON `{"url","token"}`: what the assistant is given. */
    fun info(context: Context): String = JSONObject().put("url", "http://127.0.0.1:$PORT/mcp").put("token", token(context)).toString()

    private fun token(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        prefs.getString("token", null)?.let { return it }
        val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val value = bytes.joinToString("") { "%02x".format(it) }
        prefs.edit().putString("token", value).apply()
        return value
    }

    /**
     * Starts listening on the loopback address. `call` runs one chart tool: the page answers with `complete`.
     * Returns false when the port is taken; the chart still works without the assistant.
     */
    @Synchronized
    fun start(context: Context, call: (reqId: String, name: String, argsJson: String) -> Unit): Boolean {
        if (server != null) return true
        val expected = token(context)
        return try {
            val socket = ServerSocket()
            socket.reuseAddress = true
            socket.bind(InetSocketAddress(InetAddress.getLoopbackAddress(), PORT))
            server = socket
            Thread {
                while (!socket.isClosed) {
                    val client = try {
                        socket.accept()
                    } catch (_: Exception) {
                        break
                    }
                    Thread { serve(client, expected, call) }.apply { isDaemon = true }.start()
                }
            }.apply { isDaemon = true; name = "mcp-accept" }.start()
            true
        } catch (_: Exception) {
            false
        }
    }

    @Synchronized
    fun stop() {
        server?.close()
        server = null
        for ((_, waiting) in pending) waiting.cancel(true)
        pending.clear()
    }

    private fun serve(client: Socket, expected: String, call: (String, String, String) -> Unit) {
        client.use { socket ->
            socket.soTimeout = 30_000
            val input = BufferedInputStream(socket.getInputStream())
            val output = socket.getOutputStream()
            try {
                val request = readHead(input) ?: return
                val parts = request.first.split(" ")
                if (parts.size < 2) return respond(output, 400, "Bad Request")
                val (method, path) = parts[0] to parts[1].substringBefore('?')
                val headers = request.second
                if (path != "/mcp") return respond(output, 404, "Not Found")
                if (!authorized(headers["authorization"], expected)) return respond(output, 401, "Unauthorized")
                if (method != "POST") return respond(output, 405, "Method Not Allowed", extra = "Allow: POST\r\n")
                val length = headers["content-length"]?.toIntOrNull() ?: return respond(output, 411, "Length Required")
                if (length < 0 || length > MAX_BODY) return respond(output, 413, "Payload Too Large")
                val body = readBody(input, length)
                val answer = handle(body, call) ?: return respond(output, 202, "Accepted")
                respond(output, 200, "OK", answer, "application/json")
            } catch (_: Exception) {
                // A broken or slow request is dropped: the assistant asks again.
            }
        }
    }

    private fun authorized(header: String?, expected: String): Boolean {
        if (header == null || !header.startsWith("Bearer ")) return false
        val given = header.substring("Bearer ".length).toByteArray()
        return MessageDigest.isEqual(given, expected.toByteArray())
    }

    /** One JSON-RPC message, or a batch. Null when nothing is to be answered (notifications only). */
    private fun handle(body: ByteArray, call: (String, String, String) -> Unit): String? {
        val text = String(body, Charsets.UTF_8)
        if (text.trimStart().startsWith("[")) {
            val batch = JSONArray(text)
            val answers = JSONArray()
            for (i in 0 until batch.length()) rpc(batch.getJSONObject(i), call)?.let { answers.put(it) }
            return if (answers.length() == 0) null else answers.toString()
        }
        val message = try {
            JSONObject(text)
        } catch (_: Exception) {
            return error(JSONObject.NULL, -32700, "parse error").toString()
        }
        return rpc(message, call)?.toString()
    }

    private fun rpc(message: JSONObject, call: (String, String, String) -> Unit): JSONObject? {
        val id = message.opt("id")
        val method = message.optString("method")
        val params = message.optJSONObject("params") ?: JSONObject()
        // A notification has no id and is not answered.
        if (!message.has("id")) return null
        return try {
            val result: Any = when (method) {
                "initialize" -> JSONObject()
                    .put("protocolVersion", params.optString("protocolVersion", PROTOCOL))
                    .put("capabilities", JSONObject().put("tools", JSONObject()))
                    .put("serverInfo", JSONObject().put("name", "TradeCanvas (phone)").put("version", "1.0"))
                "ping" -> JSONObject()
                "tools/list" -> JSONObject().put("tools", tools)
                "tools/call" -> callTool(params, call)
                else -> return error(id, -32601, "no method $method")
            }
            JSONObject().put("jsonrpc", "2.0").put("id", id).put("result", result)
        } catch (e: Exception) {
            error(id, -32602, e.message ?: "bad request")
        }
    }

    private fun callTool(params: JSONObject, call: (String, String, String) -> Unit): JSONObject {
        val name = params.optString("name")
        val args = params.optJSONObject("arguments") ?: JSONObject()
        val reqId = UUID.randomUUID().toString()
        val waiting = CompletableFuture<String>()
        pending[reqId] = waiting
        call(reqId, name, args.toString())
        val answer = try {
            JSONObject(waiting.get(CALL_TIMEOUT_SECONDS, TimeUnit.SECONDS))
        } catch (_: Exception) {
            JSONObject().put("ok", false).put("error", "the chart did not answer; keep the trading screen open")
        } finally {
            pending.remove(reqId)
        }
        val ok = answer.optBoolean("ok")
        val text = if (ok) answer.optJSONObject("result")?.toString() ?: answer.opt("result")?.toString() ?: "null" else answer.optString("error", "failed")
        return JSONObject()
            .put("content", JSONArray().put(JSONObject().put("type", "text").put("text", text)))
            .put("isError", !ok)
    }

    private fun error(id: Any?, code: Int, message: String): JSONObject = JSONObject()
        .put("jsonrpc", "2.0")
        .put("id", id ?: JSONObject.NULL)
        .put("error", JSONObject().put("code", code).put("message", message))

    private fun readHead(input: InputStream): Pair<String, Map<String, String>>? {
        val first = readLine(input) ?: return null
        val headers = HashMap<String, String>()
        while (true) {
            val line = readLine(input) ?: break
            if (line.isEmpty()) break
            val colon = line.indexOf(':')
            if (colon > 0) headers[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
        }
        return first to headers
    }

    private fun readLine(input: InputStream): String? {
        val line = ByteArrayOutputStream()
        while (true) {
            val byte = input.read()
            if (byte < 0) return if (line.size() == 0) null else line.toString(Charsets.ISO_8859_1.name())
            if (byte == '\n'.code) break
            if (byte != '\r'.code) line.write(byte)
            if (line.size() > 8192) return null
        }
        return line.toString(Charsets.ISO_8859_1.name())
    }

    private fun readBody(input: InputStream, length: Int): ByteArray {
        val body = ByteArray(length)
        var read = 0
        while (read < length) {
            val n = input.read(body, read, length - read)
            if (n < 0) throw java.io.EOFException()
            read += n
        }
        return body
    }

    private fun respond(output: OutputStream, status: Int, reason: String, body: String = "", type: String = "text/plain", extra: String = "") {
        val bytes = body.toByteArray(Charsets.UTF_8)
        val head = "HTTP/1.1 $status $reason\r\nContent-Type: $type; charset=utf-8\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n$extra\r\n"
        output.write(head.toByteArray(Charsets.ISO_8859_1))
        output.write(bytes)
        output.flush()
    }
}
