"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Heart,
  PartyPopper,
  Receipt,
  ShoppingBag,
  Sparkles,
  Store,
} from "lucide-react";
import { useStoreSettings } from "@/hooks/useStoreSettings";
import { StoreLogoBox } from "@/components/StoreLogoBox";
import { formatBRL } from "@/lib/format";

function ObrigadoContent() {
  const searchParams = useSearchParams();
  const { settings } = useStoreSettings();

  const lojaParam = searchParams.get("loja");
  const clienteParam = searchParams.get("cliente");
  const totalParam = searchParams.get("total");
  const itensParam = searchParams.get("itens");
  const notaParam = searchParams.get("nota");

  const storeTitle = lojaParam || settings.store_name || "Mini Mercado Infantil";
  const parsedTotal = totalParam ? parseFloat(totalParam) : null;

  return (
    <main className="min-h-screen bg-gradient-to-b from-emerald-50 via-teal-50/50 to-amber-50/70 px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-md">
        <div className="overflow-hidden rounded-[2rem] border border-emerald-200/80 bg-white shadow-2xl">
          {/* Topo colorido comemorativo */}
          <div
            style={{
              background: `linear-gradient(135deg, ${settings.primary_color} 0%, ${settings.secondary_color} 140%)`,
            }}
            className="relative px-6 py-7 text-center text-white"
          >
            <div className="pointer-events-none absolute -left-8 -top-8 h-28 w-28 rounded-full bg-white/15 blur-xl" />
            <div className="pointer-events-none absolute -bottom-8 -right-8 h-28 w-28 rounded-full bg-amber-300/20 blur-xl" />

            <div className="relative flex flex-col items-center">
              {settings.logo_data_url ? (
                <div className="mb-3 w-44">
                  <StoreLogoBox settings={settings} size="md" className="!w-full !h-20" />
                </div>
              ) : (
                <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-3xl bg-white/20 backdrop-blur-sm shadow-md">
                  <Store className="h-9 w-9 text-white" />
                </div>
              )}

              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-extrabold uppercase tracking-wider">
                <Sparkles className="h-3.5 w-3.5" />
                QR Code Verificado!
              </span>

              <h1 className="mt-3 text-2xl font-black leading-tight sm:text-3xl">
                Obrigado pela sua compra!
              </h1>
              <p className="mt-1 text-sm font-semibold text-white/90">
                {storeTitle}
              </p>
            </div>
          </div>

          {/* Corpo da mensagem de Mercadinho de Brinquedo */}
          <div className="space-y-5 p-6">
            <div className="rounded-2xl border-2 border-amber-200 bg-amber-50/80 p-4 text-center">
              <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
                <PartyPopper className="h-7 w-7" />
              </div>
              <h2 className="text-base font-extrabold text-amber-950">
                Este é um Mercadinho de Brinquedo!
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-amber-900 sm:text-sm">
                Você escaneou uma <strong>Nota Fiscal Fictícia</strong> emitida
                no nosso supermercado infantil de brincadeira — criada para
                aprender matemática, brincar de caixa e se divertir muito!
              </p>
            </div>

            {/* Resumo da compra lido do QR Code */}
            {(clienteParam || parsedTotal !== null || notaParam) && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5 text-sm">
                <div className="flex items-center gap-2 border-b border-slate-200 pb-2 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  <Receipt className="h-4 w-4 text-teal-600" />
                  Resumo do Cupom de Brinquedo
                </div>

                {clienteParam && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Cliente VIP</span>
                    <span className="font-extrabold text-slate-900">
                      {clienteParam}
                    </span>
                  </div>
                )}

                {itensParam && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Itens no carrinho</span>
                    <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                      <ShoppingBag className="h-3.5 w-3.5 text-teal-600" />
                      {itensParam} {Number(itensParam) === 1 ? "item" : "itens"}
                    </span>
                  </div>
                )}

                {parsedTotal !== null && !Number.isNaN(parsedTotal) && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Total da compra</span>
                    <span className="text-lg font-black text-emerald-700">
                      {formatBRL(parsedTotal)}
                    </span>
                  </div>
                )}

                {notaParam && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Cupom fictício nº</span>
                    <span className="font-mono font-bold text-slate-600">
                      #{notaParam}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Selo divertido */}
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-extrabold text-emerald-800">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              <span>Documento 100% fictício • Sem valor fiscal • Só diversão!</span>
            </div>

            {settings.receipt_footer && (
              <p className="flex items-center justify-center gap-1.5 text-center text-xs font-semibold text-slate-500">
                <Heart className="h-3.5 w-3.5 text-rose-500 fill-rose-500" />
                {settings.receipt_footer}
              </p>
            )}

            <div className="pt-1 text-center">
              <Link
                href="/"
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 py-3 text-xs font-extrabold text-white shadow-sm transition hover:bg-slate-800"
              >
                Voltar para o Mercadinho
              </Link>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function ObrigadoPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-emerald-50 text-sm font-bold text-teal-700">
          Verificando cupom de brinquedo...
        </div>
      }
    >
      <ObrigadoContent />
    </Suspense>
  );
}

