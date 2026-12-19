package com.expiryguard.expiry_guard

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.security.KeyStore
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class MainActivity : FlutterActivity() {
    private val storage = Executors.newSingleThreadExecutor()
    private val alias = "expiryguard.session.v2"

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build()
        )
        return generator.generateKey()
    }

    private fun read(file: AtomicFile): String? {
        if (!file.baseFile.exists()) return null
        val bytes = file.readFully()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
        return String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8)
    }

    private fun save(file: AtomicFile, text: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        check(cipher.iv.size == 12)
        val encrypted = cipher.iv + cipher.doFinal(text.toByteArray(Charsets.UTF_8))
        val stream = file.startWrite()
        try {
            stream.write(encrypted)
            file.finishWrite(stream)
        } catch (e: Exception) {
            file.failWrite(stream)
            throw e
        }
    }

    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        val file = AtomicFile(File(noBackupFilesDir, "store-session.v2"))
        MethodChannel(engine.dartExecutor.binaryMessenger, "expiryguard/device")
            .setMethodCallHandler { call, result ->
                if (call.method == "background") {
                    result.success(moveTaskToBack(true))
                } else if (call.method in listOf("load", "save", "clear")) {
                    storage.execute {
                        try {
                            val value: String? = when (call.method) {
                                "load" -> read(file)
                                "save" -> { save(file, call.arguments as String); null }
                                else -> { file.delete(); null }
                            }
                            runOnUiThread { result.success(value) }
                        } catch (e: Exception) {
                            file.delete()
                            runOnUiThread { result.error("storage","Session unavailable",null) }
                        }
                    }
                } else result.notImplemented()
            }
    }

    override fun onDestroy() {
        storage.shutdown()
        super.onDestroy()
    }
}
