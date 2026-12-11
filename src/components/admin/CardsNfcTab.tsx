"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Eraser,
  History,
  Nfc,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Usb,
  Wand2,
  X,
  Lock,
  Unlock,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  CARD_COLORS,
  formatBRL,
  formatDateTimeBR,
  generateSimulatedNfcUid,
  normalizeNfcUid,
} from "@/lib/format";
import {
  playApprovedSound,
  playRejectedSound,
  playTapSound,
} from "@/lib/sound";
import { useWebNFC } from "@/hooks/useWebNFC";
import { VirtualCard } from "@/components/VirtualCard";
import type { Card, CardTransaction } from "@/types/database";

export function CardsNfcTab() {
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);

  // Assistente "Configurar Nova Etiqueta NFC"
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [holderName, setHolderName] = useState("");
  const [cardColor, setCardColor] = useState(CARD_COLORS[0].value);
  const [initialBalance, setInitialBalance] = useState("50.00");
  const [manualUid, setManualUid] = useState("");
  const [wizardStatus, setWizardStatus] = useState<string | null>(null);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [wizardBusy, setWizardBusy] = useState(false);

  // Modal Recarregar / Mesada
  const [depositCard, setDepositCard] = useState<Card | null>(null);
  const [depositAmount, setDepositAmount] = useState("20");
  const [depositDesc, setDepositDesc] = useState("Mesada / Recarga");
  const [depositBusy, setDepositBusy] = useState(false);

  // Modal Definir / Zerar Saldo
  const [setBalanceCard, setSetBalanceCard] = useState<Card | null>(null);
  const [newBalanceInput, setNewBalanceInput] = useState("0");
  const [setBalanceBusy, setSetBalanceBusy] = useState(false);

  // Modal Regravar / Sincronizar Etiqueta
  const [syncCard, setSyncCard] = useState<Card | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncReplacementUid, setSyncReplacementUid] = useState("");

  // Modal Extrato
  const [statementCard, setStatementCard] = useState<Card | null>(null);
  const [transactions, setTransactions] = useState<CardTransaction[]>([]);
  const [loadingStatement, setLoadingStatement] = useState(false);

  // Limpar / Formatar Tag Antiga
  const [clearingTag, setClearingTag] = useState(false);
  const [clearFeedback, setClearFeedback] = useState<string | null>(null);

  const {
    isSupported: isNfcSupported,
    scanTag,
    writeTag,
    clearTag,
    stopScan,
  } = useWebNFC();

  const loadCards = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("cards")
      .select("*")
      .order("created_at", { ascending: false });
    if (data) {
      setCards(data.map((c) => ({ ...c, balance: Number(c.balance) })));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  // ---------------------------------------------------------------------------
  // ASSISTENTE: CONFIGURAR NOVA ETIQUETA NFC (PASSO 1 -> PASSO 2)
  // ---------------------------------------------------------------------------
  const resetWizard = () => {
    stopScan();
    setWizardStep(1);
    setHolderName("");
    setCardColor(CARD_COLORS[0].value);
    setInitialBalance("50.00");
    setManualUid("");
    setWizardStatus(null);
    setWizardError(null);
    setWizardBusy(false);
  };

  const saveNewCardToDb = async (uid: string, wroteToPhysicalChip: boolean) => {
    const cleanUid = normalizeNfcUid(uid);
    const balanceNum = Math.max(
      0,
      Number(parseFloat(initialBalance.replace(",", ".") || "0").toFixed(2))
    );

    const { data: existing } = await supabase
      .from("cards")
      .select("id, holder_name")
      .eq("nfc_uid", cleanUid)
      .maybeSingle<{ id: string; holder_name: string }>();

    if (existing) {
      playRejectedSound();
      setWizardError(
        `Esta etiqueta (${cleanUid}) já pertence a "${existing.holder_name}". Use "Regravar / Sincronizar" no cartão existente ou remova-o antes.`
      );
      setWizardBusy(false);
      return;
    }

    const { data: inserted, error } = await supabase
      .from("cards")
      .insert({
        nfc_uid: cleanUid,
        holder_name: holderName.trim(),
        card_color: cardColor,
        balance: balanceNum,
        active: true,
      })
      .select("*")
      .single<Card>();

    if (error || !inserted) {
      playRejectedSound();
      setWizardError(
        `Erro ao salvar cartão no Supabase: ${error?.message || "tente novamente"}`
      );
      setWizardBusy(false);
      return;
    }

    if (balanceNum > 0) {
      await supabase.from("card_transactions").insert({
        card_id: inserted.id,
        type: "DEPOSIT",
        amount: balanceNum,
        description: "Saldo inicial na emissão do cartão NFC",
      });
    }

    playApprovedSound();
    setWizardStatus(
      wroteToPhysicalChip
        ? `Etiqueta NTAG215 gravada e salva com sucesso! UID: ${cleanUid}`
        : `Cartão salvo no banco com sucesso! UID: ${cleanUid}`
    );
    setWizardBusy(false);
    await loadCards();

    setTimeout(() => {
      setWizardOpen(false);
      resetWizard();
    }, 1400);
  };

  const handleWizardNfcScanAndWrite = async () => {
    setWizardError(null);
    setWizardBusy(true);
    setWizardStatus("Encoste a etiqueta NTAG215 atrás do celular...");

    const scanned = await scanTag({
      onError: (msg) => {
        setWizardError(msg);
        setWizardBusy(false);
      },
    });

    if (!scanned || !scanned.serialNumber) {
      setWizardBusy(false);
      return;
    }

    playTapSound();
    const balanceNum = Math.max(
      0,
      Number(parseFloat(initialBalance.replace(",", ".") || "0").toFixed(2))
    );

    setWizardStatus(
      `Tag detectada (${scanned.serialNumber}). Mantenha encostada para gravar os dados...`
    );

    const written = await writeTag({
      uid: scanned.serialNumber,
      name: holderName.trim(),
      balance: balanceNum,
    });

    if (!written) {
      setWizardError(
        "Tag lida, mas a gravação no chip falhou. Mantenha a etiqueta encostada por 1 segundo e tente novamente."
      );
      setWizardBusy(false);
      return;
    }

    await saveNewCardToDb(scanned.serialNumber, true);
  };

  const handleWizardManualSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualUid.trim()) return;
    setWizardError(null);
    setWizardBusy(true);
    await saveNewCardToDb(manualUid, false);
  };

  // ---------------------------------------------------------------------------
  // RECARREGAR / MESADA
  // ---------------------------------------------------------------------------
  const handleConfirmDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depositCard) return;
    const amount = Number(parseFloat(depositAmount.replace(",", ".")).toFixed(2));
    if (Number.isNaN(amount) || amount <= 0) return;

    setDepositBusy(true);
    const updatedBalance = Number((depositCard.balance + amount).toFixed(2));

    const { error } = await supabase
      .from("cards")
      .update({ balance: updatedBalance })
      .eq("id", depositCard.id);

    if (!error) {
      await supabase.from("card_transactions").insert({
        card_id: depositCard.id,
        type: "DEPOSIT",
        amount,
        description: depositDesc.trim() || "Recarga / Mesada",
      });
      playApprovedSound();
      const updatedCard = { ...depositCard, balance: updatedBalance };
      setDepositCard(null);
      await loadCards();

      // Se dispositivo tiver Web NFC, oferece regravar imediatamente na tag
      if (isNfcSupported) {
        setSyncCard(updatedCard);
        setSyncMessage(
          `Saldo atualizado para ${formatBRL(updatedBalance)}! Encoste a etiqueta para gravar o novo saldo no chip NTAG215 (opcional).`
        );
        setSyncError(null);
      }
    } else {
      playRejectedSound();
      alert(`Erro na recarga: ${error.message}`);
    }
    setDepositBusy(false);
  };

  // ---------------------------------------------------------------------------
  // DEFINIR / ZERAR SALDO
  // ---------------------------------------------------------------------------
  const handleConfirmSetBalance = async (targetValue?: number) => {
    if (!setBalanceCard) return;
    const val =
      targetValue !== undefined
        ? targetValue
        : Number(parseFloat(newBalanceInput.replace(",", ".")).toFixed(2));
    if (Number.isNaN(val) || val < 0) return;

    setSetBalanceBusy(true);
    const diff = Number((val - setBalanceCard.balance).toFixed(2));

    const { error } = await supabase
      .from("cards")
      .update({ balance: val })
      .eq("id", setBalanceCard.id);

    if (!error) {
      await supabase.from("card_transactions").insert({
        card_id: setBalanceCard.id,
        type: "RESET",
        amount: diff,
        description:
          val === 0
            ? "Saldo zerado pelo administrador"
            : `Saldo definido manualmente para ${formatBRL(val)}`,
      });
      playApprovedSound();
      const updatedCard = { ...setBalanceCard, balance: val };
      setSetBalanceCard(null);
      await loadCards();

      if (isNfcSupported) {
        setSyncCard(updatedCard);
        setSyncMessage(
          `Saldo definido para ${formatBRL(val)}. Se desejar, aproxime a etiqueta para atualizar o chip NTAG215.`
        );
        setSyncError(null);
      }
    }
    setSetBalanceBusy(false);
  };

  // ---------------------------------------------------------------------------
  // REGRAVAR / SINCRONIZAR ETIQUETA (MESMA TAG OU ADESIVO NOVO)
  // ---------------------------------------------------------------------------
  const handleSyncSameTag = async () => {
    if (!syncCard) return;
    setSyncError(null);
    setSyncBusy(true);
    setSyncMessage("Encoste a etiqueta NTAG215 atrás do aparelho para gravar...");

    const ok = await writeTag({
      uid: syncCard.nfc_uid,
      name: syncCard.holder_name,
      balance: syncCard.balance,
    });

    setSyncBusy(false);
    if (ok) {
      playApprovedSound();
      setSyncMessage("Chip NTAG215 sincronizado com sucesso!");
    } else {
      playRejectedSound();
      setSyncError(
        "Falha ao gravar no chip. Mantenha a tag encostada por 1 segundo e tente de novo."
      );
    }
  };

  const handleBindReplacementTagNfc = async () => {
    if (!syncCard) return;
    setSyncError(null);
    setSyncBusy(true);
    setSyncMessage("Aproxime a NOVA etiqueta NTAG215 para vincular a este titular...");

    const scanned = await scanTag();
    if (!scanned || !scanned.serialNumber) {
      setSyncBusy(false);
      return;
    }

    const newUid = normalizeNfcUid(scanned.serialNumber);
    setSyncMessage(`Nova tag ${newUid} detectada! Gravando dados...`);

    const wrote = await writeTag({
      uid: newUid,
      name: syncCard.holder_name,
      balance: syncCard.balance,
    });

    const { error } = await supabase
      .from("cards")
      .update({ nfc_uid: newUid })
      .eq("id", syncCard.id);

    setSyncBusy(false);
    if (error) {
      playRejectedSound();
      setSyncError(`Erro ao trocar UID (talvez já esteja em uso): ${error.message}`);
      return;
    }

    playApprovedSound();
    setSyncMessage(
      wrote
        ? `Nova etiqueta ${newUid} vinculada e gravada com sucesso!`
        : `UID atualizado para ${newUid} no banco (tente regravar o chip se necessário).`
    );
    await loadCards();
  };

  const handleBindReplacementManualUid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!syncCard || !syncReplacementUid.trim()) return;
    const newUid = normalizeNfcUid(syncReplacementUid);
    setSyncBusy(true);
    setSyncError(null);

    const { error } = await supabase
      .from("cards")
      .update({ nfc_uid: newUid })
      .eq("id", syncCard.id);

    setSyncBusy(false);
    if (error) {
      playRejectedSound();
      setSyncError(`Erro ao atualizar UID: ${error.message}`);
    } else {
      playApprovedSound();
      setSyncMessage(`UID atualizado para ${newUid}!`);
      setSyncReplacementUid("");
      await loadCards();
    }
  };

  // ---------------------------------------------------------------------------
  // FORMATAR / LIMPAR ETIQUETA ANTIGA (clearTag)
  // ---------------------------------------------------------------------------
  const handleClearOldTag = async () => {
    setClearFeedback(null);
    setClearingTag(true);
    const ok = await clearTag();
    setClearingTag(false);
    if (ok) {
      playApprovedSound();
      setClearFeedback("Etiqueta NTAG215 formatada/limpa com sucesso! Pronta para reuso.");
    } else {
      playRejectedSound();
      setClearFeedback("Não foi possível limpar a etiqueta. Verifique suporte Web NFC no Chrome Android.");
    }
  };

  // ---------------------------------------------------------------------------
  // EXTRATO, ATIVAR/BLOQUEAR E EXCLUIR CARTÃO
  // ---------------------------------------------------------------------------
  const openStatement = async (card: Card) => {
    setStatementCard(card);
    setLoadingStatement(true);
    const { data } = await supabase
      .from("card_transactions")
      .select("*")
      .eq("card_id", card.id)
      .order("created_at", { ascending: false })
      .limit(50);

    setTransactions(
      (data || []).map((t) => ({ ...t, amount: Number(t.amount) }))
    );
    setLoadingStatement(false);
  };

  const toggleCardActive = async (card: Card) => {
    playTapSound();
    await supabase
      .from("cards")
      .update({ active: !card.active })
      .eq("id", card.id);
    await loadCards();
  };

  const deleteCard = async (card: Card) => {
    const confirmed = window.confirm(
      `Remover o cartão de "${card.holder_name}"? O histórico de vendas será preservado.`
    );
    if (!confirmed) return;
    await supabase.from("cards").delete().eq("id", card.id);
    await loadCards();
  };

  return (
    <div className="space-y-6">
      {/* Barra de ações da aba */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">
            Etiquetas NFC (NTAG215) &amp; Saldos
          </h2>
          <p className="text-xs text-slate-500">
            Cadastre crianças, grave dados direto no chip NTAG215 e gerencie mesadas e extratos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleClearOldTag}
            disabled={clearingTag || !isNfcSupported}
            title={
              isNfcSupported
                ? "Grava payload vazio/resetado para reaproveitar uma etiqueta NTAG215"
                : "Disponível apenas no Chrome Android com Web NFC"
            }
            className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-45"
          >
            <Eraser className="h-4 w-4" />
            {clearingTag ? "Aproxime a tag..." : "Formatar Tag Antiga"}
          </button>

          <button
            type="button"
            onClick={() => {
              resetWizard();
              setWizardOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-purple-700 px-5 py-2.5 text-sm font-extrabold text-white shadow-md shadow-violet-600/20 transition hover:brightness-110 active:scale-95"
          >
            <Nfc className="h-4 w-4" />
            Configurar Nova Etiqueta NFC
          </button>
        </div>
      </div>

      {clearFeedback && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-800 flex items-center justify-between">
          <span>{clearFeedback}</span>
          <button type="button" onClick={() => setClearFeedback(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Lista de Cartões Cadastrados */}
      {loading ? (
        <div className="rounded-3xl bg-white p-10 text-center text-sm text-slate-400">
          Carregando cartões cadastrados...
        </div>
      ) : cards.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-slate-200 bg-white p-12 text-center">
          <Nfc className="mx-auto mb-3 h-10 w-10 text-violet-400" />
          <h3 className="text-base font-bold text-slate-800">
            Nenhuma etiqueta NFC cadastrada ainda
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Clique em &ldquo;Configurar Nova Etiqueta NFC&rdquo; para criar o primeiro cartão infantil.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {cards.map((card) => (
            <div
              key={card.id}
              className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <VirtualCard
                holderName={card.holder_name}
                cardColor={card.card_color}
                balance={card.balance}
                nfcUid={card.nfc_uid}
                active={card.active}
              />

              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDepositCard(card);
                    setDepositAmount("20");
                    setDepositDesc("Mesada / Recarga");
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2.5 text-xs font-extrabold text-emerald-800 transition hover:bg-emerald-100"
                >
                  <PlusCircle className="h-4 w-4" />
                  Recarregar
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSetBalanceCard(card);
                    setNewBalanceInput(String(card.balance));
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2.5 text-xs font-extrabold text-amber-800 transition hover:bg-amber-100"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  Definir / Zerar
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSyncCard(card);
                    setSyncMessage(null);
                    setSyncError(null);
                    setSyncReplacementUid("");
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-50 px-3 py-2.5 text-xs font-extrabold text-blue-800 transition hover:bg-blue-100"
                >
                  <RefreshCw className="h-4 w-4" />
                  Regravar Tag
                </button>

                <button
                  type="button"
                  onClick={() => openStatement(card)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-extrabold text-slate-700 transition hover:bg-slate-200"
                >
                  <History className="h-4 w-4" />
                  Extrato
                </button>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => toggleCardActive(card)}
                  className={`inline-flex items-center gap-1 font-bold ${
                    card.active
                      ? "text-slate-500 hover:text-amber-700"
                      : "text-emerald-700 hover:underline"
                  }`}
                >
                  {card.active ? (
                    <>
                      <Lock className="h-3.5 w-3.5" /> Bloquear cartão
                    </>
                  ) : (
                    <>
                      <Unlock className="h-3.5 w-3.5" /> Desbloquear cartão
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => deleteCard(card)}
                  className="inline-flex items-center gap-1 font-semibold text-rose-500 hover:text-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL ASSISTENTE: CONFIGURAR NOVA ETIQUETA NFC                      */}
      {/* =================================================================== */}
      {wizardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-violet-600">
                  Passo {wizardStep} de 2
                </span>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Configurar Nova Etiqueta NFC
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetWizard();
                  setWizardOpen(false);
                }}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Preview ao vivo do cartão */}
            <div className="mb-5">
              <VirtualCard
                holderName={holderName || "NOME DA CRIANÇA"}
                cardColor={cardColor}
                balance={parseFloat(initialBalance.replace(",", ".")) || 0}
                nfcUid={manualUid || "AGUARDANDO TAG"}
                compact
              />
            </div>

            {wizardStep === 1 ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500">
                    Nome do Titular (ex: Sofia, Lucas)
                  </label>
                  <input
                    type="text"
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    placeholder="Digite o nome da criança"
                    autoFocus
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-violet-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500">
                    Cor do Cartão
                  </label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {CARD_COLORS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => setCardColor(c.value)}
                        style={{ backgroundColor: c.value }}
                        title={c.name}
                        className={`h-9 w-9 rounded-full transition ${
                          cardColor === c.value
                            ? "ring-4 ring-violet-300 scale-110"
                            : "opacity-80 hover:opacity-100"
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500">
                    Saldo Inicial (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={initialBalance}
                    onChange={(e) => setInitialBalance(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base font-extrabold text-slate-900 focus:border-violet-500 focus:outline-none"
                  />
                </div>

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setWizardOpen(false)}
                    className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-500 hover:bg-slate-100"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={!holderName.trim()}
                    onClick={() => setWizardStep(2)}
                    className="rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-violet-700 disabled:opacity-40"
                  >
                    Avançar para Gravação NFC →
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {isNfcSupported ? (
                  <div className="rounded-2xl border-2 border-violet-200 bg-violet-50/70 p-4 text-center">
                    <button
                      type="button"
                      disabled={wizardBusy}
                      onClick={handleWizardNfcScanAndWrite}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-purple-700 px-5 py-3.5 text-sm font-extrabold text-white shadow-lg transition hover:brightness-110 disabled:opacity-60"
                    >
                      <Nfc className="h-5 w-5" />
                      {wizardBusy
                        ? "Aguardando / Gravando NTAG215..."
                        : "Aproximar e Gravar Etiqueta"}
                    </button>
                    <p className="mt-2 text-xs text-violet-800">
                      Encoste o adesivo NTAG215 na traseira do celular Android e mantenha por 1 segundo.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                    <strong>Web NFC indisponível neste navegador</strong> (use Chrome no Android para gravar fisicamente na tag NTAG215). Você ainda pode cadastrar usando um leitor RFID USB-C ou UID simulado abaixo:
                  </div>
                )}

                {wizardStatus && (
                  <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-xs font-bold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{wizardStatus}</span>
                  </div>
                )}

                {wizardError && (
                  <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700">
                    {wizardError}
                  </div>
                )}

                {/* Alternativa RFID USB-C / Desktop */}
                <form
                  onSubmit={handleWizardManualSave}
                  className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
                      <Usb className="h-4 w-4" />
                      UID via RFID USB-C ou Simulação Desktop
                    </span>
                    <button
                      type="button"
                      onClick={() => setManualUid(generateSimulatedNfcUid())}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-violet-700 border border-violet-200 hover:bg-violet-50"
                    >
                      <Wand2 className="h-3 w-3" />
                      Gerar UID Teste
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={manualUid}
                      onChange={(e) => setManualUid(e.target.value)}
                      placeholder="Ex: 04:A1:B2:C3:D4:E5:F6"
                      className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-bold"
                    />
                    <button
                      type="submit"
                      disabled={wizardBusy || !manualUid.trim()}
                      className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
                    >
                      Salvar
                    </button>
                  </div>
                </form>

                <button
                  type="button"
                  onClick={() => {
                    stopScan();
                    setWizardStep(1);
                  }}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800"
                >
                  ← Voltar ao Passo 1
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: RECARREGAR / MESADA                                          */}
      {/* =================================================================== */}
      {depositCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmDeposit}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">
                + Recarregar / Mesada
              </h3>
              <button
                type="button"
                onClick={() => setDepositCard(null)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mb-4 text-sm text-slate-600">
              Titular: <strong className="text-slate-900">{depositCard.holder_name}</strong> • Saldo atual:{" "}
              <strong className="text-emerald-700">{formatBRL(depositCard.balance)}</strong>
            </p>

            {/* Atalhos rápidos */}
            <div className="mb-3 grid grid-cols-4 gap-2">
              {["10", "20", "50", "100"].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDepositAmount(val)}
                  className={`rounded-xl py-2 text-xs font-extrabold transition ${
                    depositAmount === val
                      ? "bg-emerald-600 text-white"
                      : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  }`}
                >
                  +R$ {val}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-500">
                  Valor da Recarga (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-lg font-extrabold focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-slate-500">
                  Descrição
                </label>
                <input
                  type="text"
                  value={depositDesc}
                  onChange={(e) => setDepositDesc(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDepositCard(null)}
                className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-500 hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={depositBusy}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {depositBusy ? "Salvando..." : "Confirmar Recarga"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: DEFINIR / ZERAR SALDO                                        */}
      {/* =================================================================== */}
      {setBalanceCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">
                = Definir / Zerar Saldo
              </h3>
              <button
                type="button"
                onClick={() => setSetBalanceCard(null)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mb-4 text-sm text-slate-600">
              Cartão de <strong>{setBalanceCard.holder_name}</strong> (atual:{" "}
              <strong>{formatBRL(setBalanceCard.balance)}</strong>)
            </p>

            <label className="block text-xs font-bold uppercase text-slate-500">
              Novo Saldo Exato (R$)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={newBalanceInput}
              onChange={(e) => setNewBalanceInput(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-lg font-extrabold focus:border-amber-500 focus:outline-none"
            />

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={setBalanceBusy}
                onClick={() => handleConfirmSetBalance(0)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-extrabold text-rose-700 hover:bg-rose-100"
              >
                <RotateCcw className="h-4 w-4" />
                Zerar (R$ 0,00)
              </button>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSetBalanceCard(null)}
                  className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-500 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={setBalanceBusy}
                  onClick={() => handleConfirmSetBalance()}
                  className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-amber-700"
                >
                  Salvar Saldo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: REGRAVAR / SINCRONIZAR ETIQUETA                              */}
      {/* =================================================================== */}
      {syncCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">
                Regravar / Sincronizar Tag NFC
              </h3>
              <button
                type="button"
                onClick={() => {
                  stopScan();
                  setSyncCard(null);
                }}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-50 p-3 text-xs text-slate-700 border border-slate-200">
              <p>
                <strong>Titular:</strong> {syncCard.holder_name}
              </p>
              <p>
                <strong>Saldo atual:</strong> {formatBRL(syncCard.balance)}
              </p>
              <p className="font-mono">
                <strong>UID atual:</strong> {syncCard.nfc_uid}
              </p>
            </div>

            {syncMessage && (
              <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-xs font-bold text-emerald-800">
                <Sparkles className="h-4 w-4 shrink-0" />
                <span>{syncMessage}</span>
              </div>
            )}

            {syncError && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700">
                {syncError}
              </div>
            )}

            {isNfcSupported ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={handleSyncSameTag}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3 text-sm font-extrabold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Nfc className="h-5 w-5" />
                  Gravar Saldo Atual na Mesma Tag
                </button>
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={handleBindReplacementTagNfc}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-blue-200 bg-blue-50 py-3 text-xs font-extrabold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                >
                  <RefreshCw className="h-4 w-4" />
                  Trocar por uma Nova Etiqueta NTAG215
                </button>
              </div>
            ) : (
              <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800 border border-amber-200">
                Gravação física no chip requer Chrome no Android. Abaixo você pode trocar o UID manualmente (ex: leitor RFID USB-C):
              </p>
            )}

            <form
              onSubmit={handleBindReplacementManualUid}
              className="flex gap-2 pt-2 border-t border-slate-100"
            >
              <input
                type="text"
                value={syncReplacementUid}
                onChange={(e) => setSyncReplacementUid(e.target.value)}
                placeholder="Novo UID manual / USB-C"
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={syncBusy || !syncReplacementUid.trim()}
                className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                Trocar UID
              </button>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: EXTRATO DO CARTÃO                                            */}
      {/* =================================================================== */}
      {statementCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl max-h-[88vh] flex flex-col">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Extrato — {statementCard.holder_name}
                </h3>
                <p className="text-xs text-slate-500">
                  Saldo atual:{" "}
                  <strong className="text-emerald-700">
                    {formatBRL(statementCard.balance)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStatementCard(null)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {loadingStatement ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  Carregando movimentações...
                </p>
              ) : transactions.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  Nenhuma movimentação registrada ainda.
                </p>
              ) : (
                transactions.map((tx) => {
                  const isPositive = tx.amount >= 0;
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                              tx.type === "DEPOSIT"
                                ? "bg-emerald-100 text-emerald-800"
                                : tx.type === "PURCHASE"
                                ? "bg-blue-100 text-blue-800"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {tx.type === "DEPOSIT"
                              ? "Recarga"
                              : tx.type === "PURCHASE"
                              ? "Compra"
                              : "Ajuste"}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {formatDateTimeBR(tx.created_at)}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs font-semibold text-slate-700">
                          {tx.description || "Movimentação"}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-sm font-extrabold ${
                          isPositive ? "text-emerald-700" : "text-rose-600"
                        }`}
                      >
                        {isPositive ? "+" : ""}
                        {formatBRL(tx.amount)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

