import { ClientError } from "graphql-request";
import { getAddresses } from "../lib/address";
import { getAccessToken } from "../lib/auth";
import { cartHref, cartSignIn, getCart, getGuestToken, routeCartMode } from "../lib/cart";
import {
  deliveryCharge,
  deliveryEstimate,
  deliveryLabels,
  formatDeliveryAmount,
  getDeliveryMarket,
  getDeliveryQuote,
  getOrderDelivery,
  saveOrderDelivery,
} from "../lib/delivery";
import { addAmounts } from "../lib/money";
import type { Address } from "../types/address";
import type { DeliveryMarket, DeliveryMethod, DeliveryOption } from "../types/delivery";

const form = document.querySelector<HTMLFormElement>("[data-delivery-form]")!;
const address = document.querySelector<HTMLSelectElement>("[data-delivery-address]")!;
const options = document.querySelector<HTMLElement>("[data-delivery-options]")!;
const template = document.querySelector<HTMLTemplateElement>("[data-delivery-option]")!;
const subtotal = document.querySelector<HTMLElement>("[data-delivery-subtotal]")!;
const cost = document.querySelector<HTMLElement>("[data-delivery-cost]")!;
const total = document.querySelector<HTMLElement>("[data-delivery-total]")!;
const status = document.querySelector<HTMLElement>("[data-delivery-status]")!;
const savedLabel = document.querySelector<HTMLElement>("[data-delivery-saved]")!;
const save = document.querySelector<HTMLButtonElement>("[data-delivery-save]")!;

function showStatus(message = "") {
  status.textContent = message;
  status.hidden = !message;
}

function addressLabel({ country, state, city, street, zipCode }: Address) {
  return [country, state, city, street, zipCode].join("، ");
}

function sameMarket(left: DeliveryMarket, right: DeliveryMarket) {
  return left.countryCode === right.countryCode && left.city === right.city && left.currencyCode === right.currencyCode;
}

async function setup() {
  const mode = routeCartMode();
  const cartLink = document.querySelector<HTMLAnchorElement>("[data-delivery-cart-link]")!;
  cartLink.href = cartHref(mode);
  const token = getAccessToken();
  if (!token) {
    cartSignIn(mode);
    return;
  }

  try {
    const guest = getGuestToken(mode) ? await getCart(mode, true) : null;
    if (guest?.orderItems.length) {
      showStatus("پیش از ادامه، سبد مهمان خود را بررسی کنید.");
      return;
    }

    const [cart, addresses, launchMarket] = await Promise.all([
      getCart(mode),
      getAddresses(),
      getDeliveryMarket().catch(() => null),
    ]);
    if (!cart?.orderItems.length) {
      showStatus("سبد خریدی با کالا برای تحویل وجود ندارد.");
      return;
    }
    if (cart.issues.length) {
      showStatus("پیش از ادامه، تغییرات سبد خرید را بررسی کنید.");
      return;
    }
    if (!cart.currencyCode) {
      showStatus("ارسال با واحد پول سبد خرید امکان‌پذیر نیست.");
      return;
    }
    const currencyCode = cart.currencyCode;
    const launchPickup = launchMarket?.currencyCode === currencyCode
      ? launchMarket.options.filter(({ method }) => method === "PICKUP")
      : [];

    const shippingAddresses = addresses.filter(({ type }) => type === "SHIPPING");
    for (const entry of shippingAddresses) {
      address.add(new Option(addressLabel(entry), entry.id));
    }

    let cartSubtotal = cart.itemsSubtotal;
    let saved = await getOrderDelivery(token, cart.id);
    let selected: DeliveryMethod | undefined = saved?.method;
    let choices: DeliveryOption[] = [];
    let pickupAddressId: string | null = null;
    let requestVersion = 0;

    function updateSummary() {
      const option = choices.find(({ method }) => method === selected);
      const selection = saved;
      const matchesSaved = selection && option &&
        selection.method === option.method &&
        selection.currencyCode === currencyCode &&
        selection.addressId === (option.method === "PICKUP" ? pickupAddressId : address.value) &&
        selection.addressMatches &&
        (option.method !== "PICKUP" || selection.destination === option.pickupAddress) &&
        selection.subtotal === cartSubtotal &&
        selection.shippingAmount === option.amount &&
        selection.minimumDays === option.minimumDays &&
        selection.maximumDays === option.maximumDays;

      save.disabled = !option || Boolean(matchesSaved);
      subtotal.textContent = formatDeliveryAmount(cartSubtotal, currencyCode);
      cost.textContent = option ? deliveryCharge(option, currencyCode) : "—";
      total.textContent = option
        ? formatDeliveryAmount(matchesSaved ? selection.total : addAmounts(cartSubtotal, option.amount ?? "0"), currencyCode)
        : "—";
      savedLabel.textContent = matchesSaved ? `ذخیره شد · ${selection.destination}` : "";
    }

    function renderChoices() {
      options.replaceChildren();
      if (!choices.some(({ method }) => method === selected)) selected = undefined;
      for (const option of choices) {
        const row = template.content.cloneNode(true) as DocumentFragment;
        const input = row.querySelector<HTMLInputElement>("input")!;
        const label = row.querySelector<HTMLLabelElement>("label")!;
        input.value = option.method;
        input.id = `delivery-${option.method.toLowerCase()}`;
        input.checked = option.method === selected;
        label.htmlFor = input.id;
        label.querySelector("strong")!.textContent = deliveryLabels[option.method];
        const details = label.querySelectorAll("span");
        details[0].textContent = deliveryCharge(option, currencyCode);
        details[1].textContent = option.pickupAddress ?? deliveryEstimate(option);
        options.append(row);
      }
      updateSummary();
    }

    async function loadQuote() {
      const version = ++requestVersion;
      choices = launchPickup;
      pickupAddressId = null;
      const entry = shippingAddresses.find(({ id }) => id === address.value);
      if (!entry) {
        renderChoices();
        showStatus("برای ارسال، آدرس تحویل را انتخاب کنید.");
        return;
      }

      options.replaceChildren();
      save.disabled = true;
      subtotal.textContent = formatDeliveryAmount(cartSubtotal, currencyCode);
      cost.textContent = "—";
      total.textContent = "—";
      savedLabel.textContent = "";
      showStatus("در حال دریافت گزینه‌های تحویل…");
      try {
        const quote = await getDeliveryQuote({ city: entry.city, country: entry.country }, currencyCode);
        if (version !== requestVersion) return;
        choices = quote.options;
        const isLaunchMarket = launchMarket && sameMarket(launchMarket, quote);
        if (!isLaunchMarket || (saved?.method === "PICKUP" && saved.addressId === entry.id)) {
          pickupAddressId = entry.id;
        }
        showStatus();
      } catch (error) {
        if (version !== requestVersion) return;
        const code = error instanceof ClientError && error.response.errors?.[0]?.extensions?.code;
        if (code === "UNSUPPORTED_DELIVERY_DESTINATION") {
          showStatus("ارسال به این مقصد امکان‌پذیر نیست.");
        } else if (code === "UNSUPPORTED_DELIVERY_CURRENCY") {
          showStatus("ارسال به این آدرس با واحد پول سبد خرید امکان‌پذیر نیست.");
        } else {
          showStatus("دریافت گزینه‌های ارسال امکان‌پذیر نبود. دوباره آدرس را انتخاب کنید.");
        }
      }
      renderChoices();
    }

    if (saved?.addressId && shippingAddresses.some(({ id }) => id === saved?.addressId)) {
      address.value = saved.addressId;
    } else if (shippingAddresses.length === 1 && saved?.method !== "PICKUP") {
      address.value = shippingAddresses[0].id;
    }
    form.hidden = false;
    address.addEventListener("change", loadQuote);
    options.addEventListener("change", (event) => {
      const input = event.target as HTMLInputElement;
      selected = choices.find(({ method }) => method === input.value)?.method;
      updateSummary();
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!selected || save.disabled) return;
      const radios = options.querySelectorAll<HTMLInputElement>("input");
      address.disabled = true;
      for (const radio of radios) radio.disabled = true;
      save.disabled = true;
      try {
        const confirmed = await saveOrderDelivery(token, {
          orderId: cart.id,
          addressId: selected === "PICKUP" ? pickupAddressId ?? undefined : address.value,
          method: selected,
          currencyCode,
        });
        saved = confirmed;
        cartSubtotal = confirmed.subtotal;
        choices = choices.map((option) => option.method === confirmed.method
          ? {
              ...option,
              amount: confirmed.shippingAmount,
              minimumDays: confirmed.minimumDays,
              maximumDays: confirmed.maximumDays,
              pickupAddress: confirmed.method === "PICKUP" ? confirmed.destination : null,
            }
          : option);
        renderChoices();
        showStatus("شیوهٔ تحویل ذخیره شد.");
      } catch {
        showStatus("ذخیرهٔ شیوهٔ تحویل انجام نشد. سبد خرید و آدرس را بررسی کنید.");
      } finally {
        address.disabled = false;
        for (const radio of radios) radio.disabled = false;
        updateSummary();
      }
    });
    await loadQuote();
  } catch {
    showStatus("دریافت اطلاعات ارسال امکان‌پذیر نبود.");
  }
}

void setup();
