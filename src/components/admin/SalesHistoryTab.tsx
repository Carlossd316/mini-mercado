"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  CreditCard,
  Receipt,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { formatBRL, formatDateTimeBR } from "@/lib/format";
import type { SaleWithDetails } from "@/types/database";

export function SalesHistoryTab() {
  const [sales, setSales] = useState<SaleWithDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadSales = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("sales")
      .select(
        `
        id,
        card_id,
        total_amount,
        items_count,
        created_at,
        cards (
          id,
          holder_name,
          card_color,
          nfc_uid
        ),
        sale_items (
          id,
          sale_id,
          product_id,
          product_name,
          quantity,
          unit_price,
          subtotal
        )
      `
      )
      .order("created_at", { ascending: false })
      .limit(100);

    if (data) {
      const normalized = (data as unknown as SaleWithDetails[]).map((s) => ({
        ...s,
        total_amount: Number(s.total_amount),
        sale_items: (s.sale_items || []).map((i) => ({
          ...i,
          unit_price: Number(i.unit_price),
          subtotal: Number(i.subtotal),
        })),
      }));
      setSales(normalized);
      if (normalized.length > 0 && !expandedId) {
        setExpandedId(normalized[0].id);
      }
    }
    setLoading(false);
  }, [expandedId]);

  useEffect(() => {
    loadSales();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stats = useMemo(() => {
    const totalRevenue = sales.reduce((acc, s) => acc + s.total_amount, 0);
    const totalItems = sales.reduce((acc, s) => acc + s.items_count, 0);
    return {
      count: sales.length,
      totalRevenue,
      totalItems,
    };
  }, [sales]);

  return (
    <div className="space-y-6">
      {/* Métricas resumidas */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-bold uppercase text-slate-500">
            <Receipt className="h-4 w-4 text-teal-600" />
            Vendas Realizadas
          </div>
          <p className="mt-2 text-3xl font-black text-slate-900">
            {stats.count}
          </p>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-bold uppercase text-slate-500">
            <TrendingUp className="h-4 w-4 text-emerald-600" />
            Total Vendido
          </div>
          <p className="mt-2 text-3xl font-black text-emerald-700">
            {formatBRL(stats.totalRevenue)}
          </p>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-bold uppercase text-slate-500">
            <ShoppingBag className="h-4 w-4 text-blue-600" />
            Itens Comprados
          </div>
          <p className="mt-2 text-3xl font-black text-blue-700">
            {stats.totalItems}
          </p>
        </div>
      </div>

      {/* Lista de vendas */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-slate-900">
            Histórico de Compras Encerradas
          </h2>
          <button
            type="button"
            onClick={loadSales}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </button>
        </div>

        {loading ? (
          <p className="py-10 text-center text-sm text-slate-400">
            Carregando histórico de vendas...
          </p>
        ) : sales.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-slate-200 py-12 text-center">
            <Receipt className="mx-auto mb-3 h-10 w-10 text-slate-300" />
            <p className="text-sm font-bold text-slate-600">
              Nenhuma venda registrada ainda
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Finalize uma compra na Frente de Caixa ou Maquininha para vê-la aqui.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {sales.map((sale) => {
              const isOpen = expandedId === sale.id;
              return (
                <div
                  key={sale.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/70"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : sale.id)}
                    className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-slate-100/70"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
                        style={{
                          backgroundColor: sale.cards?.card_color || "#64748b",
                        }}
                      >
                        <CreditCard className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-extrabold text-slate-900">
                          {sale.cards?.holder_name || "Cartão Removido / Avulso"}
                        </p>
                        <p className="text-xs text-slate-500">
                          {formatDateTimeBR(sale.created_at)} •{" "}
                          {sale.items_count}{" "}
                          {sale.items_count === 1 ? "item" : "itens"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-base font-black text-emerald-700">
                        {formatBRL(sale.total_amount)}
                      </span>
                      {isOpen ? (
                        <ChevronUp className="h-5 w-5 text-slate-400" />
                      ) : (
                        <ChevronDown className="h-5 w-5 text-slate-400" />
                      )}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-slate-200 bg-white px-4 py-3">
                      <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Itens comprados
                      </p>
                      {sale.sale_items && sale.sale_items.length > 0 ? (
                        <ul className="divide-y divide-slate-100 text-xs">
                          {sale.sale_items.map((item) => (
                            <li
                              key={item.id}
                              className="flex items-center justify-between py-2"
                            >
                              <div>
                                <span className="font-bold text-slate-800">
                                  {item.quantity}x {item.product_name}
                                </span>
                                <span className="ml-2 text-slate-400">
                                  ({formatBRL(item.unit_price)} un.)
                                </span>
                              </div>
                              <span className="font-mono font-bold text-slate-900">
                                {formatBRL(item.subtotal)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-400">
                          Sem itens detalhados registrados.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

