import { ClientError } from 'graphql-request';
import { createClient } from './graphql';
import { getAccessToken } from './auth';
export { currencyLabel, formatPrice } from './money';
import { formatPrice } from './money';

export const cartModes = ['RETAIL', 'WHOLESALE'] as const;
export type CartMode = typeof cartModes[number];
export const cartModeLabels = { RETAIL: 'خرده‌فروشی', WHOLESALE: 'عمده‌فروشی' };
export type GuestCartChoice = 'KEEP_ACCOUNT' | 'USE_GUEST' | 'MERGE';

export interface CartItem {
  id: string;
  quantity: number;
  variantId: string | null;
  variantName: string | null;
  currencyCode: string | null;
  unitPrice: string;
  lineTotal: string;
  item: {
    id: string;
    name: string;
    slug: string;
  };
}

interface CartIssue {
  lineId: string;
  code: string;
  minimumQuantity: number | null;
  currentUnitPrice: string | null;
}

export interface Cart {
  id: string;
  mode: CartMode;
  currencyCode: string | null;
  itemsSubtotal: string;
  orderItems: CartItem[];
  issues: CartIssue[];
}

const cartFields = `
  id mode currencyCode itemsSubtotal
  orderItems {
    id quantity variantId variantName currencyCode unitPrice lineTotal
    item { id name slug }
  }
  issues { lineId code minimumQuantity currentUnitPrice }
`;

const cartQuery = `
  query GetCart($mode: SellingMode!, $guestToken: String) {
    cart(mode: $mode, guestToken: $guestToken) { ${cartFields} }
  }
`;

const modeKey = 'picnic.cart.mode';
const guestKey = (mode: CartMode) => `picnic.cart.guest.${mode}`;
const changedEvent = 'picnic:cart-changed';

export function preferredCartMode(): CartMode {
  return localStorage.getItem(modeKey) === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
}

export function routeCartMode(): CartMode {
  return new URLSearchParams(location.search).get('mode') === 'wholesale'
    ? 'WHOLESALE'
    : 'RETAIL';
}

export function cartHref(mode: CartMode, path = '/cart') {
  return mode === 'WHOLESALE' ? `${path}?mode=wholesale` : path;
}

export function notifyCartChanged(mode: CartMode) {
  localStorage.setItem(modeKey, mode);
  window.dispatchEvent(new Event(changedEvent));
}

export function onCartChange(listener: () => void) {
  window.addEventListener(changedEvent, listener);
  window.addEventListener('storage', ({ key }) => {
    if (key === 'accessToken' || key?.startsWith('picnic.cart.')) listener();
  });
}

export function getGuestToken(mode: CartMode) {
  return localStorage.getItem(guestKey(mode)) ?? undefined;
}

function startGuestCart(mode: CartMode) {
  const existing = getGuestToken(mode);
  if (existing) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  localStorage.setItem(guestKey(mode), token);
  return token;
}

export function cartSignIn(mode: CartMode) {
  sessionStorage.setItem(modeKey, mode);
  location.assign('/auth');
}

export function cartAfterSignIn() {
  const requestedMode = sessionStorage.getItem(modeKey);
  sessionStorage.removeItem(modeKey);
  if (requestedMode === 'WHOLESALE' || requestedMode === 'RETAIL') return cartHref(requestedMode);

  const preferredMode = preferredCartMode();
  const guestMode = getGuestToken(preferredMode) ? preferredMode : cartModes.find(getGuestToken);
  return guestMode ? cartHref(guestMode) : '/';
}

export async function getCart(mode: CartMode, guest = false): Promise<Cart | null> {
  const accessToken = guest ? null : getAccessToken();
  const guestToken = accessToken ? undefined : getGuestToken(mode);
  if (!accessToken && !guestToken) return null;

  const { cart } = await createClient(accessToken ?? undefined)
    .request<{ cart: Cart | null }>(cartQuery, { mode, guestToken });
  return cart;
}

export async function setCartVariant(input: {
  mode: CartMode;
  variantId: string;
  currencyCode: string;
  quantity: number;
  increment?: boolean;
  expectedUnitPrice?: string;
}) {
  const accessToken = getAccessToken();
  const guestToken = accessToken ? undefined : startGuestCart(input.mode);
  const { setCartVariant: cart } = await createClient(accessToken ?? undefined).request<{ setCartVariant: Cart }>(
    `mutation SetCartVariant($input: SetCartVariantInput!) {
      setCartVariant(input: $input) { ${cartFields} }
    }`,
    { input: { ...input, guestToken } },
  );
  notifyCartChanged(input.mode);
  return cart;
}

export async function resolveGuestCart(mode: CartMode, choice?: GuestCartChoice) {
  const accessToken = getAccessToken();
  const guestToken = getGuestToken(mode);
  if (!accessToken || !guestToken) return null;

  const { resolveGuestCart: cart } = await createClient(accessToken).request<{ resolveGuestCart: Cart | null }>(
    `mutation ResolveGuestCart($input: ResolveGuestCartInput!) {
      resolveGuestCart(input: $input) { ${cartFields} }
    }`,
    { input: { mode, guestToken, choice } },
  );
  if (getGuestToken(mode) === guestToken) localStorage.removeItem(guestKey(mode));
  return cart;
}

// Product-only lines from the original retail cart still use the legacy mutations.
export async function addToCart(productId: string, quantity = 1) {
  return changeLegacyLine(
    `mutation AddToCart($input: AddItemToCartInput!) { addItemToCart(input: $input) { id } }`,
    { productId, quantity },
  );
}

async function changeLegacyLine(query: string, input: { productId: string; quantity?: number }) {
  const token = getAccessToken();
  if (!token) throw new Error('Sign in to change this cart');
  await createClient(token).request(query, { input });
  notifyCartChanged('RETAIL');
}

export async function changeCartItem(cart: Cart, line: CartItem, quantity: number, expectedUnitPrice?: string) {
  if (line.variantId && line.currencyCode) {
    await setCartVariant({
      mode: cart.mode,
      variantId: line.variantId,
      currencyCode: line.currencyCode,
      quantity,
      expectedUnitPrice,
    });
  } else if (quantity === 0) {
    await changeLegacyLine(
      `mutation RemoveFromCart($input: RemoveItemFromCartInput!) { removeItemFromCart(input: $input) { id } }`,
      { productId: line.item.id },
    );
  } else {
    await addToCart(line.item.id, quantity - line.quantity);
  }
}

export function getCartItemCount(cart: Cart | null) {
  return cart?.orderItems.reduce((total, item) => total + item.quantity, 0) ?? 0;
}

export function cartIssueMessage(code: string, minimumQuantity?: number | null) {
  switch (code) {
    case 'WHOLESALE_MINIMUM':
      return minimumQuantity ? `حداقل سفارش این گزینه ${formatPrice(minimumQuantity)} بسته است.` : 'حداقل سفارش این گزینه تعیین نشده است.';
    case 'OUT_OF_STOCK':
      return 'این تعداد موجود نیست. تعداد را کم کنید یا کالا را حذف کنید.';
    case 'CURRENCY_UNAVAILABLE':
      return 'این کالا با واحد پول انتخاب‌شده قیمت ندارد.';
    case 'CART_CURRENCY_MISMATCH':
      return 'واحد پول دو سبد یا کالای انتخاب‌شده متفاوت است.';
    case 'UNAVAILABLE':
      return 'این گزینه در حال حاضر قابل سفارش نیست.';
    case 'PRICE_CHANGED':
      return 'قیمت تغییر کرده است. قیمت جدید را بررسی و تأیید کنید.';
    default:
      return 'تغییر سبد خرید انجام نشد. دوباره تلاش کنید.';
  }
}

export function cartErrorMessage(error: unknown) {
  if (!(error instanceof ClientError)) return cartIssueMessage('');
  const extensions = error.response.errors?.[0]?.extensions;
  const original = extensions?.originalError as { code?: string; minimumQuantity?: number } | undefined;
  const code = original?.code ?? extensions?.code;
  const minimum = original?.minimumQuantity ?? extensions?.minimumQuantity;
  return cartIssueMessage(typeof code === 'string' ? code : '', typeof minimum === 'number' ? minimum : null);
}
