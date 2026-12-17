export type LogoFitMode = "contain" | "cover";
export type LogoBgStyle = "white" | "transparent" | "tinted";
export type HeaderStyle = "solid" | "light";

export interface StoreSettings {
  store_name: string;
  store_subtitle: string;
  welcome_message: string;
  receipt_footer: string;
  logo_data_url: string | null;
  logo_fit: LogoFitMode;
  logo_bg_style: LogoBgStyle;
  header_style: HeaderStyle;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  background_color: string;
  card_surface_color: string;
  checkout_button_color: string;
  show_logo_banner: boolean;
  show_quick_catalog: boolean;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  store_name: "Mini Mercado & Banco Infantil",
  store_subtitle: "Frente de Caixa • PDV",
  welcome_message: "CAIXA LIVRE — PASSE SUAS COMPRAS!",
  receipt_footer: "Obrigado pela preferência! Volte sempre!",
  logo_data_url: null,
  logo_fit: "contain",
  logo_bg_style: "white",
  header_style: "solid",
  primary_color: "#0f766e",
  secondary_color: "#0f172a",
  accent_color: "#059669",
  background_color: "#f1f5f9",
  card_surface_color: "#ffffff",
  checkout_button_color: "#059669",
  show_logo_banner: true,
  show_quick_catalog: true,
};

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  values: Partial<StoreSettings>;
}

export const STORE_THEME_PRESETS: ThemePreset[] = [
  {
    id: "verde-fresco",
    name: "Mercado Verde Fresco",
    description: "Clássico supermercado hortifruti moderno",
    values: {
      header_style: "solid",
      primary_color: "#0f766e",
      secondary_color: "#064e3b",
      accent_color: "#059669",
      background_color: "#f0fdf4",
      card_surface_color: "#ffffff",
      checkout_button_color: "#059669",
    },
  },
  {
    id: "atacadao-azul",
    name: "Atacadão Azul & Ouro",
    description: "Visual forte de grande hipermercado",
    values: {
      header_style: "solid",
      primary_color: "#1d4ed8",
      secondary_color: "#1e3a8a",
      accent_color: "#d97706",
      background_color: "#eff6ff",
      card_surface_color: "#ffffff",
      checkout_button_color: "#16a34a",
    },
  },
  {
    id: "vermelho-classico",
    name: "Supermercado Vermelho",
    description: "Estilo tradicional de caixa de supermercado",
    values: {
      header_style: "solid",
      primary_color: "#dc2626",
      secondary_color: "#7f1d1d",
      accent_color: "#ea580c",
      background_color: "#fef2f2",
      card_surface_color: "#ffffff",
      checkout_button_color: "#16a34a",
    },
  },
  {
    id: "emporio-padaria",
    name: "Empório & Padaria",
    description: "Tons quentes acolhedores",
    values: {
      header_style: "solid",
      primary_color: "#b45309",
      secondary_color: "#451a03",
      accent_color: "#d97706",
      background_color: "#fffbeb",
      card_surface_color: "#ffffff",
      checkout_button_color: "#b45309",
    },
  },
  {
    id: "kids-colorido",
    name: "Mercadinho Kids Roxo",
    description: "Divertido e vibrante para crianças",
    values: {
      header_style: "solid",
      primary_color: "#7c3aed",
      secondary_color: "#4c1d95",
      accent_color: "#db2777",
      background_color: "#faf5ff",
      card_surface_color: "#ffffff",
      checkout_button_color: "#10b981",
    },
  },
  {
    id: "clean-light",
    name: "Clean Minimalista",
    description: "Cabeçalho claro com destaque na sua logo",
    values: {
      header_style: "light",
      primary_color: "#0d9488",
      secondary_color: "#0f172a",
      accent_color: "#0d9488",
      background_color: "#f8fafc",
      card_surface_color: "#ffffff",
      checkout_button_color: "#059669",
    },
  },
];

/**
 * Redimensiona e comprime a imagem da logo no cliente para manter qualidade nítida
 * com tamanho leve (ideal para sincronização no Supabase e localStorage).
 */
export function processLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo de imagem."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Arquivo de imagem inválido."));
      img.onload = () => {
        const maxWidth = 480;
        const maxHeight = 270;
        let { width, height } = img;

        const ratio = Math.min(maxWidth / width, maxHeight / height, 1);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }

        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        // WebP mantém transparência e fica 5x-10x mais leve para sincronizar em tempo real
        const webp = canvas.toDataURL("image/webp", 0.85);
        if (webp.startsWith("data:image/webp")) {
          resolve(webp);
          return;
        }

        const preferPng =
          file.type === "image/png" ||
          file.type === "image/svg+xml" ||
          file.type === "image/webp";

        const output = preferPng
          ? canvas.toDataURL("image/png")
          : canvas.toDataURL("image/jpeg", 0.85);
        resolve(output);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/** Determina se o texto sobre uma cor hex deve ser claro ou escuro */
export function isDarkColor(hex: string): boolean {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.58;
}

