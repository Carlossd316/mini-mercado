"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Barcode,
  CheckCircle2,
  CreditCard,
  Minus,
  Nfc,
  Palette,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Trash2,
  Wifi,
  WifiOff,
  X,
  XCircle,
  AlertCircle,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  formatBRL,
  generatePairingCode,
  normalizeNfcUid,
} from "@/lib/format";
import {
  playApprovedSound,
  playRejectedSound,
  playScannerBeep,
  playTapSound,
  playWarningAlert,
} from "@/lib/sound";
import { chargeCardByUid, recordCompletedSale } from "@/lib/transactions";
import { useWebNFC } from "@/hooks/useWebNFC";
import { useStoreSettings } from "@/hooks/useStoreSettings";
import { isDarkColor } from "@/lib/storeSettings";
import { NfcFallbackSelector } from "@/components/NfcFallbackSelector";
import { StoreLogoBox } from "@/components/StoreLogoBox";
import { SupabaseBanner } from "@/components/SupabaseBanner";
import type {
  Card,
  CartItem,
  PosItemSummary,
  PosSession,
  Product,
} from "@/types/database";

type BillingMode = "local" | "external";

interface ReceiptData {
  saleId: string | null;
  cardName: string;
  newBalance?: number;
  total: number;
  items: PosItemSummary[];
  timestamp: string;
  chipSynced?: boolean;
}

const SESSION_STORAGE_KEY = "mini_mercado_pos_session_id";

export default function CaixaPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // Modo de cobrança: Local vs Maquininha Externa
  const [billingMode, setBillingMode] = useState<BillingMode>("local");
  const [session, setSession] = useState<PosSession | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);

  // Leitor de código de barras & busca
  const [barcodeInput, setBarcodeInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [lastScannedItem, setLastScannedItem] = useState<{
    product: Product;
    key: number;
  } | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  // Carrinho
  const [cart, setCart] = useState<CartItem[]>([]);
  const cartRef = useRef<CartItem[]>([]);
  cartRef.current = cart;

  // Cadastro rápido de produto não encontrado
  const [quickRegisterOpen, setQuickRegisterOpen] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [quickPrice, setQuickPrice] = useState("");
  const [quickCategory, setQuickCategory] = useState("Geral");
  const [savingQuickProduct, setSavingQuickProduct] = useState(false);

  // Pagamento Local Modal
  const [localPayOpen, setLocalPayOpen] = useState(false);
  const [localPayProcessing, setLocalPayProcessing] = useState(false);
  const [localPayError, setLocalPayError] = useState<string | null>(null);

  // Pagamento Externo (Realtime) Modal
  const [externalPayModal, setExternalPayModal] = useState<
    "waiting" | "rejected" | null
  >(null);
  const [externalRejectReason, setExternalRejectReason] = useState<string>("");
  const handledApprovalTimestampRef = useRef<string | null>(null);

  // Comprovante
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const {
    isSupported: isNfcSupported,
    status: nfcStatus,
    error: nfcError,
    scanTag,
    writeTag,
    stopScan,
  } = useWebNFC();

  const { settings } = useStoreSettings();
  const headerIsDark =
    settings.header_style === "solid" && isDarkColor(settings.primary_color);
  const bannerIsDark = isDarkColor(settings.secondary_color);
  const primaryIsDark = isDarkColor(settings.primary_color);
  const checkoutIsDark = isDarkColor(settings.checkout_button_color);

  const loadInitialData = useCallback(async () => {
    setLoadingData(true);
    const [prodRes, cardRes] = await Promise.all([
      supabase.from("products").select("*").order("name", { ascending: true }),
      supabase.from("cards").select("*").order("holder_name", { ascending: true }),
    ]);

    if (prodRes.data) {
      setProducts(
        prodRes.data.map((p) => ({ ...p, price: Number(p.price) }))
      );
    }
    if (cardRes.data) {
      setCards(
        cardRes.data.map((c) => ({ ...c, balance: Number(c.balance) }))
      );
    }
    setLoadingData(false);
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // Auto-focus inteligente no campo de scanner quando nenhum modal ou busca estiver ativo
  const focusScanner = useCallback(() => {
    if (
      quickRegisterOpen ||
      localPayOpen ||
      externalPayModal !== null ||
      receipt !== null
    ) {
      return;
    }
    barcodeInputRef.current?.focus();
  }, [quickRegisterOpen, localPayOpen, externalPayModal, receipt]);

  useEffect(() => {
    focusScanner();
  }, [focusScanner]);

  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (
        quickRegisterOpen ||
        localPayOpen ||
        externalPayModal !== null ||
        receipt !== null
      ) {
        return;
      }
      const activeTag = document.activeElement?.tagName;
      if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") {
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        barcodeInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [quickRegisterOpen, localPayOpen, externalPayModal, receipt]);

  // Totais do carrinho
  const cartTotal = useMemo(
    () =>
      Number(
        cart
          .reduce((acc, item) => acc + item.product.price * item.quantity, 0)
          .toFixed(2)
      ),
    [cart]
  );

  const cartItemsCount = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity, 0),
    [cart]
  );

  const toItemsSummary = useCallback((items: CartItem[]): PosItemSummary[] => {
    return items.map((c) => ({
      product_id: c.product.id,
      barcode: c.product.barcode,
      product_name: c.product.name,
      quantity: c.quantity,
      unit_price: Number(c.product.price),
      subtotal: Number((c.product.price * c.quantity).toFixed(2)),
    }));
  }, []);

  const addToCart = useCallback((product: Product) => {
    playScannerBeep();
    setUnknownBarcode(null);
    setLastScannedItem({ product, key: Date.now() });
    setCart((prev) => {
      const idx = prev.findIndex((item) => item.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [{ product, quantity: 1 }, ...prev];
    });
  }, []);

  const updateCartQuantity = (productId: string, delta: number) => {
    playTapSound();
    setCart((prev) =>
      prev
        .map((item) =>
          item.product.id === productId
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const removeFromCart = (productId: string) => {
    playTapSound();
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const clearCart = () => {
    playTapSound();
    setCart([]);
    setLastScannedItem(null);
    setUnknownBarcode(null);
    focusScanner();
  };

  // Submissão do código de barras (Leitor HID USB/Bluetooth + Enter)
  const handleBarcodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    setBarcodeInput("");

    // 1. Procura na lista local
    let found = products.find(
      (p) => p.barcode.toLowerCase() === code.toLowerCase()
    );

    // 2. Se não achou localmente, consulta no Supabase para pegar cadastros recentes
    if (!found) {
      const { data } = await supabase
        .from("products")
        .select("*")
        .eq("barcode", code)
        .maybeSingle<Product>();

      if (data) {
        found = { ...data, price: Number(data.price) };
        setProducts((prev) => [...prev, found!]);
      }
    }

    if (found) {
      addToCart(found);
    } else {
      playWarningAlert();
      setUnknownBarcode(code);
    }
    focusScanner();
  };

  // Cadastro rápido do código bipado não encontrado
  const openQuickRegister = () => {
    setQuickName("");
    setQuickPrice("");
    setQuickCategory("Geral");
    setQuickRegisterOpen(true);
  };

  const handleSaveQuickProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unknownBarcode || !quickName.trim()) return;
    const parsedPrice = parseFloat(quickPrice.replace(",", "."));
    if (Number.isNaN(parsedPrice) || parsedPrice < 0) return;

    setSavingQuickProduct(true);
    const { data, error } = await supabase
      .from("products")
      .insert({
        barcode: unknownBarcode,
        name: quickName.trim(),
        price: Number(parsedPrice.toFixed(2)),
        category: quickCategory.trim() || "Geral",
      })
      .select("*")
      .single<Product>();

    setSavingQuickProduct(false);

    if (!error && data) {
      const newProduct = { ...data, price: Number(data.price) };
      setProducts((prev) =>
        [...prev, newProduct].sort((a, b) => a.name.localeCompare(b.name))
      );
      setQuickRegisterOpen(false);
      addToCart(newProduct);
    } else {
      alert(`Erro ao cadastrar produto: ${error?.message ?? "tente novamente"}`);
    }
  };

  // ---------------------------------------------------------------------------
  // PAREAMENTO COM MAQUININHA EXTERNA (SUPABASE REALTIME)
  // ---------------------------------------------------------------------------
  const createOrRestoreSession = useCallback(async (forceNew = false) => {
    setCreatingSession(true);
    try {
      if (!forceNew && typeof window !== "undefined") {
        const savedId = sessionStorage.getItem(SESSION_STORAGE_KEY);
        if (savedId) {
          const { data: existing } = await supabase
            .from("pos_sessions")
            .select("*")
            .eq("id", savedId)
            .maybeSingle<PosSession>();

          if (existing) {
            setSession({
              ...existing,
              current_amount: Number(existing.current_amount ?? 0),
              items_summary: Array.isArray(existing.items_summary)
                ? existing.items_summary
                : [],
            });
            setCreatingSession(false);
            return;
          }
        }
      }

      // Cria nova sessão com código único de 4 dígitos
      let created: PosSession | null = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = generatePairingCode();
        const { data, error } = await supabase
          .from("pos_sessions")
          .insert({
            pairing_code: code,
            status: "IDLE",
            current_amount: 0,
            items_summary: [],
            last_card_name: null,
            last_card_id: null,
            last_message: "Caixa pronto e aguardando venda.",
          })
          .select("*")
          .single<PosSession>();

        if (!error && data) {
          created = data;
          break;
        }
      }

      if (created) {
        if (typeof window !== "undefined") {
          sessionStorage.setItem(SESSION_STORAGE_KEY, created.id);
        }
        setSession({
          ...created,
          current_amount: Number(created.current_amount ?? 0),
          items_summary: [],
        });
      }
    } finally {
      setCreatingSession(false);
    }
  }, []);

  const handleSelectBillingMode = (mode: BillingMode) => {
    playTapSound();
    setBillingMode(mode);
    if (mode === "external" && !session) {
      createOrRestoreSession(false);
    }
  };

  // Assinatura Supabase Realtime na tabela `pos_sessions`
  useEffect(() => {
    if (billingMode !== "external" || !session?.id) {
      setRealtimeConnected(false);
      return;
    }

    const channel = supabase
      .channel(`caixa-session-${session.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "pos_sessions",
          filter: `id=eq.${session.id}`,
        },
        async (payload) => {
          const updated = payload.new as PosSession;
          setSession({
            ...updated,
            current_amount: Number(updated.current_amount ?? 0),
            items_summary: Array.isArray(updated.items_summary)
              ? updated.items_summary
              : [],
          });

          if (updated.status === "APPROVED") {
            // Evita duplicidade caso evento chegue repetido
            if (handledApprovalTimestampRef.current === updated.updated_at) {
              return;
            }
            handledApprovalTimestampRef.current = updated.updated_at;

            playApprovedSound();

            const itemsSummary =
              Array.isArray(updated.items_summary) &&
              updated.items_summary.length > 0
                ? updated.items_summary
                : toItemsSummary(cartRef.current);

            const total = Number(updated.current_amount ?? 0);

            // Busca card_id se não veio preenchido
            let resolvedCardId = updated.last_card_id ?? null;
            let resolvedBalance: number | undefined = undefined;
            if (resolvedCardId) {
              const { data: cardData } = await supabase
                .from("cards")
                .select("id, balance")
                .eq("id", resolvedCardId)
                .maybeSingle<{ id: string; balance: number }>();
              if (cardData) resolvedBalance = Number(cardData.balance);
            } else if (updated.last_card_name) {
              const { data: cardData } = await supabase
                .from("cards")
                .select("id, balance")
                .eq("holder_name", updated.last_card_name)
                .maybeSingle<{ id: string; balance: number }>();
              if (cardData) {
                resolvedCardId = cardData.id;
                resolvedBalance = Number(cardData.balance);
              }
            }

            const { saleId } = await recordCompletedSale({
              cardId: resolvedCardId,
              totalAmount: total,
              items: itemsSummary,
            });

            setExternalPayModal(null);
            setCart([]);
            setLastScannedItem(null);
            setReceipt({
              saleId,
              cardName: updated.last_card_name || "Cliente NFC",
              newBalance: resolvedBalance,
              total,
              items: itemsSummary,
              timestamp: new Date().toISOString(),
            });

            // Atualiza lista local de cartões
            loadInitialData();

            // Reseta sessão para IDLE após 2.5s para próxima venda
            setTimeout(() => {
              supabase
                .from("pos_sessions")
                .update({
                  status: "IDLE",
                  current_amount: 0,
                  items_summary: [],
                })
                .eq("id", session.id)
                .then(() => {});
            }, 2500);
          } else if (updated.status === "REJECTED") {
            playRejectedSound();
            setExternalRejectReason(
              updated.last_message || "Pagamento recusado na maquininha."
            );
            setExternalPayModal("rejected");
          }
        }
      )
      .subscribe((status) => {
        setRealtimeConnected(status === "SUBSCRIBED");
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [billingMode, session?.id, toItemsSummary, loadInitialData]);

  // ---------------------------------------------------------------------------
  // FINALIZAR VENDA (LOCAL OU MAQUININHA EXTERNA)
  // ---------------------------------------------------------------------------
  const processLocalPayment = useCallback(
    async (uid: string, usedPhysicalNfc: boolean) => {
      if (localPayProcessing) return;
      setLocalPayProcessing(true);
      setLocalPayError(null);

      const itemsSummary = toItemsSummary(cartRef.current);
      const total = Number(
        itemsSummary.reduce((acc, i) => acc + i.subtotal, 0).toFixed(2)
      );

      const result = await chargeCardByUid({
        uid,
        amount: total,
        description: `Compra no Mini Mercado (${itemsSummary.reduce(
          (a, i) => a + i.quantity,
          0
        )} itens)`,
      });

      if (!result.approved || !result.card) {
        playRejectedSound();
        setLocalPayError(result.reason || "Pagamento recusado.");
        setLocalPayProcessing(false);
        return;
      }

      // Tenta atualizar o saldo gravado fisicamente no chip NTAG215
      let chipSynced = false;
      if (usedPhysicalNfc && isNfcSupported) {
        chipSynced = await writeTag({
          uid: result.card.nfc_uid,
          name: result.card.holder_name,
          balance: result.newBalance ?? result.card.balance,
        });
      }

      const { saleId } = await recordCompletedSale({
        cardId: result.card.id,
        totalAmount: total,
        items: itemsSummary,
      });

      playApprovedSound();
      stopScan();
      setLocalPayOpen(false);
      setLocalPayProcessing(false);
      setCart([]);
      setLastScannedItem(null);

      setReceipt({
        saleId,
        cardName: result.card.holder_name,
        newBalance: result.newBalance,
        total,
        items: itemsSummary,
        timestamp: new Date().toISOString(),
        chipSynced,
      });

      loadInitialData();
    },
    [
      localPayProcessing,
      toItemsSummary,
      isNfcSupported,
      writeTag,
      stopScan,
      loadInitialData,
    ]
  );

  // Ativa escuta NFC ao abrir modal de pagamento local
  const startLocalNfcScan = useCallback(async () => {
    setLocalPayError(null);
    const scanned = await scanTag();
    if (scanned && scanned.serialNumber) {
      playTapSound();
      await processLocalPayment(scanned.serialNumber, true);
    }
  }, [scanTag, processLocalPayment]);

  const handleFinalizeSale = async () => {
    if (cart.length === 0) return;

    if (billingMode === "local") {
      setLocalPayError(null);
      setLocalPayOpen(true);
      if (isNfcSupported) {
        startLocalNfcScan();
      }
      return;
    }

    // Modo Maquininha Externa
    if (!session) {
      await createOrRestoreSession(false);
      return;
    }

    const itemsSummary = toItemsSummary(cart);
    const { error } = await supabase
      .from("pos_sessions")
      .update({
        status: "WAITING_PAYMENT",
        current_amount: cartTotal,
        items_summary: itemsSummary,
        last_card_name: null,
        last_card_id: null,
        last_message: "Aguardando aproximação do cartão na maquininha...",
      })
      .eq("id", session.id);

    if (error) {
      alert(`Erro ao enviar cobrança para a Maquininha: ${error.message}`);
      return;
    }

    playTapSound();
    setExternalRejectReason("");
    setExternalPayModal("waiting");
  };

  const handleCancelExternalPayment = async () => {
    if (session) {
      await supabase
        .from("pos_sessions")
        .update({
          status: "IDLE",
          current_amount: 0,
          items_summary: [],
          last_message: "Cobrança cancelada no Caixa.",
        })
        .eq("id", session.id);
    }
    setExternalPayModal(null);
    focusScanner();
  };

  const handleRetryExternalPayment = async () => {
    if (!session) return;
    await supabase
      .from("pos_sessions")
      .update({
        status: "WAITING_PAYMENT",
        current_amount: cartTotal,
        items_summary: toItemsSummary(cart),
        last_message: "Nova tentativa de cobrança enviada.",
      })
      .eq("id", session.id);
    setExternalRejectReason("");
    setExternalPayModal("waiting");
  };

  // Filtragem para busca manual de produtos
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      )
      .slice(0, 16);
  }, [products, searchQuery]);

  return (
    <div
      style={{ backgroundColor: settings.background_color }}
      className="min-h-screen pb-8 transition-colors duration-200"
    >
      {/* Cabeçalho do PDV */}
      <header
        style={{
          backgroundColor:
            settings.header_style === "solid"
              ? settings.primary_color
              : "rgba(255,255,255,0.95)",
          color: headerIsDark ? "#ffffff" : "#0f172a",
        }}
        className="sticky top-0 z-30 border-b border-black/10 backdrop-blur-md shadow-sm"
      >
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Link
                href="/"
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
                  headerIsDark
                    ? "border-white/20 bg-white/10 text-white hover:bg-white/20"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-200"
                }`}
                title="Voltar ao Início"
              >
                <ArrowLeft className="h-5 w-5" />
              </Link>
              <StoreLogoBox settings={settings} size="sm" className="shrink-0" />
              <div className="min-w-0">
                <h1 className="truncate text-lg font-extrabold sm:text-xl">
                  {settings.store_name}
                </h1>
                <p
                  className={`truncate text-xs font-medium ${
                    headerIsDark ? "text-white/80" : "text-slate-500"
                  }`}
                >
                  {settings.store_subtitle}
                </p>
              </div>
            </div>

            <Link
              href="/personalizar"
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition lg:hidden ${
                headerIsDark
                  ? "bg-white/15 text-white hover:bg-white/25"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
              title="Personalizar Mercadinho"
            >
              <Palette className="h-4 w-4" />
              Personalizar
            </Link>
          </div>

          {/* Seletor de Modo de Cobrança + Botão Personalizar */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex rounded-2xl p-1 ${
                headerIsDark ? "bg-black/20" : "bg-slate-100"
              }`}
            >
              <button
                type="button"
                onClick={() => handleSelectBillingMode("local")}
                style={
                  billingMode === "local"
                    ? {
                        backgroundColor: headerIsDark
                          ? "#ffffff"
                          : settings.primary_color,
                        color: headerIsDark
                          ? settings.primary_color
                          : primaryIsDark
                          ? "#ffffff"
                          : "#0f172a",
                      }
                    : undefined
                }
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:text-sm ${
                  billingMode === "local"
                    ? "shadow-sm"
                    : headerIsDark
                    ? "text-white/80 hover:text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <CreditCard className="h-4 w-4" />
                Usar este aparelho para cobrar
              </button>
              <button
                type="button"
                onClick={() => handleSelectBillingMode("external")}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:text-sm ${
                  billingMode === "external"
                    ? "bg-blue-600 text-white shadow-sm"
                    : headerIsDark
                    ? "text-white/80 hover:text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Smartphone className="h-4 w-4" />
                Conectar Maquininha Externa
              </button>
            </div>

            <Link
              href="/personalizar"
              className={`hidden items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition lg:inline-flex ${
                headerIsDark
                  ? "bg-white/15 text-white hover:bg-white/25"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
              title="Personalizar Logo e Cores do Caixa"
            >
              <Palette className="h-4 w-4" />
              Personalizar
            </Link>
          </div>
        </div>

        {/* Faixa de Pareamento quando Maquininha Externa está selecionada */}
        {billingMode === "external" && (
          <div className="border-t border-blue-100 bg-gradient-to-r from-blue-600 to-indigo-700 text-white">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-blue-100">
                  Código de Pareamento:
                </span>
                <span className="rounded-xl bg-white px-3.5 py-1 font-mono text-xl font-black tracking-[0.25em] text-blue-800 shadow-sm">
                  {creatingSession
                    ? "...."
                    : session?.pairing_code ?? "----"}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
                    realtimeConnected
                      ? "bg-emerald-400/20 text-emerald-100"
                      : "bg-amber-400/20 text-amber-100"
                  }`}
                >
                  {realtimeConnected ? (
                    <>
                      <Wifi className="h-3.5 w-3.5" /> Realtime Online
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-3.5 w-3.5" /> Conectando Realtime...
                    </>
                  )}
                </span>
                {session && (
                  <span className="hidden rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium text-blue-50 sm:inline-block">
                    Status: <strong>{session.status}</strong>
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => createOrRestoreSession(true)}
                disabled={creatingSession}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-white/25"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${creatingSession ? "animate-spin" : ""}`}
                />
                Novo Código
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-7xl px-4 pt-5">
        <SupabaseBanner />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* COLUNA ESQUERDA: Painel da Logo do Supermercado + Scanner + Catálogo Rápido */}
          <div className="space-y-4 lg:col-span-7">
            {/* PAINEL REAL DE SUPERMERCADO: Espaço dedicado para Logo + Visor Digital */}
            {settings.show_logo_banner && (
              <section
                style={{
                  background: `linear-gradient(135deg, ${settings.secondary_color} 0%, ${settings.primary_color} 155%)`,
                  color: bannerIsDark ? "#ffffff" : "#0f172a",
                }}
                className="relative overflow-hidden rounded-3xl p-4 shadow-lg sm:p-5"
              >
                <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
                <div className="relative grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
                  {/* Moldura bem encaixada da Logo do Mercadinho */}
                  <div className="sm:col-span-5">
                    {settings.logo_data_url ? (
                      <StoreLogoBox settings={settings} size="lg" />
                    ) : (
                      <Link
                        href="/personalizar"
                        className="group block transition hover:scale-[1.01]"
                        title="Clique para adicionar a logo do seu mercadinho"
                      >
                        <StoreLogoBox settings={settings} size="lg" />
                      </Link>
                    )}
                  </div>

                  {/* Visor Digital de Supermercado (Último Item ou Caixa Livre) */}
                  <div className="min-w-0 sm:col-span-7">
                    {lastScannedItem ? (
                      <div key={lastScannedItem.key} className="space-y-1">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider">
                          <Sparkles className="h-3 w-3" />
                          Último item passado
                        </span>
                        <p className="truncate text-xl font-black sm:text-2xl">
                          {lastScannedItem.product.name}
                        </p>
                        <p className="font-mono text-xs opacity-80">
                          {lastScannedItem.product.barcode} •{" "}
                          {lastScannedItem.product.category}
                        </p>
                        <p className="pt-1 font-mono text-3xl font-black tracking-tight sm:text-4xl">
                          {formatBRL(lastScannedItem.product.price)}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/25 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider">
                          ● Caixa Aberto
                        </span>
                        <p className="text-xl font-black leading-tight sm:text-2xl">
                          {settings.welcome_message}
                        </p>
                        <p className="text-xs opacity-80">
                          {settings.store_name} • {settings.store_subtitle}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Input do Leitor de Código de Barras */}
            <section
              style={{ backgroundColor: settings.card_surface_color }}
              className="rounded-3xl border border-slate-200/90 p-5 shadow-sm"
            >
              <div className="mb-2 flex items-center justify-between">
                <label
                  htmlFor="barcode-scanner-input"
                  className="flex items-center gap-2 text-sm font-bold text-slate-800"
                >
                  <Barcode
                    className="h-5 w-5"
                    style={{ color: settings.primary_color }}
                  />
                  Leitor de Código de Barras (USB / Bluetooth HID)
                </label>
                <span
                  style={{
                    backgroundColor: `${settings.primary_color}18`,
                    color: settings.primary_color,
                  }}
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                >
                  Auto-foco ativo
                </span>
              </div>

              <form onSubmit={handleBarcodeSubmit} className="flex gap-2">
                <input
                  id="barcode-scanner-input"
                  ref={barcodeInputRef}
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="Bipe o código de barras ou digite e aperte Enter..."
                  autoComplete="off"
                  style={{ borderColor: `${settings.primary_color}55` }}
                  className="w-full rounded-2xl border-2 bg-slate-50/60 px-4 py-3.5 font-mono text-base font-bold text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  style={{
                    backgroundColor: settings.primary_color,
                    color: primaryIsDark ? "#ffffff" : "#0f172a",
                  }}
                  className="shrink-0 rounded-2xl px-5 py-3.5 text-sm font-extrabold shadow-sm transition hover:brightness-110 active:scale-95"
                >
                  Passar
                </button>
              </form>

              {/* Alerta de código não cadastrado */}
              {unknownBarcode && (
                <div className="mt-3 flex flex-col items-start justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-2.5 text-amber-900">
                    <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
                    <div className="text-sm">
                      <span className="font-bold">Código não cadastrado:</span>{" "}
                      <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-bold">
                        {unknownBarcode}
                      </code>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={openQuickRegister}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-amber-700"
                    >
                      <Plus className="h-4 w-4" />
                      Cadastrar este código agora
                    </button>
                    <button
                      type="button"
                      onClick={() => setUnknownBarcode(null)}
                      className="rounded-xl p-1.5 text-amber-700 hover:bg-amber-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Destaque compacto do último item quando o banner grande estiver oculto */}
              {!settings.show_logo_banner && lastScannedItem && (
                <div
                  key={lastScannedItem.key}
                  style={{
                    borderColor: `${settings.accent_color}66`,
                    backgroundColor: `${settings.accent_color}12`,
                  }}
                  className="animate-scan-flash mt-4 flex items-center justify-between rounded-2xl border-2 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p
                      style={{ color: settings.accent_color }}
                      className="text-[11px] font-bold uppercase tracking-wider"
                    >
                      Último item passado
                    </p>
                    <p className="truncate text-lg font-extrabold text-slate-900">
                      {lastScannedItem.product.name}
                    </p>
                    <p className="font-mono text-xs text-slate-500">
                      {lastScannedItem.product.barcode} • {lastScannedItem.product.category}
                    </p>
                  </div>
                  <div className="shrink-0 pl-3 text-right">
                    <p
                      style={{ color: settings.accent_color }}
                      className="text-2xl font-black"
                    >
                      {formatBRL(lastScannedItem.product.price)}
                    </p>
                  </div>
                </div>
              )}
            </section>

            {/* Busca Manual / Atalho de Produtos */}
            {settings.show_quick_catalog && (
            <section
              style={{ backgroundColor: settings.card_surface_color }}
              className="rounded-3xl border border-slate-200/90 p-5 shadow-sm"
            >
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800">
                  <ShoppingBag
                    className="h-4 w-4"
                    style={{ color: settings.primary_color }}
                  />
                  Busca Manual &amp; Produtos Rápidos
                </h2>
                <div className="relative sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar por nome ou código..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs font-medium text-slate-800 focus:border-slate-400 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {loadingData ? (
                <div className="py-8 text-center text-sm text-slate-400">
                  Carregando catálogo de produtos...
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 py-8 text-center">
                  <p className="text-sm font-medium text-slate-500">
                    Nenhum produto encontrado.
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Cadastre produtos no Painel Banco &amp; Configurações (ou use o botão de 10 produtos de exemplo).
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {filteredProducts.map((product) => (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => {
                        addToCart(product);
                        focusScanner();
                      }}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-left transition hover:border-slate-400 hover:bg-white active:scale-[0.98]"
                    >
                      <div>
                        <span className="inline-block rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 border border-slate-100">
                          {product.category}
                        </span>
                        <p className="mt-1.5 line-clamp-2 text-xs font-bold text-slate-800 sm:text-sm">
                          {product.name}
                        </p>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <span
                          style={{ color: settings.accent_color }}
                          className="text-sm font-extrabold"
                        >
                          {formatBRL(product.price)}
                        </span>
                        <span
                          style={{
                            backgroundColor: settings.primary_color,
                            color: primaryIsDark ? "#ffffff" : "#0f172a",
                          }}
                          className="flex h-6 w-6 items-center justify-center rounded-lg"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
            )}
          </div>

          {/* COLUNA DIREITA: Cupom / Carrinho + Finalizar Venda */}
          <div className="lg:col-span-5">
            <section
              style={{ backgroundColor: settings.card_surface_color }}
              className="flex h-full flex-col justify-between rounded-3xl border border-slate-200/90 p-5 shadow-md"
            >
              <div>
                <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <div
                      style={{
                        backgroundColor: `${settings.primary_color}18`,
                        color: settings.primary_color,
                      }}
                      className="flex h-9 w-9 items-center justify-center rounded-xl"
                    >
                      <ShoppingCart className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">
                        Carrinho de Compras
                      </h2>
                      <p className="text-xs text-slate-500">
                        {cartItemsCount}{" "}
                        {cartItemsCount === 1 ? "item" : "itens"}
                      </p>
                    </div>
                  </div>
                  {cart.length > 0 && (
                    <button
                      type="button"
                      onClick={clearCart}
                      className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Limpar
                    </button>
                  )}
                </div>

                {/* Lista de itens */}
                {cart.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-3xl bg-slate-100 text-slate-400">
                      <Barcode className="h-8 w-8" />
                    </div>
                    <p className="text-sm font-bold text-slate-600">
                      {settings.welcome_message}
                    </p>
                    <p className="mt-1 max-w-xs text-xs text-slate-400">
                      Bipe um código de barras ou toque em um produto ao lado para começar a compra.
                    </p>
                  </div>
                ) : (
                  <ul className="max-h-[380px] space-y-2.5 overflow-y-auto pr-1">
                    {cart.map((item) => {
                      const isLatest =
                        lastScannedItem?.product.id === item.product.id;
                      return (
                        <li
                          key={item.product.id}
                          style={
                            isLatest
                              ? {
                                  borderColor: `${settings.accent_color}66`,
                                  backgroundColor: `${settings.accent_color}10`,
                                }
                              : undefined
                          }
                          className={`flex items-center justify-between gap-2 rounded-2xl border p-3 transition ${
                            isLatest ? "" : "border-slate-100 bg-slate-50/70"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold text-slate-900">
                              {item.product.name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {formatBRL(item.product.price)} cada
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateCartQuantity(item.product.id, -1)
                              }
                              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 active:scale-95"
                              aria-label="Diminuir quantidade"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-7 text-center text-sm font-extrabold text-slate-900">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateCartQuantity(item.product.id, 1)
                              }
                              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 active:scale-95"
                              aria-label="Aumentar quantidade"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="w-20 text-right">
                            <p className="text-sm font-extrabold text-slate-900">
                              {formatBRL(item.product.price * item.quantity)}
                            </p>
                            <button
                              type="button"
                              onClick={() => removeFromCart(item.product.id)}
                              className="text-[11px] font-medium text-rose-500 hover:underline"
                            >
                              remover
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Total + Botão Finalizar Venda */}
              <div className="mt-6 border-t border-slate-200 pt-4">
                <div className="mb-4 flex items-baseline justify-between">
                  <span className="text-sm font-bold uppercase tracking-wider text-slate-500">
                    Total a Pagar
                  </span>
                  <span
                    style={{ color: settings.accent_color }}
                    className="text-4xl font-black tracking-tight"
                  >
                    {formatBRL(cartTotal)}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={cart.length === 0}
                  onClick={handleFinalizeSale}
                  style={
                    billingMode === "local"
                      ? {
                          backgroundColor: settings.checkout_button_color,
                          color: checkoutIsDark ? "#ffffff" : "#0f172a",
                        }
                      : undefined
                  }
                  className={`flex w-full items-center justify-center gap-2.5 rounded-2xl px-6 py-4 text-base font-extrabold shadow-lg transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
                    billingMode === "external"
                      ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-blue-600/25"
                      : ""
                  }`}
                >
                  {billingMode === "local" ? (
                    <>
                      <Nfc className="h-5 w-5" />
                      FINALIZAR VENDA (COBRAR AQUI)
                    </>
                  ) : (
                    <>
                      <Smartphone className="h-5 w-5" />
                      FINALIZAR VENDA (ENVIAR P/ MAQUININHA)
                    </>
                  )}
                </button>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* MODAL 1: Cadastro Rápido de Código de Barras Desconhecido */}
      {quickRegisterOpen && unknownBarcode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveQuickProduct}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">
                Cadastrar Produto Rápido
              </h3>
              <button
                type="button"
                onClick={() => setQuickRegisterOpen(false)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-500">
                  Código de Barras
                </label>
                <input
                  type="text"
                  value={unknownBarcode}
                  disabled
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 font-mono text-sm font-bold text-slate-700"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-500">
                  Nome do Produto
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={quickName}
                  onChange={(e) => setQuickName(e.target.value)}
                  placeholder="Ex: Suco de Uva 300ml"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium focus:border-teal-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500">
                    Preço (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={quickPrice}
                    onChange={(e) => setQuickPrice(e.target.value)}
                    placeholder="4.50"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-bold focus:border-teal-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500">
                    Categoria
                  </label>
                  <input
                    type="text"
                    value={quickCategory}
                    onChange={(e) => setQuickCategory(e.target.value)}
                    placeholder="Bebidas"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium focus:border-teal-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickRegisterOpen(false)}
                className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingQuickProduct}
                className="rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {savingQuickProduct ? "Salvando..." : "Salvar e Adicionar"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 2: Pagamento Local (NFC neste aparelho + Fallback) */}
      {localPayOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">
                Cobrança neste Aparelho
              </h3>
              <button
                type="button"
                onClick={() => {
                  stopScan();
                  setLocalPayOpen(false);
                }}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="my-5 rounded-2xl bg-slate-900 p-5 text-center text-white">
              <p className="text-xs font-semibold uppercase tracking-widest text-teal-300">
                Valor da Compra
              </p>
              <p className="mt-1 text-4xl font-black">{formatBRL(cartTotal)}</p>

              {isNfcSupported && (
                <div className="mt-5 flex flex-col items-center">
                  <div className="relative flex h-20 w-20 items-center justify-center">
                    <span className="animate-nfc-ring absolute inset-0 rounded-full border-2 border-teal-400" />
                    <span className="animate-nfc-ring-delayed absolute inset-0 rounded-full border-2 border-teal-400" />
                    <div className="relative flex h-14 w-14 items-center justify-center rounded-full bg-teal-500 text-white shadow-lg">
                      <Nfc className="h-7 w-7" />
                    </div>
                  </div>
                  <p className="mt-3 text-sm font-bold text-teal-200">
                    {localPayProcessing
                      ? "Processando e gravando chip NTAG215..."
                      : nfcStatus === "scanning"
                      ? "APROXIME A ETIQUETA NFC ATRÁS DO APARELHO"
                      : "Toque abaixo para ativar leitura NFC"}
                  </p>
                  {nfcStatus !== "scanning" && !localPayProcessing && (
                    <button
                      type="button"
                      onClick={startLocalNfcScan}
                      className="mt-3 rounded-xl bg-teal-500 px-4 py-2 text-xs font-bold text-white hover:bg-teal-400"
                    >
                      Ativar Leitor NFC
                    </button>
                  )}
                </div>
              )}
            </div>

            {(localPayError || nfcError) && (
              <div className="mb-4 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-700">
                <XCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <span>{localPayError || nfcError}</span>
              </div>
            )}

            <NfcFallbackSelector
              cards={cards}
              isNfcSupported={isNfcSupported}
              disabled={localPayProcessing}
              onSelectUid={(uid) =>
                processLocalPayment(normalizeNfcUid(uid), false)
              }
            />
          </div>
        </div>
      )}

      {/* MODAL 3: Aguardando Maquininha Externa (Realtime) */}
      {externalPayModal !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-2xl">
            {externalPayModal === "waiting" ? (
              <>
                <div className="relative mx-auto mb-5 flex h-24 w-24 items-center justify-center">
                  <span className="animate-nfc-ring absolute inset-0 rounded-full border-4 border-blue-400" />
                  <span className="animate-nfc-ring-delayed absolute inset-0 rounded-full border-4 border-indigo-400" />
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg">
                    <Smartphone className="h-8 w-8" />
                  </div>
                </div>
                <span className="inline-block rounded-full bg-blue-50 px-3 py-1 font-mono text-xs font-bold text-blue-700">
                  Maquininha #{session?.pairing_code}
                </span>
                <h3 className="mt-3 text-xl font-extrabold text-slate-900">
                  Cobrança enviada para a Maquininha
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Aguardando aproximação da etiqueta NFC...
                </p>
                <p className="my-5 text-4xl font-black text-blue-700">
                  {formatBRL(cartTotal)}
                </p>
                <button
                  type="button"
                  onClick={handleCancelExternalPayment}
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3 text-sm font-bold text-slate-700 hover:bg-slate-100"
                >
                  Cancelar Cobrança
                </button>
              </>
            ) : (
              <>
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-rose-100 text-rose-600">
                  <XCircle className="h-9 w-9" />
                </div>
                <h3 className="text-xl font-extrabold text-rose-700">
                  Pagamento Recusado
                </h3>
                <p className="mt-2 rounded-2xl bg-rose-50 p-3 text-sm font-semibold text-rose-800">
                  {externalRejectReason}
                </p>
                <div className="mt-5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleCancelExternalPayment}
                    className="rounded-2xl border border-slate-200 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Voltar ao Carrinho
                  </button>
                  <button
                    type="button"
                    onClick={handleRetryExternalPayment}
                    className="rounded-2xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700"
                  >
                    Tentar Novamente
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* MODAL 4: Comprovante de Venda Aprovada */}
      {receipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="text-center">
              <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CheckCircle2 className="h-10 w-10" />
              </div>
              <h3 className="text-2xl font-black text-emerald-700">
                Venda Aprovada!
              </h3>
              <p className="mt-1 text-sm font-semibold text-slate-600">
                Cartão de <strong className="text-slate-900">{receipt.cardName}</strong>
              </p>
              {receipt.newBalance !== undefined && (
                <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                  <Sparkles className="h-3.5 w-3.5" />
                  Novo saldo: {formatBRL(receipt.newBalance)}
                </p>
              )}
              {receipt.chipSynced && (
                <p className="mt-1 text-[11px] font-medium text-teal-600">
                  Chip NTAG215 atualizado com sucesso!
                </p>
              )}
            </div>

            {/* Cupom fiscal lúdico */}
            <div className="my-5 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 font-mono text-xs">
              {settings.logo_data_url && (
                <div className="mb-2 flex justify-center">
                  <StoreLogoBox settings={settings} size="md" />
                </div>
              )}
              <div className="mb-2 flex items-center justify-between border-b border-dashed border-slate-300 pb-2 font-bold text-slate-700">
                <span className="flex items-center gap-1 truncate">
                  <Receipt className="h-4 w-4 shrink-0" />{" "}
                  {settings.store_name.toUpperCase()}
                </span>
                <span className="shrink-0">
                  {new Date(receipt.timestamp).toLocaleTimeString("pt-BR", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
              <ul className="space-y-1.5 max-h-44 overflow-y-auto">
                {receipt.items.map((item, i) => (
                  <li key={i} className="flex justify-between gap-2 text-slate-700">
                    <span className="truncate">
                      {item.quantity}x {item.product_name}
                    </span>
                    <span className="shrink-0 font-bold">
                      {formatBRL(item.subtotal)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex justify-between border-t border-dashed border-slate-300 pt-2 text-sm font-black text-slate-900">
                <span>TOTAL PAGO</span>
                <span>{formatBRL(receipt.total)}</span>
              </div>
              {settings.receipt_footer && (
                <p className="mt-2.5 border-t border-dashed border-slate-200 pt-2 text-center text-[11px] text-slate-500">
                  {settings.receipt_footer}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setReceipt(null);
                focusScanner();
              }}
              className="w-full rounded-2xl bg-emerald-600 py-3.5 text-base font-extrabold text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-700"
            >
              Nova Venda
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

