package ai.nodemode.formcraft

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import java.util.concurrent.Executors

private const val MCP_PATH = "/mcp"
private const val WATCH_MS = 3000L

class Engine(private val context: Context) {
    data class Address(val origin: String, val key: String)

    private val worker = Executors.newSingleThreadExecutor { task -> Thread(task, "formcraft-python").apply { isDaemon = true } }
    private val main = Handler(Looper.getMainLooper())
    private val waiting = mutableListOf<(Result<Address>) -> Unit>()
    private var outcome: Result<Address>? = null
    private var starting = false
    private var turn = 0

    private fun module() = Python.getInstance().getModule("formcraft_android")

    private fun alive(): Boolean = runCatching { module().callAttr("alive").toBoolean() }.getOrDefault(false)

    private fun watch(mine: Int) {
        Thread({
            while (alive()) Thread.sleep(WATCH_MS)
            main.post {
                if (mine == turn) {
                    outcome = null
                    EngineProvider.clear()
                }
            }
        }, "formcraft-watch").apply { isDaemon = true }.start()
    }

    fun stop() {
        turn++
        outcome = null
        starting = false
        waiting.clear()
        EngineProvider.clear()
        worker.execute {
            runCatching { module().callAttr("stop") }
            EngineProvider.clear()
        }
    }

    fun windowScript(done: (String) -> Unit) {
        worker.execute {
            val script = runCatching { module().callAttr("window_script").toString() }.getOrDefault("")
            main.post { done(script) }
        }
    }

    fun whenReady(done: (Result<Address>) -> Unit) {
        outcome?.let { done(it); return }
        waiting.add(done)
        if (starting) return
        starting = true
        val mine = ++turn
        worker.execute {
            val result = runCatching {
                if (!Python.isStarted()) Python.start(AndroidPlatform(context))
                if (!alive()) runCatching { module().callAttr("stop") }
                val said = module()
                    .callAttr("start", Files.home(context).absolutePath, context.applicationInfo.nativeLibraryDir, Secrets.key(context)).toString()
                val parts = said.split("\n", limit = 2)
                require(parts.size == 2 && parts[0].startsWith("http://127.0.0.1:")) { "the engine gave no address" }
                EngineProvider.publish(parts[0], parts[1], MCP_PATH)
                Address(parts[0], parts[1])
            }
            if (result.isFailure) EngineProvider.clear() else watch(mine)
            main.post {
                if (mine != turn) return@post
                outcome = result.takeIf { it.isSuccess }
                starting = false
                val calls = waiting.toList()
                waiting.clear()
                calls.forEach { it(result) }
            }
        }
    }
}
