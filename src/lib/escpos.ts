"use client";

import QRCode from "qrcode";
import type { PosItemSummary } from "@/types/database";
import type { StoreSettings } from "@/lib/storeSettings";

export interface ThermalReceiptData {
  saleId: string | null;
  receiptNumber: string;
  accessKey: string;
  cardName: string;
  newBalance?: number;
  total: number;
  items: PosItemSummary[];
  timestamp: string;
}

const LINE_WIDTH = 32; // Padrão 58mm Font A (32 colunas)

/** Remove acentos para compatibilidade 100% em qualquer firmware 58M-BT / ESC-POS */
export function sanitizeEscPosText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatMoneyPlain(value: number): string {
  return Number(value || 0)
    .toFixed(2)
    .replace(".", ",");
}

/** Gera número de nota fictício (6 dígitos) e chave de acesso estilo NFC-e (44 dígitos) */
export function generateFictionalFiscalCodes(timestampIso: string): {
  receiptNumber: string;
  accessKey: string;
} {
  const d = new Date(timestampIso);
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const num = String(Math.floor(100000 + Math.random() * 900000));
  let randTail = "";
  for (let i = 0; i < 16; i++) {
    randTail += Math.floor(Math.random() * 10).toString();
  }
  const raw44 = `35${yy}${mm}0000000000019965001000${num}1${randTail}`.slice(0, 44);
  const formatted = raw44.replace(/(.{4})/g, "$1 ").trim();
  return {
    receiptNumber: num,
    accessKey: formatted,
  };
}

/** Monta a URL completa do QR Code apontando para a página /obrigado */
export function buildReceiptQrUrl(
  receipt: ThermalReceiptData,
  settings: StoreSettings
): string {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://mini-mercado.vercel.app";
  const itemsCount = receipt.items.reduce((acc, i) => acc + i.quantity, 0);

  const params = new URLSearchParams({
    loja: settings.store_name.slice(0, 40),
    cliente: receipt.cardName.slice(0, 30),
    total: Number(receipt.total).toFixed(2),
    itens: String(itemsCount),
    nota: receipt.receiptNumber,
  });

  return `${origin}/obrigado?${params.toString()}`;
}

function padTwoCols(left: string, right: string, width = LINE_WIDTH): string {
  const l = sanitizeEscPosText(left);
  const r = sanitizeEscPosText(right);
  const maxLeft = Math.max(1, width - r.length - 1);
  const clippedLeft = l.length > maxLeft ? l.slice(0, maxLeft) : l;
  const spaces = Math.max(1, width - clippedLeft.length - r.length);
  return `${clippedLeft}${" ".repeat(spaces)}${r}`;
}

function wrapText(text: string, width = LINE_WIDTH): string[] {
  const clean = sanitizeEscPosText(text);
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      current = w.slice(0, width);
    } else if (current.length + 1 + w.length <= width) {
      current += " " + w;
    } else {
      lines.push(current);
      current = w.slice(0, width);
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Converte um Canvas RGBA em comando ESC/POS Raster Bit Image (GS v 0) */
function canvasToEscPosRaster(
  canvas: HTMLCanvasElement,
  dither: boolean
): Uint8Array {
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new Uint8Array(0);

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  // Luminância por pixel (fundo branco para pixels transparentes)
  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const a = data[i * 4 + 3] / 255;
    const blendedR = r * a + 255 * (1 - a);
    const blendedG = g * a + 255 * (1 - a);
    const blendedB = b * a + 255 * (1 - a);
    gray[i] = 0.299 * blendedR + 0.587 * blendedG + 0.114 * blendedB;
  }

  // Dithering Floyd-Steinberg opcional para logos com degradê/fotos
  if (dither) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const oldVal = gray[idx];
        const newVal = oldVal < 145 ? 0 : 255;
        gray[idx] = newVal;
        const err = oldVal - newVal;
        if (x + 1 < width) gray[idx + 1] += (err * 7) / 16;
        if (y + 1 < height) {
          if (x > 0) gray[idx + width - 1] += (err * 3) / 16;
          gray[idx + width] += (err * 5) / 16;
          if (x + 1 < width) gray[idx + width + 1] += (err * 1) / 16;
        }
      }
    }
  }

  const bytesPerRow = Math.ceil(width / 8);
  const header = new Uint8Array([
    0x1d,
    0x76,
    0x30,
    0x00,
    bytesPerRow & 0xff,
    (bytesPerRow >> 8) & 0xff,
    height & 0xff,
    (height >> 8) & 0xff,
  ]);

  const raster = new Uint8Array(bytesPerRow * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isBlack = gray[y * width + x] < 140;
      if (isBlack) {
        const byteIdx = y * bytesPerRow + (x >> 3);
        raster[byteIdx] |= 0x80 >> (x & 7);
      }
    }
  }

  const out = new Uint8Array(header.length + raster.length);
  out.set(header, 0);
  out.set(raster, header.length);
  return out;
}

async function logoToEscPosRaster(logoDataUrl: string): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onerror = () => resolve(new Uint8Array(0));
    img.onload = () => {
      const maxWidth = 280; // Cabe confortavelmente nos 384px da bobina 58mm
      const maxHeight = 136;
      const ratio = Math.min(maxWidth / img.width, maxHeight / img.height, 1);
      const w = Math.max(8, Math.floor((img.width * ratio) / 8) * 8);
      const h = Math.max(8, Math.round(img.height * ratio));

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(new Uint8Array(0));
        return;
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      resolve(canvasToEscPosRaster(canvas, true));
    };
    img.src = logoDataUrl;
  });
}

async function qrCodeToEscPosRaster(url: string): Promise<Uint8Array> {
  try {
    const canvas = document.createElement("canvas");
    await QRCode.toCanvas(canvas, url, {
      width: 224, // múltiplo de 8, super nítido em 203 DPI
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#000000", light: "#ffffff" },
    });
    return canvasToEscPosRaster(canvas, false);
  } catch {
    return new Uint8Array(0);
  }
}

/**
 * Monta o pacote binário completo ESC/POS para impressoras térmicas 58mm (58M-BT)
 * contendo: Logo do mercadinho + Cupom Fiscal Fictício estilo NFC-e + QR Code escaneável.
 */
export async function buildEscPosReceiptBytes(
  receipt: ThermalReceiptData,
  settings: StoreSettings
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const enc = new TextEncoder();

  const pushBytes = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const pushText = (line: string) => chunks.push(enc.encode(line + "\n"));
  const alignLeft = () => pushBytes(0x1b, 0x61, 0x00);
  const alignCenter = () => pushBytes(0x1b, 0x61, 0x01);
  const boldOn = () => pushBytes(0x1b, 0x45, 0x01);
  const boldOff = () => pushBytes(0x1b, 0x45, 0x00);
  const doubleHeightOn = () => pushBytes(0x1d, 0x21, 0x01);
  const normalSize = () => pushBytes(0x1d, 0x21, 0x00);
  const divider = () => pushText("-".repeat(LINE_WIDTH));

  // Reset da impressora
  pushBytes(0x1b, 0x40);
  pushBytes(0x1b, 0x33, 0x1e); // Espaçamento de linha compacto e legível

  // 1. LOGO DO MERCADINHO
  alignCenter();
  if (settings.logo_data_url) {
    const logoRaster = await logoToEscPosRaster(settings.logo_data_url);
    if (logoRaster.length > 0) {
      chunks.push(logoRaster);
      pushBytes(0x0a);
    }
  }

  // 2. CABEÇALHO ESTILO CUPOM FISCAL REAL (FICTÍCIO)
  boldOn();
  doubleHeightOn();
  for (const l of wrapText(settings.store_name.toUpperCase(), LINE_WIDTH)) {
    pushText(l);
  }
  normalSize();
  boldOff();

  pushText("CNPJ: 00.000.000/0001-99");
  pushText(sanitizeEscPosText(settings.store_subtitle || "FRENTE DE CAIXA PDV").slice(0, LINE_WIDTH));
  pushText("MERCADINHO INFANTIL - BRINQUEDO");
  divider();

  boldOn();
  pushText("DANFE NFC-e - CUPOM FICTICIO");
  boldOff();
  pushText("Documento Auxiliar da Nota Fiscal");
  pushText("de Brinquedo (SEM VALOR FISCAL)");
  divider();

  // 3. TABELA DE ITENS
  alignLeft();
  boldOn();
  pushText(padTwoCols("#  DESCRICAO", "VL TOTAL"));
  boldOff();
  divider();

  receipt.items.forEach((item, index) => {
    const num = String(index + 1).padStart(3, "0");
    const nameLines = wrapText(`${num} ${item.product_name}`, LINE_WIDTH);
    for (const nl of nameLines) {
      pushText(nl);
    }
    const qtyDesc = `   ${item.quantity} un x R$ ${formatMoneyPlain(item.unit_price)}`;
    const subStr = `R$ ${formatMoneyPlain(item.subtotal)}`;
    pushText(padTwoCols(qtyDesc, subStr));
  });

  divider();

  // 4. TOTAIS E PAGAMENTO
  const totalQty = receipt.items.reduce((acc, i) => acc + i.quantity, 0);
  pushText(padTwoCols("Qtd. total de itens", String(totalQty)));

  boldOn();
  doubleHeightOn();
  pushText(padTwoCols("VALOR TOTAL R$", formatMoneyPlain(receipt.total)));
  normalSize();
  boldOff();

  pushText(padTwoCols("FORMA PAGAMENTO", "CARTAO NFC"));
  pushText(padTwoCols("TITULAR", receipt.cardName.toUpperCase()));
  if (receipt.newBalance !== undefined) {
    pushText(padTwoCols("SALDO RESTANTE", `R$ ${formatMoneyPlain(receipt.newBalance)}`));
  }

  divider();

  // 5. CHAVE DE ACESSO FICTÍCIA + DADOS EMISSÃO
  alignCenter();
  pushText("Consulte pela Chave de Acesso:");
  for (const keyLine of wrapText(receipt.accessKey, LINE_WIDTH)) {
    pushText(keyLine);
  }
  pushText(`NFC-e n. ${receipt.receiptNumber}  Serie 001`);
  const dt = new Date(receipt.timestamp);
  const dtStr = `${dt.toLocaleDateString("pt-BR")} ${dt.toLocaleTimeString("pt-BR")}`;
  pushText(`Emissao: ${dtStr}`);
  pushText("Protocolo: BRINCADEIRA-OK");
  pushBytes(0x0a);

  // 6. QR CODE REAL ESCANEÁVEL -> /obrigado
  const qrUrl = buildReceiptQrUrl(receipt, settings);
  const qrRaster = await qrCodeToEscPosRaster(qrUrl);
  if (qrRaster.length > 0) {
    chunks.push(qrRaster);
    pushBytes(0x0a);
    boldOn();
    pushText("APONTE A CAMERA P/ O QR CODE!");
    boldOff();
  }

  divider();

  // 7. RODAPÉ
  boldOn();
  pushText("MERCADINHO DE BRINQUEDO");
  boldOff();
  for (const fl of wrapText(
    settings.receipt_footer || "Obrigado pela preferencia! Volte sempre!",
    LINE_WIDTH
  )) {
    pushText(fl);
  }
  pushText("Sem valor fiscal - So diversao!");

  // Avança papel para destacar facilmente + comando de corte parcial (se suportado)
  pushBytes(0x1b, 0x64, 0x05);
  pushBytes(0x1d, 0x56, 0x42, 0x00);

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

// ============================================================================
// APP "BLUETOOTH PRINT" (Mate Technologies — Android gratuito via URL scheme)
// Padrão JSON:
//  - Texto:   { type: 0, content: "...", bold: 0|1, align: 0|1|2, format: 0|1|2|3 }
//  - QR Code: { type: 3, value: "...", size: 20, align: 1 }
// ============================================================================
export type BluetoothPrintTextCommand = {
  type: 0;
  content: string;
  bold: 0 | 1;
  align: 0 | 1 | 2;
  format: 0 | 1 | 2 | 3;
};

export type BluetoothPrintQrCommand = {
  type: 3;
  value: string;
  size: number;
  align: 0 | 1 | 2;
};

export type BluetoothPrintCommand =
  | BluetoothPrintTextCommand
  | BluetoothPrintQrCommand;

/**
 * Monta o array JSON de comandos de impressão 58mm (~32 colunas)
 * no formato do app Bluetooth Print (Mate Technologies).
 */
export function buildBluetoothPrintCommands(
  receipt: ThermalReceiptData,
  settings: StoreSettings
): BluetoothPrintCommand[] {
  const commands: BluetoothPrintCommand[] = [];

  const addText = (
    content: string,
    opts?: { bold?: 0 | 1; align?: 0 | 1 | 2; format?: 0 | 1 | 2 | 3 }
  ) => {
    commands.push({
      type: 0,
      content,
      bold: opts?.bold ?? 0,
      align: opts?.align ?? 0,
      format: opts?.format ?? 0,
    });
  };

  const divider = "-".repeat(LINE_WIDTH);

  // 1. Cabeçalho da loja (centralizado em negrito)
  for (const line of wrapText(settings.store_name.toUpperCase(), LINE_WIDTH)) {
    addText(line, { bold: 1, align: 1, format: 1 });
  }
  addText("CNPJ: 00.000.000/0001-99", { align: 1 });
  if (settings.store_subtitle) {
    addText(sanitizeEscPosText(settings.store_subtitle).slice(0, LINE_WIDTH), {
      align: 1,
    });
  }
  addText("MERCADINHO INFANTIL - BRINQUEDO", { align: 1 });
  addText(divider, { align: 1 });

  addText("DANFE NFC-e - CUPOM FICTICIO", { bold: 1, align: 1 });
  addText("SEM VALOR FISCAL", { align: 1 });
  addText(divider, { align: 1 });

  // 2. Itens (quantidade, nome e subtotal)
  addText(padTwoCols("#  DESCRICAO", "VL TOTAL"), { bold: 1, align: 0 });
  addText(divider, { align: 1 });

  receipt.items.forEach((item, index) => {
    const num = String(index + 1).padStart(3, "0");
    const nameLines = wrapText(`${num} ${item.product_name}`, LINE_WIDTH);
    for (const nl of nameLines) {
      addText(nl, { bold: 0, align: 0 });
    }
    const qtyDesc = `   ${item.quantity} un x R$ ${formatMoneyPlain(item.unit_price)}`;
    const subStr = `R$ ${formatMoneyPlain(item.subtotal)}`;
    addText(padTwoCols(qtyDesc, subStr), { bold: 0, align: 0 });
  });

  addText(divider, { align: 1 });

  // 3. Totais e dados do cartão
  const totalQty = receipt.items.reduce((acc, i) => acc + i.quantity, 0);
  addText(padTwoCols("Qtd. total de itens", String(totalQty)), { align: 0 });
  addText(`TOTAL: R$ ${formatMoneyPlain(receipt.total)}`, {
    bold: 1,
    align: 1,
    format: 1,
  });
  addText(padTwoCols("FORMA PAGAMENTO", "CARTAO NFC"), { align: 0 });
  addText(padTwoCols("TITULAR", receipt.cardName.toUpperCase()), { align: 0 });
  if (receipt.newBalance !== undefined) {
    addText(
      padTwoCols("SALDO RESTANTE", `R$ ${formatMoneyPlain(receipt.newBalance)}`),
      { align: 0 }
    );
  }

  addText(divider, { align: 1 });

  // 4. Dados fictícios da NFC-e
  addText("Consulte pela Chave de Acesso:", { align: 1 });
  for (const keyLine of wrapText(receipt.accessKey, LINE_WIDTH)) {
    addText(keyLine, { align: 1 });
  }
  addText(`NFC-e n. ${receipt.receiptNumber}  Serie 001`, { align: 1 });
  const dt = new Date(receipt.timestamp);
  const dtStr = `${dt.toLocaleDateString("pt-BR")} ${dt.toLocaleTimeString("pt-BR")}`;
  addText(`Emissao: ${dtStr}`, { align: 1 });

  // 5. QR Code apontando para /obrigado
  const qrUrl = buildReceiptQrUrl(receipt, settings);
  if (qrUrl) {
    commands.push({
      type: 3,
      value: qrUrl,
      size: 20,
      align: 1,
    });
    addText("APONTE A CAMERA P/ O QR CODE!", { bold: 1, align: 1 });
  }

  addText(divider, { align: 1 });

  // 6. Rodapé de agradecimento + quebras de linha para corte
  addText("MERCADINHO DE BRINQUEDO", { bold: 1, align: 1 });
  for (const fl of wrapText(
    settings.receipt_footer || "Obrigado pela preferencia! Volte sempre!",
    LINE_WIDTH
  )) {
    addText(fl, { align: 1 });
  }
  addText("Sem valor fiscal - So diversao!", { align: 1 });
  addText("\n\n\n", { bold: 0, align: 0, format: 0 });

  return commands;
}

/**
 * Monta a URL oficial do esquema local do app "Bluetooth Print" (Mate Technologies):
 * `my.bluetoothprint.scheme://https://<dominio>/api/bluetooth-print?d=<base64url>`
 * O app busca o JSON (com logo + cupom + QR Code) direto nessa rota e imprime na hora!
 */
export function buildBluetoothPrintSchemeUrl(
  receipt: ThermalReceiptData,
  settings: StoreSettings
): string {
  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://mini-mercado.vercel.app";

  const logoIsStandardImage =
    Boolean(settings.logo_data_url) &&
    (settings.logo_data_url!.startsWith("data:image/png") ||
      settings.logo_data_url!.startsWith("data:image/jpeg") ||
      settings.logo_data_url!.startsWith("data:image/jpg"));

  const compactPayload = {
    sn: settings.store_name.slice(0, 45),
    ss: (settings.store_subtitle || "").slice(0, 40),
    rf: (settings.receipt_footer || "").slice(0, 80),
    hl: logoIsStandardImage,
    rn: receipt.receiptNumber,
    ak: receipt.accessKey,
    cn: receipt.cardName.slice(0, 32),
    nb: receipt.newBalance,
    tot: Number(receipt.total),
    ts: receipt.timestamp,
    it: receipt.items.map((i) => ({
      n: i.product_name.slice(0, 40),
      q: i.quantity,
      u: Number(i.unit_price),
      s: Number(i.subtotal),
    })),
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(compactPayload));
  const base64Url = uint8ArrayToBase64(jsonBytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

  return `my.bluetoothprint.scheme://${origin}/api/bluetooth-print?d=${base64Url}`;
}

