package com.mtrunner.mt5

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.appcompat.app.AppCompatActivity

/** The start screen of the app. */
class Mt5HomeActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            Mt5HomeScreen(onOpenTrading = { startActivity(Intent(this, TradeActivity::class.java)) })
        }
    }
}
