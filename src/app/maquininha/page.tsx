"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Delete,
  DollarSign,
  Link2,
  Link2Off,
  Nfc,
  Search,
  Sparkles,
  Wifi,
  WifiOff,
  XCircle,
  Radio,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { formatBRL, normalizeNfcUid } from "@/lib/format";
import {
  playApprovedSound,
  playPaymentRequestSound,
  playRejectedSound,
  playTapSound,
} from "@/lib/sound";
import { chargeCardByUid, recordCompletedSale } from "@/lib/transactions";
import { useWebNFC } from "@/hooks/useWebNFC";
import { NfcFallbackSelector } from "@/components/NfcFallbackSelector";
import { VirtualCard } from "@/components/VirtualCard";
import { SupabaseBanner } from "@/components/SupabaseBanner";
import type { Card, PosSession } from "@/types/database";

const PAIRING_STORAGE_KEY = "mini_mercado_maquininha_code";

type TerminalScreen =
  | "IDLE"
  | "WAITING_PAYMENT"
  | "APPROVED"
  | "REJECTED"
  | "MANUAL_AMOUNT"
  | "CHECK_BALANCE"
  | "BALANCE_RESULT";

interface ApprovedViewData {
  cardName: string;
  amount: number;
  newBalance: number;
  chipSynced: boolean;
}

export default function MaquininhaPage() {
  // Pareamento com Caixa
  const [pairingInput, setPairingInput] = useState("");
  const [session, setSession] = useState<PosSession | null>(null);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [realtimeOnline, setRealtimeOnline] = useState(false);

  // Cartões para fallback
  const [cards, setCards] = useState<Card[]>([]);

  // Estado da Tela do Terminal
  const [screen, setScreen] = useState<TerminalScreen>("IDLE");
  const [activeAmount, setActiveAmount] = useState<number>(0);
  const [activeSource, setActiveSource] = useState<"caixa" | "avulsa">("caixa");
  const [activeItemsCount, setActiveItemsCount] = useState<number>(0);
  const [processing, setProcessing] = useState(false);

  // Teclado para Cobrança Avulsa (em centavos)
  const [centsString, setCentsString] = useState("");

  // Resultados
  const [approvedData, setApprovedData] = useState<ApprovedViewData | null>(null);
  const [rejectedReason, setRejectedReason] = useState<string>("");
  const [balanceCard, setBalanceCard] = useState<Card | null>(null);
  const [balanceChipInfo, setBalanceChipInfo] = useState<string | null>(null);

  const [needsNfcGesture, setNeedsNfcGesture] = useState(false);
  const [showFallback, setShowFallback] = useState(false);

  const sessionRef = useRef<PosSession | null>(null);
  sessionRef.current = session;
  const activeSourceRef = useRef<"caixa" | "avulsa">("caixa");
  activeSourceRef.current = activeSource;
  const activeAmountRef = useRef<number>(0);
  activeAmountRef.current = activeAmount;

  const {
    isSupported: isNfcSupported,
    status: nfcStatus,
    error: nfcError,
    scanTag,
    writeTag,
    stopScan,
  } = useWebNFC();

  const loadCards = useCallback(async () => {
    const { data } = await supabase
      .from("cards")
      .select("*")
      .order("holder_name", { ascending: true });
    if (data) {
      setCards(data.map((c) => ({ ...c, balance: Number(c.balance) })));
    }
  }, []);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  // ---------------------------------------------------------------------------
  // CONEXÃO / PAREAMENTO PELO CÓDIGO DE 4 DÍGITOS
  // ---------------------------------------------------------------------------
  const connectWithCode = useCallback(async (rawCode: string, silent = false) => {
    const code = rawCode.replace(/\D/g, "").slice(0, 4);
    if (code.length !== 4) {
      if (!silent) setPairingError("Digite um código de 4 dígitos.");
      return;
    }

    setPairingLoading(true);
    setPairingError(null);

    const { data, error } = await supabase
      .from("pos_sessions")
      .select("*")
      .eq("pairing_code", code)
      .maybeSingle<PosSession>();

    setPairingLoading(false);

    if (error || !data) {
      if (!silent) {
        setPairingError(`Código ${code} não encontrado. Confira no Caixa.`);
        playRejectedSound();
      } else if (typeof window !== "undefined") {
        localStorage.removeItem(PAIRING_STORAGE_KEY);
      }
      return;
    }

    if (typeof window !== "undefined") {
      localStorage.setItem(PAIRING_STORAGE_KEY, code);
    }

    const parsedSession: PosSession = {
      ...data,
      current_amount: Number(data.current_amount ?? 0),
      items_summary: Array.isArray(data.items_summary) ? data.items_summary : [],
    };
    setSession(parsedSession);
    setPairingInput(code);
    if (!silent) playApprovedSound();

    if (parsedSession.status === "WAITING_PAYMENT" && parsedSession.current_amount > 0) {
      setActiveSource("caixa");
      setActiveAmount(parsedSession.current_amount);
      setActiveItemsCount(
        parsedSession.items_summary.reduce((acc, i) => acc + i.quantity, 0)
      );
      setScreen("WAITING_PAYMENT");
    }
  }, []);

  // Reconexão automática via localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedCode = localStorage.getItem(PAIRING_STORAGE_KEY);
    if (savedCode && savedCode.length === 4) {
      setPairingInput(savedCode);
      connectWithCode(savedCode, true);
    }
  }, [connectWithCode]);

  const handleDisconnect = () => {
    stopScan();
    if (typeof window !== "undefined") {
      localStorage.removeItem(PAIRING_STORAGE_KEY);
    }
    setSession(null);
    setRealtimeOnline(false);
    setPairingInput("");
    setScreen("IDLE");
  };

  // ---------------------------------------------------------------------------
  // PROCESSAMENTO DA APROXIMAÇÃO NFC (PAGAMENTO OU CONSULTA DE SALDO)
  // ---------------------------------------------------------------------------
  const processPaymentTap = useCallback(
    async (uid: string, usedPhysicalNfc: boolean) => {
      if (processing) return;
      setProcessing(true);
      stopScan();

      const amount = activeAmountRef.current;
      const source = activeSourceRef.current;
      const currentSession = sessionRef.current;

      const chargeResult = await chargeCardByUid({
        uid,
        amount,
        description:
          source === "caixa"
            ? "Compra no Caixa (via Maquininha NFC)"
            : "Cobrança Avulsa na Maquininha NFC",
      });

      if (!chargeResult.approved || !chargeResult.card) {
        const reason = chargeResult.reason || "Transação recusada.";
        playRejectedSound();
        setRejectedReason(reason);
        setScreen("REJECTED");

        if (source === "caixa" && currentSession) {
          await supabase
            .from("pos_sessions")
            .update({
              status: "REJECTED",
              last_card_name: chargeResult.card?.holder_name ?? null,
              last_card_id: chargeResult.card?.id ?? null,
              last_message: reason,
            })
            .eq("id", currentSession.id);
        }

        setProcessing(false);
        return;
      }

      // APROVADO! Regrava o novo saldo dentro do chip NTAG215 via ndef.write()
      const newBalance = chargeResult.newBalance ?? chargeResult.card.balance;
      let chipSynced = false;
      if (usedPhysicalNfc && isNfcSupported) {
        chipSynced = await writeTag({
          uid: chargeResult.card.nfc_uid,
          name: chargeResult.card.holder_name,
          balance: newBalance,
        });
      }

      if (source === "caixa" && currentSession) {
        await supabase
          .from("pos_sessions")
          .update({
            status: "APPROVED",
            last_card_name: chargeResult.card.holder_name,
            last_card_id: chargeResult.card.id,
            last_message: `Aprovado! Novo saldo: ${formatBRL(newBalance)}`,
          })
          .eq("id", currentSession.id);
      } else {
        // Cobrança Avulsa também entra no histórico de vendas
        await recordCompletedSale({
          cardId: chargeResult.card.id,
          totalAmount: amount,
          items: [
            {
              product_id: null,
              product_name: "Cobrança Avulsa (Maquininha)",
              quantity: 1,
              unit_price: amount,
              subtotal: amount,
            },
          ],
        });
      }

      playApprovedSound();
      setApprovedData({
        cardName: chargeResult.card.holder_name,
        amount,
        newBalance,
        chipSynced,
      });
      setScreen("APPROVED");
      setProcessing(false);
      loadCards();
    },
    [processing, stopScan, isNfcSupported, writeTag, loadCards]
  );

  const processBalanceTap = useCallback(
    async (uid: string, chipPayloadText?: string | null) => {
      stopScan();
      setProcessing(true);
      const normalized = normalizeNfcUid(uid);

      const { data: card } = await supabase
        .from("cards")
        .select("*")
        .eq("nfc_uid", normalized)
        .maybeSingle<Card>();

      setProcessing(false);

      if (!card) {
        playRejectedSound();
        setRejectedReason(
          `Etiqueta não cadastrada (UID: ${normalized}). Configure no Painel Banco.`
        );
        setScreen("REJECTED");
        return;
      }

      playApprovedSound();
      setBalanceCard({ ...card, balance: Number(card.balance) });
      setBalanceChipInfo(chipPayloadText || null);
      setScreen("BALANCE_RESULT");
    },
    [stopScan]
  );

  const activateNfcForPayment = useCallback(async () => {
    if (!isNfcSupported) return;
    setNeedsNfcGesture(false);
    const scanned = await scanTag({
      onError: (msg) => {
        if (msg.toLowerCase().includes("gesture") || msg.toLowerCase().includes("permission")) {
          setNeedsNfcGesture(true);
        }
      },
    });
    if (scanned && scanned.serialNumber) {
      playTapSound();
      await processPaymentTap(scanned.serialNumber, true);
    }
  }, [isNfcSupported, scanTag, processPaymentTap]);

  const activateNfcForBalance = useCallback(async () => {
    if (!isNfcSupported) return;
    setNeedsNfcGesture(false);
    const scanned = await scanTag();
    if (scanned && scanned.serialNumber) {
      playTapSound();
      const chipMsg = scanned.payload
        ? `Dados no chip: ${scanned.payload.name} (${formatBRL(scanned.payload.balance)})`
        : "Chip sem payload NDEF gravado";
      await processBalanceTap(scanned.serialNumber, chipMsg);
    }
  }, [isNfcSupported, scanTag, processBalanceTap]);

  // Assinatura Realtime em `pos_sessions`
  useEffect(() => {
    if (!session?.id) {
      setRealtimeOnline(false);
      return;
    }

    const channel = supabase
      .channel(`maquininha-session-${session.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "pos_sessions",
          filter: `id=eq.${session.id}`,
        },
        (payload) => {
          const updated = payload.new as PosSession;
          const parsed: PosSession = {
            ...updated,
            current_amount: Number(updated.current_amount ?? 0),
            items_summary: Array.isArray(updated.items_summary)
              ? updated.items_summary
              : [],
          };
          setSession(parsed);

          if (parsed.status === "WAITING_PAYMENT" && parsed.current_amount > 0) {
            playPaymentRequestSound();
            setActiveSource("caixa");
            setActiveAmount(parsed.current_amount);
            setActiveItemsCount(
              parsed.items_summary.reduce((acc, i) => acc + i.quantity, 0)
            );
            setApprovedData(null);
            setRejectedReason("");
            setScreen("WAITING_PAYMENT");
          } else if (parsed.status === "IDLE") {
            // Se o Caixa cancelou a cobrança enquanto estávamos esperando
            setScreen((curr) => (curr === "WAITING_PAYMENT" ? "IDLE" : curr));
            stopScan();
          }
        }
      )
      .subscribe((status) => {
        setRealtimeOnline(status === "SUBSCRIBED");
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session?.id, stopScan]);

  // Dispara leitor NFC automaticamente ao entrar em WAITING_PAYMENT ou CHECK_BALANCE
  useEffect(() => {
    if (screen === "WAITING_PAYMENT" && isNfcSupported) {
      activateNfcForPayment();
    } else if (screen === "CHECK_BALANCE" && isNfcSupported) {
      activateNfcForBalance();
    } else {
      stopScan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, isNfcSupported]);

  // Teclado numérico da Cobrança Avulsa
  const manualAmountValue = centsString ? parseInt(centsString, 10) / 100 : 0;

  const handleKeypadDigit = (digit: string) => {
    playTapSound();
    if (centsString.length >= 6) return;
    setCentsString((prev) => (prev === "0" ? digit : prev + digit));
  };

  const handleKeypadBackspace = () => {
    playTapSound();
    setCentsString((prev) => prev.slice(0, -1));
  };

  const handleStartManualCharge = () => {
    if (manualAmountValue <= 0) return;
    playPaymentRequestSound();
    setActiveSource("avulsa");
    setActiveAmount(manualAmountValue);
    setActiveItemsCount(0);
    setCentsString("");
    setScreen("WAITING_PAYMENT");
  };

  const handleReturnIdle = () => {
    stopScan();
    setApprovedData(null);
    setRejectedReason("");
    setBalanceCard(null);
    setBalanceChipInfo(null);
    setScreen("IDLE");
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 px-4 py-5 text-white">
      <div className="mx-auto max-w-md">
        {/* Topbar */}
        <header className="mb-4 flex items-center justify-between">
          <Link
            href="/"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-800/80 text-slate-200 transition hover:bg-slate-700"
            title="Voltar ao Início"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="text-center">
            <h1 className="text-sm font-extrabold tracking-wide uppercase text-slate-200">
              Maquininha POS NFC
            </h1>
            <div className="mt-0.5 flex items-center justify-center gap-1.5 text-[11px]">
              {session ? (
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    realtimeOnline ? "text-emerald-400" : "text-amber-400"
                  }`}
                >
                  {realtimeOnline ? (
                    <Wifi className="h-3 w-3" />
                  ) : (
                    <WifiOff className="h-3 w-3" />
                  )}
                  Caixa #{session.pairing_code}
                </span>
              ) : (
                <span className="text-slate-400">Modo Avulso / Não Pareada</span>
              )}
            </div>
          </div>
          <div className="w-10" />
        </header>

        <SupabaseBanner />

        {/* CORPO DA MAQUININHA POS MODERNA */}
        <div className="relative overflow-hidden rounded-[2.25rem] border-4 border-slate-700/90 bg-gradient-to-b from-slate-800 to-slate-900 p-4 shadow-[0_25px_70px_-15px_rgba(0,0,0,0.85)]">
          {/* Topo: Antena Contactless NFC + LEDs de Status */}
          <div className="mb-4 flex flex-col items-center rounded-2xl border border-slate-700/80 bg-slate-950/70 py-3">
            <div className="mb-2 flex items-center gap-2.5">
              <span
                className={`h-2.5 w-2.5 rounded-full transition ${
                  screen === "WAITING_PAYMENT" || screen === "CHECK_BALANCE"
                    ? "bg-cyan-400 shadow-[0_0_10px_#22d3ee]"
                    : screen === "APPROVED"
                    ? "bg-emerald-400 shadow-[0_0_10px_#34d399]"
                    : screen === "REJECTED"
                    ? "bg-rose-500 shadow-[0_0_10px_#f43f5e]"
                    : realtimeOnline
                    ? "bg-emerald-500/80"
                    : "bg-slate-600"
                }`}
              />
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  screen === "WAITING_PAYMENT" || screen === "APPROVED"
                    ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                    : "bg-slate-700"
                }`}
              />
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  screen === "APPROVED"
                    ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                    : "bg-slate-700"
                }`}
              />
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  screen === "APPROVED"
                    ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                    : "bg-slate-700"
                }`}
              />
            </div>
            <div className="flex items-center gap-2 text-slate-300">
              <Radio
                className={`h-5 w-5 ${
                  screen === "WAITING_PAYMENT" || screen === "CHECK_BALANCE"
                    ? "animate-pulse text-cyan-400"
                    : "text-slate-500"
                }`}
              />
              <span className="text-[11px] font-bold uppercase tracking-[0.22em]">
                Antena NFC • NTAG215
              </span>
            </div>
          </div>

          {/* VISOR DIGITAL */}
          <div className="min-h-[340px] rounded-3xl border-2 border-slate-700 bg-slate-950 p-5 shadow-inner flex flex-col justify-between">
            {/* TELA 1: IDLE / ESPERA */}
            {screen === "IDLE" && (
              <div className="flex flex-1 flex-col justify-between">
                <div>
                  {session ? (
                    <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center">
                      <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-400">
                        <Wifi className="h-6 w-6" />
                      </div>
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                        Maquininha Conectada
                      </p>
                      <p className="mt-1 text-base font-extrabold text-white">
                        Aguardando Caixa...
                      </p>
                      <p className="mt-1 font-mono text-xs text-slate-400">
                        Código pareado:{" "}
                        <strong className="text-emerald-300">
                          {session.pairing_code}
                        </strong>
                      </p>
                      <button
                        type="button"
                        onClick={handleDisconnect}
                        className="mt-3 inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                      >
                        <Link2Off className="h-3.5 w-3.5" />
                        Trocar Caixa
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
                      <p className="text-center text-xs font-bold uppercase tracking-wider text-blue-300">
                        Parear com a Frente de Caixa
                      </p>
                      <p className="mt-1 text-center text-xs text-slate-400">
                        Digite o código de 4 dígitos exibido no Caixa:
                      </p>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          connectWithCode(pairingInput);
                        }}
                        className="mt-3 flex gap-2"
                      >
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={pairingInput}
                          onChange={(e) =>
                            setPairingInput(e.target.value.replace(/\D/g, ""))
                          }
                          placeholder="0000"
                          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-center font-mono text-2xl font-black tracking-[0.35em] text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={pairingLoading || pairingInput.length !== 4}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-blue-500 disabled:opacity-40"
                        >
                          <Link2 className="h-4 w-4" />
                          {pairingLoading ? "..." : "Conectar"}
                        </button>
                      </form>
                      {pairingError && (
                        <p className="mt-2 text-center text-xs font-semibold text-rose-400">
                          {pairingError}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Botões de ação direta na Maquininha */}
                <div className="mt-5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setCentsString("");
                      setScreen("MANUAL_AMOUNT");
                    }}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 p-4 text-center shadow-lg transition hover:brightness-110 active:scale-95"
                  >
                    <DollarSign className="h-6 w-6 text-blue-100" />
                    <span className="text-xs font-extrabold">
                      Cobrança Avulsa
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setScreen("CHECK_BALANCE");
                    }}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-br from-teal-600 to-emerald-700 p-4 text-center shadow-lg transition hover:brightness-110 active:scale-95"
                  >
                    <Search className="h-6 w-6 text-emerald-100" />
                    <span className="text-xs font-extrabold">
                      Consultar Saldo
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* TELA 2: TECLADO PARA COBRANÇA AVULSA */}
            {screen === "MANUAL_AMOUNT" && (
              <div className="flex flex-1 flex-col justify-between">
                <div className="text-center">
                  <p className="text-xs font-bold uppercase tracking-wider text-blue-300">
                    Cobrança Avulsa
                  </p>
                  <div className="mt-2 rounded-2xl border border-slate-800 bg-slate-900 py-3 font-mono text-3xl font-black text-emerald-400">
                    {formatBRL(manualAmountValue)}
                  </div>
                </div>

                <div className="my-4 grid grid-cols-3 gap-2">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handleKeypadDigit(d)}
                      className="h-11 rounded-xl bg-slate-800 text-lg font-bold text-white transition hover:bg-slate-700 active:scale-95"
                    >
                      {d}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleReturnIdle}
                    className="h-11 rounded-xl bg-rose-500/20 text-xs font-bold text-rose-300 hover:bg-rose-500/30"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleKeypadDigit("0")}
                    className="h-11 rounded-xl bg-slate-800 text-lg font-bold text-white transition hover:bg-slate-700 active:scale-95"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    onClick={handleKeypadBackspace}
                    className="flex h-11 items-center justify-center rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700"
                    aria-label="Apagar"
                  >
                    <Delete className="h-5 w-5" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={manualAmountValue <= 0}
                  onClick={handleStartManualCharge}
                  className="w-full rounded-2xl bg-emerald-600 py-3 text-sm font-extrabold text-white shadow-lg transition hover:bg-emerald-500 disabled:opacity-40"
                >
                  Cobrar {formatBRL(manualAmountValue)}
                </button>
              </div>
            )}

            {/* TELA 3: AGUARDANDO APROXIMAÇÃO NFC (PAGAMENTO) */}
            {screen === "WAITING_PAYMENT" && (
              <div className="flex flex-1 flex-col items-center justify-between text-center">
                <div className="w-full">
                  <span className="inline-block rounded-full bg-cyan-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                    {activeSource === "caixa"
                      ? `Cobrança do Caixa${
                          activeItemsCount > 0 ? ` • ${activeItemsCount} itens` : ""
                        }`
                      : "Cobrança Avulsa"}
                  </span>
                  <p className="mt-2 font-mono text-4xl font-black text-white">
                    {formatBRL(activeAmount)}
                  </p>
                </div>

                <div className="my-5 flex flex-col items-center">
                  <div className="relative flex h-24 w-24 items-center justify-center">
                    <span className="animate-nfc-ring absolute inset-0 rounded-full border-2 border-cyan-400" />
                    <span className="animate-nfc-ring-delayed absolute inset-0 rounded-full border-2 border-cyan-400" />
                    <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/30">
                      <Nfc className="h-8 w-8" />
                    </div>
                  </div>
                  <p className="mt-4 text-sm font-black uppercase tracking-wider text-cyan-300">
                    {processing
                      ? "PROCESSANDO E GRAVANDO CHIP..."
                      : "APROXIME A ETIQUETA NFC"}
                  </p>

                  {isNfcSupported && (needsNfcGesture || nfcStatus !== "scanning") && !processing && (
                    <button
                      type="button"
                      onClick={activateNfcForPayment}
                      className="mt-3 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-cyan-400"
                    >
                      Tocar para Ativar Antena NFC
                    </button>
                  )}

                  {nfcError && (
                    <p className="mt-2 text-xs text-amber-300">{nfcError}</p>
                  )}
                </div>

                <div className="flex w-full gap-2">
                  <button
                    type="button"
                    onClick={handleReturnIdle}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-900 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-800"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFallback((v) => !v)}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-xs font-bold text-cyan-300 hover:bg-slate-700"
                  >
                    {showFallback ? "Ocultar Manual" : "Cartão Manual / USB"}
                  </button>
                </div>
              </div>
            )}

            {/* TELA 4: CONSULTAR SALDO (AGUARDANDO TAG) */}
            {screen === "CHECK_BALANCE" && (
              <div className="flex flex-1 flex-col items-center justify-between text-center">
                <p className="text-xs font-bold uppercase tracking-wider text-teal-300">
                  Consulta de Saldo NFC
                </p>

                <div className="my-6 flex flex-col items-center">
                  <div className="relative flex h-24 w-24 items-center justify-center">
                    <span className="animate-nfc-ring absolute inset-0 rounded-full border-2 border-teal-400" />
                    <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-teal-500 text-slate-950">
                      <CreditCard className="h-8 w-8" />
                    </div>
                  </div>
                  <p className="mt-4 text-sm font-extrabold text-teal-200">
                    Encoste a etiqueta NTAG215 para ver o saldo
                  </p>
                  {isNfcSupported && nfcStatus !== "scanning" && (
                    <button
                      type="button"
                      onClick={activateNfcForBalance}
                      className="mt-3 rounded-xl bg-teal-500 px-4 py-2 text-xs font-extrabold text-slate-950"
                    >
                      Ativar Leitor NFC
                    </button>
                  )}
                </div>

                <div className="flex w-full gap-2">
                  <button
                    type="button"
                    onClick={handleReturnIdle}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-900 py-2.5 text-xs font-bold text-slate-300"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFallback((v) => !v)}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-xs font-bold text-teal-300"
                  >
                    Selecionar Manual
                  </button>
                </div>
              </div>
            )}

            {/* TELA 5: RESULTADO DA CONSULTA DE SALDO */}
            {screen === "BALANCE_RESULT" && balanceCard && (
              <div className="flex flex-1 flex-col justify-between">
                <div>
                  <p className="mb-3 text-center text-xs font-bold uppercase tracking-wider text-teal-300">
                    Saldo do Cartão
                  </p>
                  <VirtualCard
                    holderName={balanceCard.holder_name}
                    cardColor={balanceCard.card_color}
                    balance={balanceCard.balance}
                    nfcUid={balanceCard.nfc_uid}
                    active={balanceCard.active}
                    compact
                  />
                  {balanceChipInfo && (
                    <p className="mt-2.5 text-center text-[11px] text-slate-400">
                      {balanceChipInfo}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleReturnIdle}
                  className="mt-4 w-full rounded-2xl bg-teal-600 py-3 text-sm font-extrabold text-white hover:bg-teal-500"
                >
                  Voltar à Tela Inicial
                </button>
              </div>
            )}

            {/* TELA 6: APROVADO! */}
            {screen === "APPROVED" && approvedData && (
              <div className="flex flex-1 flex-col items-center justify-between text-center">
                <div className="mt-2 flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 ring-4 ring-emerald-500/30">
                  <CheckCircle2 className="h-12 w-12" />
                </div>

                <div className="my-4">
                  <h2 className="text-3xl font-black tracking-wide text-emerald-400">
                    APROVADO!
                  </h2>
                  <p className="mt-1 text-base font-bold text-white">
                    {approvedData.cardName}
                  </p>
                  <p className="mt-1 font-mono text-sm text-slate-400">
                    Pago: {formatBRL(approvedData.amount)}
                  </p>
                  <div className="mt-3 inline-flex items-center gap-1.5 rounded-2xl bg-emerald-500/15 px-4 py-2 text-sm font-extrabold text-emerald-300 border border-emerald-500/30">
                    <Sparkles className="h-4 w-4" />
                    Novo saldo: {formatBRL(approvedData.newBalance)}
                  </div>
                  {approvedData.chipSynced && (
                    <p className="mt-2 text-[11px] font-semibold text-cyan-300">
                      Saldo gravado no chip NTAG215!
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleReturnIdle}
                  className="w-full rounded-2xl bg-emerald-600 py-3 text-sm font-extrabold text-white hover:bg-emerald-500"
                >
                  Pronto (Nova Operação)
                </button>
              </div>
            )}

            {/* TELA 7: RECUSADO */}
            {screen === "REJECTED" && (
              <div className="flex flex-1 flex-col items-center justify-between text-center">
                <div className="mt-2 flex h-20 w-20 items-center justify-center rounded-full bg-rose-500/20 text-rose-400 ring-4 ring-rose-500/30">
                  <XCircle className="h-12 w-12" />
                </div>

                <div className="my-4">
                  <h2 className="text-2xl font-black tracking-wide text-rose-400">
                    RECUSADO
                  </h2>
                  <p className="mt-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-200">
                    {rejectedReason}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleReturnIdle}
                  className="w-full rounded-2xl bg-slate-800 py-3 text-sm font-extrabold text-white hover:bg-slate-700"
                >
                  Voltar
                </button>
              </div>
            )}
          </div>

          {/* Fallback NFC (aparece automaticamente se dispositivo não tiver Web NFC ou quando clicado) */}
          {(screen === "WAITING_PAYMENT" || screen === "CHECK_BALANCE") &&
            (!isNfcSupported || showFallback) && (
              <div className="mt-4">
                <NfcFallbackSelector
                  cards={cards}
                  isNfcSupported={isNfcSupported}
                  disabled={processing}
                  dark
                  onSelectUid={(uid) => {
                    if (screen === "WAITING_PAYMENT") {
                      processPaymentTap(uid, false);
                    } else {
                      processBalanceTap(uid);
                    }
                  }}
                />
              </div>
            )}
        </div>
      </div>
    </div>
  );
}

