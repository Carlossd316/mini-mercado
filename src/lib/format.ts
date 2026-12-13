export function formatBRL(value: number | string | null | undefined): string {
  const num = typeof value === "string" ? parseFloat(value) : Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(safe);
}

export function formatDateTimeBR(iso: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** Normaliza serialNumber da tag NTAG215 ou leitor USB-C RFID para comparação consistente */
export function normalizeNfcUid(uid: string): string {
  return uid.trim().toUpperCase();
}

/** Gera um código de pareamento numérico de 4 dígitos (ex: 7492) */
export function generatePairingCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

/** Gera um código de barras EAN-13 brasileiro (prefixo 789) com dígito verificador válido */
export function generateValidEAN13(): string {
  const prefix = "789";
  let body = prefix;
  for (let i = 0; i < 9; i++) {
    body += Math.floor(Math.random() * 10).toString();
  }
  const checkDigit = calculateEAN13CheckDigit(body);
  return `${body}${checkDigit}`;
}

/** Gera um código numérico curto aleatório de 6 dígitos (fácil de digitar) */
export function generateShortProductCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/** Gera um código aleatório garantindo que não repita códigos já cadastrados */
export function generateUniqueBarcode(
  existingBarcodes: string[],
  mode: "ean13" | "short" = "ean13"
): string {
  const existingSet = new Set(existingBarcodes.map((c) => c.trim()));
  for (let attempt = 0; attempt < 30; attempt++) {
    const candidate =
      mode === "short" ? generateShortProductCode() : generateValidEAN13();
    if (!existingSet.has(candidate)) {
      return candidate;
    }
  }
  return mode === "short" ? generateShortProductCode() : generateValidEAN13();
}

export function calculateEAN13CheckDigit(first12Digits: string): number {
  const digits = first12Digits.replace(/\D/g, "").slice(0, 12);
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const n = parseInt(digits[i], 10);
    sum += i % 2 === 0 ? n : n * 3;
  }
  const mod = sum % 10;
  return mod === 0 ? 0 : 10 - mod;
}

/** Gera um UID simulado realista de 7 bytes (NTAG215) para testes em Desktop/iOS */
export function generateSimulatedNfcUid(): string {
  const bytes = ["04"]; // NXP manufacturer byte for NTAG215
  for (let i = 0; i < 6; i++) {
    bytes.push(
      Math.floor(Math.random() * 256)
        .toString(16)
        .padStart(2, "0")
        .toUpperCase()
    );
  }
  return bytes.join(":");
}

export const CARD_COLORS = [
  { name: "Esmeralda", value: "#0d9488", gradient: "from-teal-500 to-emerald-600" },
  { name: "Azul Royal", value: "#2563eb", gradient: "from-blue-500 to-indigo-600" },
  { name: "Roxo Mágico", value: "#7c3aed", gradient: "from-violet-500 to-purple-700" },
  { name: "Rosa Chiclete", value: "#db2777", gradient: "from-pink-500 to-rose-600" },
  { name: "Laranja Solar", value: "#ea580c", gradient: "from-orange-500 to-amber-600" },
  { name: "Vermelho Turbo", value: "#dc2626", gradient: "from-red-500 to-rose-700" },
  { name: "Grafite Black", value: "#1e293b", gradient: "from-slate-700 to-slate-900" },
  { name: "Verde Limão", value: "#16a34a", gradient: "from-green-500 to-emerald-700" },
];

export const SAMPLE_PRODUCTS: Array<{
  barcode: string;
  name: string;
  price: number;
  category: string;
}> = [
  { barcode: "7891000100103", name: "Leite Integral 1L", price: 5.5, category: "Laticínios" },
  { barcode: "7891000100202", name: "Maçã Gala (Unid.)", price: 2.25, category: "Hortifruti" },
  { barcode: "7891000100301", name: "Biscoito Recheado Chocolate", price: 3.9, category: "Biscoitos" },
  { barcode: "7891000100400", name: "Suco de Laranja Natural 500ml", price: 6.0, category: "Bebidas" },
  { barcode: "7891000100509", name: "Pão de Forma Tradicional", price: 7.5, category: "Padaria" },
  { barcode: "7891000100608", name: "Iogurte de Morango", price: 3.5, category: "Laticínios" },
  { barcode: "7891000100707", name: "Barra de Chocolate ao Leite", price: 5.9, category: "Doces" },
  { barcode: "7891000100806", name: "Banana Prata (Cacho)", price: 4.5, category: "Hortifruti" },
  { barcode: "7891000100905", name: "Achocolatado Caixinha 200ml", price: 2.8, category: "Bebidas" },
  { barcode: "7891000101001", name: "Cereal Matinal Crocante", price: 11.9, category: "Mercearia" },
];

