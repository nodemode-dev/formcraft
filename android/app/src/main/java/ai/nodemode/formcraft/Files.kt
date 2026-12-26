package ai.nodemode.formcraft

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.webkit.MimeTypeMap
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

object Files {
    private const val NAME_MAX = 120
    private const val EXTENSION = ".fcrft"
    private const val SIZE_MAX = 4L * 1024 * 1024 * 1024
    private const val SAVE_NAME_BYTES = 200
    private val unsafe = Regex("[^A-Za-z0-9 ._()-]")
    private val unsafeOut = Regex("[\\p{Cntrl}/\\\\:*?\"<>|]")

    fun home(context: Context): File = context.filesDir.canonicalFile

    fun inbox(context: Context): File = File(home(context), "FormCraft/Opened").apply { mkdirs() }

    fun fromOutbox(context: Context, path: String): File? = runCatching {
        val outbox = File(home(context), "FormCraft/Outbox").canonicalFile
        File(path).canonicalFile.takeIf { it.exists() && it.path.startsWith(outbox.path + File.separator) }
    }.getOrNull()

    fun saveName(given: String, fallback: String): String {
        val clean = unsafeOut.replace(given, "_").trim('.', ' ').ifEmpty { fallback }
        val ending = clean.substringAfterLast('.', "").let { if (it.length in 1..8) ".$it" else "" }
        var stem = clean.removeSuffix(ending)
        while (stem.toByteArray().size > SAVE_NAME_BYTES) stem = stem.dropLast(if (stem.last().isLowSurrogate()) 2 else 1)
        return stem.trimEnd('.', ' ') + ending
    }

    fun givenName(context: Context, uri: Uri): String? = runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }
    }.getOrNull()?.takeIf { it.isNotBlank() }

    fun displayName(context: Context, uri: Uri): String? = givenName(context, uri) ?: uri.lastPathSegment?.substringAfterLast('/')

    fun copyOut(context: Context, file: File, uri: Uri): Boolean = runCatching {
        context.contentResolver.openOutputStream(uri, "wt")?.use { out -> FileInputStream(file).use { it.copyTo(out) } } != null
    }.getOrDefault(false)

    class Copied(val done: Int, val of: Int, val name: String)

    fun copyTree(context: Context, from: File, tree: Uri): Copied {
        val of = from.walkTopDown().count { it.isFile }
        val resolver = context.contentResolver
        val name = freeName(from.name, childNames(context, tree))
        val top = runCatching {
            val root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
            DocumentsContract.createDocument(resolver, root, DocumentsContract.Document.MIME_TYPE_DIR, name)
        }.getOrNull() ?: return Copied(0, of, name)
        var done = 0
        fun into(folder: File, parent: Uri) {
            for (child in folder.listFiles().orEmpty().sortedBy { it.name }) {
                val mime = if (child.isDirectory) DocumentsContract.Document.MIME_TYPE_DIR else mimeOf(child.name)
                val made = runCatching { DocumentsContract.createDocument(resolver, parent, mime, child.name) }.getOrNull() ?: continue
                if (child.isDirectory) into(child, made) else if (copyOut(context, child, made)) done++
            }
        }
        into(from, top)
        return Copied(done, of, givenName(context, top) ?: name)
    }

    fun mimeOf(name: String): String =
        MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase()) ?: "application/octet-stream"

    private fun childNames(context: Context, tree: Uri): Set<String> = runCatching {
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
        context.contentResolver.query(children, arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { cursor ->
            generateSequence { if (cursor.moveToNext()) cursor.getString(0).orEmpty() else null }.map { it.lowercase() }.toSet()
        }
    }.getOrNull().orEmpty()

    private fun freeName(name: String, taken: Set<String>): String {
        var free = name
        var n = 2
        while (free.lowercase() in taken) free = "$name (${n++})"
        return free
    }

    fun bringIn(context: Context, uri: Uri): File? = runCatching {
        require(uri.scheme == "content")
        val given = displayName(context, uri)?.let { unsafe.replace(it, "_").trim('.', ' ') }.orEmpty()
        val stem = given.ifEmpty { "Project$EXTENSION" }.take(NAME_MAX)
        val name = if (stem.lowercase().endsWith(EXTENSION)) stem else "${stem.substringBeforeLast('.')}$EXTENSION"
        var target = File(inbox(context), name)
        var n = 2
        while (target.exists()) target = File(inbox(context), "${name.removeSuffix(EXTENSION)} ($n)$EXTENSION").also { n++ }
        val copied = context.contentResolver.openInputStream(uri)?.use { input -> FileOutputStream(target).use { capped(input, it) } }
        if (copied != true) {
            target.delete()
            return null
        }
        target
    }.getOrNull()

    private fun capped(input: java.io.InputStream, out: FileOutputStream): Boolean {
        val buffer = ByteArray(1 shl 16)
        var total = 0L
        while (true) {
            val n = input.read(buffer)
            if (n < 0) return true
            total += n
            if (total > SIZE_MAX) return false
            out.write(buffer, 0, n)
        }
    }
}

object Secrets {
    private const val STORE = "AndroidKeyStore"
    private const val ALIAS = "formcraft-keys"
    private const val WRAPPED = "keys.wrapped"
    private const val TAG_BITS = 128

    private fun wrapping(): SecretKey {
        val store = KeyStore.getInstance(STORE).apply { load(null) }
        (store.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE)
        maker.init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build())
        return maker.generateKey()
    }

    fun key(context: Context): String {
        val file = File(Files.home(context), WRAPPED)
        if (file.exists()) {
            val held = file.readBytes()
            val store = KeyStore.getInstance(STORE).apply { load(null) }
            val wrap = (store.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.secretKey
                ?: error("the Android Keystore no longer holds the key that protects FormCraft's saved keys; the keys file was left as it is")
            val opened = runCatching {
                require(held.size > 12)
                Cipher.getInstance("AES/GCM/NoPadding").run {
                    init(Cipher.DECRYPT_MODE, wrap, GCMParameterSpec(TAG_BITS, held, 0, 12))
                    doFinal(held, 12, held.size - 12)
                }
            }.getOrNull()
            check(opened != null && opened.size == 32) { "the key that protects FormCraft's saved keys could not be unwrapped; the keys file was left as it is" }
            return opened.joinToString("") { "%02x".format(it) }
        }
        val wrap = wrapping()
        val fresh = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, wrap) }
        val sealed = cipher.iv + cipher.doFinal(fresh)
        val part = File(file.path + ".part")
        part.writeBytes(sealed)
        part.setReadable(false, false)
        part.setReadable(true, true)
        part.renameTo(file)
        return fresh.joinToString("") { "%02x".format(it) }
    }
}
