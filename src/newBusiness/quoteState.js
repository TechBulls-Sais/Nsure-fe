// Nsure 06 (NS-17, NS-19): what the new-business wizard holds about the chosen plan and its price, kept free of React
// so the rules can be tested on their own. The server prices and stores every quote; the screen only shows the one it
// will submit, and submits that quote by reference and version, never a price of its own.

/** The plans a product sells. */
export function productTiers(product) {
  return product?.tiers || [];
}

/** The plan a product opens on: its most-chosen one, else its first, else none. */
export function defaultTier(product) {
  const tiers = productTiers(product);
  return tiers.find((tier) => tier.popular) || tiers[0] || null;
}

// Headline figures are display strings ("from BWP 230"); this reads the number back out for a product without plans.
function amountOf(text) {
  return Number(String(text ?? "").replace(/[^0-9]/g, "")) || 0;
}

/**
 * The wizard's cover after a product is chosen. A choice that names no product on sale (a select can report "" while
 * its options change) keeps the product already chosen when it is still on sale, else clears the plan and price; it
 * never reads a missing product. A real change clears the covered lives with the old product's plan.
 */
export function chooseProduct(data, products, name) {
  const list = products || [];
  const product = list.find((item) => item.name === name);
  if (!product) {
    if (data.product && list.some((item) => item.name === data.product)) return { data, resetLives: false };
    return { data: { ...data, product: "", tier: "", amount: 0, premium: 0 }, resetLives: true };
  }
  if (product.name === data.product) return { data, resetLives: false };
  const tier = defaultTier(product);
  return {
    data: {
      ...data,
      product: product.name,
      tier: tier?.name || "",
      amount: tier ? tier.cover : amountOf(product.cover),
      premium: tier ? tier.premium : amountOf(product.premium),
    },
    resetLives: true,
  };
}

/**
 * The wizard's cover after a plan is chosen (NS-17). A plan that is not on the product (an empty or stale value from
 * the select while the product changes) keeps the plan already chosen when the product sells it, else leaves no plan
 * chosen; it never reads a missing plan. The covered lives are kept only on a plan priced per life, the only kind that
 * takes them; the price on screen is asked again either way.
 */
export function chooseTier(data, tiers, name) {
  const list = tiers || [];
  const tier = list.find((item) => item.name === name);
  if (!tier) {
    if (data.tier && list.some((item) => item.name === data.tier)) return { data, resetLives: false };
    return { data: { ...data, tier: "", amount: 0, premium: 0 }, resetLives: true };
  }
  return {
    data: { ...data, tier: tier.name, amount: tier.cover, premium: tier.premium },
    resetLives: !tier.priceIsFrom,
  };
}

/** What is asked to be priced; the same request twice is the same key. */
export function quoteKey(body) {
  return body ? JSON.stringify(body) : "";
}

/**
 * Whether a price that came back is still for what is on screen (NS-17): a response for another product or plan,
 * or for a request since replaced, is dropped rather than shown.
 */
export function quoteMatches(requested, response) {
  if (!requested || !response) return false;
  if (response.product != null && response.product !== requested.product) return false;
  if (response.tier != null && (response.tier || "") !== (requested.tier || "")) return false;
  return true;
}

/**
 * Hands out a number per request and says whether a response is for the latest one; earlier requests are aborted
 * when the platform supports it, and ignored when they still answer.
 */
export function latestOnly(makeController = () => (typeof AbortController === "function" ? new AbortController() : null)) {
  let current = 0;
  let controller = null;
  return {
    begin() {
      if (controller) controller.abort();
      controller = makeController();
      current += 1;
      return { id: current, signal: controller?.signal };
    },
    isLatest(ticket) {
      return Boolean(ticket) && ticket.id === current;
    },
    cancel() {
      if (controller) controller.abort();
      controller = null;
      current += 1;
    },
  };
}

/**
 * What a new application sends (NS-19): the quote the review showed, by reference and version. The premium and cover
 * are the quote's; a figure sent beside it is left out so the server never has two prices to choose between.
 */
export function applicationBody(data, quote, extra = {}) {
  const body = { ...data, ...extra };
  delete body.premium;
  delete body.amount;
  if (quote?.ref) {
    body.quoteRef = quote.ref;
    body.quoteVersion = quote.version;
  }
  return body;
}

/** The benefits the quote names, as the product's own wording has them (NS-19: never a generic label). */
export function benefitLabels(quote) {
  const benefits = quote?.trace?.benefits;
  return Array.isArray(benefits) ? benefits.filter((b) => typeof b === "string" && b.trim()) : [];
}

/** True when the server refused the application because the quote changed under it (409): the review starts again. */
export function quoteReplaced(error) {
  return error?.status === 409;
}
