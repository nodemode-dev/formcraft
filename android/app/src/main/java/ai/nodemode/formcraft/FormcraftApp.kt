package ai.nodemode.formcraft

import android.app.Application

class FormcraftApp : Application() {
    val engine: Engine by lazy { Engine(this) }
}
