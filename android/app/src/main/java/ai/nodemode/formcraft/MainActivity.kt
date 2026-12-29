package ai.nodemode.formcraft

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.hardware.input.InputManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.InputDevice
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {
    private lateinit var root: FrameLayout
    private var web: WebView? = null
    private var origin: String? = null
    private var shown = false
    private var loaded = false
    private val incoming = mutableListOf<String>()
    private val io = Executors.newSingleThreadExecutor()
    private var choosing: ValueCallback<Array<Uri>>? = null
    private var told = ""
    private var platform: ScriptHandler? = null
    private var asking: String? = null

    private val allow = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        asking?.let { done(it, if (granted) "yes" else "") }
        asking = null
    }

    private val devices = object : InputManager.InputDeviceListener {
        override fun onInputDeviceAdded(deviceId: Int) = reform()
        override fun onInputDeviceRemoved(deviceId: Int) = reform()
        override fun onInputDeviceChanged(deviceId: Int) = reform()
    }

    private val chooser = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val callback = choosing ?: return@registerForActivityResult
        choosing = null
        val data = result.data
        val clips = data?.clipData
        val picked = when {
            result.resultCode != RESULT_OK -> null
            clips != null -> Array(clips.itemCount) { clips.getItemAt(it).uri }
            data?.data != null -> arrayOf(data.data!!)
            else -> null
        }
        callback.onReceiveValue(picked)
    }

    private class Saving(val token: String, val from: File, val name: String)

    private var saving: Saving? = null
    private var savingFolder: Saving? = null

    private val saver = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val job = saving ?: return@registerForActivityResult
        saving = null
        val uri = result.data?.data
        if (result.resultCode != RESULT_OK || uri == null) {
            done(job.token, "")
            return@registerForActivityResult
        }
        io.execute {
            val name = Files.givenName(this, uri) ?: job.name
            val ok = Files.copyOut(this, job.from, uri)
            runOnUiThread {
                if (!ok) saveFailed(name)
                done(job.token, if (ok) name else "")
            }
        }
    }

    private val folderSaver = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val job = savingFolder ?: return@registerForActivityResult
        savingFolder = null
        val tree = result.data?.data
        if (result.resultCode != RESULT_OK || tree == null) {
            done(job.token, "")
            return@registerForActivityResult
        }
        io.execute {
            val got = Files.copyTree(this, job.from, tree)
            val answer = JSONObject().put("files", got.done).put("of", got.of).put("name", got.name).toString()
            runOnUiThread { done(job.token, answer) }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val view = web
                if (view != null && view.canGoBack()) view.goBack() else moveTaskToBack(true)
            }
        })
        take(intent)
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            say(getString(R.string.webview_old))
            return
        }
        begin()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        take(intent)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        reform()
    }

    override fun onStart() {
        super.onStart()
        (getSystemService(INPUT_SERVICE) as InputManager).registerInputDeviceListener(devices, null)
        web?.onResume()
        reform()
    }

    override fun onResume() {
        super.onResume()
        web?.evaluateJavascript("window.dispatchEvent(new CustomEvent('form-resume'));", null)
    }

    override fun onStop() {
        web?.onPause()
        (getSystemService(INPUT_SERVICE) as InputManager).unregisterInputDeviceListener(devices)
        super.onStop()
    }

    override fun onDestroy() {
        web?.let {
            root.removeView(it)
            it.destroy()
        }
        web = null
        if (isFinishing) (application as FormcraftApp).engine.stop()
        super.onDestroy()
    }

    private fun pointer(): Boolean = InputDevice.getDeviceIds().any { id ->
        InputDevice.getDevice(id)?.let {
            !it.isVirtual && !it.supportsSource(InputDevice.SOURCE_TOUCHSCREEN) && !it.supportsSource(InputDevice.SOURCE_STYLUS) &&
                (it.supportsSource(InputDevice.SOURCE_MOUSE) || it.supportsSource(InputDevice.SOURCE_TOUCHPAD))
        } == true
    }

    private fun keyboard(): Boolean = resources.configuration.keyboard == Configuration.KEYBOARD_QWERTY &&
        resources.configuration.hardKeyboardHidden != Configuration.HARDKEYBOARDHIDDEN_YES

    private fun formFactor(): String {
        val wide = resources.configuration.screenWidthDp
        return when {
            wide >= 1024 && pointer() -> "desktop"
            wide >= 600 -> "tablet"
            else -> "phone"
        }
    }

    private fun platformScript(): String =
        "window.__FORM_PLATFORM__ = Object.freeze({os: \"android\", form: \"${formFactor()}\", keyboard: ${keyboard()}});"

    private fun reform() {
        val view = web ?: return
        val here = origin ?: return
        val now = platformScript()
        if (now == told) return
        told = now
        platform?.remove()
        platform = WebViewCompat.addDocumentStartJavaScript(view, now, setOf(here))
        view.evaluateJavascript("${now}window.dispatchEvent(new CustomEvent('form-platform'));", null)
    }

    private fun say(text: String, again: (() -> Unit)? = null) {
        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 48, 48, 48)
        }
        page.addView(TextView(this).apply {
            setTextColor(Color.rgb(237, 237, 237))
            textSize = 16f
            setTextIsSelectable(true)
            this.text = text
        })
        if (again != null) page.addView(Button(this).apply {
            setText(R.string.try_again)
            setOnClickListener {
                isEnabled = false
                again()
            }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = 48 })
        root.removeAllViews()
        root.addView(ScrollView(this).apply { addView(page) })
    }

    private fun begin() {
        val engine = (application as FormcraftApp).engine
        engine.whenReady { result ->
            result.onSuccess { address ->
                engine.windowScript { kept -> if (!isDestroyed && web == null) open(address, kept) }
            }.onFailure {
                if (!isDestroyed) say(getString(R.string.engine_failed, it.message ?: it.javaClass.simpleName)) { begin() }
            }
        }
    }

    private fun saveFailed(name: String) = Toast.makeText(this, getString(R.string.save_failed, name), Toast.LENGTH_LONG).show()

    private fun take(intent: Intent?) {
        if (intent == null) return
        val uri: Uri = when (intent.action) {
            Intent.ACTION_VIEW -> intent.data
            Intent.ACTION_SEND -> if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                else @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_STREAM)
            else -> null
        } ?: return
        intent.action = Intent.ACTION_MAIN
        val name = Files.displayName(this, uri).orEmpty()
        if (intent.type != "application/x-formcraft-project" && !name.lowercase().endsWith(".fcrft")) {
            Toast.makeText(this, R.string.open_failed, Toast.LENGTH_LONG).show()
            return
        }
        io.execute {
            val file = Files.bringIn(this, uri)
            runOnUiThread {
                when {
                    file == null -> Toast.makeText(this, R.string.open_failed, Toast.LENGTH_LONG).show()
                    loaded -> hand(listOf(file.path))
                    else -> incoming.add(file.path)
                }
            }
        }
    }

    private fun hand(paths: List<String>) {
        val list = JSONArray(paths).toString()
        web?.evaluateJavascript("(function f(n){if(window.__formcraftOpen)window.__formcraftOpen($list);else if(n<60)setTimeout(function(){f(n+1)},250)})(0)", null)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun open(address: Engine.Address, kept: String) {
        root.removeAllViews()
        origin = address.origin
        val view = WebView(this)
        web = view
        view.setBackgroundColor(Color.BLACK)
        view.visibility = View.INVISIBLE
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            setSupportMultipleWindows(false)
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            textZoom = 100
            mediaPlaybackRequiresUserGesture = true
            userAgentString = "$userAgentString FormCraft-Android/${BuildConfig.VERSION_NAME}"
        }
        WebViewCompat.addDocumentStartJavaScript(view, "window.__FORMCRAFT_WINDOW_KEY = ${JSONObject.quote(address.key)};", setOf(address.origin))
        if (kept.isNotEmpty()) WebViewCompat.addDocumentStartJavaScript(view, kept, setOf(address.origin))
        told = platformScript()
        platform = WebViewCompat.addDocumentStartJavaScript(view, told, setOf(address.origin))
        view.addJavascriptInterface(Bridge(), "FormcraftAndroid")
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (ours(request.url)) return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url).addCategory(Intent.CATEGORY_BROWSABLE)) }
                return true
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (!ours(Uri.parse(url ?: ""))) return
                loaded = true
                if (!shown) {
                    shown = true
                    view.visibility = View.VISIBLE
                }
                if (incoming.isNotEmpty()) {
                    hand(incoming.toList())
                    incoming.clear()
                }
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                root.removeView(view)
                view.destroy()
                web = null
                loaded = false
                shown = false
                recreate()
                return true
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                choosing?.onReceiveValue(null)
                choosing = callback
                val types = params.acceptTypes.flatMap { it.split(',') }.map { it.trim() }.filter { it.isNotEmpty() }
                    .map { if (it.contains('/')) it else Files.mimeOf(it) }.distinct()
                    .let { if ("application/octet-stream" in it) emptyList() else it }
                val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).apply {
                    type = types.singleOrNull() ?: "*/*"
                    if (types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                }
                return try {
                    chooser.launch(pick)
                    true
                } catch (_: ActivityNotFoundException) {
                    choosing = null
                    false
                }
            }
        }
        view.setDownloadListener { url, _, _, mime, _ ->
            Log.w("FormCraft", "a download nobody handles: $mime ${url.substringBefore('?').take(80)}")
            Toast.makeText(this, R.string.download_unhandled, Toast.LENGTH_LONG).show()
        }
        root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        CookieManager.getInstance().setCookie(address.origin, "formcraft-window=${address.key}; HttpOnly; SameSite=Strict; Path=/") {
            if (web === view) view.loadUrl(Uri.parse(address.origin).buildUpon().path("/").build().toString())
        }
    }

    private fun ours(uri: Uri): Boolean {
        val here = origin?.let { Uri.parse(it) } ?: return false
        return uri.scheme == "http" && uri.host == here.host && uri.port == here.port
    }

    private fun done(token: String, value: String) {
        web?.evaluateJavascript("window.__formcraftAndroidDone && window.__formcraftAndroidDone(${JSONObject.quote(token)}, ${JSONObject.quote(value)})", null)
    }

    private fun onOurs(token: String, action: () -> Unit) {
        runOnUiThread {
            val view = web
            if (view == null || !ours(Uri.parse(view.url ?: ""))) {
                done(token, "")
                return@runOnUiThread
            }
            action()
        }
    }

    inner class Bridge {
        @JavascriptInterface
        fun termuxProbe(token: String) = onOurs(token) {
            Termux.probe(this@MainActivity) { state -> done(token, state.json()) }
        }

        @JavascriptInterface
        fun termuxAllow(token: String) = onOurs(token) {
            asking?.let { done(it, "") }
            asking = token
            allow.launch(Termux.PERMISSION)
        }

        @JavascriptInterface
        fun termuxStart(token: String, id: String) = onOurs(token) {
            done(token, if (Termux.start(this@MainActivity, id)) "ok" else "")
        }

        @JavascriptInterface
        fun save(token: String, path: String, name: String, mime: String) = onOurs(token) {
            val file = Files.fromOutbox(this@MainActivity, path)?.takeIf { it.isFile }
            val asked = Files.saveName(name, file?.name ?: "FormCraft")
            if (file == null) {
                saveFailed(asked)
                done(token, "")
                return@onOurs
            }
            saving?.let { done(it.token, "") }
            saving = Saving(token, file, asked)
            val ask = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime.substringBefore(';').trim().ifEmpty { Files.mimeOf(asked) })
                .putExtra(Intent.EXTRA_TITLE, asked)
            try {
                saver.launch(ask)
            } catch (_: ActivityNotFoundException) {
                saving = null
                saveFailed(asked)
                done(token, "")
            }
        }

        @JavascriptInterface
        fun saveFolder(token: String, path: String) = onOurs(token) {
            val folder = Files.fromOutbox(this@MainActivity, path)?.takeIf { it.isDirectory }
            if (folder == null) {
                saveFailed(path.trimEnd('/').substringAfterLast('/'))
                done(token, "")
                return@onOurs
            }
            savingFolder?.let { done(it.token, "") }
            savingFolder = Saving(token, folder, folder.name)
            try {
                folderSaver.launch(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE))
            } catch (_: ActivityNotFoundException) {
                savingFolder = null
                saveFailed(folder.name)
                done(token, "")
            }
        }
    }
}
