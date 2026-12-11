"use client";

import { useEffect, useState } from "react";
import { Lock, Delete, X, ShieldCheck } from "lucide-react";
import { playRejectedSound, playTapSound, playApprovedSound } from "@/lib/sound";

export const ADMIN_PIN = "1234";
export const ADMIN_AUTH_KEY = "mini_mercado_admin_auth";

interface PinModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  title?: string;
}

export function PinModal({
  open,
  onClose,
  onSuccess,
  title = "Acesso ao Banco & Configurações",
}: PinModalProps) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open) {
      setPin("");
      setError(false);
    }
  }, [open]);

  const handleDigit = (digit: string) => {
    if (pin.length >= 4) return;
    playTapSound();
    const next = pin + digit;
    setPin(next);
    setError(false);

    if (next.length === 4) {
      if (next === ADMIN_PIN) {
        playApprovedSound();
        if (typeof window !== "undefined") {
          sessionStorage.setItem(ADMIN_AUTH_KEY, "ok");
        }
        setTimeout(() => {
          onSuccess();
        }, 180);
      } else {
        playRejectedSound();
        setError(true);
        setTimeout(() => {
          setPin("");
        }, 550);
      }
    }
  };

  const handleBackspace = () => {
    playTapSound();
    setPin((prev) => prev.slice(0, -1));
    setError(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= "0" && e.key <= "9") {
        handleDigit(e.key);
      } else if (e.key === "Backspace") {
        handleBackspace();
      } else if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">{title}</h2>
              <p className="text-xs text-slate-500">Digite o PIN (padrão: 1234)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Indicadores do PIN */}
        <div className="my-6 flex justify-center gap-4">
          {[0, 1, 2, 3].map((idx) => {
            const filled = idx < pin.length;
            return (
              <div
                key={idx}
                className={`flex h-12 w-12 items-center justify-center rounded-2xl border-2 text-xl font-bold transition-all ${
                  error
                    ? "border-rose-500 bg-rose-50 text-rose-600"
                    : filled
                    ? "border-violet-600 bg-violet-50 text-violet-700 scale-105"
                    : "border-slate-200 bg-slate-50 text-slate-300"
                }`}
              >
                {filled ? "●" : ""}
              </div>
            );
          })}
        </div>

        {error && (
          <p className="mb-4 text-center text-sm font-medium text-rose-600">
            PIN incorreto. Tente novamente!
          </p>
        )}

        {/* Teclado numérico */}
        <div className="grid grid-cols-3 gap-2.5">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => handleDigit(d)}
              className="h-14 rounded-2xl bg-slate-100 text-xl font-bold text-slate-800 transition hover:bg-violet-100 hover:text-violet-900 active:scale-95"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={onClose}
            className="h-14 rounded-2xl bg-slate-50 text-sm font-semibold text-slate-500 transition hover:bg-slate-200 active:scale-95"
          >
            Sair
          </button>
          <button
            type="button"
            onClick={() => handleDigit("0")}
            className="h-14 rounded-2xl bg-slate-100 text-xl font-bold text-slate-800 transition hover:bg-violet-100 hover:text-violet-900 active:scale-95"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            className="flex h-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 transition hover:bg-rose-100 hover:text-rose-700 active:scale-95"
            aria-label="Apagar"
          >
            <Delete className="h-6 w-6" />
          </button>
        </div>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4" />
          <span>Área protegida dos pais / administradores</span>
        </div>
      </div>
    </div>
  );
}

