import { supabase } from "@/lib/supabase";
import { normalizeNfcUid } from "@/lib/format";
import type { Card, PosItemSummary } from "@/types/database";

export interface ChargeCardResult {
  approved: boolean;
  reason?: string;
  card?: Card;
  newBalance?: number;
}

/**
 * Busca cartão pelo UID NFC, valida se está ativo e se possui saldo suficiente,
 * debita o saldo no Supabase e registra a transação em `card_transactions`.
 */
export async function chargeCardByUid(params: {
  uid: string;
  amount: number;
  description: string;
}): Promise<ChargeCardResult> {
  const uid = normalizeNfcUid(params.uid);
  const amount = Number(Number(params.amount).toFixed(2));

  if (!uid) {
    return { approved: false, reason: "Etiqueta NFC sem identificador (UID)." };
  }
  if (amount <= 0) {
    return { approved: false, reason: "Valor da cobrança inválido." };
  }

  const { data: card, error: fetchError } = await supabase
    .from("cards")
    .select("*")
    .eq("nfc_uid", uid)
    .maybeSingle<Card>();

  if (fetchError) {
    return {
      approved: false,
      reason: `Erro ao consultar cartão no banco: ${fetchError.message}`,
    };
  }

  if (!card) {
    return {
      approved: false,
      reason: `Etiqueta virgem ou não cadastrada (UID: ${uid}). Cadastre no Painel Banco.`,
    };
  }

  if (!card.active) {
    return {
      approved: false,
      card,
      reason: `Cartão de ${card.holder_name} está bloqueado/inativo.`,
    };
  }

  const currentBalance = Number(card.balance);
  if (currentBalance < amount) {
    return {
      approved: false,
      card,
      reason: `Saldo insuficiente para ${card.holder_name}. Disponível: R$ ${currentBalance
        .toFixed(2)
        .replace(".", ",")}`,
    };
  }

  const newBalance = Number((currentBalance - amount).toFixed(2));

  const { error: updateError } = await supabase
    .from("cards")
    .update({ balance: newBalance })
    .eq("id", card.id);

  if (updateError) {
    return {
      approved: false,
      card,
      reason: `Erro ao atualizar saldo: ${updateError.message}`,
    };
  }

  await supabase.from("card_transactions").insert({
    card_id: card.id,
    type: "PURCHASE",
    amount: -amount,
    description: params.description,
  });

  return {
    approved: true,
    card: { ...card, balance: newBalance },
    newBalance,
  };
}

/**
 * Grava uma venda concluída nas tabelas `sales` e `sale_items`.
 */
export async function recordCompletedSale(params: {
  cardId: string | null;
  totalAmount: number;
  items: PosItemSummary[];
}): Promise<{ saleId: string | null; error?: string }> {
  const itemsCount = params.items.reduce((acc, item) => acc + item.quantity, 0);

  const { data: sale, error: saleError } = await supabase
    .from("sales")
    .insert({
      card_id: params.cardId,
      total_amount: Number(params.totalAmount.toFixed(2)),
      items_count: itemsCount,
    })
    .select("id")
    .single<{ id: string }>();

  if (saleError || !sale) {
    return { saleId: null, error: saleError?.message || "Erro ao registrar venda." };
  }

  if (params.items.length > 0) {
    const saleItemsRows = params.items.map((item) => ({
      sale_id: sale.id,
      product_id: item.product_id ?? null,
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price: Number(item.unit_price.toFixed(2)),
      subtotal: Number(item.subtotal.toFixed(2)),
    }));

    const { error: itemsError } = await supabase
      .from("sale_items")
      .insert(saleItemsRows);

    if (itemsError) {
      return { saleId: sale.id, error: itemsError.message };
    }
  }

  return { saleId: sale.id };
}

