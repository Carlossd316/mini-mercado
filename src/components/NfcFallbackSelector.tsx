"use client";

import { useState } from "react";
import { Usb, CreditCard, Info, Send } from "lucide-react";
import type { Card } from "@/types/database";
import { formatBRL, normalizeNfcUid } from "@/lib/format";

interface NfcFallbackSelectorProps {
  cards: Card[];
  isNfcSupported: boolean;
  onSelectUid: (uid: string) => void;
  disabled?: boolean;
  dark?: boolean;
  title?: string;
  simpleMode?: boolean;
}

export function NfcFallbackSelector({
  cards,
  isNfcSupported,
  onSelectUid,
  disabled = false,
  dark = false,
  title = "Entrada alternativa (RFID USB-C ou Cartão Manual)",
  simpleMode = false,
}: NfcFallbackSelectorProps) {
  const [rfidInput, setRfidInput] = useState("");

  const handleRfidSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeNfcUid(rfidInput);
    if (!cleaned || disabled) return;
    setRfidInput("");
    onSelectUid(cleaned);
  };

  return (
    <div
      className={`rounded-2xl border p-4 ${
        dark
          ? "border-slate-700 bg-slate-800/80 text-slate-100"
          : "border-slate-200 bg-slate-50 text-slate-800"
      }`}
    >
      {!isNfcSupported && (
        <div
          className={`mb-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${
            dark
              ? "bg-amber-500/15 text-amber-200 border border-amber-500/30"
              : "bg-amber-50 text-amber-800 border border-amber-200"
          }`}
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {simpleMode
              ? "Aproximação indisponível neste aparelho. Selecione o cartão abaixo para pagar:"
              : "Web NFC não é suportado neste navegador/dispositivo (funciona no Chrome Android com HTTPS). Use um leitor RFID USB-C abaixo ou selecione o cartão manualmente."}
          </span>
        </div>
      )}

      <p
        className={`mb-2.5 text-xs font-semibold uppercase tracking-wider ${
          dark ? "text-slate-400" : "text-slate-500"
        }`}
      >
        {title}
      </p>

      {/* Entrada para leitor RFID USB-C (ocultada no modo simples da Maquininha) */}
      {!simpleMode && (
      <form onSubmit={handleRfidSubmit} className="mb-3 flex gap-2">
        <div className="relative flex-1">
          <Usb
            className={`pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${
              dark ? "text-slate-400" : "text-slate-400"
            }`}
          />
          <input
            type="text"
            value={rfidInput}
            onChange={(e) => setRfidInput(e.target.value)}
            placeholder="UID do leitor RFID USB-C + Enter"
            disabled={disabled}
            className={`w-full rounded-xl border py-2 pl-9 pr-3 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 ${
              dark
                ? "border-slate-600 bg-slate-900 text-white placeholder:text-slate-500"
                : "border-slate-300 bg-white text-slate-900 placeholder:text-slate-400"
            }`}
          />
        </div>
        <button
          type="submit"
          disabled={disabled || !rfidInput.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-teal-500 disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          Ler UID
        </button>
      </form>
      )}

      {/* Seleção manual de cartões cadastrados */}
      {cards.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 max-h-48 overflow-y-auto pr-1">
          {cards.map((card) => (
            <button
              key={card.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectUid(card.nfc_uid)}
              className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition active:scale-[0.98] disabled:opacity-50 ${
                dark
                  ? "border-slate-700 bg-slate-900/90 hover:border-teal-500 hover:bg-slate-800"
                  : "border-slate-200 bg-white hover:border-teal-500 hover:bg-teal-50/40"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white shadow-sm"
                  style={{ backgroundColor: card.card_color }}
                >
                  <CreditCard className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold">{card.holder_name}</p>
                  {!simpleMode && (
                    <p
                      className={`truncate font-mono text-[10px] ${
                        dark ? "text-slate-400" : "text-slate-500"
                      }`}
                    >
                      {card.nfc_uid}
                    </p>
                  )}
                </div>
              </div>
              <span
                className={`shrink-0 text-xs font-extrabold ${
                  dark ? "text-emerald-400" : "text-emerald-700"
                }`}
              >
                {formatBRL(card.balance)}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className={`text-xs ${dark ? "text-slate-400" : "text-slate-500"}`}>
          Nenhum cartão cadastrado ainda. Cadastre em Banco &amp; Configurações (PIN 1234).
        </p>
      )}
    </div>
  );
}

