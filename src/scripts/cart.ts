import {
    cartHref,
    cartModeLabels,
    cartModes,
    changeCartItem,
    currencyLabel,
    formatPrice,
    getCart,
    getCartItemCount,
    onCartChange,
    preferredCartMode,
    routeCartMode,
    type Cart,
    type CartItem,
    type CartMode,
} from '../lib/cart';

let loadVersion = 0;

function renderItem(cart: Cart, item: CartItem, template: HTMLTemplateElement) {
    const row = template.content.cloneNode(true) as DocumentFragment;
    const link = row.querySelector<HTMLAnchorElement>('[data-mini-cart-product]')!;
    link.href = `/products/${encodeURIComponent(item.item.slug)}`;
    link.textContent = item.variantName ? `${item.item.name} — ${item.variantName}` : item.item.name;
    row.querySelector('[data-mini-cart-line-total]')!.textContent = `${formatPrice(item.lineTotal)} ${currencyLabel(cart.currencyCode)}`;
    row.querySelector('[data-mini-cart-quantity]')!.textContent = formatPrice(item.quantity);
    const remove = row.querySelector<HTMLButtonElement>('[data-mini-cart-remove]')!;
    remove.addEventListener('click', async () => {
        remove.disabled = true;
        try {
            await changeCartItem(cart, item, 0);
            if (location.pathname.startsWith('/cart') || location.pathname.startsWith('/checkout')) location.reload();
        } catch {
            remove.disabled = false;
            const status = document.querySelector('[data-mini-cart-status]');
            if (status) status.textContent = 'حذف کالا انجام نشد. دوباره تلاش کنید.';
        }
    });
    return row;
}

function updateCartUI(cart: Cart | null, mode: CartMode, totalCount: number) {
    for (const badge of document.querySelectorAll('[data-cart-badge]')) {
        badge.textContent = formatPrice(totalCount);
        badge.classList.toggle('hidden', totalCount === 0);
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-cart-link]')) link.href = cartHref(mode);

    const status = document.querySelector('[data-mini-cart-status]');
    if (status) status.textContent = '';
    const count = document.querySelector('[data-cart-count]');
    if (count) count.textContent = `${cartModeLabels[mode]} · ${formatPrice(getCartItemCount(cart))} مورد`;
    const amount = document.querySelector('[data-mini-cart-amount]');
    if (amount) amount.textContent = formatPrice(cart?.itemsSubtotal ?? '0');
    const currency = document.querySelector('[data-mini-cart-currency]');
    if (currency) currency.textContent = currencyLabel(cart?.currencyCode);

    const list = document.querySelector('[data-cart-items]');
    const template = document.querySelector<HTMLTemplateElement>('[data-mini-cart-row]');
    if (!list || !template) return;
    if (cart?.orderItems.length) {
        list.replaceChildren(...cart.orderItems.map((item) => renderItem(cart, item, template)));
    } else {
        const empty = document.createElement('li');
        empty.className = 'py-5 text-center text-text/60';
        empty.textContent = 'این سبد خرید خالی است.';
        list.replaceChildren(empty);
    }
}

export async function refreshCart() {
    if (!document.querySelector('[data-cart-items]')) return;
    const version = ++loadVersion;
    const onCartPage = /^\/(cart|checkout)(\/|$)/.test(location.pathname);
    const mode = onCartPage ? routeCartMode() : preferredCartMode();
    try {
        const [retail, wholesale] = await Promise.all(cartModes.map((cartMode) => getCart(cartMode)));
        if (version !== loadVersion) return;
        updateCartUI(
            mode === 'RETAIL' ? retail : wholesale,
            mode,
            getCartItemCount(retail) + getCartItemCount(wholesale),
        );
    } catch {
        if (version !== loadVersion) return;
        const status = document.querySelector('[data-mini-cart-status]');
        if (status) status.textContent = 'دریافت سبد خرید انجام نشد.';
        document.querySelector('[data-cart-items]')?.replaceChildren();
    }
}

export function initializeCart() {
    onCartChange(() => void refreshCart());
    void refreshCart();
}
