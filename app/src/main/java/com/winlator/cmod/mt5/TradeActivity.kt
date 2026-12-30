package com.winlator.cmod.mt5

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream

/** The trading screen: the page in `assets/trade`, with the hidden MetaTrader behind it. */
class TradeActivity : AppCompatActivity(), HiddenTerminal.Listener {
    private lateinit var web: WebView
    private var visible = false

    @SuppressLint("SetJavaScriptEnabled") // Only the app's own page is ever loaded.
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = BACKGROUND
        window.navigationBarColor = BACKGROUND
        web = WebView(this)
        web.setBackgroundColor(BACKGROUND)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100
        }
        web.webViewClient = Pages()
        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                Log.d(TAG, "${message.messageLevel()} ${message.message()} (${message.sourceId()}:${message.lineNumber()})")
                return true
            }
        }
        web.addJavascriptInterface(Bridge(), "Mt5Native")
        // The assistant's MCP server runs while this screen is open: each tool runs on the page, and its answer comes back.
        McpServer.start(this) { reqId, name, args ->
            runOnUiThread {
                if (!isDestroyed) web.evaluateJavascript("window.tcMcp && window.tcMcp(${JSONObject.quote(reqId)}, ${JSONObject.quote(name)}, ${JSONObject.quote(args)})", null)
            }
        }
        setContentView(web, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = web.evaluateJavascript("window.__back ? window.__back() : false") { closed ->
                if (closed != "true") finish()
            }
        })
        HiddenTerminal.listener = this
        web.loadUrl("$ORIGIN/index.html")
        HiddenTerminal.refresh(this)
    }

    override fun onStart() {
        super.onStart()
        visible = true
        web.onResume()
        HiddenTerminal.refresh(this)
    }

    override fun onStop() {
        super.onStop()
        visible = false
        web.onPause()
    }

    override fun onDestroy() {
        if (HiddenTerminal.listener === this) HiddenTerminal.listener = null
        McpServer.stop()
        (web.parent as? ViewGroup)?.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    override fun onState(json: String) = call("state", json)
    override fun onLive(json: String) {
        if (visible) call("live", json)
    }
    override fun onAnswer(id: String) = call("res", id)

    private fun call(kind: String, payload: String) = runOnUiThread {
        if (!isDestroyed) web.evaluateJavascript("window.__mt5 && window.__mt5('$kind', ${JSONObject.quote(payload)})", null)
    }

    /** An alert of a chart, on the phone's notification bar: it shows with the screen off too, and the page's sound is the same. */
    private fun alertNotification(title: String, text: String) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val channel = "mt5-alerts"
        manager.createNotificationChannel(NotificationChannel(channel, "هشدارهای نمودار", NotificationManager.IMPORTANCE_HIGH))
        val note = Notification.Builder(this, channel)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .build()
        manager.notify((System.currentTimeMillis() % 100000).toInt(), note)
    }

    /** What the page can ask of the app (`Mt5Native` in the page's src/native.ts). Called off the main thread. */
    private inner class Bridge {
        @JavascriptInterface fun post(text: String): String = HiddenTerminal.post(text)
        @JavascriptInterface fun state(): String = HiddenTerminal.state(this@TradeActivity)
        @JavascriptInterface fun connect(request: String) {
            val json = JSONObject(request)
            HiddenTerminal.start(this@TradeActivity, json.getString("terminal"), Login(json.getString("login"), json.getString("password"), json.getString("server")))
        }
        @JavascriptInterface fun stop() = HiddenTerminal.stop(this@TradeActivity)
        @JavascriptInterface fun openPrograms() = runOnUiThread { finish() }
        @JavascriptInterface fun saveImage(name: String, base64: String): String = Pictures.save(this@TradeActivity, name, base64)
        @JavascriptInterface fun alert(title: String, text: String) = alertNotification(title, text)
        @JavascriptInterface fun mcpDone(reqId: String, json: String) = McpServer.complete(reqId, json)
        @JavascriptInterface fun mcpTools(json: String) = McpServer.setTools(json)
        @JavascriptInterface fun mcpInfo(): String = McpServer.info(this@TradeActivity)
    }

    /** Serves the page from the app and MetaTrader's answers from its folder; nothing else is reachable. */
    private inner class Pages : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            if (request.url.scheme == "blob" || request.url.scheme == "data") return null
            val url = request.url.toString().substringBefore('?').substringBefore('#')
            if (!url.startsWith("$ORIGIN/")) return missing()
            val path = url.removePrefix("$ORIGIN/")
            if (path.startsWith("bridge/")) {
                val answer = HiddenTerminal.answer(path.removePrefix("bridge/").removeSuffix(".res")) ?: return missing()
                return response("application/json", ByteArrayInputStream(answer))
            }
            if (".." in path) return missing()
            val type = TYPES[path.substringAfterLast('.')] ?: return missing()
            return try {
                response(type, assets.open("trade/$path"))
            } catch (e: IOException) {
                missing()
            }
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = !request.url.toString().startsWith("$ORIGIN/")

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Log.e(TAG, "The page's process ended, crashed: ${detail.didCrash()}")
            recreate()
            return true
        }

        private fun response(type: String, data: InputStream) = WebResourceResponse(type, "utf-8", 200, "OK", mapOf("Cache-Control" to "no-store"), data)
        private fun missing() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }

    private companion object {
        const val TAG = "Mt5Trade"
        const val ORIGIN = "https://appassets.androidplatform.net"
        val BACKGROUND = Color.rgb(0x0F, 0x12, 0x17)
        val TYPES = mapOf("html" to "text/html", "js" to "text/javascript", "css" to "text/css", "svg" to "image/svg+xml", "woff2" to "font/woff2")
    }
}
