"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Barcode,
  Check,
  Edit3,
  Minus,
  PackagePlus,
  Plus,
  Printer,
  Shuffle,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  formatBRL,
  generateUniqueBarcode,
  SAMPLE_PRODUCTS,
} from "@/lib/format";
import { playApprovedSound, playTapSound } from "@/lib/sound";
import { BarcodeSvg } from "@/components/BarcodeSvg";
import type { Product } from "@/types/database";

export function ProductsPrintTab() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  // Formulário de cadastro / edição
  const [editingId, setEditingId] = useState<string | null>(null);
  const [barcode, setBarcode] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("Geral");
  const [saving, setSaving] = useState(false);

  // Seleção de etiquetas para impressão A4: productId -> quantidade
  const [printQuantities, setPrintQuantities] = useState<Record<string, number>>({});

  const loadProducts = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("products")
      .select("*")
      .order("name", { ascending: true });
    if (data) {
      setProducts(data.map((p) => ({ ...p, price: Number(p.price) })));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const resetForm = () => {
    setEditingId(null);
    setBarcode("");
    setName("");
    setPrice("");
    setCategory("Geral");
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBarcode = barcode.trim();
    const cleanName = name.trim();
    const parsedPrice = Number(parseFloat(price.replace(",", ".")).toFixed(2));
    if (!cleanBarcode || !cleanName || Number.isNaN(parsedPrice) || parsedPrice < 0) {
      return;
    }

    setSaving(true);
    if (editingId) {
      const { error } = await supabase
        .from("products")
        .update({
          barcode: cleanBarcode,
          name: cleanName,
          price: parsedPrice,
          category: category.trim() || "Geral",
        })
        .eq("id", editingId);

      if (error) {
        alert(`Erro ao atualizar produto: ${error.message}`);
      } else {
        playApprovedSound();
        resetForm();
        await loadProducts();
      }
    } else {
      const { error } = await supabase.from("products").insert({
        barcode: cleanBarcode,
        name: cleanName,
        price: parsedPrice,
        category: category.trim() || "Geral",
      });

      if (error) {
        alert(`Erro ao cadastrar produto (código já existe?): ${error.message}`);
      } else {
        playApprovedSound();
        resetForm();
        await loadProducts();
      }
    }
    setSaving(false);
  };

  const handleEditProduct = (product: Product) => {
    setEditingId(product.id);
    setBarcode(product.barcode);
    setName(product.name);
    setPrice(String(product.price));
    setCategory(product.category);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDeleteProduct = async (product: Product) => {
    const ok = window.confirm(`Excluir o produto "${product.name}"?`);
    if (!ok) return;
    await supabase.from("products").delete().eq("id", product.id);
    setPrintQuantities((prev) => {
      const next = { ...prev };
      delete next[product.id];
      return next;
    });
    await loadProducts();
  };

  const handleSeedSampleProducts = async () => {
    setSeeding(true);
    const { error } = await supabase
      .from("products")
      .upsert(SAMPLE_PRODUCTS, { onConflict: "barcode", ignoreDuplicates: true });

    setSeeding(false);
    if (error) {
      alert(`Erro ao popular produtos de exemplo: ${error.message}`);
    } else {
      playApprovedSound();
      await loadProducts();
    }
  };

  // Controle de quantidades de etiquetas para impressão
  const setQty = (productId: string, qty: number) => {
    playTapSound();
    setPrintQuantities((prev) => {
      const next = { ...prev };
      if (qty <= 0) {
        delete next[productId];
      } else {
        next[productId] = Math.min(30, qty);
      }
      return next;
    });
  };

  const selectAllForPrint = () => {
    const next: Record<string, number> = {};
    for (const p of products) {
      next[p.id] = 2;
    }
    setPrintQuantities(next);
  };

  const clearPrintSelection = () => {
    setPrintQuantities({});
  };

  const labelsToPrint = useMemo(() => {
    const list: Array<{ key: string; product: Product }> = [];
    for (const product of products) {
      const qty = printQuantities[product.id] || 0;
      for (let i = 0; i < qty; i++) {
        list.push({ key: `${product.id}-${i}`, product });
      }
    }
    return list;
  }, [products, printQuantities]);

  const handlePrintA4 = () => {
    if (labelsToPrint.length === 0) return;
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* CONTEÚDO DE TELA (oculto na impressão A4) */}
      <div className="no-print space-y-6">
        {/* Formulário de Cadastro de Produtos */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                {editingId ? "Editar Produto" : "Cadastrar Novo Produto"}
              </h2>
              <p className="text-xs text-slate-500">
                Bipe um código existente com o leitor USB ou gere um código EAN-13 válido aleatório.
              </p>
            </div>

            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedSampleProducts}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2 text-xs font-extrabold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {seeding
                ? "Populando..."
                : "Popular 10 Produtos de Exemplo"}
            </button>
          </div>

          <form
            onSubmit={handleSaveProduct}
            className="grid grid-cols-1 gap-3 sm:grid-cols-12"
          >
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-bold uppercase text-slate-500">
                Número do Código de Barras
              </label>
              <div className="mt-1 flex gap-1.5">
                <input
                  type="text"
                  required
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="Digite, bipe ou clique em Gerar Aleatório"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-sm font-bold focus:border-teal-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setBarcode(
                      generateUniqueBarcode(
                        products.map((p) => p.barcode),
                        "ean13"
                      )
                    );
                  }}
                  title="Gerar um código novo e aleatório (EAN-13)"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-teal-700 active:scale-95"
                >
                  <Shuffle className="h-4 w-4" />
                  Gerar Aleatório
                </button>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setBarcode(
                      generateUniqueBarcode(
                        products.map((p) => p.barcode),
                        "ean13"
                      )
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-1 text-[11px] font-bold text-teal-700 border border-teal-200 hover:bg-teal-100"
                >
                  <Wand2 className="h-3 w-3" />
                  EAN-13 (13 dígitos)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setBarcode(
                      generateUniqueBarcode(
                        products.map((p) => p.barcode),
                        "short"
                      )
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700 border border-slate-200 hover:bg-slate-200"
                >
                  <Shuffle className="h-3 w-3" />
                  Código Curto (6 dígitos)
                </button>
              </div>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[11px] font-bold uppercase text-slate-500">
                Nome do Produto
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Leite Integral 1L"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold uppercase text-slate-500">
                Preço (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="5.50"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-extrabold focus:border-teal-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold uppercase text-slate-500">
                Categoria
              </label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Mercearia"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              />
            </div>

            {/* Prévia instantânea do código de barras gerado/digitado */}
            {barcode.trim().length >= 4 && (
              <div className="sm:col-span-12 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-2">
                <span className="text-xs font-bold text-slate-600">
                  Prévia da etiqueta gerada:
                </span>
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white px-2 py-1">
                  <BarcodeSvg
                    value={barcode.trim()}
                    height={32}
                    width={1.35}
                    fontSize={11}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 sm:col-span-12 pt-1">
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" /> Cancelar Edição
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-2xl bg-teal-600 px-5 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-50"
              >
                {editingId ? (
                  <>
                    <Check className="h-4 w-4" /> Salvar Alterações
                  </>
                ) : (
                  <>
                    <PackagePlus className="h-4 w-4" /> Cadastrar Produto
                  </>
                )}
              </button>
            </div>
          </form>
        </section>

        {/* Barra de Impressão de Etiquetas A4 */}
        <section className="rounded-3xl border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Printer className="h-5 w-5 text-blue-700" />
                Imprimir Códigos de Barras (Folha A4)
              </h3>
              <p className="text-xs text-slate-600">
                Defina a quantidade de etiquetas em cada produto abaixo e clique em imprimir.{" "}
                <strong className="text-blue-800">
                  {labelsToPrint.length}{" "}
                  {labelsToPrint.length === 1
                    ? "etiqueta selecionada"
                    : "etiquetas selecionadas"}
                </strong>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={selectAllForPrint}
                disabled={products.length === 0}
                className="rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-50 disabled:opacity-40"
              >
                Todos (2x cada)
              </button>
              {labelsToPrint.length > 0 && (
                <button
                  type="button"
                  onClick={clearPrintSelection}
                  className="rounded-xl px-3 py-2 text-xs font-bold text-slate-600 hover:bg-white/70"
                >
                  Limpar
                </button>
              )}
              <button
                type="button"
                disabled={labelsToPrint.length === 0}
                onClick={handlePrintA4}
                className="inline-flex items-center gap-2 rounded-2xl bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white shadow-md hover:bg-blue-700 disabled:opacity-40"
              >
                <Printer className="h-4 w-4" />
                Imprimir Folha A4 ({labelsToPrint.length})
              </button>
            </div>
          </div>
        </section>

        {/* Lista de Produtos Cadastrados */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-4 flex items-center gap-2 text-base font-extrabold text-slate-900">
            <Barcode className="h-5 w-5 text-teal-600" />
            Produtos Cadastrados ({products.length})
          </h3>

          {loading ? (
            <p className="py-8 text-center text-sm text-slate-400">
              Carregando produtos...
            </p>
          ) : products.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-slate-200 py-10 text-center">
              <p className="text-sm font-bold text-slate-600">
                Nenhum produto cadastrado ainda
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Use o formulário acima ou clique em &ldquo;Popular 10 Produtos de Exemplo&rdquo;.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {products.map((product) => {
                const printQty = printQuantities[product.id] || 0;
                return (
                  <div
                    key={product.id}
                    className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition ${
                      printQty > 0
                        ? "border-blue-300 bg-blue-50/40"
                        : "border-slate-200 bg-slate-50/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="inline-block rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-slate-500 border border-slate-200">
                          {product.category}
                        </span>
                        <h4 className="mt-1 truncate text-sm font-extrabold text-slate-900">
                          {product.name}
                        </h4>
                        <p className="font-mono text-xs text-slate-500">
                          {product.barcode}
                        </p>
                      </div>
                      <span className="shrink-0 text-lg font-black text-teal-700">
                        {formatBRL(product.price)}
                      </span>
                    </div>

                    {/* Preview compacto do código de barras */}
                    <div className="flex justify-center overflow-hidden rounded-xl border border-slate-200 bg-white py-1.5">
                      <BarcodeSvg
                        value={product.barcode}
                        height={34}
                        width={1.35}
                        fontSize={11}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5">
                      {/* Seletor de quantidade de etiquetas A4 */}
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-bold text-slate-500">
                          Etiquetas:
                        </span>
                        <button
                          type="button"
                          onClick={() => setQty(product.id, printQty - 1)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-center text-xs font-extrabold text-slate-900">
                          {printQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQty(product.id, printQty + 1)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleEditProduct(product)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-200"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(product)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-rose-600 hover:bg-rose-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Excluir
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* =================================================================== */}
      {/* GRADE DE IMPRESSÃO A4 (Visível somente em @media print)             */}
      {/* =================================================================== */}
      {labelsToPrint.length > 0 && (
        <section className="print-only hidden">
          <div className="mb-3 flex items-center justify-between border-b border-slate-300 pb-2">
            <h2 className="text-sm font-bold text-black">
              Mini Mercado &amp; Banco Infantil — Etiquetas de Código de Barras
            </h2>
            <span className="text-xs text-slate-600">
              {labelsToPrint.length} etiquetas
            </span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {labelsToPrint.map(({ key, product }) => (
              <div
                key={key}
                className="barcode-label-card flex flex-col items-center justify-between rounded-lg border border-dashed border-slate-400 bg-white p-2.5 text-center"
              >
                <p className="line-clamp-2 text-xs font-bold leading-tight text-black">
                  {product.name}
                </p>
                <p className="my-1 text-base font-black text-black">
                  {formatBRL(product.price)}
                </p>
                <BarcodeSvg
                  value={product.barcode}
                  height={42}
                  width={1.35}
                  fontSize={11}
                  className="max-w-full"
                />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

