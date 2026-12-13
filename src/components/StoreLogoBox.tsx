"use client";

import { Store } from "lucide-react";
import type { StoreSettings } from "@/lib/storeSettings";

interface StoreLogoBoxProps {
  settings: StoreSettings;
  size?: "sm" | "md" | "lg";
  className?: string;
}

/**
 * Moldura dedicada para exibir a logo do mercadinho bem encaixada
 * (no cabeçalho, no painel principal do PDV e no cupom fiscal).
 */
export function StoreLogoBox({
  settings,
  size = "lg",
  className = "",
}: StoreLogoBoxProps) {
  const bgStyle: React.CSSProperties =
    settings.logo_bg_style === "white"
      ? { backgroundColor: "#ffffff" }
      : settings.logo_bg_style === "tinted"
      ? { backgroundColor: `${settings.primary_color}18` }
      : { backgroundColor: "transparent" };

  const sizeClasses =
    size === "sm"
      ? "h-10 w-10 rounded-xl p-1"
      : size === "md"
      ? "h-14 w-24 rounded-2xl p-1.5"
      : "h-28 sm:h-32 w-full rounded-2xl p-3";

  const borderClass =
    settings.logo_bg_style === "transparent"
      ? ""
      : "border border-slate-200/80 shadow-sm";

  if (!settings.logo_data_url) {
    return (
      <div
        style={{
          backgroundColor:
            settings.logo_bg_style === "transparent"
              ? `${settings.primary_color}20`
              : bgStyle.backgroundColor,
        }}
        className={`flex flex-col items-center justify-center overflow-hidden ${sizeClasses} ${borderClass} ${className}`}
      >
        <Store
          style={{ color: settings.primary_color }}
          className={size === "sm" ? "h-5 w-5" : size === "md" ? "h-7 w-7" : "h-10 w-10"}
        />
        {size === "lg" && (
          <span className="mt-1.5 text-[11px] font-bold text-slate-500 text-center leading-tight">
            Espaço para sua Logo
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      style={bgStyle}
      className={`flex items-center justify-center overflow-hidden ${sizeClasses} ${borderClass} ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={settings.logo_data_url}
        alt={`Logo ${settings.store_name}`}
        className={`h-full w-full ${
          settings.logo_fit === "cover"
            ? "object-cover rounded-lg"
            : "object-contain"
        }`}
      />
    </div>
  );
}

