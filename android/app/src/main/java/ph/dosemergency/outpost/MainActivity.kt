package ph.dosemergency.outpost

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.net.http.SslError
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.widget.EditText
import android.widget.LinearLayout
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import java.net.URI
import java.security.MessageDigest

/**
 * Thin wrapper that opens the outpost web app served by the barangay hall server.
 * It grants camera, microphone and location to that server only, keeps the screen on,
 * and can trust the server's self-signed certificate if (and only if) its SHA-256
 * fingerprint matches the one entered in settings.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var prefs: android.content.SharedPreferences

    private val serverUrl: String get() = prefs.getString("server", "") ?: ""
    private val pinnedFingerprint: String get() = (prefs.getString("fingerprint", "") ?: "").replace(":", "").replace(" ", "").uppercase()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        prefs = getSharedPreferences("dos", Context.MODE_PRIVATE)

        webView = WebView(this)
        setContentView(webView)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            setGeolocationEnabled(true)
            mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                // Accept only the exact certificate the administrator pinned for the configured server.
                val cert = error.certificate
                val pinned = pinnedFingerprint
                if (pinned.isNotEmpty() && hostOf(error.url) == hostOf(serverUrl) && sha256(cert) == pinned) handler.proceed()
                else handler.cancel()
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showOffline()
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                // Stay inside the configured server
                return hostOf(request.url.toString()) != hostOf(serverUrl)
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    if (hostOf(request.origin.toString()) == hostOf(serverUrl)) request.grant(request.resources) else request.deny()
                }
            }

            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                callback.invoke(origin, hostOf(origin) == hostOf(serverUrl), false)
            }
        }

        requestRuntimePermissions()
        if (serverUrl.isEmpty()) askServer(firstTime = true) else load()
    }

    private fun load() {
        val base = serverUrl.trimEnd('/')
        webView.loadUrl("$base/outpost/")
    }

    private fun showOffline() {
        val html = """
            <html><body style='background:#0f172a;color:#f1f5f9;font-family:sans-serif;text-align:center;padding:2em'>
            <h2>Cannot reach the server</h2>
            <p>Check the network (Wi-Fi, mobile data or VPN) and the server address.</p>
            <p><button style='font-size:1.3em;padding:.6em 1.2em' onclick='location.reload()'>Try again</button></p>
            <p style='color:#94a3b8'>Menu: press and hold the back button to change the server address.</p>
            </body></html>
        """.trimIndent()
        webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    // Long-press BACK to change the server address
    override fun onKeyLongPress(keyCode: Int, event: android.view.KeyEvent?): Boolean {
        if (keyCode == android.view.KeyEvent.KEYCODE_BACK) { askServer(firstTime = false); return true }
        return super.onKeyLongPress(keyCode, event)
    }

    override fun onKeyDown(keyCode: Int, event: android.view.KeyEvent?): Boolean {
        if (keyCode == android.view.KeyEvent.KEYCODE_BACK) { event?.startTracking(); return true }
        return super.onKeyDown(keyCode, event)
    }

    override fun onKeyUp(keyCode: Int, event: android.view.KeyEvent?): Boolean {
        if (keyCode == android.view.KeyEvent.KEYCODE_BACK && event?.isTracking == true && !event.isCanceled) {
            if (webView.canGoBack()) webView.goBack()
            return true
        }
        return super.onKeyUp(keyCode, event)
    }

    private fun askServer(firstTime: Boolean) {
        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(48, 24, 48, 0) }
        val url = EditText(this).apply { hint = "Server address, e.g. https://192.168.10.10:8000"; setText(serverUrl) }
        val fp = EditText(this).apply { hint = "Certificate SHA-256 fingerprint (only for a self-signed https server)"; setText(prefs.getString("fingerprint", "")) }
        layout.addView(url); layout.addView(fp)
        AlertDialog.Builder(this)
            .setTitle("Server settings")
            .setView(layout)
            .setCancelable(!firstTime)
            .setPositiveButton("Save") { _, _ ->
                prefs.edit().putString("server", url.text.toString().trim()).putString("fingerprint", fp.text.toString().trim()).apply()
                load()
            }
            .apply { if (!firstTime) setNegativeButton("Cancel", null) }
            .show()
    }

    private fun requestRuntimePermissions() {
        val needed = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
            .filter { ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED }
        if (needed.isNotEmpty()) ActivityCompat.requestPermissions(this, needed.toTypedArray(), 1)
    }

    private fun hostOf(url: String): String = try { URI(url).let { "${it.scheme}://${it.host}:${if (it.port == -1) (if (it.scheme == "https") 443 else 80) else it.port}" } } catch (e: Exception) { "" }

    private fun sha256(cert: android.net.http.SslCertificate): String {
        val bundle = android.net.http.SslCertificate.saveState(cert)
        val der = bundle.getByteArray("x509-certificate") ?: return ""
        return MessageDigest.getInstance("SHA-256").digest(der).joinToString("") { "%02X".format(it) }
    }

    override fun onDestroy() { webView.destroy(); super.onDestroy() }
}
