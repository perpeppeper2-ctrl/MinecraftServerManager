package dev.open.mcservercompanion

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.net.InetSocketAddress
import java.net.Socket
import kotlin.concurrent.thread

class MainActivity : AppCompatActivity() {

    private val prefsName = "mc_companion_prefs"
    private val keyName = "server_name"
    private val keyHost = "server_host"
    private val keyPort = "server_port"

    private lateinit var inputName: EditText
    private lateinit var inputHost: EditText
    private lateinit var inputPort: EditText
    private lateinit var txtStatus: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val root = findViewById<View>(R.id.rootScroll)
        val basePadL = root.paddingLeft
        val basePadT = root.paddingTop
        val basePadR = root.paddingRight
        val basePadB = root.paddingBottom
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(basePadL + bars.left, basePadT + bars.top, basePadR + bars.right, basePadB + bars.bottom)
            insets
        }

        inputName = findViewById(R.id.inputServerName)
        inputHost = findViewById(R.id.inputServerHost)
        inputPort = findViewById(R.id.inputServerPort)
        txtStatus = findViewById(R.id.txtStatus)

        val prefs = getSharedPreferences(prefsName, Context.MODE_PRIVATE)
        inputName.setText(prefs.getString(keyName, "My Minecraft Server"))
        inputHost.setText(prefs.getString(keyHost, ""))
        inputPort.setText(prefs.getString(keyPort, "19132"))

        findViewById<Button>(R.id.btnSaveProfile).setOnClickListener {
            saveProfile()
            txtStatus.text = "Saved profile locally."
        }

        findViewById<Button>(R.id.btnCopyAddress).setOnClickListener {
            val host = inputHost.text.toString().trim()
            val port = parsePort()
            if (host.isEmpty()) {
                txtStatus.text = "Please enter a server host first."
                return@setOnClickListener
            }
            val addr = "$host:$port"
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("Minecraft Bedrock Address", addr))
            txtStatus.text = "Copied $addr to clipboard."
        }

        findViewById<Button>(R.id.btnJoinMinecraft).setOnClickListener {
            val name = inputName.text.toString().trim().ifEmpty { "Minecraft Server" }
            val host = inputHost.text.toString().trim()
            val port = parsePort()
            if (host.isEmpty()) {
                txtStatus.text = "Please enter a server host before joining."
                return@setOnClickListener
            }
            saveProfile()
            val encodedName = Uri.encode(name)
            val uri = Uri.parse("minecraft://?addExternalServer=$encodedName|$host:$port")
            val intent = Intent(Intent.ACTION_VIEW, uri)
            try {
                startActivity(intent)
                txtStatus.text = "Opened Minecraft Bedrock for $host:$port. Check Play > Servers > My servers (duplicates are skipped)."
            } catch (_: Exception) {
                txtStatus.text = "Minecraft Bedrock app not found. Address saved: $host:$port"
            }
        }

        findViewById<Button>(R.id.btnCheckHost).setOnClickListener {
            val host = inputHost.text.toString().trim()
            val port = parsePort()
            if (host.isEmpty()) {
                txtStatus.text = "Please enter a server host to test."
                return@setOnClickListener
            }
            txtStatus.text = "Testing $host:$port..."
            thread {
                val msg = try {
                    val start = System.nanoTime()
                    Socket().use { socket ->
                        socket.connect(InetSocketAddress(host, port), 3500)
                    }
                    val ms = (System.nanoTime() - start) / 1_000_000.0
                    "TCP signaling reachable on $host:$port (%.1f ms).".format(ms)
                } catch (e: Exception) {
                    "TCP check failed for $host:$port (${e.javaClass.simpleName}). Note: UDP-only Bedrock servers still work inside Minecraft."
                }
                runOnUiThread {
                    txtStatus.text = msg
                }
            }
        }

        findViewById<Button>(R.id.btnOpenTailscale).setOnClickListener {
            val launch = packageManager.getLaunchIntentForPackage("com.tailscale.ipn")
            if (launch != null) {
                startActivity(launch)
                txtStatus.text = "Opened official Tailscale app."
            } else {
                val storeIntent = Intent(
                    Intent.ACTION_VIEW,
                    Uri.parse("market://details?id=com.tailscale.ipn")
                )
                try {
                    startActivity(storeIntent)
                    txtStatus.text = "Opening Play Store to install official Tailscale."
                } catch (_: Exception) {
                    startActivity(
                        Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("https://play.google.com/store/apps/details?id=com.tailscale.ipn")
                        )
                    )
                    txtStatus.text = "Opening browser to install official Tailscale."
                }
            }
        }
    }

    private fun parsePort(): Int {
        val raw = inputPort.text.toString().trim().toIntOrNull() ?: 19132
        return raw.coerceIn(1, 65535)
    }

    private fun saveProfile() {
        getSharedPreferences(prefsName, Context.MODE_PRIVATE)
            .edit()
            .putString(keyName, inputName.text.toString().trim())
            .putString(keyHost, inputHost.text.toString().trim())
            .putString(keyPort, parsePort().toString())
            .apply()
    }
}
