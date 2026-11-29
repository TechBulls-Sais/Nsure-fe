import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

// NS-UX-003: the interface language. Text comes from a message catalogue keyed by a stable id; a key the chosen
// language lacks falls back to English, so a partly translated screen still reads. The choice is per browser
// (localStorage) and sets <html lang>. English is complete for the keys below; Setswana covers the main navigation
// and the customer portal as a demonstration of the mechanism — it is a demo translation that a native speaker
// should review before go-live.

const STORAGE_KEY = "nsure-language";

export const LANGUAGES = [
  ["en", "English"],
  ["tn", "Setswana"],
];

const en = {
  "ui.workspace": "Workspace",
  "ui.settings": "Settings",
  "ui.signOut": "Sign out",
  "ui.customerSignIn": "Customer sign-in",
  "ui.language": "Language",
  "ui.search": "Ask or jump to anything…",
  "nav.partner-portal": "My portal",
  "nav.overview": "Overview",
  "nav.work-queue": "Work queue",
  "navgroup.customer-care": "Customers",
  "nav.customers": "All customers",
  "nav.applications": "Applications",
  "nav.underwriting": "Underwriting",
  "nav.policies": "Policies",
  "nav.servicing": "Policy servicing",
  "nav.credit-life": "Credit life",
  "nav.claims": "Claims",
  "nav.care-cash": "Hospital cash",
  "nav.collections": "Collections",
  "nav.service-desk": "Service desk",
  "nav.communications": "Communications",
  "navgroup.group-business": "Group business",
  "nav.schemes": "Group schemes",
  "nav.scheme-lifecycle": "Scheme lifecycle",
  "navgroup.products": "Products & pricing",
  "nav.products": "Products",
  "nav.product-config": "Product studio",
  "nav.rate-tables": "Rate tables",
  "nav.configuration": "Configuration",
  "navgroup.finance-partners": "Finance & partners",
  "nav.finance": "Finance",
  "nav.distribution": "Distribution",
  "nav.reinsurance": "Reinsurance",
  "navgroup.insights": "Insights & operations",
  "nav.reports": "Management",
  "nav.integration": "Integration",
  "nav.data-assistants": "Data & assistants",
  "navgroup.administration": "Administration",
  "nav.access": "Access",
  "nav.controls": "Controls",
  "nav.compliance": "Compliance",
  "nav.migration": "Migration",
  "portal.nav": "Customer navigation",
  "portal.policies": "Your policies",
  "portal.toPay": "To pay",
  "portal.claims": "Claims",
  "portal.help": "Help",
  "portal.explore": "Explore cover",
  "portal.kicker": "Your personal insurance space",
  "portal.hello": "Hello, {name}.",
  "portal.withPolicies": "Your policies, your peace of mind. Everything you need, in one place.",
  "portal.noPolicies": "A little protection goes a long way. Let’s find the right cover for you.",
  "portal.verified": "Identity verified",
  "portal.pending": "Verification pending",
  "portal.coverEyebrow": "YOUR COVER AT A GLANCE",
  "portal.signOut": "Sign out",
};

// Demo translation (Setswana) — main navigation and the customer portal. To be reviewed by a native speaker.
const tn = {
  "ui.workspace": "Lefelo la tiro",
  "ui.settings": "Dithulaganyo",
  "ui.signOut": "Tswa",
  "ui.customerSignIn": "Go tsena ga moreki",
  "ui.language": "Puo",
  "ui.search": "Botsa kgotsa tlolela kwa sengweng le sengwe…",
  "nav.partner-portal": "Potala ya me",
  "nav.overview": "Kakaretso",
  "nav.work-queue": "Tiro e e emetseng",
  "navgroup.customer-care": "Bareki",
  "nav.customers": "Bareki botlhe",
  "nav.applications": "Dikopo",
  "nav.underwriting": "Tshekatsheko ya kotsi",
  "nav.policies": "Dipholisi",
  "nav.servicing": "Tirelo ya dipholisi",
  "nav.credit-life": "Inshorense ya sekoloto",
  "nav.claims": "Dikleime",
  "nav.care-cash": "Madi a sepatela",
  "nav.collections": "Kgobokanyo ya dituelo",
  "nav.service-desk": "Tafole ya thuso",
  "nav.communications": "Dikgolagano",
  "navgroup.group-business": "Kgwebo ya ditlhopha",
  "nav.schemes": "Dikimo tsa ditlhopha",
  "nav.scheme-lifecycle": "Botshelo jwa sekimo",
  "navgroup.products": "Ditlhagiso le ditlhwatlhwa",
  "nav.products": "Ditlhagiso",
  "nav.product-config": "Setudio sa ditlhagiso",
  "nav.rate-tables": "Ditafole tsa ditlhwatlhwa",
  "nav.configuration": "Thulaganyo",
  "navgroup.finance-partners": "Ditšhelete le balekane",
  "nav.finance": "Ditšhelete",
  "nav.distribution": "Kabo",
  "nav.reinsurance": "Inshorense-gape",
  "navgroup.insights": "Dikitso le ditiro",
  "nav.reports": "Botsamaisi",
  "nav.integration": "Kopanyo",
  "nav.data-assistants": "Data le bathusi",
  "navgroup.administration": "Tsamaiso",
  "nav.access": "Phitlhelelo",
  "nav.controls": "Ditaolo",
  "nav.compliance": "Kobamelo",
  "nav.migration": "Phudugo",
  "portal.nav": "Tsamaiso ya moreki",
  "portal.policies": "Dipholisi tsa gago",
  "portal.toPay": "Go duelwa",
  "portal.claims": "Dikleime",
  "portal.help": "Thuso",
  "portal.explore": "Batla tshireletso",
  "portal.kicker": "Lefelo la gago la inshorense",
  "portal.hello": "Dumela, {name}.",
  "portal.withPolicies": "Dipholisi tsa gago, kagiso ya gago. Sengwe le sengwe se o se tlhokang, mo lefelong le le lengwe.",
  "portal.noPolicies": "Tshireletso e nnye e thusa thata. A re batle tshireletso e e go siametseng.",
  "portal.verified": "Boitshupo bo netefaditswe",
  "portal.pending": "Netefatso e sa emetswe",
  "portal.coverEyebrow": "TSHIRELETSO YA GAGO KA BONAKO",
  "portal.signOut": "Tswa",
};

export const CATALOGUE = { en, tn };

function initialLanguage() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && CATALOGUE[saved]) return saved;
  } catch {
    // Storage blocked: English.
  }
  return "en";
}

/** The message for a key in a language: the language's own, else English, else the fallback; {name} filled in. */
export function translate(language, key, fallback, values) {
  const text = CATALOGUE[language]?.[key] ?? en[key] ?? fallback ?? key;
  if (!values) return text;
  return Object.entries(values).reduce((out, [k, v]) => out.replaceAll("{" + k + "}", String(v)), text);
}

const I18nContext = createContext({
  language: "en",
  setLanguage: () => {},
  t: (key, fallback, values) => translate("en", key, fallback, values),
});

export function I18nProvider({ children }) {
  const [language, setLanguageState] = useState(initialLanguage);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  const setLanguage = useCallback((next) => {
    if (!CATALOGUE[next]) return;
    setLanguageState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // The choice lasts for this visit only.
    }
  }, []);
  const value = useMemo(
    () => ({ language, setLanguage, t: (key, fallback, values) => translate(language, key, fallback, values) }),
    [language, setLanguage],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}

/** The language switcher for the workspace top bar and the customer portal header. */
export function LanguageSwitch({ className = "" }) {
  const { language, setLanguage, t } = useI18n();
  return (
    <label className={"language-switch " + className}>
      <span className="sr-only">{t("ui.language", "Language")}</span>
      <select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label={t("ui.language", "Language")}>
        {LANGUAGES.map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
