// Native Android WebView JS Bridge declarations (Supermercado Pi-Du APK)

interface AndroidPrinterBridge {
  isAvailable(): boolean;
  listPairedPrinters(): string;
  getSavedPrinter(): string;
  savePrinter(address: string, name: string): void;
  requestBluetoothPermissions(): void;
  printBase64(address: string, base64EscPos: string): void;
}

interface AndroidNfcBridge {
  isAvailable(): boolean;
  startScan(): void;
  stopScan(): void;
  writeText(text: string): void;
}

interface Window {
  AndroidPrinter?: AndroidPrinterBridge;
  AndroidNFC?: AndroidNfcBridge;
  __onAndroidPrintResult?: (ok: boolean, message: string) => void;
  __onAndroidBluetoothPermResult?: (granted: boolean) => void;
  __onAndroidNfcRead?: (serialHex: string, textPayload: string) => void;
  __onAndroidNfcWriteResult?: (ok: boolean, message: string) => void;
}

