import { createClient } from "./graphql";
import { currencyLabel, formatPrice } from "./money";
import type { DeliveryMarket, DeliveryMethod, DeliveryOption, SavedOrderDelivery } from "../types/delivery";

export const deliveryLabels: Record<DeliveryMethod, string> = {
  SNAPP: "ارسال سریع با اسنپ",
  PICKUP: "تحویل حضوری",
  IRAN_POST: "پست ایران",
};

const number = new Intl.NumberFormat("fa-IR");

export function formatDeliveryAmount(amount: string | number, currencyCode: string) {
  return `${formatPrice(amount)} ${currencyLabel(currencyCode)}`;
}

export function deliveryCharge(option: DeliveryOption, currencyCode: string) {
  if (option.charge === "PAY_CARRIER") return "کرایه را اسنپ تعیین می‌کند و مستقیم به اسنپ پرداخت می‌شود.";
  if (option.charge === "FREE") return "رایگان";
  return option.amount === null ? "—" : formatDeliveryAmount(option.amount, currencyCode);
}

export function deliveryEstimate({ minimumDays, maximumDays }: Pick<DeliveryOption, "minimumDays" | "maximumDays">) {
  return minimumDays !== null && maximumDays !== null
    ? `${number.format(minimumDays)} تا ${number.format(maximumDays)} روز`
    : "";
}

const marketFields = `
  countryCode city currencyCode
  options { method charge amount minimumDays maximumDays pickupAddress }
`;
const savedFields = `
  orderId addressId addressMatches method currencyCode shippingAmount subtotal total minimumDays maximumDays destination
`;

export async function getDeliveryMarket() {
  const data = await createClient().request<{ deliveryMarket: DeliveryMarket }>(`
    query DeliveryMarket { deliveryMarket { ${marketFields} } }
  `);
  return data.deliveryMarket;
}

export async function getDeliveryQuote(destination: { country: string; city: string }, currencyCode: string) {
  const data = await createClient().request<{ deliveryQuote: DeliveryMarket }>(`
    query DeliveryQuote($destination: DeliveryDestinationInput!, $currencyCode: String!) {
      deliveryQuote(destination: $destination, currencyCode: $currencyCode) { ${marketFields} }
    }
  `, { destination, currencyCode });
  return data.deliveryQuote;
}

export async function getOrderDelivery(token: string, orderId: string) {
  const data = await createClient(token).request<{ orderDelivery: SavedOrderDelivery | null }>(`
    query OrderDelivery($orderId: ID!) { orderDelivery(orderId: $orderId) { ${savedFields} } }
  `, { orderId });
  return data.orderDelivery;
}

export async function saveOrderDelivery(token: string, input: {
  orderId: string;
  addressId?: string;
  method: DeliveryMethod;
  currencyCode: string;
}) {
  const data = await createClient(token).request<{ setOrderDelivery: SavedOrderDelivery }>(`
    mutation SetOrderDelivery($input: SetOrderDeliveryInput!) { setOrderDelivery(input: $input) { ${savedFields} } }
  `, { input });
  return data.setOrderDelivery;
}
