"use client";

import { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";

interface BarcodeSvgProps {
  value: string;
  height?: number;
  width?: number;
  fontSize?: number;
  className?: string;
}

export function BarcodeSvg({
  value,
  height = 46,
  width = 1.6,
  fontSize = 12,
  className = "",
}: BarcodeSvgProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const el = svgRef.current;
    if (!el || !value) return;

    const clean = value.trim();
    const isEan13 = /^\d{13}$/.test(clean);

    try {
      JsBarcode(el, clean, {
        format: isEan13 ? "EAN13" : "CODE128",
        width,
        height,
        fontSize,
        margin: 4,
        displayValue: true,
        background: "#ffffff",
        lineColor: "#000000",
      });
    } catch {
      try {
        JsBarcode(el, clean, {
          format: "CODE128",
          width,
          height,
          fontSize,
          margin: 4,
          displayValue: true,
          background: "#ffffff",
          lineColor: "#000000",
        });
      } catch {
        // Código inválido não quebra renderização
      }
    }
  }, [value, height, width, fontSize]);

  return <svg ref={svgRef} className={className} />;
}

