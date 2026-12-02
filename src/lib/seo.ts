/** Canonical public origin. Keep every shared URL on this origin. */
export const SITE_URL = "https://goguard.ng";
export const SITE_NAME = "GoGuard";
export const SITE_EMAIL = "admin@goguard.ng";
export const OG_IMAGE = `${SITE_URL}/og-image.png`;
export const LOGO_URL = `${SITE_URL}/icons/icon-512x512.png`;

/** Absolute URL for a public route, used by canonical and Open Graph tags. */
export function pageUrl(path: string) {
  if (path === "/") return `${SITE_URL}/`;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

type PageSeo = {
  title: string;
  description: string;
  path: string;
  image?: string;
  type?: "website" | "article";
  noindex?: boolean;
};

/**
 * Meta and canonical links for a public page. Search engines and AI crawlers
 * read the same title, description, canonical URL and social image.
 */
export function pageSeo({
  title,
  description,
  path,
  image = OG_IMAGE,
  type = "website",
  noindex = false,
}: PageSeo) {
  const url = pageUrl(path);
  const meta = [
    { title },
    { name: "description", content: description },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: url },
    { property: "og:type", content: type },
    { property: "og:image", content: image },
    { property: "og:image:alt", content: `${SITE_NAME} logo` },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: image },
  ] as const;

  return {
    meta: noindex ? [...meta, { name: "robots", content: "noindex, nofollow" }] : [...meta],
    links: [{ rel: "canonical", href: url }],
  };
}

/**
 * Organization, WebSite and SoftwareApplication data. This is what search
 * engines and AI answer engines use to identify the brand, logo and product.
 */
export const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      legalName: "GoGuard",
      url: SITE_URL,
      logo: LOGO_URL,
      image: OG_IMAGE,
      email: SITE_EMAIL,
      description:
        "GoGuard is a school management and child safety platform for private schools in Nigeria. It covers pupils, attendance, QR gate passes and school transport.",
      areaServed: { "@type": "Country", name: "Nigeria" },
      contactPoint: {
        "@type": "ContactPoint",
        email: SITE_EMAIL,
        contactType: "sales",
        areaServed: "NG",
        availableLanguage: "English",
      },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      description:
        "School management and child safety: pupils, attendance, QR gate passes and live school transport.",
      publisher: { "@id": `${SITE_URL}/#organization` },
      inLanguage: "en-NG",
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#software`,
      name: SITE_NAME,
      url: SITE_URL,
      image: OG_IMAGE,
      applicationCategory: "BusinessApplication",
      applicationSubCategory: "School management",
      operatingSystem: "Web, Android, iOS",
      description:
        "GoGuard helps schools manage pupils, classes, attendance, gate passes and school buses, and gives parents a live view of pick-up and drop-off.",
      publisher: { "@id": `${SITE_URL}/#organization` },
      featureList: [
        "Pupil and class management",
        "Attendance from gate and bus scans",
        "QR gate passes with guardian photos",
        "Live school bus tracking and parent alerts",
        "Fees, reports and staff roles",
      ],
      offers: {
        "@type": "AggregateOffer",
        priceCurrency: "NGN",
        lowPrice: "33300",
        highPrice: "13500",
        offerCount: "3",
        url: `${SITE_URL}/pricing`,
      },
    },
  ],
} as const;
