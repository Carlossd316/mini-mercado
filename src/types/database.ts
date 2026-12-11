export type PosSessionStatus = "IDLE" | "WAITING_PAYMENT" | "APPROVED" | "REJECTED";

export type CardTransactionType = "DEPOSIT" | "PURCHASE" | "RESET";

export interface Product {
  id: string;
  barcode: string;
  name: string;
  price: number;
  category: string;
  created_at: string;
}

export interface Card {
  id: string;
  nfc_uid: string;
  holder_name: string;
  card_color: string;
  balance: number;
  active: boolean;
  created_at: string;
}

export interface PosItemSummary {
  product_id?: string | null;
  barcode?: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
}

export interface PosSession {
  id: string;
  pairing_code: string;
  status: PosSessionStatus;
  current_amount: number;
  items_summary: PosItemSummary[];
  last_card_name: string | null;
  last_card_id?: string | null;
  last_message: string | null;
  updated_at: string;
}

export interface Sale {
  id: string;
  card_id: string | null;
  total_amount: number;
  items_count: number;
  created_at: string;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
}

export interface SaleWithDetails extends Sale {
  cards?: {
    id: string;
    holder_name: string;
    card_color: string;
    nfc_uid: string;
  } | null;
  sale_items?: SaleItem[];
}

export interface CardTransaction {
  id: string;
  card_id: string;
  type: CardTransactionType;
  amount: number;
  description: string | null;
  created_at: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface NfcTagPayload {
  v: 1;
  uid: string;
  name: string;
  balance: number;
  reset?: boolean;
}

