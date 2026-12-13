"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Barcode,
  Check,
  Cloud,
  CloudOff,
  Copy,
  ImagePlus,
  Layout,
  Monitor,
  Palette,
  RotateCcw,
  Save,
  ShoppingCart,
  Sparkles,
  Store,
  Trash2,
  Type,
  ExternalLink,
} from "lucide-react";
import { useStoreSettings } from "@/hooks/useStoreSettings";
import {
  DEFAULT_STORE_SETTINGS,
  STORE_THEME_PRESETS,
  isDarkColor,
  processLogoFile,
  type StoreSettings,
} from "@/lib/storeSettings";
import { StoreLogoBox } from "@/components/StoreLogoBox";
import { playApprovedSound, playTapSound } from "@/lib/sound";

const SQL_MIGRATION_SNIPPET = `create table if not exists public.store_settings (
  id text primary key default 'default',
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.store_settings replica identity full;
alter publication supabase_realtime add table public.store_settings;
alter table public.store_settings enable row level security;
create policy "Allow all access to store_settings"
  on public.store_settings for all to anon, authenticated
  using (true) with check (true);`;

interface ColorFieldProps {
  label: string;
  description: string;
  value: string;
  onChange: (val: string) => void;
}

function ColorField({ label, description, value, onChange }: ColorFieldProps) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
      <div className="min-w-0">
        <p className="text-xs font-extrabold text-slate-800">{label}</p>
        <p className="text-[11px] text-slate-500">{description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-11 cursor-pointer rounded-xl border border-slate-300 bg-white p-0.5"
        />
        <input
          type="text"
          value={value.toUpperCase()}
          onChange={(e) => {
            const v = e.target.value;
            if (/^#[0-9A-Fa-f]{0,6}$/.test(v)) onChange(v);
          }}
          className="w-20 rounded-xl border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs font-bold text-slate-700"
        />
      </div>
    </div>
  );
}

export default function PersonalizarPage() {
  const {
    settings,
    cloudSynced,
    cloudTableMissing,
    saveSettings,
    resetSettings,
  } = useStoreSettings();

  const [draft, setDraft] = useState<StoreSettings>(settings);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft(settings);
    }
  }, [settings, dirty]);

  const updateDraft = (patch: Partial<StoreSettings>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setDirty(true);
    setSaveBanner(null);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const dataUrl = await processLogoFile(file);
      updateDraft({ logo_data_url: dataUrl, show_logo_banner: true });
      playTapSound();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Erro ao processar a logo.");
    } finally {
      setUploadingLogo(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSave = async () => {
    setSaving(true);
    const res = await saveSettings(draft);
    setSaving(false);
    setDirty(false);
    playApprovedSound();

    if (res.savedToCloud) {
      setSaveBanner("Personalização salva e sincronizada em tempo real com todos os aparelhos!");
    } else if (res.tableMissing) {
      setSaveBanner(
        "Personalização salva neste aparelho! Para sincronizar também entre PC, Tablet e Celular, execute o SQL opcional abaixo no Supabase."
      );
    } else {
      setSaveBanner("Personalização salva com sucesso neste aparelho!");
    }
  };

  const handleReset = async () => {
    const confirmed = window.confirm(
      "Restaurar todas as cores, textos e remover a logo para o padrão original?"
    );
    if (!confirmed) return;
    setDraft(DEFAULT_STORE_SETTINGS);
    setDirty(false);
    await resetSettings();
    playTapSound();
    setSaveBanner("Configurações restauradas para o padrão original.");
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SQL_MIGRATION_SNIPPET);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {}
  };

  const previewHeaderDark =
    draft.header_style === "solid" && isDarkColor(draft.primary_color);
  const previewBannerDark = isDarkColor(draft.secondary_color);
  const previewCheckoutDark = isDarkColor(draft.checkout_button_color);

  return (
    <div className="min-h-screen bg-slate-100 pb-12">
      {/* Cabeçalho da Tela de Personalização */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-200"
              title="Voltar ao Início"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div>
              <h1 className="flex items-center gap-2 text-base font-extrabold text-slate-900 sm:text-lg">
                <Palette className="h-5 w-5 text-pink-600" />
                Personalizar Mercadinho &amp; Tela de Venda
              </h1>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Deixe o PDV com a cara e a logo do seu supermercado</span>
                <span className="hidden sm:inline">•</span>
                <span
                  className={`hidden sm:inline-flex items-center gap-1 font-semibold ${
                    cloudSynced ? "text-emerald-600" : "text-slate-500"
                  }`}
                >
                  {cloudSynced ? (
                    <>
                      <Cloud className="h-3.5 w-3.5" /> Nuvem Realtime ativa
                    </>
                  ) : (
                    <>
                      <CloudOff className="h-3.5 w-3.5" /> Salvo localmente
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Padrão
            </button>

            <Link
              href="/caixa"
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-extrabold text-teal-800 transition hover:bg-teal-100"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir Caixa
            </Link>

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-pink-600 to-rose-600 px-5 py-2 text-xs font-extrabold text-white shadow-md shadow-pink-600/20 transition hover:brightness-110 active:scale-95 disabled:opacity-50 sm:text-sm"
            >
              <Save className="h-4 w-4" />
              {saving ? "Salvando..." : dirty ? "Salvar Alterações *" : "Salvar"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pt-5">
        {saveBanner && (
          <div className="mb-5 flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">
            <Check className="h-5 w-5 shrink-0 text-emerald-600" />
            <span>{saveBanner}</span>
          </div>
        )}

        {/* Aviso opcional para sincronizar personalização no Supabase */}
        {cloudTableMissing && (
          <div className="mb-5 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold">
                Dica: quer que a logo e as cores sincronizem automaticamente entre PC, Tablet e Celular?
              </p>
              <button
                type="button"
                onClick={handleCopySql}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-blue-700"
              >
                {copiedSql ? (
                  <>
                    <Check className="h-3.5 w-3.5" /> SQL Copiado!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copiar SQL para o Supabase
                  </>
                )}
              </button>
            </div>
            <p className="mt-1 text-blue-800">
              Cole esse script no <strong>SQL Editor</strong> do seu Supabase uma única vez (ou continue usando normalmente — as alterações já ficam salvas neste navegador).
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* COLUNA ESQUERDA: Controles de Personalização */}
          <div className="space-y-5 lg:col-span-6">
            {/* 1. LOGO DO MERCADINHO */}
            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-1 flex items-center gap-2 text-base font-extrabold text-slate-900">
                <ImagePlus className="h-5 w-5 text-pink-600" />
                Logo do Mercadinho
              </h2>
              <p className="mb-4 text-xs text-slate-500">
                Envie uma imagem PNG (fundo transparente fica ainda mais bonito!), JPG, WebP ou SVG.
              </p>

              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="w-full sm:w-48 shrink-0">
                  <StoreLogoBox settings={draft} size="lg" />
                </div>

                <div className="flex-1 space-y-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={uploadingLogo}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-slate-800"
                    >
                      <ImagePlus className="h-4 w-4" />
                      {uploadingLogo
                        ? "Processando..."
                        : draft.logo_data_url
                        ? "Trocar Logo"
                        : "Enviar Logo do Mercadinho"}
                    </button>

                    {draft.logo_data_url && (
                      <button
                        type="button"
                        onClick={() => updateDraft({ logo_data_url: null })}
                        className="inline-flex items-center gap-1.5 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-4 w-4" />
                        Remover
                      </button>
                    )}
                  </div>

                  {/* Ajuste de encaixe */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500">
                        Encaixe da Imagem
                      </label>
                      <select
                        value={draft.logo_fit}
                        onChange={(e) =>
                          updateDraft({
                            logo_fit: e.target.value as StoreSettings["logo_fit"],
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-800"
                      >
                        <option value="contain">Inteira (sem cortar)</option>
                        <option value="cover">Preencher quadro</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500">
                        Fundo da Moldura
                      </label>
                      <select
                        value={draft.logo_bg_style}
                        onChange={(e) =>
                          updateDraft({
                            logo_bg_style:
                              e.target.value as StoreSettings["logo_bg_style"],
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-800"
                      >
                        <option value="white">Branco Limpo</option>
                        <option value="transparent">Transparente</option>
                        <option value="tinted">Cor da Marca Suave</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 2. NOME E TEXTOS DO MERCADO */}
            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Type className="h-5 w-5 text-teal-600" />
                Nome e Textos do Supermercado
              </h2>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500">
                    Nome do Mercadinho
                  </label>
                  <input
                    type="text"
                    value={draft.store_name}
                    onChange={(e) => updateDraft({ store_name: e.target.value })}
                    placeholder="Ex: Supermercado da Sofia"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-teal-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500">
                      Subtítulo / Número do Caixa
                    </label>
                    <input
                      type="text"
                      value={draft.store_subtitle}
                      onChange={(e) =>
                        updateDraft({ store_subtitle: e.target.value })
                      }
                      placeholder="Ex: Caixa 01 • Sempre Fresquinho"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-teal-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500">
                      Frase de Caixa Livre
                    </label>
                    <input
                      type="text"
                      value={draft.welcome_message}
                      onChange={(e) =>
                        updateDraft({ welcome_message: e.target.value })
                      }
                      placeholder="CAIXA LIVRE — PASSE SUAS COMPRAS!"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-teal-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500">
                    Mensagem de Rodapé do Cupom
                  </label>
                  <input
                    type="text"
                    value={draft.receipt_footer}
                    onChange={(e) =>
                      updateDraft({ receipt_footer: e.target.value })
                    }
                    placeholder="Obrigado pela preferência! Volte sempre!"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-500 focus:outline-none"
                  />
                </div>
              </div>
            </section>

            {/* 3. TEMAS PRONTOS DE SUPERMERCADO */}
            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-1 flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Sparkles className="h-5 w-5 text-amber-500" />
                Temas Prontos de Supermercado
              </h2>
              <p className="mb-3 text-xs text-slate-500">
                Aplique uma paleta completa com 1 clique e ajuste os detalhes abaixo se quiser.
              </p>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {STORE_THEME_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      playTapSound();
                      updateDraft(preset.values);
                    }}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-left transition hover:border-slate-400 hover:bg-white active:scale-[0.98]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-extrabold text-slate-900">
                        {preset.name}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {preset.description}
                      </p>
                    </div>
                    <div className="flex shrink-0 -space-x-1.5">
                      <span
                        className="h-6 w-6 rounded-full border-2 border-white shadow-sm"
                        style={{ backgroundColor: preset.values.primary_color }}
                      />
                      <span
                        className="h-6 w-6 rounded-full border-2 border-white shadow-sm"
                        style={{ backgroundColor: preset.values.secondary_color }}
                      />
                      <span
                        className="h-6 w-6 rounded-full border-2 border-white shadow-sm"
                        style={{
                          backgroundColor: preset.values.checkout_button_color,
                        }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            </section>

            {/* 4. CORES PERSONALIZADAS */}
            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Palette className="h-5 w-5 text-violet-600" />
                Cores Personalizadas da Tela de Venda
              </h2>

              <div className="space-y-2.5">
                <ColorField
                  label="Cor Principal (Marca / Cabeçalho)"
                  description="Barra superior, scanner e destaques"
                  value={draft.primary_color}
                  onChange={(primary_color) => updateDraft({ primary_color })}
                />
                <ColorField
                  label="Cor do Painel de Visor / Banner"
                  description="Painel real de supermercado onde fica a logo e o último item"
                  value={draft.secondary_color}
                  onChange={(secondary_color) => updateDraft({ secondary_color })}
                />
                <ColorField
                  label="Cor de Preços & Destaques"
                  description="Preços dos produtos e badges"
                  value={draft.accent_color}
                  onChange={(accent_color) => updateDraft({ accent_color })}
                />
                <ColorField
                  label="Botão Finalizar Venda"
                  description="Cor principal do botão de pagamento no caixa"
                  value={draft.checkout_button_color}
                  onChange={(checkout_button_color) =>
                    updateDraft({ checkout_button_color })
                  }
                />
                <ColorField
                  label="Cor de Fundo da Tela"
                  description="Fundo geral da tela de venda"
                  value={draft.background_color}
                  onChange={(background_color) =>
                    updateDraft({ background_color })
                  }
                />
                <ColorField
                  label="Cor dos Painéis / Cartões"
                  description="Fundo do carrinho, scanner e catálogo"
                  value={draft.card_surface_color}
                  onChange={(card_surface_color) =>
                    updateDraft({ card_surface_color })
                  }
                />
              </div>
            </section>

            {/* 5. LAYOUT DO PDV */}
            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Layout className="h-5 w-5 text-blue-600" />
                Layout da Tela de Venda
              </h2>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-3">
                  <div>
                    <p className="text-xs font-extrabold text-slate-800">
                      Estilo do Cabeçalho
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Colorido (com a cor da marca) ou Claro Clean
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => updateDraft({ header_style: "solid" })}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                        draft.header_style === "solid"
                          ? "bg-slate-900 text-white"
                          : "text-slate-600"
                      }`}
                    >
                      Colorido
                    </button>
                    <button
                      type="button"
                      onClick={() => updateDraft({ header_style: "light" })}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                        draft.header_style === "light"
                          ? "bg-slate-900 text-white"
                          : "text-slate-600"
                      }`}
                    >
                      Claro
                    </button>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-slate-200 p-3">
                  <div>
                    <p className="text-xs font-extrabold text-slate-800">
                      Mostrar Painel da Logo &amp; Visor de Supermercado
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Exibe o banner grande com sua logo ao lado do visor de preço/caixa livre
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.show_logo_banner}
                    onChange={(e) =>
                      updateDraft({ show_logo_banner: e.target.checked })
                    }
                    className="h-5 w-5 accent-teal-600"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-slate-200 p-3">
                  <div>
                    <p className="text-xs font-extrabold text-slate-800">
                      Mostrar Busca Manual &amp; Produtos Rápidos
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Desative se quiser uma tela de caixa super limpa focada apenas no leitor de código de barras
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.show_quick_catalog}
                    onChange={(e) =>
                      updateDraft({ show_quick_catalog: e.target.checked })
                    }
                    className="h-5 w-5 accent-teal-600"
                  />
                </label>
              </div>
            </section>
          </div>

          {/* COLUNA DIREITA: PRÉ-VISUALIZAÇÃO AO VIVO DO PDV */}
          <div className="lg:col-span-6">
            <div className="sticky top-24 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-slate-600">
                  <Monitor className="h-4 w-4 text-pink-600" />
                  Pré-Visualização ao Vivo da Tela de Venda
                </h2>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  Tempo Real
                </span>
              </div>

              {/* Moldura estilo monitor de Caixa de Supermercado */}
              <div className="overflow-hidden rounded-[2rem] border-8 border-slate-800 shadow-2xl">
                <div
                  style={{ backgroundColor: draft.background_color }}
                  className="min-h-[540px] transition-colors duration-200"
                >
                  {/* Preview Header */}
                  <div
                    style={{
                      backgroundColor:
                        draft.header_style === "solid"
                          ? draft.primary_color
                          : "#ffffff",
                      color: previewHeaderDark ? "#ffffff" : "#0f172a",
                    }}
                    className="flex items-center justify-between gap-2 border-b border-black/10 px-4 py-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <StoreLogoBox settings={draft} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-black leading-tight">
                          {draft.store_name || "Nome do Mercadinho"}
                        </p>
                        <p
                          className={`truncate text-[10px] font-semibold ${
                            previewHeaderDark ? "text-white/80" : "text-slate-500"
                          }`}
                        >
                          {draft.store_subtitle || "Frente de Caixa"}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-xl px-2.5 py-1 text-[10px] font-extrabold ${
                        previewHeaderDark
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      Caixa PDV
                    </span>
                  </div>

                  {/* Preview Corpo do PDV */}
                  <div className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-12">
                    {/* Esquerda Preview */}
                    <div className="space-y-3 sm:col-span-7">
                      {/* Painel da Logo + Visor de Supermercado */}
                      {draft.show_logo_banner && (
                        <div
                          style={{
                            background: `linear-gradient(135deg, ${draft.secondary_color} 0%, ${draft.primary_color} 150%)`,
                            color: previewBannerDark ? "#ffffff" : "#0f172a",
                          }}
                          className="grid grid-cols-12 items-center gap-3 rounded-2xl p-3 shadow-md"
                        >
                          <div className="col-span-5">
                            <StoreLogoBox
                              settings={draft}
                              size="lg"
                              className="!h-20 !p-2"
                            />
                          </div>
                          <div className="col-span-7 min-w-0">
                            <span className="inline-block rounded-full bg-white/20 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider">
                              Último item passado
                            </span>
                            <p className="mt-1 truncate text-xs font-extrabold">
                              Leite Integral 1L
                            </p>
                            <p className="font-mono text-xl font-black">
                              R$ 5,50
                            </p>
                            <p className="truncate text-[9px] opacity-80">
                              {draft.welcome_message}
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Preview Scanner */}
                      <div
                        style={{ backgroundColor: draft.card_surface_color }}
                        className="rounded-2xl border border-slate-200/80 p-3 shadow-sm"
                      >
                        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                          <Barcode
                            className="h-4 w-4"
                            style={{ color: draft.primary_color }}
                          />
                          Leitor de Código de Barras
                        </div>
                        <div className="flex gap-1.5">
                          <div
                            style={{ borderColor: `${draft.primary_color}66` }}
                            className="flex-1 rounded-xl border-2 bg-slate-50 px-2.5 py-2 font-mono text-[10px] text-slate-400"
                          >
                            7891000100103...
                          </div>
                          <span
                            style={{
                              backgroundColor: draft.primary_color,
                              color: isDarkColor(draft.primary_color)
                                ? "#ffffff"
                                : "#0f172a",
                            }}
                            className="rounded-xl px-3 py-2 text-[10px] font-extrabold"
                          >
                            Passar
                          </span>
                        </div>
                      </div>

                      {/* Preview Catálogo Rápido */}
                      {draft.show_quick_catalog && (
                        <div
                          style={{ backgroundColor: draft.card_surface_color }}
                          className="rounded-2xl border border-slate-200/80 p-3 shadow-sm"
                        >
                          <p className="mb-2 text-[10px] font-bold uppercase text-slate-500">
                            Produtos Rápidos
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            {[
                              { name: "Maçã Gala", price: "R$ 2,25" },
                              { name: "Biscoito Choc.", price: "R$ 3,90" },
                            ].map((item) => (
                              <div
                                key={item.name}
                                className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-2"
                              >
                                <p className="truncate text-[11px] font-bold text-slate-800">
                                  {item.name}
                                </p>
                                <p
                                  style={{ color: draft.accent_color }}
                                  className="mt-1 text-xs font-black"
                                >
                                  {item.price}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Direita Preview: Carrinho + Total + Botão Finalizar */}
                    <div className="sm:col-span-5">
                      <div
                        style={{ backgroundColor: draft.card_surface_color }}
                        className="flex h-full flex-col justify-between rounded-2xl border border-slate-200/80 p-3 shadow-sm"
                      >
                        <div>
                          <div className="mb-2 flex items-center gap-1.5 border-b border-slate-100 pb-2">
                            <ShoppingCart
                              className="h-4 w-4"
                              style={{ color: draft.primary_color }}
                            />
                            <span className="text-xs font-extrabold text-slate-900">
                              Carrinho (3)
                            </span>
                          </div>
                          <div className="space-y-1.5 text-[11px]">
                            <div className="flex justify-between rounded-lg bg-slate-50 px-2 py-1.5">
                              <span className="font-semibold text-slate-700">
                                1x Leite 1L
                              </span>
                              <span className="font-bold text-slate-900">
                                R$ 5,50
                              </span>
                            </div>
                            <div className="flex justify-between rounded-lg bg-slate-50 px-2 py-1.5">
                              <span className="font-semibold text-slate-700">
                                2x Maçã Gala
                              </span>
                              <span className="font-bold text-slate-900">
                                R$ 4,50
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 border-t border-slate-200 pt-2.5">
                          <div className="mb-2 flex items-baseline justify-between">
                            <span className="text-[10px] font-bold uppercase text-slate-500">
                              Total
                            </span>
                            <span
                              style={{ color: draft.accent_color }}
                              className="text-xl font-black"
                            >
                              R$ 10,00
                            </span>
                          </div>
                          <div
                            style={{
                              backgroundColor: draft.checkout_button_color,
                              color: previewCheckoutDark
                                ? "#ffffff"
                                : "#0f172a",
                            }}
                            className="rounded-xl py-2.5 text-center text-[11px] font-black shadow-sm"
                          >
                            FINALIZAR VENDA
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Preview do Rodapé do Cupom */}
              <div className="flex items-center justify-between rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-2.5 text-xs text-slate-600">
                <span className="flex items-center gap-1.5 font-semibold">
                  <Store className="h-4 w-4 text-slate-400" />
                  Rodapé do cupom:
                </span>
                <span className="truncate font-mono font-bold text-slate-800">
                  &ldquo;{draft.receipt_footer || "Obrigado!"}&rdquo;
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

