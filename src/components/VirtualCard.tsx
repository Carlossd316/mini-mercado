"use client";

import { Wifi, Cpu, Ban } from "lucide-react";
import { formatBRL } from "@/lib/format";

interface VirtualCardProps {
  holderName: string;
  cardColor: string;
  balance: number;
  nfcUid?: string;
  active?: boolean;
  compact?: boolean;
}

export function VirtualCard({
  holderName,
  cardColor,
  balance,
  nfcUid,
  active = true,
  compact = false,
}: VirtualCardProps) {
  return (
    <div
      style={{
        background: `linear-gradient(135deg, ${cardColor} 0%, ${cardColor}dd 55%, #0f172a 140%)`,
      }}
      className={`relative overflow-hidden rounded-3xl text-white shadow-lg transition-transform ${
        compact ? "p-4" : "p-5"
      } ${!active ? "opacity-60 grayscale" : ""}`}
    >
      {/* Decoração geométrica suave */}
      <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-white/15 blur-xl" />
      <div className="pointer-events-none absolute -bottom-12 -left-10 h-32 w-32 rounded-full bg-black/15 blur-xl" />

      <div className="relative flex items-start justify-between">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/80">
            Banco Infantil NFC
          </span>
          <div className="mt-1 flex items-center gap-2">
            <Cpu className="h-6 w-6 text-amber-200/90" />
            {!active && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/90 px-2 py-0.5 text-[10px] font-bold uppercase">
                <Ban className="h-3 w-3" /> Bloqueado
              </span>
            )}
          </div>
        </div>
        <Wifi className="h-6 w-6 rotate-90 text-white/85" />
      </div>

      <div className={compact ? "mt-3" : "mt-5"}>
        <p className="text-[11px] uppercase tracking-wider text-white/75">
          Saldo disponível
        </p>
        <p className={`${compact ? "text-2xl" : "text-3xl"} font-extrabold tracking-tight`}>
          {formatBRL(balance)}
        </p>
      </div>

      <div className={`relative flex items-end justify-between gap-2 ${compact ? "mt-3" : "mt-5"}`}>
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wider text-white/70">Titular</p>
          <p className="truncate text-sm font-bold tracking-wide uppercase">
            {holderName || "NOVO TITULAR"}
          </p>
        </div>
        {nfcUid && (
          <div className="shrink-0 text-right">
            <p className="text-[9px] uppercase tracking-wider text-white/65">NTAG215 UID</p>
            <p className="font-mono text-[11px] text-white/90">{nfcUid}</p>
          </div>
        )}
      </div>
    </div>
  );
}

