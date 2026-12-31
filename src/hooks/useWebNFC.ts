"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { NfcTagPayload } from "@/types/database";
import { normalizeNfcUid } from "@/lib/format";

export type NfcStatus =
  | "idle"
  | "scanning"
  | "writing"
  | "success"
  | "error"
  | "unsupported";

export interface ScannedTagResult {
  serialNumber: string;
  payload: NfcTagPayload | null;
  rawText: string | null;
  isVirgin: boolean;
}

export interface WriteTagInput {
  uid: string;
  name: string;
  balance: number;
}

function decodeNdefRecords(message: NDEFMessage): {
  rawText: string | null;
  payload: NfcTagPayload | null;
} {
  let rawText: string | null = null;
  let payload: NfcTagPayload | null = null;

  for (const record of message.records) {
    try {
      if (record.recordType === "text" && record.data) {
        const decoder = new TextDecoder(record.encoding || "utf-8");
        const text = decoder.decode(record.data);
        rawText = text;
        const parsed = JSON.parse(text) as Partial<NfcTagPayload>;
        if (parsed && parsed.v === 1) {
          payload = {
            v: 1,
            uid: typeof parsed.uid === "string" ? parsed.uid : "",
            name: typeof parsed.name === "string" ? parsed.name : "",
            balance: typeof parsed.balance === "number" ? parsed.balance : 0,
            reset: Boolean(parsed.reset),
          };
          break;
        }
      } else if (record.recordType === "mime" && record.data) {
        const decoder = new TextDecoder("utf-8");
        const text = decoder.decode(record.data);
        rawText = text;
        const parsed = JSON.parse(text) as Partial<NfcTagPayload>;
        if (parsed && parsed.v === 1) {
          payload = {
            v: 1,
            uid: typeof parsed.uid === "string" ? parsed.uid : "",
            name: typeof parsed.name === "string" ? parsed.name : "",
            balance: typeof parsed.balance === "number" ? parsed.balance : 0,
            reset: Boolean(parsed.reset),
          };
          break;
        }
      }
    } catch {
      // Tag possui texto não-JSON ou formato desconhecido; mantemos rawText se disponível
    }
  }

  return { rawText, payload };
}

export function useWebNFC() {
  const [isSupported, setIsSupported] = useState<boolean>(false);
  const [isSecureContext, setIsSecureContext] = useState<boolean>(true);
  const [status, setStatus] = useState<NfcStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [lastTag, setLastTag] = useState<ScannedTagResult | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const supported =
      "NDEFReader" in window || Boolean(window.AndroidNFC?.isAvailable());
    setIsSupported(supported);
    setIsSecureContext(window.isSecureContext);
    if (!supported) {
      setStatus("unsupported");
    }
    return () => {
      abortControllerRef.current?.abort();
      window.AndroidNFC?.stopScan();
    };
  }, []);

  const stopScan = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (typeof window !== "undefined" && window.AndroidNFC?.isAvailable()) {
      window.AndroidNFC.stopScan();
      window.__onAndroidNfcRead = undefined;
    }
    setStatus((prev) => (prev === "unsupported" ? "unsupported" : "idle"));
  }, []);

  /**
   * Lê uma etiqueta NTAG215 via Web NFC.
   * Se `continuous` for false (padrão), resolve a Promise na primeira leitura bem-sucedida.
   * Se `onReading` for fornecido com `continuous: true`, continua escutando até chamar `stopScan()`.
   */
  const scanTag = useCallback(
    async (options?: {
      continuous?: boolean;
      onReading?: (result: ScannedTagResult) => void;
      onError?: (message: string) => void;
    }): Promise<ScannedTagResult | null> => {
      if (typeof window !== "undefined" && window.AndroidNFC?.isAvailable()) {
        setError(null);
        setStatus("scanning");
        return await new Promise<ScannedTagResult | null>((resolve) => {
          window.__onAndroidNfcRead = (serialHex: string, textPayload: string) => {
            const serialNumber = normalizeNfcUid(serialHex || "");
            let payload: NfcTagPayload | null = null;
            if (textPayload) {
              try {
                const parsed = JSON.parse(textPayload) as Partial<NfcTagPayload>;
                if (parsed && parsed.v === 1) {
                  payload = {
                    v: 1,
                    uid: typeof parsed.uid === "string" ? parsed.uid : "",
                    name: typeof parsed.name === "string" ? parsed.name : "",
                    balance: typeof parsed.balance === "number" ? parsed.balance : 0,
                    reset: Boolean(parsed.reset),
                  };
                }
              } catch {}
            }
            const isVirgin = !payload || Boolean(payload.reset);
            const result: ScannedTagResult = {
              serialNumber,
              payload: payload?.reset ? null : payload,
              rawText: textPayload || null,
              isVirgin,
            };
            setLastTag(result);
            setError(null);
            options?.onReading?.(result);
            if (!options?.continuous) {
              setStatus("success");
              window.AndroidNFC?.stopScan();
              window.__onAndroidNfcRead = undefined;
              resolve(result);
            }
          };
          window.AndroidNFC!.startScan();
        });
      }

      if (typeof window === "undefined" || !("NDEFReader" in window) || !window.NDEFReader) {
        const msg =
          "Web NFC não disponível neste dispositivo/navegador. Use Chrome no Android (HTTPS) ou selecione manualmente / use leitor RFID USB-C.";
        setStatus("unsupported");
        setError(msg);
        options?.onError?.(msg);
        return null;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setError(null);
      setStatus("scanning");

      try {
        const ndef = new window.NDEFReader();
        await ndef.scan({ signal: controller.signal });

        return await new Promise<ScannedTagResult | null>((resolve) => {
          const handleAbort = () => {
            resolve(null);
          };
          controller.signal.addEventListener("abort", handleAbort, { once: true });

          ndef.onreadingerror = () => {
            const msg =
              "Não foi possível ler a etiqueta NFC. Aproxime novamente o chip NTAG215 da traseira do aparelho.";
            setError(msg);
            options?.onError?.(msg);
          };

          ndef.onreading = (event: NDEFReadingEvent) => {
            const serialNumber = normalizeNfcUid(event.serialNumber || "");
            const { rawText, payload } = decodeNdefRecords(event.message);
            const isVirgin = !payload || Boolean(payload.reset);

            const result: ScannedTagResult = {
              serialNumber,
              payload: payload?.reset ? null : payload,
              rawText,
              isVirgin,
            };

            setLastTag(result);
            setError(null);
            options?.onReading?.(result);

            if (!options?.continuous) {
              setStatus("success");
              controller.signal.removeEventListener("abort", handleAbort);
              controller.abort();
              if (abortControllerRef.current === controller) {
                abortControllerRef.current = null;
              }
              resolve(result);
            }
          };
        });
      } catch (err) {
        if ((err as Error)?.name === "AbortError") {
          setStatus("idle");
          return null;
        }
        const message =
          err instanceof Error
            ? `Erro ao iniciar leitor NFC: ${err.message}`
            : "Erro desconhecido ao acessar Web NFC.";
        setStatus("error");
        setError(message);
        options?.onError?.(message);
        return null;
      }
    },
    []
  );

  /**
   * Grava payload JSON compacto no chip NTAG215 via `ndef.write()`.
   * Formato: { "v": 1, "uid": "<serialNumber>", "name": "<holder_name>", "balance": <saldo> }
   */
  const writeTag = useCallback(async (data: WriteTagInput): Promise<boolean> => {
    const payload: NfcTagPayload = {
      v: 1,
      uid: normalizeNfcUid(data.uid),
      name: data.name.trim(),
      balance: Number(Number(data.balance).toFixed(2)),
    };

    if (typeof window !== "undefined" && window.AndroidNFC?.isAvailable()) {
      setError(null);
      setStatus("writing");
      return await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          setStatus("error");
          setError("Aproxime a etiqueta NFC para gravar.");
          resolve(false);
        }, 12000);
        window.__onAndroidNfcWriteResult = (ok: boolean, message: string) => {
          clearTimeout(timer);
          if (ok) {
            setStatus("success");
            resolve(true);
          } else {
            setStatus("error");
            setError(message || "Falha ao gravar na etiqueta NFC.");
            resolve(false);
          }
        };
        window.AndroidNFC!.writeText(JSON.stringify(payload));
      });
    }

    if (typeof window === "undefined" || !("NDEFReader" in window) || !window.NDEFReader) {
      setStatus("unsupported");
      setError("Gravação Web NFC requer Chrome no Android com HTTPS.");
      return false;
    }

    setError(null);
    setStatus("writing");

    try {
      const ndef = new window.NDEFReader();
      await ndef.write(
        {
          records: [
            {
              recordType: "mime",
              mediaType: "application/vnd.minimercado.card",
              data: new TextEncoder().encode(JSON.stringify(payload)),
            },
          ],
        },
        { overwrite: true }
      );
      setStatus("success");
      return true;
    } catch (err) {
      const message =
        err instanceof Error
          ? `Falha ao gravar na etiqueta NTAG215: ${err.message}`
          : "Falha ao gravar na etiqueta NFC. Mantenha a tag encostada por 1 segundo.";
      setStatus("error");
      setError(message);
      return false;
    }
  }, []);

  /**
   * Formata / limpa a etiqueta NTAG215 gravando um registro resetado
   * para reaproveitamento administrativo.
   */
  const clearTag = useCallback(async (): Promise<boolean> => {
    if (typeof window !== "undefined" && window.AndroidNFC?.isAvailable()) {
      setError(null);
      setStatus("writing");
      return await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          setStatus("error");
          setError("Aproxime a etiqueta NFC para limpar.");
          resolve(false);
        }, 12000);
        window.__onAndroidNfcWriteResult = (ok: boolean, message: string) => {
          clearTimeout(timer);
          if (ok) {
            setStatus("success");
            resolve(true);
          } else {
            setStatus("error");
            setError(message || "Falha ao limpar etiqueta NFC.");
            resolve(false);
          }
        };
        window.AndroidNFC!.writeText(
          JSON.stringify({ v: 1, uid: "", name: "", balance: 0, reset: true })
        );
      });
    }

    if (typeof window === "undefined" || !("NDEFReader" in window) || !window.NDEFReader) {
      setStatus("unsupported");
      setError("Formatação Web NFC requer Chrome no Android com HTTPS.");
      return false;
    }

    setError(null);
    setStatus("writing");

    try {
      const ndef = new window.NDEFReader();
      await ndef.write(
        {
          records: [
            {
              recordType: "mime",
              mediaType: "application/vnd.minimercado.card",
              data: new TextEncoder().encode(
                JSON.stringify({ v: 1, uid: "", name: "", balance: 0, reset: true })
              ),
            },
          ],
        },
        { overwrite: true }
      );
      setStatus("success");
      return true;
    } catch (err) {
      const message =
        err instanceof Error
          ? `Falha ao limpar etiqueta NTAG215: ${err.message}`
          : "Falha ao limpar a etiqueta NFC.";
      setStatus("error");
      setError(message);
      return false;
    }
  }, []);

  return {
    isSupported,
    isSecureContext,
    status,
    error,
    lastTag,
    scanTag,
    writeTag,
    clearTag,
    stopScan,
    resetError: () => setError(null),
  };
}

