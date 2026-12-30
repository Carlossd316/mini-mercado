import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface CompactPrintPayload {
  sn: string; // store_name
  ss?: string; // store_subtitle
  rf?: string; // receipt_footer
  hl?: boolean; // has_logo
  rn: string; // receiptNumber
  ak: string; // accessKey
  cn: string; // cardName
  nb?: number; // newBalance
  tot: number; // total
  ts: string; // timestamp ISO
  it: Array<{ n: string; q: number; u: number; s: number }>;
}

const LINE_WIDTH = 32;

function sanitizeText(text: string): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function money(v: number): string {
  return Number(v || 0)
    .toFixed(2)
    .replace(".", ",");
}

function padTwoCols(left: string, right: string, width = LINE_WIDTH): string {
  const l = sanitizeText(left);
  const r = sanitizeText(right);
  const maxLeft = Math.max(1, width - r.length - 1);
  const clippedLeft = l.length > maxLeft ? l.slice(0, maxLeft) : l;
  const spaces = Math.max(1, width - clippedLeft.length - r.length);
  return `${clippedLeft}${" ".repeat(spaces)}${r}`;
}

function wrapText(text: string, width = LINE_WIDTH): string[] {
  const clean = sanitizeText(text);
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

/**
 * Endpoint JSON oficial consumido pelo app Android "Bluetooth Print" (Mate Technologies)
 * via esquema `my.bluetoothprint.scheme://https://<dominio>/api/bluetooth-print?d=<base64url>`
 */
export async function GET(request: NextRequest) {
  const encoded = request.nextUrl.searchParams.get("d");
  const origin = request.nextUrl.origin;

  let payload: CompactPrintPayload | null = null;
  if (encoded) {
    try {
      const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
      const jsonStr = Buffer.from(normalized, "base64").toString("utf-8");
      payload = JSON.parse(jsonStr) as CompactPrintPayload;
    } catch {
      payload = null;
    }
  }

  if (!payload) {
    payload = {
      sn: "Mini Mercado Infantil",
      ss: "Frente de Caixa",
      rf: "Obrigado pela preferencia! Volte sempre!",
      hl: false,
      rn: "000001",
      ak: "3526 1200 0000 0000 0199 6500 1000 0000 0110 0000 0001",
      cn: "Cliente Teste",
      nb: 42.5,
      tot: 7.5,
      ts: new Date().toISOString(),
      it: [
        { n: "Leite Integral 1L", q: 1, u: 5.5, s: 5.5 },
        { n: "Maca Gala", q: 1, u: 2.0, s: 2.0 },
      ],
    };
  }

  const commands: Array<Record<string, unknown>> = [];
  const addText = (
    content: string,
    opts?: { bold?: 0 | 1; align?: 0 | 1 | 2; format?: 0 | 1 | 2 | 3 | 4 }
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

  // 1. Logo do mercadinho convertida em JPEG térmico nítido (fundo branco, 240px)
  if (payload.hl) {
    commands.push({
      type: 1,
      path: `${origin}/api/store-logo/logo.jpg?v=${Date.now()}`,
      align: 1,
    });
  }

  // 2. Cabeçalho estilo cupom fiscal real (fictício)
  for (const line of wrapText((payload.sn || "MINI MERCADO").toUpperCase(), LINE_WIDTH)) {
    addText(line, { bold: 1, align: 1, format: 1 });
  }
  addText("CNPJ: 00.000.000/0001-99", { align: 1 });
  if (payload.ss) {
    addText(sanitizeText(payload.ss).slice(0, LINE_WIDTH), { align: 1 });
  }
  addText("MERCADINHO INFANTIL - BRINQUEDO", { align: 1 });
  addText(divider, { align: 1 });

  addText("DANFE NFC-e - CUPOM FICTICIO", { bold: 1, align: 1 });
  addText("SEM VALOR FISCAL", { align: 1 });
  addText(divider, { align: 1 });

  // 3. Lista de itens
  addText(padTwoCols("#  DESCRICAO", "VL TOTAL"), { bold: 1, align: 0 });
  addText(divider, { align: 1 });

  (payload.it || []).forEach((item, index) => {
    const num = String(index + 1).padStart(3, "0");
    for (const nl of wrapText(`${num} ${item.n}`, LINE_WIDTH)) {
      addText(nl, { bold: 0, align: 0 });
    }
    const qtyDesc = `   ${item.q} un x R$ ${money(item.u)}`;
    const subStr = `R$ ${money(item.s)}`;
    addText(padTwoCols(qtyDesc, subStr), { bold: 0, align: 0 });
  });

  addText(divider, { align: 1 });

  // 4. Totais e pagamento
  const totalQty = (payload.it || []).reduce((acc, i) => acc + (i.q || 0), 0);
  addText(padTwoCols("Qtd. total de itens", String(totalQty)), { align: 0 });
  addText(`TOTAL: R$ ${money(payload.tot)}`, { bold: 1, align: 1, format: 1 });
  addText(padTwoCols("FORMA PAGAMENTO", "CARTAO NFC"), { align: 0 });
  addText(padTwoCols("TITULAR", (payload.cn || "CLIENTE").toUpperCase()), {
    align: 0,
  });
  if (payload.nb !== undefined) {
    addText(padTwoCols("SALDO RESTANTE", `R$ ${money(payload.nb)}`), {
      align: 0,
    });
  }

  addText(divider, { align: 1 });

  // 5. Chave de acesso fictícia + emissão
  addText("Consulte pela Chave de Acesso:", { align: 1 });
  for (const keyLine of wrapText(payload.ak || "", LINE_WIDTH)) {
    addText(keyLine, { align: 1 });
  }
  addText(`NFC-e n. ${payload.rn || "000001"}  Serie 001`, { align: 1 });

  const dt = new Date(payload.ts || Date.now());
  const dtStr = dt.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  addText(`Emissao: ${dtStr}`, { align: 1 });

  // 6. QR Code levando para /obrigado
  const qrParams = new URLSearchParams({
    loja: (payload.sn || "Mini Mercado").slice(0, 40),
    cliente: (payload.cn || "Cliente").slice(0, 30),
    total: Number(payload.tot || 0).toFixed(2),
    itens: String(totalQty),
    nota: payload.rn || "000001",
  });
  const qrUrl = `${origin}/obrigado?${qrParams.toString()}`;

  commands.push({
    type: 3,
    value: qrUrl,
    size: 20,
    align: 1,
  });
  addText("APONTE A CAMERA P/ O QR CODE!", { bold: 1, align: 1 });

  addText(divider, { align: 1 });

  // 7. Rodapé + espaço para corte
  addText("MERCADINHO DE BRINQUEDO", { bold: 1, align: 1 });
  for (const fl of wrapText(
    payload.rf || "Obrigado pela preferencia! Volte sempre!",
    LINE_WIDTH
  )) {
    addText(fl, { align: 1 });
  }
  addText("Sem valor fiscal - So diversao!", { align: 1 });
  addText("\n\n\n", { bold: 0, align: 0, format: 0 });

  // Mate Technologies (Thermer / Bluetooth Print) exige objeto JSON indexado
  // equivalente ao `json_encode($a, JSON_FORCE_OBJECT)` do PHP: { "0": {...}, "1": {...} }
  const forceObjectPayload: Record<string, Record<string, unknown>> = {};
  commands.forEach((cmd, idx) => {
    forceObjectPayload[String(idx)] = cmd;
  });

  return NextResponse.json(forceObjectPayload, {
    status: 200,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

