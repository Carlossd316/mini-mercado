"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Barcode,
  Bluetooth,
  CheckCircle2,
  CreditCard,
  Maximize2,
  Minimize2,
  Minus,
  Nfc,
  Palette,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Shuffle,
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
  generateUniqueBarcode,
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
import { useThermalPrinter, type PrinterMode } from "@/hooks/useThermalPrinter";
import {
  generateFictionalFiscalCodes,
  type ThermalReceiptData,
} from "@/lib/escpos";
import { isDarkColor } from "@/lib/storeSettings";
import { NfcFallbackSelector } from "@/components/NfcFallbackSelector";
import { StoreLogoBox } from "@/components/StoreLogoBox";
import { ThermalReceiptView } from "@/components/ThermalReceiptView";
import { SupabaseBanner } from "@/components/SupabaseBanner";
import type {
  Card,
  CartItem,
  PosItemSummary,
  PosSession,
  Product,
} from "@/types/database";

type BillingMode = "local" | "external";
type EntrySetupStep = "choose_mode" | "show_pairing_code" | "ready";

interface ReceiptData extends ThermalReceiptData {
  chipSynced?: boolean;
}

const SESSION_STORAGE_KEY = "mini_mercado_pos_session_id";

export default function CaixaPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // Modo de cobrança escolhido apenas na entrada do Caixa
  const [setupStep, setSetupStep] = useState<EntrySetupStep>("choose_mode");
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
  const cartListRef = useRef<HTMLUListElement | null>(null);
  const cartItemRefs = useRef<Record<string, HTMLLIElement | null>>({});
  const [mobilePanel, setMobilePanel] = useState<"cart" | "catalog">("cart");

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

  // Comprovante & Impressora Térmica 58mm
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [printerModalOpen, setPrinterModalOpen] = useState(false);
  const [testPrintReceipt, setTestPrintReceipt] = useState<ThermalReceiptData | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const printer = useThermalPrinter();

  // Controle de Tela Cheia real (Fullscreen API) para Tablet / Desktop
  const enterFullscreen = useCallback(async () => {
    if (typeof document === "undefined") return;
    try {
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (!document.fullscreenElement) {
        if (el.requestFullscreen) {
          await el.requestFullscreen();
        } else if (el.webkitRequestFullscreen) {
          await el.webkitRequestFullscreen();
        }
      }
    } catch {
      // Alguns navegadores (ex: iOS Safari) ignoram requestFullscreen silenciosamente
    }
  }, []);

  const exitFullscreen = useCallback(async () => {
    if (typeof document === "undefined") return;
    try {
      const doc = document as Document & {
        webkitExitFullscreen?: () => Promise<void>;
      };
      if (document.fullscreenElement) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      }
    } catch {}
  }, []);

  const toggleFullscreen = useCallback(() => {
    playTapSound();
    if (isFullscreen) {
      exitFullscreen();
    } else {
      enterFullscreen();
    }
  }, [isFullscreen, enterFullscreen, exitFullscreen]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
    };
  }, []);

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
      setupStep !== "ready" ||
      quickRegisterOpen ||
      localPayOpen ||
      externalPayModal !== null ||
      receipt !== null ||
      printerModalOpen
    ) {
      return;
    }
    barcodeInputRef.current?.focus();
  }, [setupStep, quickRegisterOpen, localPayOpen, externalPayModal, receipt, printerModalOpen]);

  useEffect(() => {
    focusScanner();
  }, [focusScanner]);

  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (
        setupStep !== "ready" ||
        quickRegisterOpen ||
        localPayOpen ||
        externalPayModal !== null ||
        receipt !== null ||
        printerModalOpen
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
  }, [setupStep, quickRegisterOpen, localPayOpen, externalPayModal, receipt, printerModalOpen]);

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
      // Adiciona no final como fita de cupom de supermercado real
      return [...prev, { product, quantity: 1 }];
    });
  }, []);

  // Rola automaticamente a lista de itens do carrinho conforme novos itens são passados
  useEffect(() => {
    if (!lastScannedItem) return;
    const itemEl = cartItemRefs.current[lastScannedItem.product.id];
    if (itemEl) {
      itemEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else if (cartListRef.current) {
      cartListRef.current.scrollTo({
        top: cartListRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [lastScannedItem, cart.length]);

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

  // Leitura do código de barras (SEM <form> submit para o Chrome nunca achar que é cartão de crédito!)
  const processBarcodeScan = async () => {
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

  const handleChooseEntryMode = (mode: BillingMode) => {
    playTapSound();
    setBillingMode(mode);
    if (mode === "local") {
      enterFullscreen();
      setSetupStep("ready");
      return;
    }
    setSetupStep("show_pairing_code");
    if (!session) {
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
            const nowIso = new Date().toISOString();
            const fiscalCodes = generateFictionalFiscalCodes(nowIso);
            printer.clearMessages();
            setReceipt({
              saleId,
              receiptNumber: fiscalCodes.receiptNumber,
              accessKey: fiscalCodes.accessKey,
              cardName: updated.last_card_name || "Cliente NFC",
              newBalance: resolvedBalance,
              total,
              items: itemsSummary,
              timestamp: nowIso,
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

      const nowIso = new Date().toISOString();
      const fiscalCodes = generateFictionalFiscalCodes(nowIso);
      printer.clearMessages();
      setReceipt({
        saleId,
        receiptNumber: fiscalCodes.receiptNumber,
        accessKey: fiscalCodes.accessKey,
        cardName: result.card.holder_name,
        newBalance: result.newBalance,
        total,
        items: itemsSummary,
        timestamp: nowIso,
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

  // Dispara impressão térmica 58mm (BLE direto, RawBT Android ou Sistema)
  const triggerThermalPrint = useCallback(
    async (targetReceipt: ThermalReceiptData, overrideMode?: PrinterMode) => {
      const effectiveMode = overrideMode ?? printer.mode;
      if (effectiveMode === "system" && typeof document !== "undefined") {
        document.body.classList.add("printing-thermal-receipt");
        const cleanup = () => {
          document.body.classList.remove("printing-thermal-receipt");
        };
        window.addEventListener("afterprint", cleanup, { once: true });
        await printer.printReceipt(targetReceipt, settings, effectiveMode);
        setTimeout(cleanup, 2000);
        return;
      }
      await printer.printReceipt(targetReceipt, settings, effectiveMode);
    },
    [printer, settings]
  );

  const handleTestPrint = async () => {
    const nowIso = new Date().toISOString();
    const codes = generateFictionalFiscalCodes(nowIso);
    const sample: ThermalReceiptData = {
      saleId: "teste",
      receiptNumber: codes.receiptNumber,
      accessKey: codes.accessKey,
      cardName: "Cliente Teste",
      newBalance: 42.5,
      total: 7.5,
      items: [
        {
          product_id: null,
          product_name: "Leite Integral 1L",
          quantity: 1,
          unit_price: 5.5,
          subtotal: 5.5,
        },
        {
          product_id: null,
          product_name: "Maca Gala (Teste)",
          quantity: 1,
          unit_price: 2.0,
          subtotal: 2.0,
        },
      ],
      timestamp: nowIso,
    };
    setTestPrintReceipt(sample);
    if (printer.mode === "system") {
      await new Promise((r) => setTimeout(r, 150));
    }
    await triggerThermalPrint(sample);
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

  const activePrintReceipt = receipt ?? testPrintReceipt;

  // TELA DE ENTRADA DO CAIXA (escolhe Mesmo Aparelho ou Outra Máquina + mostra código só aqui)
  if (setupStep !== "ready") {
    return (
      <div
        style={{ backgroundColor: settings.background_color }}
        className="flex min-h-[100dvh] w-full flex-col items-center justify-center p-4"
      >
        <div className="w-full max-w-xl">
          <div className="mb-4 flex items-center justify-between">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-extrabold text-slate-700 shadow-sm transition hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar ao Início
            </Link>
            <Link
              href="/personalizar"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 shadow-sm hover:bg-slate-50"
            >
              <Palette className="h-4 w-4" />
              Personalizar
            </Link>
          </div>

          <div
            style={{ backgroundColor: settings.card_surface_color }}
            className="overflow-hidden rounded-[2rem] border border-slate-200/90 shadow-xl"
          >
            {/* Topo com a identidade do mercadinho */}
            <div
              style={{
                background: `linear-gradient(135deg, ${settings.primary_color} 0%, ${settings.secondary_color} 150%)`,
                color: primaryIsDark ? "#ffffff" : "#0f172a",
              }}
              className="flex flex-col items-center px-6 py-6 text-center"
            >
              <div className="mb-3 w-40">
                <StoreLogoBox
                  settings={settings}
                  size="md"
                  className="!h-16 !w-full"
                />
              </div>
              <h1 className="text-xl font-black sm:text-2xl">
                {settings.store_name}
              </h1>
              <p className="mt-0.5 text-xs font-semibold opacity-85">
                {setupStep === "choose_mode"
                  ? "Antes de abrir o Caixa, escolha como serão feitas as cobranças:"
                  : "Pareie a Maquininha de Cartão com o código abaixo:"}
              </p>
            </div>

            {setupStep === "choose_mode" ? (
              <div className="p-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Opção 1: Mesmo Aparelho */}
                  <button
                    type="button"
                    onClick={() => handleChooseEntryMode("local")}
                    className="group flex flex-col items-center rounded-3xl border-2 border-slate-200 bg-slate-50/70 p-6 text-center transition hover:-translate-y-0.5 hover:border-emerald-500 hover:bg-emerald-50/40 hover:shadow-md active:scale-[0.98]"
                  >
                    <div
                      style={{
                        backgroundColor: settings.primary_color,
                        color: primaryIsDark ? "#ffffff" : "#0f172a",
                      }}
                      className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl shadow-md transition-transform group-hover:scale-105"
                    >
                      <CreditCard className="h-8 w-8" />
                    </div>
                    <h2 className="text-base font-black text-slate-900">
                      Neste Mesmo Aparelho
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                      Passe os produtos e cobre o cartão NFC ou manual direto aqui nesta tela.
                    </p>
                  </button>

                  {/* Opção 2: Outra Máquina (Maquininha Externa) */}
                  <button
                    type="button"
                    onClick={() => handleChooseEntryMode("external")}
                    className="group flex flex-col items-center rounded-3xl border-2 border-slate-200 bg-slate-50/70 p-6 text-center transition hover:-translate-y-0.5 hover:border-blue-500 hover:bg-blue-50/40 hover:shadow-md active:scale-[0.98]"
                  >
                    <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-md transition-transform group-hover:scale-105">
                      <Smartphone className="h-8 w-8" />
                    </div>
                    <h2 className="text-base font-black text-slate-900">
                      Em Outra Máquina
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                      Gera o código de 4 dígitos para conectar um celular como Maquininha NFC.
                    </p>
                  </button>
                </div>

                <p className="mt-5 text-center text-[11px] font-medium text-slate-400">
                  Depois de entrar, a tela de venda fica limpa e travada no modo escolhido. Para trocar, basta sair e entrar novamente.
                </p>
              </div>
            ) : (
              <div className="p-6 text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-extrabold text-blue-700">
                  {realtimeConnected ? (
                    <>
                      <Wifi className="h-3.5 w-3.5 text-emerald-600" />
                      Realtime Online • Pronto para parear
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-3.5 w-3.5 text-amber-600" />
                      Conectando Realtime...
                    </>
                  )}
                </span>

                <p className="mt-4 text-xs font-bold uppercase tracking-widest text-slate-500">
                  Código de Pareamento da Maquininha
                </p>

                <div className="my-3 inline-flex items-center justify-center rounded-3xl border-2 border-blue-200 bg-blue-50/70 px-8 py-4 font-mono text-5xl font-black tracking-[0.3em] text-blue-800 shadow-inner">
                  {creatingSession ? "...." : session?.pairing_code ?? "----"}
                </div>

                <p className="mx-auto max-w-sm text-xs text-slate-500">
                  Abra a <strong>Maquininha de Cartão</strong> no outro aparelho, digite esse código de 4 dígitos e depois toque no botão abaixo para abrir a tela de vendas.
                </p>

                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => createOrRestoreSession(true)}
                    disabled={creatingSession}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-100"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${creatingSession ? "animate-spin" : ""}`}
                    />
                    Gerar outro código
                  </button>
                </div>

                <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => setSetupStep("choose_mode")}
                    className="rounded-2xl border border-slate-200 bg-slate-50 px-5 py-3.5 text-sm font-bold text-slate-600 hover:bg-slate-100"
                  >
                    ← Voltar
                  </button>
                  <button
                    type="button"
                    disabled={creatingSession || !session}
                    onClick={() => {
                      playApprovedSound();
                      enterFullscreen();
                      setSetupStep("ready");
                    }}
                    style={{
                      backgroundColor: settings.checkout_button_color,
                      color: checkoutIsDark ? "#ffffff" : "#0f172a",
                    }}
                    className="flex-1 rounded-2xl px-6 py-3.5 text-base font-black shadow-lg transition hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
                  >
                    Abrir Frente de Caixa →
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
    <div
      style={{ backgroundColor: settings.background_color }}
      className="no-print flex h-[100dvh] w-full flex-col overflow-hidden transition-colors duration-200"
    >
      {/* Cabeçalho compacto e limpo fixo do PDV (sem seletor de modo nem barra de código) */}
      <header
        style={{
          backgroundColor:
            settings.header_style === "solid"
              ? settings.primary_color
              : "rgba(255,255,255,0.96)",
          color: headerIsDark ? "#ffffff" : "#0f172a",
        }}
        className="shrink-0 z-30 border-b border-black/10 backdrop-blur-md shadow-sm"
      >
        <div className="flex w-full items-center justify-between gap-2 px-3 py-2 sm:px-5 sm:py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/"
              onClick={() => exitFullscreen()}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                headerIsDark
                  ? "border-white/20 bg-white/10 text-white hover:bg-white/20"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-200"
              }`}
              title="Sair do Caixa"
            >
              <ArrowLeft className="h-4 w-4 sm:h-5 sm:w-5" />
            </Link>
            <StoreLogoBox settings={settings} size="sm" className="shrink-0 !h-9 !w-9" />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-extrabold leading-tight sm:text-lg">
                {settings.store_name}
              </h1>
              <p
                className={`hidden truncate text-[11px] font-medium sm:block ${
                  headerIsDark ? "text-white/80" : "text-slate-500"
                }`}
              >
                {settings.store_subtitle}
              </p>
            </div>
          </div>

          {/* Ações limpas no cabeçalho: Tela Cheia, Impressora e Personalizar */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={toggleFullscreen}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition sm:px-3 ${
                headerIsDark
                  ? "bg-white/15 text-white hover:bg-white/25"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
              title={isFullscreen ? "Sair da Tela Cheia" : "Entrar em Tela Cheia"}
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
              <span className="hidden md:inline">
                {isFullscreen ? "Sair Tela Cheia" : "Tela Cheia"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                playTapSound();
                printer.clearMessages();
                setPrinterModalOpen(true);
              }}
              className={`relative inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition sm:px-3 ${
                headerIsDark
                  ? "bg-white/15 text-white hover:bg-white/25"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
              title="Configurar Impressora Bluetooth 58mm"
            >
              <Printer className="h-4 w-4" />
              <span className="hidden sm:inline">
                {printer.connectedName ? "58mm BT" : "Impressora"}
              </span>
              {printer.connectedName && (
                <span className="h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-white/50" />
              )}
            </button>

            <Link
              href="/personalizar"
              onClick={() => exitFullscreen()}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition sm:px-3 ${
                headerIsDark
                  ? "bg-white/15 text-white hover:bg-white/25"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
              title="Personalizar Logo e Cores do Caixa"
            >
              <Palette className="h-4 w-4" />
              <span className="hidden sm:inline">Personalizar</span>
            </Link>
          </div>
        </div>
      </header>

      {/* ÁREA PRINCIPAL 100% TELA CHEIA (SEM SCROLL GLOBAL E SEM MARGENS LATERAIS) */}
      <main className="flex w-full flex-1 min-h-0 flex-col overflow-hidden px-3 py-2.5 sm:px-5 sm:py-3">
        <SupabaseBanner />

        <div className="flex flex-1 min-h-0 flex-col gap-2.5 overflow-hidden md:grid md:grid-cols-12 md:gap-4">
          {/* COLUNA ESQUERDA: Painel da Logo + Scanner + Catálogo Rápido */}
          <div
            className={`flex flex-col gap-2.5 overflow-hidden md:col-span-7 md:h-full md:min-h-0 md:gap-3 ${
              mobilePanel === "catalog" && settings.show_quick_catalog
                ? "flex-1 min-h-0"
                : "shrink-0"
            }`}
          >
            {/* PAINEL REAL DE SUPERMERCADO: Espaço dedicado para Logo + Visor Digital */}
            {settings.show_logo_banner && (
              <section
                style={{
                  background: `linear-gradient(135deg, ${settings.secondary_color} 0%, ${settings.primary_color} 155%)`,
                  color: bannerIsDark ? "#ffffff" : "#0f172a",
                }}
                className="relative shrink-0 overflow-hidden rounded-2xl p-2.5 shadow-md sm:rounded-3xl sm:p-4"
              >
                <div className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full bg-white/10 blur-2xl" />
                <div className="relative grid grid-cols-12 items-center gap-3 sm:gap-4">
                  {/* Moldura bem encaixada da Logo do Mercadinho */}
                  <div className="col-span-4 sm:col-span-5">
                    {settings.logo_data_url ? (
                      <StoreLogoBox
                        settings={settings}
                        size="lg"
                        className="!h-16 !p-1.5 sm:!h-24 sm:!p-2.5 lg:!h-28"
                      />
                    ) : (
                      <Link
                        href="/personalizar"
                        className="group block transition hover:scale-[1.01]"
                        title="Clique para adicionar a logo do seu mercadinho"
                      >
                        <StoreLogoBox
                          settings={settings}
                          size="lg"
                          className="!h-16 !p-1.5 sm:!h-24 sm:!p-2.5 lg:!h-28"
                        />
                      </Link>
                    )}
                  </div>

                  {/* Visor Digital de Supermercado (Último Item ou Caixa Livre) */}
                  <div className="col-span-8 min-w-0 sm:col-span-7">
                    {lastScannedItem ? (
                      <div key={lastScannedItem.key} className="space-y-0.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider sm:text-[10px]">
                          <Sparkles className="h-3 w-3" />
                          Último item
                        </span>
                        <p className="truncate text-sm font-black sm:text-xl">
                          {lastScannedItem.product.name}
                        </p>
                        <p className="hidden font-mono text-[11px] opacity-80 sm:block">
                          {lastScannedItem.product.barcode} •{" "}
                          {lastScannedItem.product.category}
                        </p>
                        <p className="font-mono text-2xl font-black leading-none tracking-tight sm:text-3xl lg:text-4xl">
                          {formatBRL(lastScannedItem.product.price)}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/25 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider sm:text-[10px]">
                          ● Caixa Aberto
                        </span>
                        <p className="line-clamp-2 text-sm font-black leading-tight sm:text-xl lg:text-2xl">
                          {settings.welcome_message}
                        </p>
                        <p className="hidden truncate text-xs opacity-80 sm:block">
                          {settings.store_name} • {settings.store_subtitle}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Input do Leitor de Código de Barras (sempre fixo e acessível) */}
            <section
              style={{ backgroundColor: settings.card_surface_color }}
              className="shrink-0 rounded-2xl border border-slate-200/90 p-2.5 shadow-sm sm:rounded-3xl sm:p-4"
            >
              <div className="mb-1.5 hidden items-center justify-between sm:flex">
                <label
                  htmlFor="barcode-scanner-input"
                  className="flex items-center gap-2 text-xs font-bold text-slate-800 sm:text-sm"
                >
                  <Barcode
                    className="h-4 w-4 sm:h-5 sm:w-5"
                    style={{ color: settings.primary_color }}
                  />
                  Leitor de Código de Barras (USB / Bluetooth HID)
                </label>
                <span
                  style={{
                    backgroundColor: `${settings.primary_color}18`,
                    color: settings.primary_color,
                  }}
                  className="rounded-full px-2.5 py-0.5 text-[10px] font-bold"
                >
                  Auto-foco ativo
                </span>
              </div>

              <div role="search" className="flex gap-2">
                <input
                  id="barcode-scanner-input"
                  name="product_sku_lookup"
                  ref={barcodeInputRef}
                  type="search"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      processBarcodeScan();
                    }
                  }}
                  placeholder="Bipe o código de barras ou digite + Enter..."
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  enterKeyHint="search"
                  data-lpignore="true"
                  data-form-type="other"
                  style={{ borderColor: `${settings.primary_color}55` }}
                  className="w-full rounded-xl border-2 bg-slate-50/60 px-3 py-2 font-mono text-sm font-bold text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:bg-white focus:outline-none sm:rounded-2xl sm:px-4 sm:py-2.5 sm:text-base [&::-webkit-search-cancel-button]:hidden"
                />
                <button
                  type="button"
                  onClick={processBarcodeScan}
                  style={{
                    backgroundColor: settings.primary_color,
                    color: primaryIsDark ? "#ffffff" : "#0f172a",
                  }}
                  className="shrink-0 rounded-xl px-4 py-2 text-xs font-extrabold shadow-sm transition hover:brightness-110 active:scale-95 sm:rounded-2xl sm:px-5 sm:text-sm"
                >
                  Passar
                </button>
              </div>

              {/* Alerta de código não cadastrado */}
              {unknownBarcode && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2">
                  <div className="flex items-center gap-2 text-xs text-amber-900">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      Não cadastrado:{" "}
                      <code className="rounded bg-amber-100 px-1 py-0.5 font-mono font-bold">
                        {unknownBarcode}
                      </code>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={openQuickRegister}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-sm hover:bg-amber-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Cadastrar agora
                    </button>
                    <button
                      type="button"
                      onClick={() => setUnknownBarcode(null)}
                      className="rounded-lg p-1 text-amber-700 hover:bg-amber-100"
                    >
                      <X className="h-3.5 w-3.5" />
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
                  className="animate-scan-flash mt-2.5 flex items-center justify-between rounded-xl border-2 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p
                      style={{ color: settings.accent_color }}
                      className="text-[10px] font-bold uppercase tracking-wider"
                    >
                      Último item passado
                    </p>
                    <p className="truncate text-sm font-extrabold text-slate-900 sm:text-base">
                      {lastScannedItem.product.name}
                    </p>
                  </div>
                  <p
                    style={{ color: settings.accent_color }}
                    className="shrink-0 pl-2 text-lg font-black sm:text-xl"
                  >
                    {formatBRL(lastScannedItem.product.price)}
                  </p>
                </div>
              )}
            </section>

            {/* Alternador Mobile (< md) entre Carrinho e Catálogo Rápido */}
            {settings.show_quick_catalog && (
              <div className="grid shrink-0 grid-cols-2 gap-1.5 rounded-xl bg-black/5 p-1 md:hidden">
                <button
                  type="button"
                  onClick={() => setMobilePanel("cart")}
                  style={
                    mobilePanel === "cart"
                      ? {
                          backgroundColor: settings.primary_color,
                          color: primaryIsDark ? "#ffffff" : "#0f172a",
                        }
                      : undefined
                  }
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-extrabold transition ${
                    mobilePanel === "cart"
                      ? "shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  <ShoppingCart className="h-3.5 w-3.5" />
                  Itens ({cartItemsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setMobilePanel("catalog")}
                  style={
                    mobilePanel === "catalog"
                      ? {
                          backgroundColor: settings.primary_color,
                          color: primaryIsDark ? "#ffffff" : "#0f172a",
                        }
                      : undefined
                  }
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-extrabold transition ${
                    mobilePanel === "catalog"
                      ? "shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  Produtos Rápidos
                </button>
              </div>
            )}

            {/* Busca Manual / Atalho de Produtos (scroll interno próprio!) */}
            {settings.show_quick_catalog && (
              <section
                style={{ backgroundColor: settings.card_surface_color }}
                className={`${
                  mobilePanel === "catalog" ? "flex flex-1" : "hidden"
                } min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200/90 p-3 shadow-sm sm:rounded-3xl sm:p-4 md:flex md:flex-1`}
              >
                <div className="mb-2.5 flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <h2 className="flex items-center gap-2 text-xs font-bold text-slate-800 sm:text-sm">
                    <ShoppingBag
                      className="h-4 w-4"
                      style={{ color: settings.primary_color }}
                    />
                    Produtos Rápidos
                  </h2>
                  <div className="relative sm:w-56">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar por nome ou código..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs font-medium text-slate-800 focus:border-slate-400 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto pr-1">
                  {loadingData ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      Carregando catálogo de produtos...
                    </div>
                  ) : filteredProducts.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 py-6 text-center">
                      <p className="text-xs font-medium text-slate-500">
                        Nenhum produto encontrado.
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Cadastre produtos no Painel Banco &amp; Configurações.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {filteredProducts.map((product) => (
                        <button
                          key={product.id}
                          type="button"
                          onClick={() => {
                            addToCart(product);
                            focusScanner();
                          }}
                          className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-left transition hover:border-slate-400 hover:bg-white active:scale-[0.98]"
                        >
                          <div>
                            <span className="inline-block rounded bg-white px-1.5 py-0.5 text-[9px] font-semibold text-slate-500 border border-slate-100">
                              {product.category}
                            </span>
                            <p className="mt-1 line-clamp-2 text-xs font-bold leading-snug text-slate-800">
                              {product.name}
                            </p>
                          </div>
                          <div className="mt-1.5 flex items-center justify-between">
                            <span
                              style={{ color: settings.accent_color }}
                              className="text-xs font-extrabold sm:text-sm"
                            >
                              {formatBRL(product.price)}
                            </span>
                            <span
                              style={{
                                backgroundColor: settings.primary_color,
                                color: primaryIsDark ? "#ffffff" : "#0f172a",
                              }}
                              className="flex h-5 w-5 items-center justify-center rounded-md sm:h-6 sm:w-6"
                            >
                              <Plus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Barra compacta de total no rodapé do Catálogo no celular */}
                {cart.length > 0 && (
                  <div className="mt-2 flex shrink-0 items-center justify-between gap-2 border-t border-slate-100 pt-2 md:hidden">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-slate-400">
                        Total ({cartItemsCount})
                      </p>
                      <p
                        style={{ color: settings.accent_color }}
                        className="text-lg font-black leading-none"
                      >
                        {formatBRL(cartTotal)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMobilePanel("cart")}
                      style={{
                        backgroundColor: settings.checkout_button_color,
                        color: checkoutIsDark ? "#ffffff" : "#0f172a",
                      }}
                      className="rounded-xl px-4 py-2 text-xs font-extrabold shadow-sm"
                    >
                      Ver Cupom &amp; Pagar →
                    </button>
                  </div>
                )}
              </section>
            )}
          </div>

          {/* COLUNA DIREITA: Cupom / Carrinho com ROLAGEM EXCLUSIVA DOS ITENS + Rodapé Fixo */}
          <div
            className={`${
              mobilePanel === "cart" || !settings.show_quick_catalog
                ? "flex flex-1"
                : "hidden"
            } min-h-0 flex-col overflow-hidden md:col-span-5 md:flex md:h-full`}
          >
            <section
              style={{ backgroundColor: settings.card_surface_color }}
              className="flex h-full flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200/90 p-3 shadow-md sm:rounded-3xl sm:p-4"
            >
              {/* Cabeçalho do Carrinho (fixo) */}
              <div className="mb-2.5 flex shrink-0 items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <div
                    style={{
                      backgroundColor: `${settings.primary_color}18`,
                      color: settings.primary_color,
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-xl sm:h-9 sm:w-9"
                  >
                    <ShoppingCart className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 sm:text-base">
                      Cupom / Itens da Compra
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {cartItemsCount}{" "}
                      {cartItemsCount === 1 ? "item" : "itens"}
                    </p>
                  </div>
                </div>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={clearCart}
                    className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Limpar
                  </button>
                )}
              </div>

              {/* ÁREA ROLÁVEL EXCLUSIVA DOS ITENS (desce automaticamente ao bipar!) */}
              <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                {cart.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
                    <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 sm:h-14 sm:w-14">
                      <Barcode className="h-6 w-6 sm:h-7 sm:w-7" />
                    </div>
                    <p className="text-xs font-bold text-slate-600 sm:text-sm">
                      {settings.welcome_message}
                    </p>
                    <p className="mt-1 max-w-xs text-[11px] text-slate-400">
                      Bipe um código de barras ou toque em um produto para adicionar ao cupom.
                    </p>
                  </div>
                ) : (
                  <ul
                    ref={cartListRef}
                    className="flex-1 min-h-0 space-y-2 overflow-y-auto pr-1 scroll-smooth"
                  >
                    {cart.map((item, idx) => {
                      const isLatest =
                        lastScannedItem?.product.id === item.product.id;
                      return (
                        <li
                          key={item.product.id}
                          ref={(el) => {
                            cartItemRefs.current[item.product.id] = el;
                          }}
                          style={
                            isLatest
                              ? {
                                  borderColor: `${settings.accent_color}66`,
                                  backgroundColor: `${settings.accent_color}12`,
                                }
                              : undefined
                          }
                          className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 transition sm:rounded-2xl sm:p-3 ${
                            isLatest ? "" : "border-slate-100 bg-slate-50/70"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-slate-900 sm:text-sm">
                              <span className="mr-1.5 font-mono text-[10px] font-semibold text-slate-400">
                                {String(idx + 1).padStart(2, "0")}
                              </span>
                              {item.product.name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatBRL(item.product.price)} cada
                            </p>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateCartQuantity(item.product.id, -1)
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 active:scale-95 sm:h-8 sm:w-8 sm:rounded-xl"
                              aria-label="Diminuir quantidade"
                            >
                              <Minus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                            </button>
                            <span className="w-6 text-center text-xs font-extrabold text-slate-900 sm:w-7 sm:text-sm">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateCartQuantity(item.product.id, 1)
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 active:scale-95 sm:h-8 sm:w-8 sm:rounded-xl"
                              aria-label="Aumentar quantidade"
                            >
                              <Plus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                            </button>
                          </div>

                          <div className="w-16 text-right sm:w-20">
                            <p className="text-xs font-extrabold text-slate-900 sm:text-sm">
                              {formatBRL(item.product.price * item.quantity)}
                            </p>
                            <button
                              type="button"
                              onClick={() => removeFromCart(item.product.id)}
                              className="text-[10px] font-medium text-rose-500 hover:underline sm:text-[11px]"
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

              {/* Total + Botão Finalizar Venda (SEMPRE FIXO NO RODAPÉ) */}
              <div className="mt-2.5 shrink-0 border-t border-slate-200 pt-2.5 sm:mt-3 sm:pt-3">
                <div className="mb-2.5 flex items-baseline justify-between sm:mb-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 sm:text-sm">
                    Total a Pagar
                  </span>
                  <span
                    style={{ color: settings.accent_color }}
                    className="text-2xl font-black tracking-tight sm:text-3xl lg:text-4xl"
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
                  className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-extrabold shadow-lg transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 sm:rounded-2xl sm:py-3.5 sm:text-base ${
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
                      FINALIZAR VENDA (MAQUININHA)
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
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    required
                    value={unknownBarcode}
                    onChange={(e) => setUnknownBarcode(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm font-bold text-slate-900 focus:border-teal-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setUnknownBarcode(
                        generateUniqueBarcode(
                          products.map((p) => p.barcode),
                          "ean13"
                        )
                      );
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-teal-700"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    Aleatório
                  </button>
                </div>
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

      {/* MODAL 4: Venda Aprovada + Pergunta "Deseja Imprimir a Nota?" */}
      {receipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-4">
          <div className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
            {/* Cabeçalho de aprovação */}
            <div className="shrink-0 border-b border-slate-100 bg-emerald-50/70 px-5 py-4 text-center">
              <div className="mx-auto mb-1.5 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <h3 className="text-xl font-black text-emerald-700">
                Venda Aprovada!
              </h3>
              <p className="text-xs font-semibold text-slate-600">
                Cartão de{" "}
                <strong className="text-slate-900">{receipt.cardName}</strong>
                {receipt.newBalance !== undefined && (
                  <>
                    {" "}
                    • Novo saldo:{" "}
                    <strong className="text-emerald-700">
                      {formatBRL(receipt.newBalance)}
                    </strong>
                  </>
                )}
              </p>
              {receipt.chipSynced && (
                <p className="mt-0.5 text-[11px] font-medium text-teal-600">
                  Chip NTAG215 atualizado com sucesso!
                </p>
              )}
            </div>

            {/* Prévia rolável do Cupom Fiscal Fictício 58mm com Logo + QR Code */}
            <div className="flex-1 overflow-y-auto bg-slate-100/80 px-4 py-3">
              <ThermalReceiptView receipt={receipt} settings={settings} />
            </div>

            {/* Pergunta de Impressão + Ações */}
            <div className="shrink-0 border-t border-slate-200 bg-white p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-sm font-extrabold text-slate-900">
                  Deseja imprimir a nota fiscal?
                </p>
                <button
                  type="button"
                  onClick={() => setPrinterModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-200"
                >
                  <Bluetooth className="h-3 w-3 text-blue-600" />
                  {printer.mode === "android_native"
                    ? printer.selectedNativePrinter?.name || "Bluetooth Nativo"
                    : printer.mode === "bluetooth"
                    ? printer.connectedName || "BT 58mm"
                    : printer.mode === "bluetoothprint"
                    ? "Bluetooth Print"
                    : printer.mode === "rawbt"
                    ? "RawBT"
                    : "Sistema 58mm"}
                </button>
              </div>

              {printer.statusMessage && (
                <p className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-center text-xs font-bold text-emerald-800">
                  {printer.statusMessage}
                </p>
              )}
              {printer.errorMessage && (
                <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700">
                  {printer.errorMessage}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setReceipt(null);
                    printer.clearMessages();
                    focusScanner();
                  }}
                  className="rounded-2xl border-2 border-slate-200 bg-slate-50 py-3 text-sm font-extrabold text-slate-700 transition hover:bg-slate-100 active:scale-[0.98]"
                >
                  Não imprimir
                </button>

                <button
                  type="button"
                  disabled={printer.printing}
                  onClick={() => triggerThermalPrint(receipt)}
                  style={{
                    backgroundColor: settings.checkout_button_color,
                    color: checkoutIsDark ? "#ffffff" : "#0f172a",
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-black shadow-lg transition hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
                >
                  <Printer className="h-5 w-5" />
                  {printer.printing ? "Imprimindo..." : "Imprimir Nota"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: Configuração da Impressora Térmica 58mm Bluetooth (58M-BT) */}
      {printerModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-100 text-blue-700">
                  <Printer className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Impressora Térmica 58mm
                  </h3>
                  <p className="text-xs text-slate-500">
                    Compatível com 58M-BT (Bluetooth / ESC-POS)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPrinterModalOpen(false)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Seleção do modo de conexão */}
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Modo de Impressão Automática
              </p>

              {/* MODO NATIVO DO APK ANDROID (Bluetooth Clássico SPP silencioso!) */}
              {printer.isAndroidApp && (
                <div
                  className={`w-full rounded-2xl border-2 p-3.5 text-left transition ${
                    printer.mode === "android_native"
                      ? "border-emerald-500 bg-emerald-50/80"
                      : "border-slate-200 bg-slate-50/60"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      printer.setMode("android_native");
                      printer.refreshPairedPrinters();
                    }}
                    className="w-full text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-black text-emerald-900">
                        <Bluetooth className="h-4 w-4 text-emerald-600" />
                        App Nativo — Bluetooth Direto (Silencioso)
                      </span>
                      <span className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        Ativo no APK
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-emerald-800">
                      Imprime direto na KA-1445 em segundo plano com logo + QR Code, sem sair do Supermercado Pi-Du e sem nenhum app extra!
                    </p>
                  </button>

                  {printer.mode === "android_native" && (
                    <div className="mt-3 space-y-2 border-t border-emerald-200/80 pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase text-emerald-900">
                          Impressoras Pareadas no Android:
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={printer.requestNativeBluetoothPermissions}
                            className="rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-emerald-800 border border-emerald-200 hover:bg-emerald-100"
                          >
                            Permissão BT
                          </button>
                          <button
                            type="button"
                            onClick={printer.refreshPairedPrinters}
                            className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-emerald-800 border border-emerald-200 hover:bg-emerald-100"
                          >
                            <RefreshCw className="h-3 w-3" /> Atualizar
                          </button>
                        </div>
                      </div>

                      {printer.pairedPrinters.length === 0 ? (
                        <p className="rounded-xl bg-white p-2.5 text-xs text-slate-600 border border-emerald-100">
                          Nenhum dispositivo encontrado. Pareie a <strong>KA-1445</strong> no Bluetooth do Android, toque em <strong>Permissão BT</strong> e depois em <strong>Atualizar</strong>.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-1.5 max-h-36 overflow-y-auto">
                          {printer.pairedPrinters.map((dev) => {
                            const selected =
                              printer.selectedNativePrinter?.address === dev.address;
                            return (
                              <button
                                key={dev.address}
                                type="button"
                                onClick={() => printer.selectNativePrinter(dev)}
                                className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                                  selected
                                    ? "border-emerald-600 bg-emerald-600 text-white font-extrabold"
                                    : "border-emerald-200 bg-white text-slate-800 hover:bg-emerald-50 font-bold"
                                }`}
                              >
                                <span className="truncate">{dev.name}</span>
                                <span
                                  className={`font-mono text-[10px] ${
                                    selected ? "text-emerald-100" : "text-slate-400"
                                  }`}
                                >
                                  {selected ? "Selecionada ✓" : dev.address}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => printer.setMode("bluetooth")}
                className={`w-full rounded-2xl border-2 p-3 text-left transition ${
                  printer.mode === "bluetooth"
                    ? "border-blue-500 bg-blue-50/70"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                    <Bluetooth className="h-4 w-4 text-blue-600" />
                    Bluetooth Direto (BLE)
                  </span>
                  {printer.connectedName && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                      Conectada
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Imprime direto pelo Chrome (Android/PC) sem precisar de nenhum app extra. Conecte uma vez e os cupons saem automático!
                </p>
              </button>

              <button
                type="button"
                onClick={() => printer.setMode("bluetoothprint")}
                className={`w-full rounded-2xl border-2 p-3 text-left transition ${
                  printer.mode === "bluetoothprint"
                    ? "border-emerald-500 bg-emerald-50/70"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-slate-900">
                    Bluetooth Print (Android — Gratuito)
                  </span>
                  <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    Recomendado SPP
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Envia o cupom (texto, total e QR Code) direto para o app gratuito Bluetooth Print via esquema local, sem precisar do RawBT Premium.
                </p>
              </button>

              <button
                type="button"
                onClick={() => printer.setMode("rawbt")}
                className={`w-full rounded-2xl border-2 p-3 text-left transition ${
                  printer.mode === "rawbt"
                    ? "border-teal-500 bg-teal-50/70"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <span className="text-sm font-extrabold text-slate-900">
                  RawBT (Android — Bluetooth Clássico)
                </span>
                <p className="mt-1 text-xs text-slate-600">
                  Ideal se a sua 58M-BT usar Bluetooth Clássico (SPP) no Android: envia o cupom com logo + QR Code direto para o app gratuito <strong>RawBT</strong> imprimir automático.
                </p>
              </button>

              <button
                type="button"
                onClick={() => printer.setMode("system")}
                className={`w-full rounded-2xl border-2 p-3 text-left transition ${
                  printer.mode === "system"
                    ? "border-violet-500 bg-violet-50/70"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <span className="text-sm font-extrabold text-slate-900">
                  Impressora do Sistema (58mm / Windows / iOS)
                </span>
                <p className="mt-1 text-xs text-slate-600">
                  Usa a impressora pareada no Windows/iOS/Android com layout térmico 58mm já formatado.
                </p>
              </button>
            </div>

            {printer.mode === "bluetooth" && (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={printer.connecting || !printer.btSupported}
                  onClick={printer.connectBluetooth}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3 text-xs font-extrabold text-white shadow-sm hover:bg-blue-700 disabled:opacity-45"
                >
                  <Bluetooth className="h-4 w-4" />
                  {printer.connecting
                    ? "Conectando..."
                    : printer.connectedName
                    ? `Reconectar (${printer.connectedName})`
                    : "Parear Impressora 58M-BT"}
                </button>
                {printer.connectedName && (
                  <button
                    type="button"
                    onClick={printer.disconnectBluetooth}
                    className="rounded-2xl border border-slate-200 px-3.5 py-3 text-xs font-bold text-slate-600 hover:bg-slate-100"
                  >
                    Desconectar
                  </button>
                )}
              </div>
            )}

            {printer.statusMessage && (
              <p className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 text-xs font-bold text-emerald-800">
                {printer.statusMessage}
              </p>
            )}
            {printer.errorMessage && (
              <p className="rounded-xl bg-rose-50 border border-rose-200 p-2.5 text-xs font-semibold text-rose-700">
                {printer.errorMessage}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={printer.printing}
                onClick={handleTestPrint}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs font-extrabold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
              >
                <Printer className="h-4 w-4" />
                {printer.printing ? "Imprimindo..." : "Imprimir Cupom Teste"}
              </button>
              <button
                type="button"
                onClick={() => setPrinterModalOpen(false)}
                className="rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-slate-800"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>

    {/* Folha térmica 58mm exclusiva para impressão do sistema (window.print) */}
    {activePrintReceipt && (
      <div className="thermal-print-only hidden">
        <ThermalReceiptView receipt={activePrintReceipt} settings={settings} />
      </div>
    )}
    </>
  );
}

