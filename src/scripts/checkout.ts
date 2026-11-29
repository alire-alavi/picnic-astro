import { getAccessToken } from '../lib/auth';
import {
    cartErrorMessage,
    cartHref,
    cartIssueMessage,
    cartSignIn,
    changeCartItem,
    currencyLabel,
    formatPrice,
    getCart,
    getCartItemCount,
    getGuestToken,
    notifyCartChanged,
    resolveGuestCart,
    routeCartMode,
    type Cart,
    type CartItem,
    type GuestCartChoice,
} from '../lib/cart';

const mode = routeCartMode();
const list = document.querySelector<HTMLElement>('[data-checkout-items]')!;
const empty = document.querySelector<HTMLElement>('[data-empty-cart]')!;
const clear = document.querySelector<HTMLButtonElement>('[data-clear-cart]')!;
const status = document.querySelector<HTMLElement>('[data-cart-status]')!;
const template = document.querySelector<HTMLTemplateElement>('[data-cart-row]')!;
const conflict = document.querySelector<HTMLElement>('[data-cart-conflict]')!;
const conflictButtons = conflict.querySelectorAll<HTMLButtonElement>('[data-guest-choice]');
const checkoutLinks = document.querySelectorAll<HTMLAnchorElement>('[data-checkout-button]');
let cart: Cart | null = null;
let pending = false;
let sameCurrency = true;

document.querySelector(`[data-cart-mode="${mode}"]`)?.setAttribute('aria-current', 'page');

function showStatus(message = '') {
    status.textContent = message;
    status.classList.toggle('hidden', !message);
}

function setControls() {
    const hasItems = Boolean(cart?.orderItems.length);
    const ready = !pending && conflict.hidden && hasItems && !cart?.issues.length;
    clear.disabled = pending || !hasItems || !conflict.hidden;

    for (const control of list.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button')) {
        control.disabled = pending;
    }
    for (const button of conflictButtons) {
        button.disabled = pending || (button.dataset.guestChoice === 'MERGE' && !sameCurrency);
    }
    for (const link of checkoutLinks) {
        link.setAttribute('aria-disabled', String(!ready));
        link.classList.toggle('opacity-50', !ready);
        if (ready) link.href = cartHref(mode, '/cart/checkout');
        else link.removeAttribute('href');
    }
}

function quantityLabel() {
    return mode === 'WHOLESALE' ? 'تعداد بسته' : 'تعداد';
}

function lineName(line: CartItem) {
    return line.variantName ? `${line.item.name} — ${line.variantName}` : line.item.name;
}

function render(nextCart: Cart | null) {
    cart = nextCart;
    const count = getCartItemCount(cart);
    const subtotal = formatPrice(cart?.itemsSubtotal ?? '0');
    const currency = currencyLabel(cart?.currencyCode);
    for (const element of document.querySelectorAll('[data-checkout-count]')) element.textContent = formatPrice(count);
    for (const element of document.querySelectorAll('[data-cart-subtotal], [data-cart-total]')) element.textContent = subtotal;
    for (const element of document.querySelectorAll('[data-cart-currency]')) element.textContent = currency;

    list.replaceChildren();
    empty.classList.toggle('hidden', Boolean(cart?.orderItems.length) || !conflict.hidden);
    if (cart && conflict.hidden) {
        for (const line of cart.orderItems) list.append(renderLine(cart, line));
    }
    setControls();
}

function renderLine(current: Cart, line: CartItem) {
    const row = template.content.cloneNode(true) as DocumentFragment;
    const link = row.querySelector<HTMLAnchorElement>('[data-line-link]')!;
    link.href = `/products/${encodeURIComponent(line.item.slug)}`;
    row.querySelector('[data-line-name]')!.textContent = lineName(line);
    row.querySelector('[data-line-total]')!.textContent = `${formatPrice(line.lineTotal)} ${currencyLabel(current.currencyCode)}`;
    const form = row.querySelector<HTMLFormElement>('[data-line-quantity-form]')!;
    const quantity = form.elements.namedItem('quantity') as HTMLInputElement;
    quantity.value = String(line.quantity);
    form.querySelector('[data-quantity-label]')!.textContent = quantityLabel();
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (quantity.valueAsNumber !== line.quantity) void change(() => changeCartItem(current, line, quantity.valueAsNumber));
    });
    row.querySelector('[data-line-remove]')!.addEventListener('click', () => {
        void change(() => changeCartItem(current, line, 0));
    });

    const issue = current.issues.find(({ lineId }) => lineId === line.id);
    if (issue) {
        const message = row.querySelector<HTMLElement>('[data-line-issue]')!;
        message.textContent = cartIssueMessage(issue.code, issue.minimumQuantity);
        message.hidden = false;
        if (issue.code === 'PRICE_CHANGED' && issue.currentUnitPrice) {
            const accept = row.querySelector<HTMLButtonElement>('[data-line-accept-price]')!;
            const newPrice = issue.currentUnitPrice;
            accept.textContent = `تأیید قیمت جدید (${formatPrice(newPrice)} ${currencyLabel(current.currencyCode)})`;
            accept.hidden = false;
            accept.addEventListener('click', () => {
                void change(() => changeCartItem(current, line, line.quantity, newPrice));
            });
        }
    }
    return row;
}

function showConflict(account: Cart, guest: Cart) {
    for (const [selector, source] of [
        ['[data-account-cart-summary]', account],
        ['[data-guest-cart-summary]', guest],
    ] as const) {
        const summary = conflict.querySelector(selector)!;
        const rows = source.orderItems.map((line) => {
            const row = document.createElement('li');
            row.textContent = `${lineName(line)} × ${formatPrice(line.quantity)}`;
            return row;
        });
        const total = document.createElement('li');
        total.textContent = `${formatPrice(source.itemsSubtotal)} ${currencyLabel(source.currencyCode)}`;
        summary.replaceChildren(...rows, total);
    }
    sameCurrency = Boolean(account.currencyCode && account.currencyCode === guest.currencyCode);
    conflict.querySelector<HTMLElement>('[data-merge-currency-warning]')!.hidden = sameCurrency;
    conflict.hidden = false;
}

async function refresh() {
    const [account, guest] = await Promise.all([
        getCart(mode),
        getAccessToken() && getGuestToken(mode) ? getCart(mode, true) : null,
    ]);

    conflict.hidden = true;
    if (getAccessToken() && getGuestToken(mode)) {
        if (account?.orderItems.length && guest?.orderItems.length) {
            showConflict(account, guest);
        } else {
            try {
                render(await resolveGuestCart(mode));
                notifyCartChanged(mode);
                return;
            } catch (error) {
                const [latestAccount, latestGuest] = await Promise.all([getCart(mode), getCart(mode, true)]);
                if (!latestAccount?.orderItems.length || !latestGuest?.orderItems.length) throw error;
                showConflict(latestAccount, latestGuest);
                render(latestAccount);
                return;
            }
        }
    }
    render(account);
}

async function change(action: () => Promise<unknown>) {
    if (pending) return;
    pending = true;
    setControls();
    showStatus();
    try {
        await action();
        await refresh();
    } catch (error) {
        showStatus(cartErrorMessage(error));
        // A failing clear can still have removed previous lines, and a price can change again.
        try {
            await refresh();
        } catch {
            // Keep the last loaded cart while the connection is unavailable.
        }
    } finally {
        pending = false;
        setControls();
    }
}

for (const button of conflictButtons) {
    button.addEventListener('click', () => {
        void change(async () => {
            await resolveGuestCart(mode, button.dataset.guestChoice as GuestCartChoice);
            notifyCartChanged(mode);
        });
    });
}

clear.addEventListener('click', () => {
    const current = cart;
    if (!current?.orderItems.length || !confirm('همهٔ کالاها از این سبد حذف شوند؟')) return;
    void change(async () => {
        for (const line of current.orderItems) await changeCartItem(current, line, 0);
    });
});

for (const link of checkoutLinks) {
    link.addEventListener('click', async (event) => {
        event.preventDefault();
        if (link.getAttribute('aria-disabled') === 'true' || pending) return;
        pending = true;
        showStatus();
        setControls();
        try {
            await refresh();
            if (!conflict.hidden || !cart?.orderItems.length || cart.issues.length) return;
            if (getAccessToken()) location.assign(cartHref(mode, '/cart/checkout'));
            else cartSignIn(mode);
        } catch {
            showStatus('بررسی سبد خرید انجام نشد. دوباره تلاش کنید.');
        } finally {
            pending = false;
            setControls();
        }
    });
}

setControls();
void refresh().catch(() => showStatus('دریافت سبد خرید انجام نشد. دوباره تلاش کنید.'));
