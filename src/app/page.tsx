"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShoppingCart,
  Nfc,
  Landmark,
  ArrowRight,
  Lock,
  Wifi,
  Smartphone,
  Tablet,
  Sparkles,
  CheckCircle2,
  Palette,
} from "lucide-react";
import { PinModal, ADMIN_AUTH_KEY } from "@/components/PinModal";
import { StoreLogoBox } from "@/components/StoreLogoBox";
import { SupabaseBanner } from "@/components/SupabaseBanner";
import { useWebNFC } from "@/hooks/useWebNFC";
import { useStoreSettings } from "@/hooks/useStoreSettings";
import { isSupabaseConfigured } from "@/lib/supabase";

export default function HomePage() {
  const router = useRouter();
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const { isSupported: isNfcSupported } = useWebNFC();
  const { settings } = useStoreSettings();

  const handleOpenAdmin = () => {
    if (typeof window !== "undefined" && sessionStorage.getItem(ADMIN_AUTH_KEY) === "ok") {
      router.push("/admin");
      return;
    }
    setPinModalOpen(true);
  };

  return (
    <main className="min-h-screen bg-gradient-to-b from-teal-50/80 via-slate-50 to-slate-100 px-4 py-6 sm:px-6 sm:py-10">
      <SupabaseBanner />

      <div className="mx-auto max-w-6xl">
        {/* Cabeçalho */}
        <header className="mb-8 flex flex-col items-start justify-between gap-4 sm:mb-10 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3.5">
            {settings.logo_data_url ? (
              <StoreLogoBox settings={settings} size="md" className="shrink-0" />
            ) : (
              <div
                style={{ backgroundColor: settings.primary_color }}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-3xl text-white shadow-lg"
              >
                <ShoppingCart className="h-7 w-7" />
              </div>
            )}
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-bold text-teal-800">
                <Sparkles className="h-3.5 w-3.5" />
                PDV + NFC NTAG215 + Realtime
              </div>
              <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                {settings.store_name}
              </h1>
            </div>
          </div>

          {/* Badges de status do aparelho */}
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                isNfcSupported
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 bg-white text-slate-600"
              }`}
            >
              <Nfc className="h-3.5 w-3.5" />
              {isNfcSupported ? "Web NFC Ativo" : "Web NFC: Modo Fallback"}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                isSupabaseConfigured
                  ? "border-teal-200 bg-teal-50 text-teal-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              <Wifi className="h-3.5 w-3.5" />
              {isSupabaseConfigured ? "Supabase Conectado" : "Configurar .env.local"}
            </span>
          </div>
        </header>

        {/* Subtítulo */}
        <section className="mb-6">
          <p className="text-base font-medium text-slate-600 sm:text-lg">
            Escolha qual papel <strong className="text-slate-900">este aparelho</strong> vai assumir agora:
          </p>
        </section>

        {/* 3 Grandes Cards Visuais */}
        <section className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {/* Card 1: Frente de Caixa */}
          <Link
            href="/caixa"
            className="group relative flex flex-col justify-between overflow-hidden rounded-3xl border border-emerald-200/80 bg-white p-6 shadow-md transition-all hover:-translate-y-1 hover:border-emerald-400 hover:shadow-xl active:scale-[0.99]"
          >
            <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-emerald-100/70 transition-transform group-hover:scale-125" />

            <div className="relative">
              <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-600/25">
                <ShoppingCart className="h-8 w-8" />
              </div>

              <span className="inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                MODO PDV
              </span>
              <h2 className="mt-2 text-2xl font-extrabold text-slate-900">
                Frente de Caixa
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Passe produtos com leitor de código de barras ou busca rápida, acompanhe o carrinho e cobre localmente ou envie para uma Maquininha pareada.
              </p>

              <ul className="mt-4 space-y-1.5 text-xs text-slate-500">
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                  Bip de supermercado + auto-foco no scanner
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                  Pareamento em tempo real (código 4 dígitos)
                </li>
              </ul>
            </div>

            <div className="relative mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-sm font-bold text-emerald-700">
              <span>Abrir Caixa</span>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 transition-transform group-hover:translate-x-1 group-hover:bg-emerald-600 group-hover:text-white">
                <ArrowRight className="h-5 w-5" />
              </span>
            </div>
          </Link>

          {/* Card 2: Maquininha de Cartão */}
          <Link
            href="/maquininha"
            onClick={() => {
              try {
                const el = document.documentElement as HTMLElement & {
                  webkitRequestFullscreen?: () => Promise<void>;
                };
                if (!document.fullscreenElement) {
                  if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
                  else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
                }
              } catch {}
            }}
            className="group relative flex flex-col justify-between overflow-hidden rounded-3xl border border-blue-200/80 bg-white p-6 shadow-md transition-all hover:-translate-y-1 hover:border-blue-400 hover:shadow-xl active:scale-[0.99]"
          >
            <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-blue-100/70 transition-transform group-hover:scale-125" />

            <div className="relative">
              <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-lg shadow-blue-600/25">
                <Nfc className="h-8 w-8" />
              </div>

              <span className="inline-block rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-700">
                TERMINAL NFC
              </span>
              <h2 className="mt-2 text-2xl font-extrabold text-slate-900">
                Maquininha de Cartão
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Transforme o celular Android com NFC em uma maquininha por aproximação! Recebe cobranças do Caixa, debita o saldo e regrava o chip NTAG215.
              </p>

              <ul className="mt-4 space-y-1.5 text-xs text-slate-500">
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-blue-500 shrink-0" />
                  Aproximação real com tags NTAG215
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-blue-500 shrink-0" />
                  Cobrança avulsa e consulta rápida de saldo
                </li>
              </ul>
            </div>

            <div className="relative mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-sm font-bold text-blue-700">
              <span>Abrir Maquininha</span>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 transition-transform group-hover:translate-x-1 group-hover:bg-blue-600 group-hover:text-white">
                <ArrowRight className="h-5 w-5" />
              </span>
            </div>
          </Link>

          {/* Card 3: Banco & Configurações (Admin com PIN) */}
          <button
            type="button"
            onClick={handleOpenAdmin}
            className="group relative flex flex-col justify-between overflow-hidden rounded-3xl border border-violet-200/80 bg-white p-6 text-left shadow-md transition-all hover:-translate-y-1 hover:border-violet-400 hover:shadow-xl active:scale-[0.99]"
          >
            <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-violet-100/70 transition-transform group-hover:scale-125" />

            <div className="relative">
              <div className="mb-5 flex items-start justify-between">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 to-purple-700 text-white shadow-lg shadow-violet-600/25">
                  <Landmark className="h-8 w-8" />
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-1 text-xs font-bold text-violet-800">
                  <Lock className="h-3.5 w-3.5" />
                  PIN 1234
                </span>
              </div>

              <span className="inline-block rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-bold text-violet-700">
                PAINEL DOS PAIS
              </span>
              <h2 className="mt-2 text-2xl font-extrabold text-slate-900">
                Banco &amp; Configuração
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Grave novas etiquetas NFC NTAG215, gerencie mesadas e extratos, cadastre produtos com códigos EAN-13 imprimíveis em A4 e veja as vendas.
              </p>

              <ul className="mt-4 space-y-1.5 text-xs text-slate-500">
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-violet-500 shrink-0" />
                  Assistente de gravação e sincronização NFC
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-violet-500 shrink-0" />
                  Etiquetas de código de barras prontas para A4
                </li>
              </ul>
            </div>

            <div className="relative mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-sm font-bold text-violet-700">
              <span>Entrar com PIN</span>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 transition-transform group-hover:translate-x-1 group-hover:bg-violet-600 group-hover:text-white">
                <ArrowRight className="h-5 w-5" />
              </span>
            </div>
          </button>
        </section>

        {/* Card de Personalização da Loja / Tela de Venda */}
        <section className="mt-6">
          <Link
            href="/personalizar"
            className="group flex flex-col items-start justify-between gap-4 rounded-3xl border border-pink-200/80 bg-gradient-to-r from-white via-pink-50/40 to-rose-50/60 p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-pink-400 hover:shadow-md sm:flex-row sm:items-center"
          >
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-500 to-rose-600 text-white shadow-md shadow-pink-600/20">
                <Palette className="h-7 w-7" />
              </div>
              <div>
                <span className="inline-block rounded-full bg-pink-100 px-2.5 py-0.5 text-[11px] font-bold text-pink-700">
                  ESTÚDIO VISUAL
                </span>
                <h2 className="mt-1 text-lg font-extrabold text-slate-900">
                  Personalizar Mercadinho (Logo, Cores &amp; Tela de Venda)
                </h2>
                <p className="text-xs text-slate-600 sm:text-sm">
                  Envie a logo do seu mercadinho, escolha temas de supermercado, mude as cores do caixa e personalize as frases com prévia ao vivo.
                </p>
              </div>
            </div>

            <span className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-pink-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition group-hover:bg-pink-700 sm:text-sm">
              Personalizar
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </span>
          </Link>
        </section>

        {/* Dica de uso multi-aparelho */}
        <section className="mt-5 rounded-3xl border border-slate-200 bg-white/90 p-5 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
                <Tablet className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Use em 1 aparelho só OU pareie 2 aparelhos em tempo real!
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  No <strong>Tablet/PC</strong> abra a <em>Frente de Caixa</em> e escolha &ldquo;Conectar Maquininha Externa&rdquo;. No <strong>Celular Android com NFC</strong> abra a <em>Maquininha de Cartão</em> e digite o código de 4 dígitos.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 text-xs font-semibold text-teal-700">
              <Smartphone className="h-4 w-4" />
              <span>PWA instalável em tela cheia</span>
            </div>
          </div>
        </section>
      </div>

      <PinModal
        open={pinModalOpen}
        onClose={() => setPinModalOpen(false)}
        onSuccess={() => {
          setPinModalOpen(false);
          router.push("/admin");
        }}
      />
    </main>
  );
}

