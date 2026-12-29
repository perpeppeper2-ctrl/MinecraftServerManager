package dev.local.mcservermobile

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

class MainActivity : AppCompatActivity() {
    private val prefsName = "mc_mobile_host_prefs"
    private val keyAgentUrl = "agent_url"
    private val defaultAgentUrl = "http://127.0.0.1:8787"

    private lateinit var webView: WebView
    private lateinit var fallbackPanel: ScrollView
    private lateinit var txtAgentStatus: TextView
    private lateinit var inputAgentUrl: EditText

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val root = findViewById<View>(R.id.rootContainer)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        val serviceIntent = Intent(this, ServerForegroundService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(serviceIntent)
        } else {
            startService(serviceIntent)
        }

        webView = findViewById(R.id.webview)
        fallbackPanel = findViewById(R.id.fallbackPanel)
        txtAgentStatus = findViewById(R.id.txtAgentStatus)
        inputAgentUrl = findViewById(R.id.inputAgentUrl)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        webView.webViewClient = WebViewClient()

        val prefs = getSharedPreferences(prefsName, Context.MODE_PRIVATE)
        val savedUrl = prefs.getString(keyAgentUrl, defaultAgentUrl) ?: defaultAgentUrl
        inputAgentUrl.setText(savedUrl)

        findViewById<Button>(R.id.btnConnectAgent).setOnClickListener {
            val url = normalizeUrl(inputAgentUrl.text.toString())
            inputAgentUrl.setText(url)
            prefs.edit().putString(keyAgentUrl, url).apply()
            probeAndLoad(url)
        }

        probeAndLoad(savedUrl)
    }

    private fun normalizeUrl(raw: String): String {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return defaultAgentUrl
        return if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            trimmed
        } else {
            "http://$trimmed"
        }
    }

    private fun probeAndLoad(baseUrl: String) {
        webView.visibility = View.GONE
        fallbackPanel.visibility = View.VISIBLE
        txtAgentStatus.text = "Checking MC Mobile Server Agent at $baseUrl..."

        thread {
            val result = try {
                val conn = (URL("$baseUrl/api/status").openConnection() as HttpURLConnection).apply {
                    connectTimeout = 2000
                    readTimeout = 2000
                    requestMethod = "GET"
                }
                val code = conn.responseCode
                val body = if (code in 200..299) {
                    conn.inputStream.bufferedReader().use { it.readText() }
                } else {
                    ""
                }
                conn.disconnect()
                when {
                    code in 200..299 && body.contains("\"bedrockPort\"") && body.contains("\"crossplayMods\"") ->
                        ProbeResult.Ok
                    code in 200..499 ->
                        ProbeResult.WrongService(code)
                    else ->
                        ProbeResult.Unreachable("HTTP $code")
                }
            } catch (e: Exception) {
                ProbeResult.Unreachable(e.javaClass.simpleName)
            }

            runOnUiThread {
                when (result) {
                    is ProbeResult.Ok -> {
                        fallbackPanel.visibility = View.GONE
                        webView.visibility = View.VISIBLE
                        webView.loadUrl(baseUrl)
                    }
                    is ProbeResult.WrongService -> {
                        txtAgentStatus.text =
                            "Another app or proxy answered at $baseUrl (HTTP ${result.code}), not MC Mobile Server Agent.\nStart Termux agent on a free port (e.g. MC_MOBILE_AGENT_PORT=18787) and update the URL below."
                    }
                    is ProbeResult.Unreachable -> {
                        txtAgentStatus.text =
                            "Could not reach MC Mobile Server Agent at $baseUrl (${result.reason}).\nStart the Termux agent first, or enter another host URL below."
                    }
                }
            }
        }
    }

    private sealed class ProbeResult {
        object Ok : ProbeResult()
        data class WrongService(val code: Int) : ProbeResult()
        data class Unreachable(val reason: String) : ProbeResult()
    }

    override fun onBackPressed() {
        if (webView.visibility == View.VISIBLE && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
