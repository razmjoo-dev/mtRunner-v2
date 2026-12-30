package com.mtrunner.mt5

import android.annotation.SuppressLint
import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * The bridge to the Windows terminal behind the trading page. This version has no Windows engine yet,
 * so the terminal never starts: every call reports that, and the page keeps working with saved data.
 * A future engine replaces this object and keeps the same functions.
 */
@SuppressLint("StaticFieldLeak") // Holds no context at all.
object HiddenTerminal {
    interface Listener {
        fun onState(json: String)
        fun onLive(json: String)
        fun onAnswer(id: String)
    }

    @Volatile var listener: Listener? = null

    @JvmStatic
    val isActive: Boolean get() = false

    /** Tells the page the current state; there is never a terminal to look for. */
    fun refresh(context: Context) {
        listener?.onState(state(context))
    }

    fun state(context: Context): String = JSONObject()
        .put("phase", "stopped")
        .put("terminals", JSONArray())
        .put("terminal", "")
        .put("login", "")
        .put("server", "")
        .put("problem", NO_ENGINE)
        .put("journal", JSONArray())
        .toString()

    fun post(text: String): String = ""

    fun answer(id: String): ByteArray? = null

    fun start(context: Context, terminalKey: String, login: Login) {
        listener?.onState(state(context))
    }

    fun stop(context: Context, done: () -> Unit = {}) {
        listener?.onState(state(context))
        done()
    }

    private const val NO_ENGINE = "The Windows engine is not part of this version yet."
}
