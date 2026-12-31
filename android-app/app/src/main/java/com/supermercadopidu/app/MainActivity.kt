package com.supermercadopidu.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.nfc.NdefMessage
import android.nfc.NdefRecord
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.nfc.tech.Ndef
import android.nfc.tech.NdefFormatable
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.nio.charset.StandardCharsets
import java.util.UUID
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private val printExecutor = Executors.newSingleThreadExecutor()

    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null

    private var nfcAdapter: NfcAdapter? = null
    private var nfcScanning = false
    private var pendingNfcWriteText: String? = null
    private var lastDetectedTag: Tag? = null

    private val sppUuid: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

    private val filePickerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = fileUploadCallback
        fileUploadCallback = null
        if (callback == null) return@registerForActivityResult

        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val dataUri = result.data?.data
            if (dataUri != null) {
                callback.onReceiveValue(arrayOf(dataUri))
                return@registerForActivityResult
            }
            val clipData = result.data?.clipData
            if (clipData != null && clipData.itemCount > 0) {
                val uris = Array(clipData.itemCount) { idx -> clipData.getItemAt(idx).uri }
                callback.onReceiveValue(uris)
                return@registerForActivityResult
            }
        }
        callback.onReceiveValue(null)
    }

    private val bluetoothPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val granted = results.values.all { it }
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__onAndroidBluetoothPermResult && window.__onAndroidBluetoothPermResult($granted);",
                null
            )
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        applyImmersiveFullscreen()

        nfcAdapter = NfcAdapter.getDefaultAdapter(this)

        webView = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = true
            settings.allowContentAccess = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.userAgentString = settings.userAgentString + " SupermercadoPiDuApp/1.0"

            addJavascriptInterface(AndroidPrinterBridge(), "AndroidPrinter")
            addJavascriptInterface(AndroidNfcBridge(), "AndroidNFC")

            webViewClient = object : WebViewClient() {
                @Deprecated("Deprecated in Java")
                override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                    if (url == null) return false
                    return handleExternalScheme(Uri.parse(url))
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    return handleExternalScheme(uri)
                }

                private fun handleExternalScheme(uri: Uri): Boolean {
                    val scheme = uri.scheme?.lowercase() ?: ""
                    if (scheme == "http" || scheme == "https") {
                        return false
                    }
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Exception) {
                    }
                    return true
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    fileUploadCallback?.onReceiveValue(null)
                    fileUploadCallback = filePathCallback
                    return try {
                        val intent = fileChooserParams?.createIntent()
                            ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                                addCategory(Intent.CATEGORY_OPENABLE)
                                type = "image/*"
                            }
                        filePickerLauncher.launch(intent)
                        true
                    } catch (_: Exception) {
                        fileUploadCallback = null
                        false
                    }
                }
            }
        }

        setContentView(webView)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        // Solicita permissão Bluetooth no Android 12+ logo ao abrir para facilitar seleção da KA-1445
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !hasBluetoothConnectPermission()) {
            bluetoothPermissionLauncher.launch(
                arrayOf(
                    Manifest.permission.BLUETOOTH_CONNECT,
                    Manifest.permission.BLUETOOTH_SCAN
                )
            )
        }

        webView.loadUrl(BuildConfig.APP_URL)
    }

    override fun onResume() {
        super.onResume()
        applyImmersiveFullscreen()
        enableNfcReaderMode()
    }

    override fun onPause() {
        disableNfcReaderMode()
        super.onPause()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            applyImmersiveFullscreen()
        }
    }

    override fun onDestroy() {
        printExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun applyImmersiveFullscreen() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.hide(WindowInsetsCompat.Type.systemBars())
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }

    private fun hasBluetoothConnectPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        return ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.BLUETOOTH_CONNECT
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun getBluetoothAdapter(): BluetoothAdapter? {
        val manager = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return manager?.adapter
    }

    // -------------------------------------------------------------------------
    // NFC NATIVO EM READER MODE (bloqueia 100% a tela "Nova marca digitalizada" do Android!)
    // -------------------------------------------------------------------------
    private val cardMimeType = "application/vnd.minimercado.card"

    private fun enableNfcReaderMode() {
        val adapter = nfcAdapter ?: return
        if (!adapter.isEnabled) return
        val flags = NfcAdapter.FLAG_READER_NFC_A or
            NfcAdapter.FLAG_READER_NFC_B or
            NfcAdapter.FLAG_READER_NFC_F or
            NfcAdapter.FLAG_READER_NFC_V or
            NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS
        try {
            adapter.enableReaderMode(this, { tag -> handleDiscoveredTag(tag) }, flags, null)
        } catch (_: Exception) {
        }
    }

    private fun disableNfcReaderMode() {
        try {
            nfcAdapter?.disableReaderMode(this)
        } catch (_: Exception) {
        }
    }

    private fun handleDiscoveredTag(tag: Tag) {
        lastDetectedTag = tag

        val textToWrite = pendingNfcWriteText
        if (textToWrite != null) {
            pendingNfcWriteText = null
            writeTextToTag(tag, textToWrite)
            return
        }

        if (nfcScanning) {
            val serialHex = tag.id.joinToString(":") { b -> "%02X".format(b) }
            val textPayload = readNdefTextFromTag(tag)
            val safeSerial = JSONObject.quote(serialHex)
            val safePayload = JSONObject.quote(textPayload)
            runOnUiThread {
                webView.evaluateJavascript(
                    "window.__onAndroidNfcRead && window.__onAndroidNfcRead($safeSerial, $safePayload);",
                    null
                )
            }
        }
    }

    private fun readNdefTextFromTag(tag: Tag): String {
        val ndef = Ndef.get(tag) ?: return ""
        return try {
            ndef.connect()
            val msg = ndef.ndefMessage ?: ndef.cachedNdefMessage
            val record = msg?.records?.firstOrNull()
            if (record != null && record.payload != null && record.payload.isNotEmpty()) {
                val payload = record.payload
                if (record.tnf == NdefRecord.TNF_MIME_MEDIA) {
                    String(payload, StandardCharsets.UTF_8)
                } else {
                    val langLen = payload[0].toInt() and 0x3F
                    if (payload.size > 1 + langLen) {
                        String(payload, 1 + langLen, payload.size - 1 - langLen, StandardCharsets.UTF_8)
                    } else {
                        String(payload, StandardCharsets.UTF_8)
                    }
                }
            } else {
                ""
            }
        } catch (_: Exception) {
            ""
        } finally {
            try {
                ndef.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun writeTextToTag(tag: Tag, text: String) {
        // Grava em MIME próprio (application/vnd.minimercado.card) para o Android NUNCA abrir "Nova marca digitalizada"
        val record = NdefRecord.createMime(cardMimeType, text.toByteArray(StandardCharsets.UTF_8))
        val message = NdefMessage(arrayOf(record))
        var ok = false
        var msg = "OK"

        try {
            val ndef = Ndef.get(tag)
            if (ndef != null) {
                ndef.connect()
                if (!ndef.isWritable) {
                    msg = "Etiqueta protegida contra escrita."
                } else {
                    ndef.writeNdefMessage(message)
                    ok = true
                }
                ndef.close()
            } else {
                val formatable = NdefFormatable.get(tag)
                if (formatable != null) {
                    formatable.connect()
                    formatable.format(message)
                    formatable.close()
                    ok = true
                } else {
                    msg = "Etiqueta incompatível com gravação NDEF."
                }
            }
        } catch (e: Exception) {
            msg = e.message ?: "Erro ao gravar na etiqueta NFC."
        }

        val safeMsg = JSONObject.quote(msg)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__onAndroidNfcWriteResult && window.__onAndroidNfcWriteResult($ok, $safeMsg);",
                null
            )
        }
    }

    // -------------------------------------------------------------------------
    // PONTE JAVASCRIPT: IMPRESSORA BLUETOOTH CLÁSSICO (SPP) SILENCIOSA
    // -------------------------------------------------------------------------
    inner class AndroidPrinterBridge {
        private val prefs by lazy {
            getSharedPreferences("supermercado_printer_prefs", Context.MODE_PRIVATE)
        }

        @JavascriptInterface
        fun isAvailable(): Boolean = true

        @JavascriptInterface
        fun requestBluetoothPermissions() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                runOnUiThread {
                    bluetoothPermissionLauncher.launch(
                        arrayOf(
                            Manifest.permission.BLUETOOTH_CONNECT,
                            Manifest.permission.BLUETOOTH_SCAN
                        )
                    )
                }
            } else {
                runOnUiThread {
                    webView.evaluateJavascript(
                        "window.__onAndroidBluetoothPermResult && window.__onAndroidBluetoothPermResult(true);",
                        null
                    )
                }
            }
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        fun listPairedPrinters(): String {
            val arr = JSONArray()
            if (!hasBluetoothConnectPermission()) return arr.toString()
            val adapter = getBluetoothAdapter() ?: return arr.toString()
            if (!adapter.isEnabled) return arr.toString()

            val bonded: Set<BluetoothDevice> = adapter.bondedDevices ?: emptySet()
            for (device in bonded) {
                val obj = JSONObject()
                obj.put("name", device.name ?: "Dispositivo Bluetooth")
                obj.put("address", device.address ?: "")
                arr.put(obj)
            }
            return arr.toString()
        }

        @JavascriptInterface
        fun getSavedPrinter(): String {
            val address = prefs.getString("address", null) ?: return ""
            val name = prefs.getString("name", "Impressora 58mm") ?: "Impressora 58mm"
            val obj = JSONObject()
            obj.put("address", address)
            obj.put("name", name)
            return obj.toString()
        }

        @JavascriptInterface
        fun savePrinter(address: String, name: String) {
            prefs.edit()
                .putString("address", address)
                .putString("name", name)
                .apply()
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        fun printBase64(address: String, base64EscPos: String) {
            printExecutor.execute {
                var socket: BluetoothSocket? = null
                try {
                    if (!hasBluetoothConnectPermission()) {
                        notifyPrintResult(false, "Permissão Bluetooth necessária. Toque em Permissão BT.")
                        return@execute
                    }

                    val adapter = getBluetoothAdapter()
                    if (adapter == null || !adapter.isEnabled) {
                        notifyPrintResult(false, "Ative o Bluetooth do tablet/celular.")
                        return@execute
                    }

                    val device = adapter.getRemoteDevice(address)
                    val bytes = Base64.decode(base64EscPos, Base64.DEFAULT)

                    socket = connectSppSocket(device)
                    val out = socket.outputStream

                    // Envia em blocos de 512 bytes com pequena pausa para nunca estourar o buffer da KA-1445
                    val chunkSize = 512
                    var offset = 0
                    while (offset < bytes.size) {
                        val len = minOf(chunkSize, bytes.size - offset)
                        out.write(bytes, offset, len)
                        out.flush()
                        offset += len
                        Thread.sleep(18)
                    }

                    // Aguarda a impressora terminar de drenar o buffer antes de fechar o socket
                    Thread.sleep(400)
                    notifyPrintResult(true, "Impresso com sucesso!")
                } catch (e: Exception) {
                    notifyPrintResult(
                        false,
                        e.message ?: "Não foi possível conectar na impressora. Verifique se está ligada."
                    )
                } finally {
                    try {
                        socket?.close()
                    } catch (_: IOException) {
                    }
                }
            }
        }

        @SuppressLint("MissingPermission")
        private fun connectSppSocket(device: BluetoothDevice): BluetoothSocket {
            // Tentativa 1: RFCOMM seguro padrão SPP
            try {
                val s = device.createRfcommSocketToServiceRecord(sppUuid)
                s.connect()
                return s
            } catch (_: Exception) {
            }

            // Tentativa 2: RFCOMM inseguro (muito comum em impressoras térmicas 58mm)
            try {
                val s = device.createInsecureRfcommSocketToServiceRecord(sppUuid)
                s.connect()
                return s
            } catch (_: Exception) {
            }

            // Tentativa 3: canal RFCOMM 1 direto via reflection (fallback clássico KA-1445 / MPT-II)
            val method = device.javaClass.getMethod("createRfcommSocket", Int::class.javaPrimitiveType)
            val fallbackSocket = method.invoke(device, 1) as BluetoothSocket
            fallbackSocket.connect()
            return fallbackSocket
        }

        private fun notifyPrintResult(ok: Boolean, message: String) {
            val safeMsg = JSONObject.quote(message)
            runOnUiThread {
                webView.evaluateJavascript(
                    "window.__onAndroidPrintResult && window.__onAndroidPrintResult($ok, $safeMsg);",
                    null
                )
            }
        }
    }

    // -------------------------------------------------------------------------
    // PONTE JAVASCRIPT: NFC NATIVO
    // -------------------------------------------------------------------------
    inner class AndroidNfcBridge {
        @JavascriptInterface
        fun isAvailable(): Boolean = nfcAdapter?.isEnabled == true

        @JavascriptInterface
        fun startScan() {
            nfcScanning = true
        }

        @JavascriptInterface
        fun stopScan() {
            nfcScanning = false
            pendingNfcWriteText = null
        }

        @JavascriptInterface
        fun writeText(text: String) {
            val recent = lastDetectedTag
            if (recent != null) {
                val record = NdefRecord.createMime(cardMimeType, text.toByteArray(StandardCharsets.UTF_8))
                val message = NdefMessage(arrayOf(record))
                try {
                    val ndef = Ndef.get(recent)
                    if (ndef != null) {
                        ndef.connect()
                        ndef.writeNdefMessage(message)
                        ndef.close()
                        runOnUiThread {
                            webView.evaluateJavascript(
                                "window.__onAndroidNfcWriteResult && window.__onAndroidNfcWriteResult(true, 'OK');",
                                null
                            )
                        }
                        return
                    }
                } catch (_: Exception) {
                    // Tag já foi afastada; aguarda próxima aproximação
                }
            }
            pendingNfcWriteText = text
        }
    }
}

