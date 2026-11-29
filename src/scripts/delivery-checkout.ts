import { ClientError } from "graphql-request";
import { getAddresses } from "../lib/address";
import { getAccessToken } from "../lib/auth";
import { getCart } from "../lib/cart";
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
import type { Address } from "../types/address";
import type { DeliveryMethod, DeliveryOption } from "../types/delivery";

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

async function setup() {
  const token = getAccessToken();
  if (!token) {
    window.location.assign("/auth");
    return;
  }

  try {
    const [cart, addresses, market] = await Promise.all([getCart(), getAddresses(), getDeliveryMarket()]);
    if (!cart?.orderItems.length) {
      showStatus("سبد خریدی با کالا برای تحویل وجود ندارد.");
      return;
    }
    if (!cart.currencyCode || cart.currencyCode !== market.currencyCode) {
      showStatus("ارسال با واحد پول سبد خرید امکان‌پذیر نیست.");
      return;
    }
    const currencyCode = cart.currencyCode;

    const shippingAddresses = addresses.filter(({ type }) => type === "SHIPPING");
    for (const entry of shippingAddresses) {
      address.add(new Option(addressLabel(entry), entry.id));
    }

    const cartSubtotal = cart.itemsSubtotal;
    subtotal.textContent = formatDeliveryAmount(cartSubtotal, currencyCode);

    let saved = await getOrderDelivery(token, cart.id);
    let selected: DeliveryMethod | undefined = saved?.method;
    let choices: DeliveryOption[] = [];
    let requestVersion = 0;

    function updateSummary() {
      const option = choices.find(({ method }) => method === selected);
      const selectedAddress = shippingAddresses.find(({ id }) => id === address.value);
      const destination = option?.pickupAddress ?? (selectedAddress && addressLabel(selectedAddress));
      const selection = saved;
      const matchesSaved = selection && option &&
        selection.method === option.method &&
        selection.currencyCode === currencyCode &&
        selection.addressId === (option.method === "PICKUP" ? null : address.value) &&
        selection.destination === destination &&
        selection.subtotal === cartSubtotal &&
        selection.shippingAmount === option.amount &&
        selection.minimumDays === option.minimumDays &&
        selection.maximumDays === option.maximumDays;

      save.disabled = !option || Boolean(matchesSaved);
      cost.textContent = option ? deliveryCharge(option, currencyCode) : "—";
      total.textContent = option
        ? formatDeliveryAmount(matchesSaved ? selection.total : Number(cartSubtotal) + Number(option.amount ?? 0), currencyCode)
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
      choices = market.options.filter(({ method }) => method === "PICKUP");
      const entry = shippingAddresses.find(({ id }) => id === address.value);
      if (!entry) {
        renderChoices();
        showStatus("برای ارسال، آدرس تحویل را انتخاب کنید.");
        return;
      }

      options.replaceChildren();
      save.disabled = true;
      cost.textContent = "—";
      total.textContent = "—";
      savedLabel.textContent = "";
      showStatus("در حال دریافت گزینه‌های تحویل…");
      try {
        const quote = await getDeliveryQuote({ city: entry.city, country: entry.country }, currencyCode);
        if (version !== requestVersion) return;
        choices = quote.options;
        showStatus();
      } catch (error) {
        if (version !== requestVersion) return;
        const unsupported = error instanceof ClientError && error.response.errors?.some(
          ({ extensions }) => extensions?.code === "UNSUPPORTED_DELIVERY_DESTINATION",
        );
        showStatus(unsupported
          ? `ارسال در حال حاضر فقط برای شهر ${market.city} امکان‌پذیر است.`
          : "دریافت گزینه‌های ارسال امکان‌پذیر نبود. دوباره آدرس را انتخاب کنید.");
      }
      renderChoices();
    }

    if (saved?.addressId && shippingAddresses.some(({ id }) => id === saved?.addressId)) {
      address.value = saved.addressId;
    } else if (shippingAddresses.length === 1) {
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
        saved = await saveOrderDelivery(token, {
          orderId: cart.id,
          addressId: selected === "PICKUP" ? undefined : address.value,
          method: selected,
          currencyCode,
        });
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
