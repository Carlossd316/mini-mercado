"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildBluetoothPrintSchemeUrl,
  buildEscPosReceiptBytes,
  uint8ArrayToBase64,
  type ThermalReceiptData,
} from "@/lib/escpos";
import type { StoreSettings } from "@/lib/storeSettings";

export type PrinterMode =
  | "android_native"
  | "bluetooth"
  | "bluetoothprint"
  | "rawbt"
  | "system";

export interface PairedBluetoothPrinter {
  name: string;
  address: string;
}

const PRINTER_MODE_KEY = "mini_mercado_printer_mode_v1";

// UUIDs BLE comuns de impressoras térmicas 58mm (58M-BT, MPT-II, POS-58, Rongta, XPrinter, etc.)
const KNOWN_PRINTER_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000fee7-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f",
];

export function useThermalPrinter() {
  const [mode, setModeState] = useState<PrinterMode>("bluetooth");
  const [isAndroidApp, setIsAndroidApp] = useState(false);
  const [pairedPrinters, setPairedPrinters] = useState<PairedBluetoothPrinter[]>([]);
  const [selectedNativePrinter, setSelectedNativePrinter] =
    useState<PairedBluetoothPrinter | null>(null);

  const [btSupported, setBtSupported] = useState(false);
  const [connectedName, setConnectedName] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const deviceRef = useRef<BluetoothDevice | null>(null);
  const characteristicRef = useRef<BluetoothRemoteGATTCharacteristic | null>(null);

  const refreshPairedPrinters = useCallback(() => {
    if (typeof window === "undefined" || !window.AndroidPrinter?.isAvailable()) {
      return;
    }
    try {
      const rawList = window.AndroidPrinter.listPairedPrinters();
      const parsed = JSON.parse(rawList) as PairedBluetoothPrinter[];
      if (Array.isArray(parsed)) {
        setPairedPrinters(parsed);
      }

      const rawSaved = window.AndroidPrinter.getSavedPrinter();
      if (rawSaved) {
        const savedObj = JSON.parse(rawSaved) as PairedBluetoothPrinter | null;
        if (savedObj && savedObj.address) {
          setSelectedNativePrinter(savedObj);
          setConnectedName(savedObj.name || savedObj.address);
        }
      }
    } catch {
      // Ignora erro de parse caso permissão Bluetooth ainda não tenha sido concedida
    }
  }, []);

  const selectNativePrinter = useCallback((printer: PairedBluetoothPrinter) => {
    if (typeof window !== "undefined" && window.AndroidPrinter?.isAvailable()) {
      window.AndroidPrinter.savePrinter(printer.address, printer.name);
    }
    setSelectedNativePrinter(printer);
    setConnectedName(printer.name || printer.address);
    setModeState("android_native");
    if (typeof window !== "undefined") {
      localStorage.setItem(PRINTER_MODE_KEY, "android_native");
    }
    setErrorMessage(null);
    setStatusMessage(`Impressora selecionada: ${printer.name}`);
  }, []);

  const requestNativeBluetoothPermissions = useCallback(() => {
    if (typeof window !== "undefined" && window.AndroidPrinter?.isAvailable()) {
      window.__onAndroidBluetoothPermResult = (granted: boolean) => {
        if (granted) {
          refreshPairedPrinters();
          setStatusMessage("Permissão Bluetooth liberada!");
        } else {
          setErrorMessage(
            "Permissão de Dispositivos Próximos (Bluetooth) negada. Libere nas configurações do Android."
          );
        }
      };
      window.AndroidPrinter.requestBluetoothPermissions();
    }
  }, [refreshPairedPrinters]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const nativeAvailable = Boolean(window.AndroidPrinter?.isAvailable());
    setIsAndroidApp(nativeAvailable);

    const supported = Boolean(navigator.bluetooth);
    setBtSupported(supported);

    if (nativeAvailable) {
      refreshPairedPrinters();
      setModeState("android_native");
      localStorage.setItem(PRINTER_MODE_KEY, "android_native");
      return;
    }

    const saved = localStorage.getItem(PRINTER_MODE_KEY) as PrinterMode | null;
    if (
      saved === "bluetooth" ||
      saved === "bluetoothprint" ||
      saved === "rawbt" ||
      saved === "system"
    ) {
      setModeState(saved);
    } else {
      setModeState(supported ? "bluetooth" : "system");
    }
  }, [refreshPairedPrinters]);

  const setMode = useCallback((next: PrinterMode) => {
    setModeState(next);
    setErrorMessage(null);
    setStatusMessage(null);
    if (typeof window !== "undefined") {
      localStorage.setItem(PRINTER_MODE_KEY, next);
    }
  }, []);

  const disconnectBluetooth = useCallback(() => {
    try {
      deviceRef.current?.gatt?.disconnect();
    } catch {}
    deviceRef.current = null;
    characteristicRef.current = null;
    setConnectedName(null);
    setStatusMessage("Impressora Bluetooth desconectada.");
  }, []);

  const connectBluetooth = useCallback(async (): Promise<boolean> => {
    if (typeof navigator === "undefined" || !navigator.bluetooth) {
      setErrorMessage(
        "Web Bluetooth não disponível neste navegador. Use o App Android Nativo, Bluetooth Print ou Impressora do Sistema."
      );
      return false;
    }

    setConnecting(true);
    setErrorMessage(null);
    setStatusMessage("Procurando impressora 58mm Bluetooth...");

    try {
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: KNOWN_PRINTER_SERVICES,
      });

      if (!device.gatt) {
        throw new Error("O dispositivo selecionado não suporta conexão GATT BLE.");
      }

      const server = await device.gatt.connect();
      const services = await server.getPrimaryServices();

      let writableChar: BluetoothRemoteGATTCharacteristic | null = null;
      for (const service of services) {
        try {
          const chars = await service.getCharacteristics();
          for (const ch of chars) {
            if (ch.properties.writeWithoutResponse || ch.properties.write) {
              writableChar = ch;
              break;
            }
          }
          if (writableChar) break;
        } catch {
          // Serviço sem permissão, tenta próximo
        }
      }

      if (!writableChar) {
        server.disconnect();
        throw new Error(
          "Impressora pareada, mas usa Bluetooth Clássico (SPP). Use o APK nativo do app ou selecione 'Bluetooth Print (Android — Gratuito)'."
        );
      }

      deviceRef.current = device;
      characteristicRef.current = writableChar;
      setConnectedName(device.name || "Impressora 58mm BT");
      setStatusMessage(`Conectada: ${device.name || "Impressora 58mm BT"}`);
      setMode("bluetooth");

      device.addEventListener("gattserverdisconnected", () => {
        characteristicRef.current = null;
        setConnectedName(null);
      });

      setConnecting(false);
      return true;
    } catch (err) {
      setConnecting(false);
      if ((err as Error)?.name === "NotFoundError") {
        setStatusMessage(null);
        return false;
      }
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Não foi possível conectar à impressora Bluetooth."
      );
      setStatusMessage(null);
      return false;
    }
  }, [setMode]);

  const sendBytesViaBle = async (
    ch: BluetoothRemoteGATTCharacteristic,
    data: Uint8Array
  ) => {
    const chunkSize = 80;
    for (let offset = 0; offset < data.length; offset += chunkSize) {
      const slice = data.slice(offset, offset + chunkSize);
      if (ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse) {
        await ch.writeValueWithoutResponse(slice);
      } else if (ch.writeValueWithResponse) {
        await ch.writeValueWithResponse(slice);
      } else {
        await ch.writeValue(slice);
      }
      await new Promise((r) => setTimeout(r, 25));
    }
  };

  /**
   * Imprime o cupom fiscal fictício de acordo com o modo ativo:
   * - android_native: envia ESC/POS direto pelo Bluetooth Clássico (SPP) no APK sem sair da tela!
   * - bluetooth: envia ESC/POS via BLE direto no Chrome
   * - bluetoothprint: envia via esquema `my.bluetoothprint.scheme://` (Thermer)
   * - rawbt: envia ESC/POS Base64 via `rawbt:base64,...`
   * - system: aciona window.print() com layout térmico 58mm
   */
  const printReceipt = useCallback(
    async (
      receipt: ThermalReceiptData,
      settings: StoreSettings,
      overrideMode?: PrinterMode
    ): Promise<boolean> => {
      const activeMode = overrideMode ?? mode;
      setPrinting(true);
      setErrorMessage(null);
      setStatusMessage(null);

      try {
        if (activeMode === "system") {
          setStatusMessage("Abrindo impressão térmica 58mm...");
          await new Promise((r) => setTimeout(r, 120));
          window.print();
          setPrinting(false);
          setStatusMessage("Enviado para a impressora!");
          return true;
        }

        if (activeMode === "bluetoothprint") {
          const schemeUrl = buildBluetoothPrintSchemeUrl(receipt, settings);
          const a = document.createElement("a");
          a.href = schemeUrl;
          a.style.display = "none";
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setStatusMessage("Cupom enviado para o Thermer (Bluetooth Print)!");
          setPrinting(false);
          return true;
        }

        const escPosBytes = await buildEscPosReceiptBytes(receipt, settings);

        if (activeMode === "android_native") {
          if (typeof window === "undefined" || !window.AndroidPrinter?.isAvailable()) {
            throw new Error("Disponível apenas dentro do aplicativo Android instalado.");
          }

          let target = selectedNativePrinter;
          if (!target) {
            const rawSaved = window.AndroidPrinter.getSavedPrinter();
            if (rawSaved) {
              target = JSON.parse(rawSaved) as PairedBluetoothPrinter;
            }
          }

          if (!target || !target.address) {
            throw new Error(
              "Selecione sua impressora (ex: KA-1445) na lista em 'Impressora' primeiro."
            );
          }

          setStatusMessage(`Imprimindo direto em ${target.name}...`);
          const base64 = uint8ArrayToBase64(escPosBytes);

          const result = await new Promise<{ ok: boolean; msg: string }>((resolve) => {
            const timer = setTimeout(() => {
              resolve({
                ok: false,
                msg: "Tempo esgotado ao conectar na impressora. Verifique se ela está ligada.",
              });
            }, 15000);

            window.__onAndroidPrintResult = (ok: boolean, message: string) => {
              clearTimeout(timer);
              resolve({ ok, msg: message });
            };

            window.AndroidPrinter!.printBase64(target!.address, base64);
          });

          if (!result.ok) {
            throw new Error(result.msg || "Erro ao enviar para a impressora Bluetooth.");
          }

          setStatusMessage(`Impresso com sucesso em ${target.name}!`);
          setPrinting(false);
          return true;
        }

        if (activeMode === "rawbt") {
          const base64 = uint8ArrayToBase64(escPosBytes);
          window.location.href = `rawbt:base64,${base64}`;
          setStatusMessage("Cupom enviado automaticamente para o RawBT!");
          setPrinting(false);
          return true;
        }

        // Modo Bluetooth BLE direto
        let char = characteristicRef.current;
        if (!char || !deviceRef.current?.gatt?.connected) {
          const ok = await connectBluetooth();
          if (!ok) {
            setPrinting(false);
            return false;
          }
          char = characteristicRef.current;
        }

        if (!char) {
          throw new Error("Característica Bluetooth não disponível.");
        }

        setStatusMessage("Imprimindo cupom na 58M-BT...");
        await sendBytesViaBle(char, escPosBytes);
        setStatusMessage("Cupom impresso com sucesso na 58M-BT!");
        setPrinting(false);
        return true;
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? `Erro ao imprimir: ${err.message}`
            : "Falha ao enviar para a impressora."
        );
        setPrinting(false);
        return false;
      }
    },
    [mode, connectBluetooth, selectedNativePrinter]
  );

  return {
    mode,
    setMode,
    isAndroidApp,
    pairedPrinters,
    selectedNativePrinter,
    refreshPairedPrinters,
    selectNativePrinter,
    requestNativeBluetoothPermissions,
    btSupported,
    connectedName,
    connecting,
    printing,
    statusMessage,
    errorMessage,
    connectBluetooth,
    disconnectBluetooth,
    printReceipt,
    clearMessages: () => {
      setErrorMessage(null);
      setStatusMessage(null);
    },
  };
}
