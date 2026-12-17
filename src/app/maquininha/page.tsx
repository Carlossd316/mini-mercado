"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BatteryFull,
  Check,
  CheckCircle2,
  CornerDownLeft,
  CreditCard,
  DollarSign,
  Link2Off,
  Search,
  Sparkles,
  Wifi,
  WifiOff,
  X,
  XCircle,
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
import { useStoreSettings } from "@/hooks/useStoreSettings";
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
}

const KEYPAD_NUMBERS: Array<{ digit: string; letters: string }> = [
  { digit: "1", letters: "QZ" },
  { digit: "2", letters: "ABC" },
  { digit: "3", letters: "DEF" },
  { digit: "4", letters: "GHI" },
  { digit: "5", letters: "JKL" },
  { digit: "6", letters: "MNO" },
  { digit: "7", letters: "PRS" },
  { digit: "8", letters: "TUV" },
  { digit: "9", letters: "WXY" },
  { digit: "*", letters: "" },
  { digit: "0", letters: "+" },
  { digit: "#", letters: "" },
];

/** Traduz mensagens técnicas para frases simples para pais e crianças */
function toFriendlyMessage(rawReason: string): string {
  const lower = rawReason.toLowerCase();
  if (lower.includes("virgem") || lower.includes("não cadastrada")) {
    return "Cartão não encontrado. Peça ajuda para cadastrar no Banco.";
  }
  if (lower.includes("bloqueado") || lower.includes("inativo")) {
    return "Este cartão está bloqueado no momento.";
  }
  if (lower.includes("saldo insuficiente")) {
    return rawReason;
  }
  return "Não foi possível aprovar. Tente aproximar novamente.";
}

export default function MaquininhaPage() {
  const { settings } = useStoreSettings();

  // Pareamento com Caixa
  const [pairingInput, setPairingInput] = useState("");
  const [session, setSession] = useState<PosSession | null>(null);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [realtimeOnline, setRealtimeOnline] = useState(false);

  // Cartões para seleção alternativa
  const [cards, setCards] = useState<Card[]>([]);

  // Estado da Tela da Maquininha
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

  const [needsGesture, setNeedsGesture] = useState(false);
  const [showManualCards, setShowManualCards] = useState(false);

  const sessionRef = useRef<PosSession | null>(null);
  sessionRef.current = session;
  const activeSourceRef = useRef<"caixa" | "avulsa">("caixa");
  activeSourceRef.current = activeSource;
  const activeAmountRef = useRef<number>(0);
  activeAmountRef.current = activeAmount;

  const {
    isSupported: isNfcSupported,
    status: nfcStatus,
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
      if (!silent) setPairingError("Digite os 4 números do Caixa.");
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
        setPairingError(`Código ${code} não encontrado.`);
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

  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedCode = localStorage.getItem(PAIRING_STORAGE_KEY);
    if (savedCode && savedCode.length === 4) {
      setPairingInput(savedCode);
      connectWithCode(savedCode, true);
    }
  }, [connectWithCode]);

  const handleDisconnect = () => {
    playTapSound();
    stopScan();
    if (typeof window !== "undefined") {
      localStorage.removeItem(PAIRING_STORAGE_KEY);
    }
    setSession(null);
    setRealtimeOnline(false);
    setPairingInput("");
    setPairingError(null);
    setScreen("IDLE");
  };

  // ---------------------------------------------------------------------------
  // PROCESSAMENTO DA APROXIMAÇÃO (PAGAMENTO OU SALDO)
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
            ? "Compra no Caixa (Maquininha)"
            : "Cobrança Avulsa na Maquininha",
      });

      if (!chargeResult.approved || !chargeResult.card) {
        const friendly = toFriendlyMessage(
          chargeResult.reason || "Transação recusada."
        );
        playRejectedSound();
        setRejectedReason(friendly);
        setScreen("REJECTED");

        if (source === "caixa" && currentSession) {
          await supabase
            .from("pos_sessions")
            .update({
              status: "REJECTED",
              last_card_name: chargeResult.card?.holder_name ?? null,
              last_card_id: chargeResult.card?.id ?? null,
              last_message: friendly,
            })
            .eq("id", currentSession.id);
        }

        setProcessing(false);
        return;
      }

      // Atualiza saldo no cartão físico silenciosamente em segundo plano
      const newBalance = chargeResult.newBalance ?? chargeResult.card.balance;
      if (usedPhysicalNfc && isNfcSupported) {
        await writeTag({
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
      });
      setShowManualCards(false);
      setScreen("APPROVED");
      setProcessing(false);
      loadCards();
    },
    [processing, stopScan, isNfcSupported, writeTag, loadCards]
  );

  const processBalanceTap = useCallback(
    async (uid: string) => {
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
          "Cartão não encontrado. Peça ajuda para cadastrar no Banco."
        );
        setScreen("REJECTED");
        return;
      }

      playApprovedSound();
      setBalanceCard({ ...card, balance: Number(card.balance) });
      setShowManualCards(false);
      setScreen("BALANCE_RESULT");
    },
    [stopScan]
  );

  const activateContactlessForPayment = useCallback(async () => {
    if (!isNfcSupported) return;
    setNeedsGesture(false);
    const scanned = await scanTag({
      onError: (msg) => {
        if (
          msg.toLowerCase().includes("gesture") ||
          msg.toLowerCase().includes("permission")
        ) {
          setNeedsGesture(true);
        }
      },
    });
    if (scanned && scanned.serialNumber) {
      playTapSound();
      await processPaymentTap(scanned.serialNumber, true);
    }
  }, [isNfcSupported, scanTag, processPaymentTap]);

  const activateContactlessForBalance = useCallback(async () => {
    if (!isNfcSupported) return;
    setNeedsGesture(false);
    const scanned = await scanTag();
    if (scanned && scanned.serialNumber) {
      playTapSound();
      await processBalanceTap(scanned.serialNumber);
    }
  }, [isNfcSupported, scanTag, processBalanceTap]);

  // Realtime `pos_sessions`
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

  useEffect(() => {
    if (screen === "WAITING_PAYMENT" && isNfcSupported) {
      activateContactlessForPayment();
    } else if (screen === "CHECK_BALANCE" && isNfcSupported) {
      activateContactlessForBalance();
    } else {
      stopScan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, isNfcSupported]);

  // ---------------------------------------------------------------------------
  // AÇÕES DO TECLADO FÍSICO DA MAQUININHA (0-9, VERMELHO, AMARELO, VERDE)
  // ---------------------------------------------------------------------------
  const manualAmountValue = centsString ? parseInt(centsString, 10) / 100 : 0;

  const handleReturnIdle = () => {
    stopScan();
    setApprovedData(null);
    setRejectedReason("");
    setBalanceCard(null);
    setCentsString("");
    setShowManualCards(false);
    setScreen("IDLE");
  };

  const handlePhysicalNumberKey = (key: string) => {
    if (key === "*" || key === "#") {
      playTapSound();
      return;
    }
    playTapSound();

    // Se estiver na tela inicial sem caixa pareado -> digita o código de 4 dígitos
    if (screen === "IDLE" && !session) {
      setPairingError(null);
      setPairingInput((prev) => (prev.length < 4 ? prev + key : prev));
      return;
    }

    // Se estiver na tela inicial já pareada -> começa cobrança avulsa direto ao digitar!
    if (screen === "IDLE" && session) {
      if (key === "0") return;
      setCentsString(key);
      setScreen("MANUAL_AMOUNT");
      return;
    }

    // Se estiver digitando valor avulso
    if (screen === "MANUAL_AMOUNT") {
      if (centsString.length >= 6) return;
      setCentsString((prev) => (prev === "0" ? key : prev + key));
    }
  };

  const handleRedCancelKey = () => {
    playTapSound();
    if (screen === "IDLE" && !session) {
      setPairingInput("");
      setPairingError(null);
      return;
    }
    handleReturnIdle();
  };

  const handleYellowClearKey = () => {
    playTapSound();
    if (screen === "IDLE" && !session) {
      setPairingInput((prev) => prev.slice(0, -1));
      setPairingError(null);
      return;
    }
    if (screen === "MANUAL_AMOUNT") {
      setCentsString((prev) => prev.slice(0, -1));
    }
  };

  const handleGreenConfirmKey = () => {
    playTapSound();
    if (screen === "IDLE" && !session) {
      if (pairingInput.length === 4) {
        connectWithCode(pairingInput);
      } else {
        setPairingError("Digite os 4 números do Caixa.");
      }
      return;
    }

    if (screen === "IDLE" && session) {
      setCentsString("");
      setScreen("MANUAL_AMOUNT");
      return;
    }

    if (screen === "MANUAL_AMOUNT") {
      if (manualAmountValue <= 0) return;
      playPaymentRequestSound();
      setActiveSource("avulsa");
      setActiveAmount(manualAmountValue);
      setActiveItemsCount(0);
      setCentsString("");
      setScreen("WAITING_PAYMENT");
      return;
    }

    if (screen === "WAITING_PAYMENT") {
      if (isNfcSupported) {
        activateContactlessForPayment();
      } else {
        setShowManualCards((v) => !v);
      }
      return;
    }

    if (screen === "CHECK_BALANCE") {
      if (isNfcSupported) {
        activateContactlessForBalance();
      } else {
        setShowManualCards((v) => !v);
      }
      return;
    }

    if (
      screen === "APPROVED" ||
      screen === "REJECTED" ||
      screen === "BALANCE_RESULT"
    ) {
      handleReturnIdle();
    }
  };

  // Status dos 4 LEDs físicos da maquininha (idênticos aos de maquininha real!)
  const led1On =
    screen === "WAITING_PAYMENT" ||
    screen === "CHECK_BALANCE" ||
    screen === "APPROVED" ||
    realtimeOnline;
  const led2On = screen === "WAITING_PAYMENT" || screen === "APPROVED";
  const led3On = screen === "APPROVED";
  const led4On = screen === "APPROVED";
  const ledError = screen === "REJECTED";

  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-slate-900 via-slate-950 to-black px-3 py-3 text-white flex flex-col items-center justify-center sm:px-4 sm:py-5">
      <div className="w-full max-w-[390px]">
        {/* Botão discreto de voltar fora do chassi da maquininha */}
        <div className="mb-2.5 flex items-center justify-between px-1">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-1.5 text-xs font-bold text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar
          </Link>
          <span className="text-[11px] font-bold tracking-wider uppercase text-slate-500">
            Terminal de Cartão
          </span>
        </div>

        <SupabaseBanner />

        {/* ================================================================= */}
        {/* CHASSI REALISTA DA MAQUININHA DE CARTÃO                           */}
        {/* ================================================================= */}
        <div className="relative overflow-hidden rounded-[2.6rem] border-[3px] border-slate-700/80 bg-gradient-to-b from-[#2b303a] via-[#1f242d] to-[#151921] p-4 shadow-[0_30px_80px_-10px_rgba(0,0,0,0.95),inset_0_2px_2px_rgba(255,255,255,0.14)]">
          {/* Detalhe de saída de papel / curva superior do terminal */}
          <div className="mx-auto mb-3 h-1.5 w-24 rounded-full bg-slate-950/90 shadow-inner" />

          {/* ZONA DE APROXIMAÇÃO (4 LEDs verdes + símbolo contactless real) */}
          <div className="mb-3 flex items-center justify-between rounded-2xl border border-slate-700/70 bg-slate-950/75 px-4 py-2.5 shadow-inner">
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full transition-all ${
                  ledError
                    ? "bg-rose-500 shadow-[0_0_10px_#f43f5e]"
                    : led1On
                    ? "bg-emerald-400 shadow-[0_0_9px_#34d399]"
                    : "bg-slate-700"
                }`}
              />
              <span
                className={`h-2.5 w-2.5 rounded-full transition-all ${
                  ledError
                    ? "bg-rose-500/40"
                    : led2On
                    ? "bg-emerald-400 shadow-[0_0_9px_#34d399]"
                    : "bg-slate-700"
                }`}
              />
              <span
                className={`h-2.5 w-2.5 rounded-full transition-all ${
                  led3On
                    ? "bg-emerald-400 shadow-[0_0_9px_#34d399]"
                    : "bg-slate-700"
                }`}
              />
              <span
                className={`h-2.5 w-2.5 rounded-full transition-all ${
                  led4On
                    ? "bg-emerald-400 shadow-[0_0_9px_#34d399]"
                    : "bg-slate-700"
                }`}
              />
            </div>

            <div className="flex items-center gap-1.5 text-slate-300">
              <Wifi
                className={`h-4 w-4 rotate-90 transition ${
                  screen === "WAITING_PAYMENT" || screen === "CHECK_BALANCE"
                    ? "animate-pulse text-emerald-400"
                    : "text-slate-400"
                }`}
              />
              <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-300">
                Aproxime aqui
              </span>
            </div>
          </div>

          {/* =============================================================== */}
          {/* VISOR LCD DIGITAL DA MAQUININHA                                 */}
          {/* =============================================================== */}
          <div className="overflow-hidden rounded-[1.5rem] border-[3px] border-slate-950 bg-[#0b1220] shadow-[inset_0_4px_20px_rgba(0,0,0,0.85)]">
            {/* Barra de status interna do LCD (nome da loja, sinal, bateria) */}
            <div className="flex items-center justify-between border-b border-slate-800/90 bg-slate-900/90 px-3.5 py-1.5 text-[10px] font-bold text-slate-300">
              <span className="truncate max-w-[175px]">
                {settings.store_name}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {session ? (
                  <span
                    className={`inline-flex items-center gap-1 ${
                      realtimeOnline ? "text-emerald-400" : "text-amber-400"
                    }`}
                  >
                    {realtimeOnline ? (
                      <Wifi className="h-3 w-3" />
                    ) : (
                      <WifiOff className="h-3 w-3" />
                    )}
                    #{session.pairing_code}
                  </span>
                ) : (
                  <span className="text-slate-500">Avulsa</span>
                )}
                <BatteryFull className="h-3.5 w-3.5 text-emerald-400" />
              </div>
            </div>

            {/* Área principal do visor LCD */}
            <div className="flex min-h-[250px] flex-col justify-between p-4">
              {/* TELA 1: IDLE / ESPERA */}
              {screen === "IDLE" && (
                <div className="flex flex-1 flex-col justify-between">
                  {session ? (
                    <div className="my-auto rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 text-center">
                      <p className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-300">
                        Maquininha Pronta
                      </p>
                      <p className="mt-1 text-base font-black text-white">
                        Aguardando Caixa...
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Ou digite um valor no teclado abaixo
                      </p>
                      <button
                        type="button"
                        onClick={handleDisconnect}
                        className="mt-2.5 inline-flex items-center gap-1 rounded-lg bg-slate-900/90 px-2.5 py-1 text-[10px] font-bold text-slate-400 hover:text-white"
                      >
                        <Link2Off className="h-3 w-3" />
                        Trocar Caixa
                      </button>
                    </div>
                  ) : (
                    <div className="my-auto text-center">
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
                        Conectar ao Caixa
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Digite o código de 4 números no teclado:
                      </p>

                      {/* 4 caixinhas do código */}
                      <div className="mt-3 flex justify-center gap-2">
                        {[0, 1, 2, 3].map((idx) => (
                          <div
                            key={idx}
                            className={`flex h-11 w-11 items-center justify-center rounded-xl border-2 font-mono text-2xl font-black transition ${
                              pairingInput[idx]
                                ? "border-emerald-400 bg-emerald-500/15 text-white"
                                : "border-slate-700 bg-slate-900 text-slate-600"
                            }`}
                          >
                            {pairingInput[idx] || "•"}
                          </div>
                        ))}
                      </div>

                      {pairingLoading && (
                        <p className="mt-2 text-[11px] font-bold text-cyan-300">
                          Conectando...
                        </p>
                      )}
                      {pairingError && (
                        <p className="mt-2 text-[11px] font-bold text-rose-400">
                          {pairingError}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Atalhos rápidos dentro do visor */}
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setCentsString("");
                        setScreen("MANUAL_AMOUNT");
                      }}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800/90 border border-slate-700/80 py-2.5 text-[11px] font-extrabold text-white transition hover:bg-slate-700 active:scale-95"
                    >
                      <DollarSign className="h-3.5 w-3.5 text-emerald-400" />
                      Cobrar Valor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setScreen("CHECK_BALANCE");
                      }}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800/90 border border-slate-700/80 py-2.5 text-[11px] font-extrabold text-white transition hover:bg-slate-700 active:scale-95"
                    >
                      <Search className="h-3.5 w-3.5 text-cyan-400" />
                      Ver Saldo
                    </button>
                  </div>
                </div>
              )}

              {/* TELA 2: DIGITANDO VALOR AVULSO */}
              {screen === "MANUAL_AMOUNT" && (
                <div className="flex flex-1 flex-col items-center justify-center text-center">
                  <span className="rounded-full bg-emerald-500/15 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                    Digite o Valor
                  </span>
                  <p className="mt-3 font-mono text-4xl font-black tracking-tight text-white">
                    {formatBRL(manualAmountValue)}
                  </p>
                  <p className="mt-3 text-[11px] text-slate-400">
                    Use o teclado abaixo e aperte o botão{" "}
                    <strong className="text-emerald-400">VERDE</strong> para cobrar
                  </p>
                </div>
              )}

              {/* TELA 3: AGUARDANDO APROXIMAÇÃO DO CARTÃO */}
              {screen === "WAITING_PAYMENT" && (
                <div className="flex flex-1 flex-col items-center justify-between text-center">
                  <div>
                    <span className="inline-block rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                      {activeSource === "caixa" && activeItemsCount > 0
                        ? `Compra • ${activeItemsCount} ${
                            activeItemsCount === 1 ? "item" : "itens"
                          }`
                        : "Pagamento por Aproximação"}
                    </span>
                    <p className="mt-1 font-mono text-4xl font-black text-white">
                      {formatBRL(activeAmount)}
                    </p>
                  </div>

                  <div className="my-3 flex flex-col items-center">
                    <div className="relative flex h-16 w-16 items-center justify-center">
                      <span className="animate-nfc-ring absolute inset-0 rounded-full border-2 border-emerald-400" />
                      <span className="animate-nfc-ring-delayed absolute inset-0 rounded-full border-2 border-emerald-400" />
                      <div className="relative flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500 text-slate-950 shadow-lg">
                        <Wifi className="h-6 w-6 rotate-90" />
                      </div>
                    </div>
                    <p className="mt-2.5 text-xs font-black uppercase tracking-wider text-emerald-300">
                      {processing
                        ? "PROCESSANDO PAGAMENTO..."
                        : "APROXIME O CARTÃO"}
                    </p>

                    {isNfcSupported &&
                      (needsGesture || nfcStatus !== "scanning") &&
                      !processing && (
                        <button
                          type="button"
                          onClick={activateContactlessForPayment}
                          className="mt-2 rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-extrabold text-slate-950"
                        >
                          Ativar Aproximação
                        </button>
                      )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowManualCards((v) => !v)}
                    className="text-[11px] font-bold text-slate-400 underline-offset-2 hover:text-white hover:underline"
                  >
                    {showManualCards
                      ? "Ocultar lista de cartões"
                      : "Escolher cartão na tela"}
                  </button>
                </div>
              )}

              {/* TELA 4: CONSULTAR SALDO */}
              {screen === "CHECK_BALANCE" && (
                <div className="flex flex-1 flex-col items-center justify-between text-center">
                  <span className="rounded-full bg-cyan-500/15 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-cyan-300">
                    Consultar Saldo
                  </span>

                  <div className="my-4 flex flex-col items-center">
                    <div className="relative flex h-16 w-16 items-center justify-center">
                      <span className="animate-nfc-ring absolute inset-0 rounded-full border-2 border-cyan-400" />
                      <div className="relative flex h-12 w-12 items-center justify-center rounded-full bg-cyan-500 text-slate-950">
                        <CreditCard className="h-6 w-6" />
                      </div>
                    </div>
                    <p className="mt-3 text-xs font-black uppercase tracking-wider text-cyan-200">
                      Aproxime o cartão para ver o saldo
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowManualCards((v) => !v)}
                    className="text-[11px] font-bold text-slate-400 hover:text-white hover:underline"
                  >
                    {showManualCards
                      ? "Ocultar lista de cartões"
                      : "Escolher cartão na tela"}
                  </button>
                </div>
              )}

              {/* TELA 5: RESULTADO DO SALDO */}
              {screen === "BALANCE_RESULT" && balanceCard && (
                <div className="flex flex-1 flex-col justify-center">
                  <VirtualCard
                    holderName={balanceCard.holder_name}
                    cardColor={balanceCard.card_color}
                    balance={balanceCard.balance}
                    active={balanceCard.active}
                    compact
                  />
                  <p className="mt-2.5 text-center text-[11px] text-slate-400">
                    Aperte <strong className="text-emerald-400">VERDE</strong> ou{" "}
                    <strong className="text-rose-400">VERMELHO</strong> para voltar
                  </p>
                </div>
              )}

              {/* TELA 6: APROVADO! */}
              {screen === "APPROVED" && approvedData && (
                <div className="flex flex-1 flex-col items-center justify-center text-center">
                  <div className="mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 ring-4 ring-emerald-500/30">
                    <CheckCircle2 className="h-9 w-9" />
                  </div>
                  <h2 className="text-2xl font-black tracking-wide text-emerald-400">
                    APROVADO!
                  </h2>
                  <p className="mt-0.5 text-sm font-bold text-white">
                    {approvedData.cardName}
                  </p>
                  <p className="font-mono text-xs text-slate-400">
                    Valor pago: {formatBRL(approvedData.amount)}
                  </p>
                  <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-extrabold text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    Novo saldo: {formatBRL(approvedData.newBalance)}
                  </div>
                </div>
              )}

              {/* TELA 7: RECUSADO */}
              {screen === "REJECTED" && (
                <div className="flex flex-1 flex-col items-center justify-center text-center">
                  <div className="mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-rose-500/20 text-rose-400 ring-4 ring-rose-500/30">
                    <XCircle className="h-9 w-9" />
                  </div>
                  <h2 className="text-xl font-black tracking-wide text-rose-400">
                    NÃO APROVADO
                  </h2>
                  <p className="mt-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-200">
                    {rejectedReason}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* =============================================================== */}
          {/* TECLADO FÍSICO REALISTA DE MAQUININHA DE CARTÃO                 */}
          {/* =============================================================== */}
          <div className="mt-4 rounded-3xl border border-slate-800/90 bg-slate-950/55 p-3 shadow-inner">
            {/* Grade 3x4 de teclas numéricas com letras */}
            <div className="grid grid-cols-3 gap-2">
              {KEYPAD_NUMBERS.map((item) => (
                <button
                  key={item.digit}
                  type="button"
                  onClick={() => handlePhysicalNumberKey(item.digit)}
                  className="group flex h-12 flex-col items-center justify-center rounded-xl border border-slate-600/60 bg-gradient-to-b from-slate-700 to-slate-800 shadow-[0_3px_0_#0f172a] transition active:translate-y-[2px] active:shadow-none hover:brightness-110"
                >
                  <span className="text-lg font-black leading-none text-white">
                    {item.digit}
                  </span>
                  {item.letters && (
                    <span className="mt-0.5 text-[8px] font-bold tracking-widest text-slate-400">
                      {item.letters}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* 3 Teclas Clássicas Coloridas: VERMELHO (Cancela), AMARELO (Corrige), VERDE (Entra) */}
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleRedCancelKey}
                className="flex h-12 flex-col items-center justify-center rounded-xl border border-rose-400/50 bg-gradient-to-b from-rose-500 to-red-700 text-white shadow-[0_3px_0_#7f1d1d] transition active:translate-y-[2px] active:shadow-none hover:brightness-110"
              >
                <X className="h-4 w-4 stroke-[3]" />
                <span className="mt-0.5 text-[9px] font-black uppercase tracking-wider">
                  Cancela
                </span>
              </button>

              <button
                type="button"
                onClick={handleYellowClearKey}
                className="flex h-12 flex-col items-center justify-center rounded-xl border border-amber-300/60 bg-gradient-to-b from-amber-400 to-amber-600 text-slate-950 shadow-[0_3px_0_#78350f] transition active:translate-y-[2px] active:shadow-none hover:brightness-110"
              >
                <CornerDownLeft className="h-4 w-4 stroke-[3]" />
                <span className="mt-0.5 text-[9px] font-black uppercase tracking-wider">
                  Corrige
                </span>
              </button>

              <button
                type="button"
                onClick={handleGreenConfirmKey}
                className="flex h-12 flex-col items-center justify-center rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-500 to-green-700 text-white shadow-[0_3px_0_#14532d] transition active:translate-y-[2px] active:shadow-none hover:brightness-110"
              >
                <Check className="h-4 w-4 stroke-[3]" />
                <span className="mt-0.5 text-[9px] font-black uppercase tracking-wider">
                  Entra
                </span>
              </button>
            </div>
          </div>

          {/* Detalhe de entrada de cartão na base do chassi */}
          <div className="mx-auto mt-3.5 flex items-center justify-center gap-2">
            <div className="h-1.5 w-28 rounded-full bg-black/80 border-b border-slate-700/60" />
          </div>
        </div>

        {/* Seleção manual de cartões (aparece se o usuário abrir ou se aparelho não tiver leitura por aproximação) */}
        {(screen === "WAITING_PAYMENT" || screen === "CHECK_BALANCE") &&
          (!isNfcSupported || showManualCards) && (
            <div className="mt-3">
              <NfcFallbackSelector
                cards={cards}
                isNfcSupported={isNfcSupported}
                disabled={processing}
                dark
                simpleMode
                title="Selecionar cartão"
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
  );
}
