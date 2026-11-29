export type DeliveryMethod = "SNAPP" | "PICKUP" | "IRAN_POST";

export interface DeliveryOption {
  method: DeliveryMethod;
  charge: "PAY_CARRIER" | "FREE" | "ADD_TO_ORDER";
  amount: string | null;
  minimumDays: number | null;
  maximumDays: number | null;
  pickupAddress: string | null;
}

export interface DeliveryMarket {
  countryCode: string;
  city: string;
  currencyCode: string;
  options: DeliveryOption[];
}

export interface SavedOrderDelivery {
  orderId: string;
  addressId: string | null;
  addressMatches: boolean;
  method: DeliveryMethod;
  currencyCode: string;
  shippingAmount: string | null;
  subtotal: string;
  total: string;
  minimumDays: number | null;
  maximumDays: number | null;
  destination: string;
}
