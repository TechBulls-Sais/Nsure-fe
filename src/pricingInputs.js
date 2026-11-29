import { request } from "./api";

// NS-SH03-001: the pricing endpoints refuse a request without an explicit effective date, currency and product
// version; nothing is defaulted on the server. Screens ask what is in force for the product and send it.
const cache = new Map();

/** The explicit inputs in force for {@code product} today: {effectiveDate, currency, productVersion, …}. */
export async function pricingInputs(session, product) {
  const key = product + "|" + new Date().toISOString().slice(0, 10);
  if (!cache.has(key)) {
    cache.set(
      key,
      request(session, "/portfolio/pricing-inputs?product=" + encodeURIComponent(product)).then((r) => r.data).catch((e) => {
        cache.delete(key);
        throw e;
      }),
    );
  }
  return cache.get(key);
}

/** The body with effectiveDate, currency and productVersion added where the caller did not state them. */
export async function withPricingInputs(session, body) {
  if (!body?.product) return body;
  const inputs = await pricingInputs(session, body.product);
  const out = { ...body };
  if (!out.effectiveDate) out.effectiveDate = inputs.effectiveDate;
  if (!out.currency) out.currency = inputs.currency;
  if (out.productVersion === undefined || out.productVersion === "") {
    if (inputs.productVersion !== null && inputs.productVersion !== undefined) out.productVersion = inputs.productVersion;
  }
  return out;
}
