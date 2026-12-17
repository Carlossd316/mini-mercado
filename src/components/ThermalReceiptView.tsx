"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  buildReceiptQrUrl,
  formatMoneyPlain,
  type ThermalReceiptData,
} from "@/lib/escpos";
import type { StoreSettings } from "@/lib/storeSettings";

interface ThermalReceiptViewProps {
  receipt: ThermalReceiptData;
  settings: StoreSettings;
  className?: string;
}

/**
 * Cupom térmico realista 58mm estilo DANFE NFC-e brasileiro (100% fictício/brinquedo),
 * exibindo a mesma logo configurada na área de venda + QR Code real apontando para /obrigado.
 */
export function ThermalReceiptView({
  receipt,
  settings,
  className = "",
}: ThermalReceiptViewProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const url = buildReceiptQrUrl(receipt, settings);
    QRCode.toDataURL(url, {
      width: 192,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#000000", light: "#ffffff" },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [receipt, settings]);

  const dt = new Date(receipt.timestamp);
  const totalQty = receipt.items.reduce((acc, i) => acc + i.quantity, 0);

  return (
    <div
      className={`thermal-receipt-paper mx-auto w-full max-w-[290px] rounded-xl border border-amber-200/90 bg-[#fffdf5] px-4 py-4 font-mono text-[11px] leading-[1.35] text-black shadow-inner ${className}`}
    >
      {/* Logo do mercadinho (mesma configurada para a área de venda) */}
      {settings.logo_data_url && (
        <div className="mb-2 flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={settings.logo_data_url}
            alt={settings.store_name}
            className="max-h-14 max-w-[180px] object-contain grayscale contrast-125"
          />
        </div>
      )}

      {/* Cabeçalho estilo supermercado real */}
      <div className="text-center">
        <p className="text-xs font-black uppercase tracking-tight">
          {settings.store_name}
        </p>
        <p className="text-[10px]">CNPJ: 00.000.000/0001-99 (FICTÍCIO)</p>
        <p className="text-[10px]">{settings.store_subtitle}</p>
        <p className="text-[10px] font-bold">MERCADINHO INFANTIL DE BRINQUEDO</p>
      </div>

      <div className="my-2 border-t border-dashed border-black/50" />

      <div className="text-center">
        <p className="text-[10px] font-black uppercase">
          DANFE NFC-e — CUPOM FICTÍCIO
        </p>
        <p className="text-[9.5px]">
          Documento Auxiliar da Nota Fiscal de Brinquedo
        </p>
        <p className="text-[9.5px] font-bold">*** SEM VALOR FISCAL ***</p>
      </div>

      <div className="my-2 border-t border-dashed border-black/50" />

      {/* Cabeçalho dos itens */}
      <div className="flex justify-between text-[10px] font-black">
        <span># DESCRIÇÃO</span>
        <span>VL TOTAL</span>
      </div>
      <div className="my-1 border-t border-dashed border-black/40" />

      {/* Lista de itens */}
      <ul className="space-y-1.5">
        {receipt.items.map((item, idx) => (
          <li key={idx}>
            <p className="font-bold leading-tight">
              {String(idx + 1).padStart(3, "0")} {item.product_name}
            </p>
            <div className="flex justify-between pl-4 text-[10px]">
              <span>
                {item.quantity} un x R$ {formatMoneyPlain(item.unit_price)}
              </span>
              <span className="font-bold">
                R$ {formatMoneyPlain(item.subtotal)}
              </span>
            </div>
          </li>
        ))}
      </ul>

      <div className="my-2 border-t border-dashed border-black/50" />

      {/* Totais e pagamento */}
      <div className="space-y-0.5">
        <div className="flex justify-between text-[10.5px]">
          <span>Qtd. total de itens</span>
          <span className="font-bold">{totalQty}</span>
        </div>
        <div className="flex justify-between text-sm font-black">
          <span>VALOR TOTAL R$</span>
          <span>{formatMoneyPlain(receipt.total)}</span>
        </div>
        <div className="flex justify-between text-[10.5px]">
          <span>FORMA PAGAMENTO</span>
          <span className="font-bold">CARTÃO NFC</span>
        </div>
        <div className="flex justify-between text-[10.5px]">
          <span>TITULAR</span>
          <span className="truncate pl-2 font-bold uppercase">
            {receipt.cardName}
          </span>
        </div>
        {receipt.newBalance !== undefined && (
          <div className="flex justify-between text-[10.5px]">
            <span>SALDO RESTANTE</span>
            <span className="font-bold">
              R$ {formatMoneyPlain(receipt.newBalance)}
            </span>
          </div>
        )}
      </div>

      <div className="my-2 border-t border-dashed border-black/50" />

      {/* Chave de Acesso Fictícia */}
      <div className="text-center text-[9.5px] space-y-0.5">
        <p className="font-bold">Consulte pela Chave de Acesso (Brincadeira):</p>
        <p className="break-words font-bold tracking-tight">
          {receipt.accessKey}
        </p>
        <p>
          NFC-e nº <strong>{receipt.receiptNumber}</strong> • Série{" "}
          <strong>001</strong>
        </p>
        <p>
          Emissão: {dt.toLocaleDateString("pt-BR")}{" "}
          {dt.toLocaleTimeString("pt-BR")}
        </p>
        <p>Protocolo: BRINCADEIRA-OK</p>
      </div>

      {/* QR Code escaneável -> /obrigado */}
      <div className="my-2.5 flex flex-col items-center">
        {qrDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={qrDataUrl}
            alt="QR Code do Cupom Fictício"
            className="h-32 w-32 rounded border border-black/10 bg-white p-1"
          />
        ) : (
          <div className="h-32 w-32 animate-pulse rounded bg-slate-200" />
        )}
        <p className="mt-1 text-center text-[9.5px] font-bold">
          Aponte a câmera para o QR Code!
        </p>
      </div>

      <div className="my-2 border-t border-dashed border-black/50" />

      {/* Rodapé */}
      <div className="text-center text-[10px] space-y-0.5">
        <p className="font-black">MERCADINHO DE BRINQUEDO</p>
        {settings.receipt_footer && <p>{settings.receipt_footer}</p>}
        <p className="text-[9px] text-black/70">
          Documento lúdico sem valor fiscal • Só diversão!
        </p>
      </div>
    </div>
  );
}

