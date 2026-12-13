"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Barcode,
  Landmark,
  LogOut,
  Nfc,
  Palette,
  Receipt,
} from "lucide-react";
import { ADMIN_AUTH_KEY, PinModal } from "@/components/PinModal";
import { SupabaseBanner } from "@/components/SupabaseBanner";
import { CardsNfcTab } from "@/components/admin/CardsNfcTab";
import { ProductsPrintTab } from "@/components/admin/ProductsPrintTab";
import { SalesHistoryTab } from "@/components/admin/SalesHistoryTab";

type AdminTab = "nfc" | "products" | "sales";

export default function AdminPage() {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  const [checkedAuth, setCheckedAuth] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>("nfc");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const isOk = sessionStorage.getItem(ADMIN_AUTH_KEY) === "ok";
    setAuthorized(isOk);
    setCheckedAuth(true);
  }, []);

  const handleLock = () => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem(ADMIN_AUTH_KEY);
    }
    router.push("/");
  };

  if (!checkedAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Verificando acesso...
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="min-h-screen bg-slate-100">
        <PinModal
          open={true}
          onClose={() => router.push("/")}
          onSuccess={() => setAuthorized(true)}
          title="Painel Banco & Configurações"
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 pb-12">
      {/* Cabeçalho Admin (oculto na impressão A4) */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-200"
              title="Voltar ao Início"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="flex items-center gap-2.5">
              <div className="hidden h-10 w-10 items-center justify-center rounded-2xl bg-violet-100 text-violet-700 sm:flex">
                <Landmark className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-base font-extrabold text-slate-900 sm:text-lg">
                  Banco, Etiquetas NFC &amp; Produtos
                </h1>
                <p className="text-xs text-slate-500">
                  Painel Administrativo (PIN 1234)
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/personalizar"
              className="inline-flex items-center gap-1.5 rounded-xl border border-pink-200 bg-pink-50 px-3 py-2 text-xs font-extrabold text-pink-700 transition hover:bg-pink-100"
            >
              <Palette className="h-4 w-4" />
              <span className="hidden sm:inline">Personalizar PDV</span>
            </Link>

            <button
              type="button"
              onClick={handleLock}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700"
            >
              <LogOut className="h-4 w-4" />
              Bloquear
            </button>
          </div>
        </div>

        {/* Navegação das 3 Abas */}
        <div className="mx-auto max-w-6xl px-4 pb-3">
          <nav className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("nfc")}
              className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-extrabold transition sm:text-sm ${
                activeTab === "nfc"
                  ? "bg-violet-600 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Nfc className="h-4 w-4 shrink-0" />
              <span className="truncate">Etiquetas NFC &amp; Saldos</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("products")}
              className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-extrabold transition sm:text-sm ${
                activeTab === "products"
                  ? "bg-teal-600 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Barcode className="h-4 w-4 shrink-0" />
              <span className="truncate">Produtos &amp; Impressão A4</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("sales")}
              className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-extrabold transition sm:text-sm ${
                activeTab === "sales"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Receipt className="h-4 w-4 shrink-0" />
              <span className="truncate">Histórico de Vendas</span>
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-5">
        <SupabaseBanner />

        {activeTab === "nfc" && <CardsNfcTab />}
        {activeTab === "products" && <ProductsPrintTab />}
        {activeTab === "sales" && <SalesHistoryTab />}
      </main>
    </div>
  );
}

