// JSON-LD schema renderer. Reads schema-stub names from page frontmatter,
// hydrates them with brand + page context, returns one JSON-LD object per stub.
// Skill 3 substitutes the actual schema stubs at scaffold time; this file is
// the runtime view that Astro renders.

import { brand, entityId } from "./brand";
import { googleNameOr } from "./siteName";
import { pageDates, pagePath } from "./pageDates";

export type PageSchemaContext = {
  archetype: string;
  url: string;
  title: string;
  meta_description: string;
  hero_image_url?: string;
  faq?: { question: string; answer: string }[];
  breadcrumb?: { name: string; url?: string }[];
  service_display?: string;
  // GBP services mapped onto this page (Service.hasOfferCatalog)
  service_offers?: string[];
  city?: string;
  state?: string;
  post_published_at?: string;
  post_updated_at?: string;
  // E-E-A-T byline (blog): a named person on file, else the business
  author_name?: string;
  primary_service_display?: string;
  youtube_id?: string;
  video_transcript?: string;
  // City×service page extras (competitor-teardown schema upgrades)
  dispatch_sentence?: string;
  date_modified?: string;
  // Secondary office this page's city is served from (~/lib/dispatch
  // servingOffice): its LocalBusiness node replaces the main-office one.
  office?: {
    office_slug: string; street: string; city: string; state: string;
    zip?: string; lat?: number | null; lng?: number | null;
    gbp_rating_value?: string | null; gbp_review_count?: string | null;
  } | null;
};

const safe = (v: unknown) => (v == null || v === "" ? undefined : v);

// rankai:credential-schema (Santino 2026-11-26). Every verified credential
// (brand.ts credentials, written by scripts/credentials_rollout.py from the one
// store) as hasCredential: credentialCategory license | certification |
// accreditation, recognizedBy the issuer, identifier = the number on file.
// IICRC courses held by the technicians (holder "technicians") are not the
// company's credential and stay out. The BBB profile itself stays in sameAs.
type SchemaCredential = { name: string; kind?: string; number?: string; authority?: string; url?: string; state?: string; holder?: string };
const SCHEMA_CREDENTIALS = ((brand as { credentials?: SchemaCredential[] }).credentials || [])
  .filter((c) => c && c.name && c.holder !== "technicians");
function credentialSchema() {
  if (!SCHEMA_CREDENTIALS.length) return {};
  return {
    hasCredential: SCHEMA_CREDENTIALS.map((c) => ({
      "@type": "EducationalOccupationalCredential",
      name: c.kind === "license" && c.state && !c.name.includes(c.state) ? `${c.state} ${c.name}` : c.name,
      credentialCategory: c.kind || "certification",
      ...(c.number ? { identifier: c.number } : {}),
      ...(c.authority ? { recognizedBy: { "@type": "Organization", name: c.authority } } : {}),
      ...(c.kind === "license" && c.state ? { validIn: { "@type": "AdministrativeArea", name: c.state } } : {}),
      ...(c.url ? { url: c.url } : {}),
    })),
  };
}
// rankai:credential-schema end

// 24/7 gate — same brand.hours regex as the Header announcement bar. Only 24/7
// restoration brands get the EmergencyService typing; scheduled-hours trades
// (e.g. construction) stay plain LocalBusiness.
const IS_247 = /24\s*[\/x-]?\s*7|24 ?hours/i.test(String(brand.hours || ""));

// rankai:schema-hours (Santino 2026-11-21): the hours Google
// reads. AVAILABILITY 24/7 is the default for every trade (the AI receptionist
// answers day and night, scripts/availability.py); brand.openingHoursSpec is
// written by scripts/schema_hours.py: 24/7 when brand.available247, else the
// client's real Google hours, else none. A brand.ts without the field: 24/7
// unless brand.available247 is false. EmergencyService typing (IS_247 above)
// stays on the emergency-service rule, not on availability.
type HoursSpec = { days: string[]; opens: string; closes: string };
const _b = brand as { openingHoursSpec?: HoursSpec[]; available247?: boolean };
const HOURS_SPEC: HoursSpec[] = Array.isArray(_b.openingHoursSpec)
  ? _b.openingHoursSpec
  : _b.available247 === false
    ? []
    : [{ days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
         opens: "00:00", closes: "23:59" }];

function localBusiness(ctx: PageSchemaContext) {
  // City×service pages get the teardown upgrades: EmergencyService typing
  // (24/7 brands only), the page city as areaServed, the quotable dispatch
  // sentence in the description, and dateModified freshness from the page's
  // generated_at frontmatter (fallback: build date).
  const isCityService = ctx.archetype === "service-area-service" && !!ctx.city;
  // Bay Area pages (Cole 2026-10-26): the business node is the Hayward
  // office, same @id and address as its /locations/ page, so the page never
  // mixes the Vista street with a Hayward city.
  const o = ctx.office;
  const officeUrl = o ? `${brand.canonicalUrl}/locations/${o.office_slug}/` : "";
  return {
    "@context": "https://schema.org",
    "@type": isCityService && IS_247 ? ["LocalBusiness", "EmergencyService"] : "LocalBusiness",
    "@id": o ? `${officeUrl}#localbusiness` : entityId,
    // When a registered DBA exists it IS the business name (matches the
    // GBP + every citation BrightLocal builds); the pre-rename brand stays
    // discoverable as alternateName so Google links old and new identities.
    name: googleNameOr(brand.dbaName || brand.displayName),
    legalName: brand.legalName,
    alternateName: brand.dbaName
      ? [brand.displayName, brand.shortName].filter(
          (n, i, a) => n !== brand.dbaName && a.indexOf(n) === i)
      : brand.shortName,
    url: o ? officeUrl : brand.canonicalUrl,
    telephone: brand.phoneRaw,
    email: brand.email,
    image: brand.logoUrl,
    logo: brand.logoUrl,
    priceRange: "$$",
    address: o
      ? {
          "@type": "PostalAddress",
          streetAddress: o.street,
          addressLocality: o.city,
          addressRegion: o.state,
          postalCode: safe(o.zip),
          addressCountry: "US",
        }
      : {
          "@type": "PostalAddress",
          streetAddress: brand.streetAddress,
          addressLocality: brand.addressCity,
          addressRegion: brand.addressState,
          postalCode: brand.postalCode,
          addressCountry: "US",
        },
    geo: o
      ? (o.lat != null && o.lng != null
          ? { "@type": "GeoCoordinates", latitude: o.lat, longitude: o.lng }
          : undefined)
      : {
          "@type": "GeoCoordinates",
          latitude: brand.lat,
          longitude: brand.lng,
        },
    ...(o ? { parentOrganization: { "@type": "Organization", "@id": `${brand.canonicalUrl}/#organization` } } : {}),
    ...(HOURS_SPEC.length
      ? {
          openingHoursSpecification: HOURS_SPEC.map((h) => ({
            "@type": "OpeningHoursSpecification",
            dayOfWeek: h.days,
            opens: h.opens,
            closes: h.closes,
          })),
        }
      : {}),
    sameAs: brand.sameAsUrls,
    ...credentialSchema(),
    foundingDate: brand.foundedYear,
    // AggregateRating — values come straight from the live Google Business Profile,
    // synced into brand.ts by scripts/sync_brand_reviews.py (never hand-edited; we
    // publish REAL ratings only). Emitted ONLY when both gbpRatingValue and
    // gbpReviewCount are present — sites without a GBP rating get no rating markup.
    aggregateRating: safe(brand.gbpRatingValue) && safe(brand.gbpReviewCount)
      ? {
          "@type": "AggregateRating",
          ratingValue: brand.gbpRatingValue,
          reviewCount: brand.gbpReviewCount,
          bestRating: "5",
          worstRating: "1",
        }
      : undefined,
    ...(isCityService
      ? {
          areaServed: { "@type": "City", name: ctx.city },
          // The description is EXACTLY the quotable dispatch sentence so the
          // schema repeats the on-page claim verbatim (see ~/lib/dispatch —
          // data-gated, never invented). Deliberately not meta_description:
          // plan-generated meta copy can carry claims the brand data doesn't back.
          description: safe(ctx.dispatch_sentence) ?? safe(ctx.meta_description),
          ...(ctx.date_modified ? { dateModified: String(ctx.date_modified).slice(0, 10) } : {}),
        }
      : {}),
  };
}

function organization() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${brand.canonicalUrl}/#organization`,
    name: googleNameOr(brand.dbaName || brand.legalName),
    legalName: brand.legalName,
    alternateName: brand.dbaName
      ? [brand.displayName, brand.shortName].filter(
          (n, i, a) => n !== brand.dbaName && a.indexOf(n) === i)
      : brand.shortName,
    url: brand.canonicalUrl,
    logo: { "@type": "ImageObject", url: brand.logoUrl },
    telephone: brand.phoneRaw,
    email: brand.email,
    foundingDate: brand.foundedYear,
    sameAs: brand.sameAsUrls,
    ...credentialSchema(),
  };
}

function website() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${brand.canonicalUrl}/#website`,
    url: brand.canonicalUrl,
    name: brand.displayName,
    alternateName: brand.shortName,
    description: brand.tagline,
    publisher: { "@id": `${brand.canonicalUrl}/#organization` },
    inLanguage: "en-US",
  };
}

function service(ctx: PageSchemaContext) {
  if (!ctx.service_display) return undefined;
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    serviceType: ctx.service_display,
    name: ctx.city ? `${ctx.service_display} in ${ctx.city}` : ctx.service_display,
    provider: { "@id": ctx.office ? `${brand.canonicalUrl}/locations/${ctx.office.office_slug}/#localbusiness` : entityId },
    areaServed: ctx.city
      ? { "@type": "City", name: ctx.city, addressRegion: ctx.state, addressCountry: "US" }
      : { "@type": "AdministrativeArea", name: brand.primaryState },
    url: `${brand.canonicalUrl}${ctx.url}`,
    description: ctx.meta_description,
    // GBP <-> site parity (Santino 2026-09-30): the GBP services this page covers
    ...(ctx.service_offers && ctx.service_offers.length
      ? {
          hasOfferCatalog: {
            "@type": "OfferCatalog",
            name: `${ctx.service_display} services`,
            itemListElement: ctx.service_offers.map((n) => ({
              "@type": "Offer",
              itemOffered: { "@type": "Service", name: n },
            })),
          },
        }
      : {}),
  };
}

function blogPublisher(ctx: PageSchemaContext, bizName: string) {
  // A post about a city served from a secondary office (frontmatter
  // office_slug, AI search 12-21 Hayward): the publisher is that office's
  // LocalBusiness node (same @id and address as its /locations/ page) with
  // that office's OWN Google rating; no rating when the office has none
  // synced, never the main office's.
  const o = ctx.office;
  if (o) {
    const officeUrl = `${brand.canonicalUrl}/locations/${o.office_slug}/`;
    return {
      "@type": "LocalBusiness",
      "@id": `${officeUrl}#localbusiness`,
      name: bizName,
      url: officeUrl,
      telephone: brand.phoneRaw,
      logo: { "@type": "ImageObject", url: brand.logoUrl },
      image: brand.logoUrl,
      ...(safe(o.gbp_rating_value) && safe(o.gbp_review_count)
        ? { aggregateRating: { "@type": "AggregateRating", ratingValue: o.gbp_rating_value,
            reviewCount: o.gbp_review_count, bestRating: "5", worstRating: "1" } }
        : {}),
      address: {
        "@type": "PostalAddress",
        streetAddress: o.street,
        addressLocality: o.city,
        addressRegion: o.state,
        postalCode: safe(o.zip),
        addressCountry: "US",
      },
      parentOrganization: { "@type": "Organization", "@id": `${brand.canonicalUrl}/#organization` },
    };
  }
  return {
    "@type": "LocalBusiness",
    "@id": entityId,
    name: bizName,
    url: brand.canonicalUrl,
    telephone: brand.phoneRaw,
    logo: { "@type": "ImageObject", url: brand.logoUrl },
    image: brand.logoUrl,
    // rankai:blog-rating (Santino 2026-11-17): the client's live Google rating on the
    // post's LocalBusiness, the same values and gate as the site-wide node.
    ...(safe(brand.gbpRatingValue) && safe(brand.gbpReviewCount)
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: brand.gbpRatingValue,
          reviewCount: brand.gbpReviewCount, bestRating: "5", worstRating: "1" } }
      : {}),
    address: {
      "@type": "PostalAddress",
      streetAddress: brand.streetAddress,
      addressLocality: brand.addressCity,
      addressRegion: brand.addressState,
      postalCode: brand.postalCode,
      addressCountry: "US",
    },
  };
}

function blogPosting(ctx: PageSchemaContext) {
  // E-E-A-T (2026-10-03): the author is a real person on file (frontmatter
  // `author`, from companies.account_owner_name) when we have one, else the
  // business. The publisher is the LocalBusiness entity itself (same @id as
  // the site-wide LocalBusiness node), not an anonymous Organization.
  const bizName = googleNameOr(brand.dbaName || brand.displayName);
  const author = ctx.author_name
    ? {
        "@type": "Person",
        name: ctx.author_name,
        url: `${brand.canonicalUrl}/about/`,
        worksFor: { "@id": entityId },
      }
    : { "@type": "Organization", name: bizName, url: `${brand.canonicalUrl}/about/` };
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: ctx.title,
    description: ctx.meta_description,
    image: ctx.hero_image_url,
    datePublished: ctx.post_published_at,
    dateModified: ctx.post_updated_at ?? ctx.post_published_at,
    author,
    publisher: blogPublisher(ctx, bizName),
    mainEntityOfPage: { "@type": "WebPage", "@id": `${brand.canonicalUrl}${ctx.url}` },
    articleSection: ctx.primary_service_display,
  };
}

function videoObject(ctx: PageSchemaContext) {
  if (!ctx.youtube_id) return undefined;
  return {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: ctx.title,
    description: ctx.meta_description,
    thumbnailUrl: `https://img.youtube.com/vi/${ctx.youtube_id}/maxresdefault.jpg`,
    uploadDate: ctx.post_published_at,
    contentUrl: `https://www.youtube.com/watch?v=${ctx.youtube_id}`,
    embedUrl: `https://www.youtube.com/embed/${ctx.youtube_id}`,
    ...(ctx.video_transcript ? { transcript: ctx.video_transcript } : {}),
    publisher: {
      "@type": "Organization",
      name: googleNameOr(brand.displayName),
      logo: { "@type": "ImageObject", url: brand.logoUrl },
    },
  };
}

function faqPage(ctx: PageSchemaContext) {
  if (!ctx.faq || ctx.faq.length === 0) return undefined;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: ctx.faq.map((q) => ({
      "@type": "Question",
      name: q.question,
      acceptedAnswer: { "@type": "Answer", text: q.answer },
    })),
  };
}

function breadcrumbList(ctx: PageSchemaContext) {
  if (!ctx.breadcrumb || ctx.breadcrumb.length < 2) return undefined;
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: ctx.breadcrumb.map((c, i) => {
      const isLast = i === ctx.breadcrumb!.length - 1;
      const item: any = { "@type": "ListItem", position: i + 1, name: c.name };
      if (!isLast && c.url) item.item = `${brand.canonicalUrl}${c.url}`;
      return item;
    }),
  };
}

const RESOLVERS: Record<string, (ctx: PageSchemaContext) => unknown | undefined> = {
  "local-business": localBusiness,
  organization,
  website,
  service,
  "blog-posting": blogPosting,
  "video-object": videoObject,
  faq: faqPage,
  "breadcrumb-list": breadcrumbList,
  // "aggregate-rating" is embedded inside local-business, not emitted standalone
};

// rankai:page-dates (AI Search 2026-11-27). Every page's real content dates
// (~/lib/pageDates, from git history; the sitemap lastmod reads the same file):
// a WebPage node with datePublished + dateModified, the BlogPosting's
// dateModified and the city x service LocalBusiness dateModified.
function webPage(ctx: PageSchemaContext, d: { modified: string; published: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${brand.canonicalUrl}${pagePath(ctx.url)}#webpage`,
    url: `${brand.canonicalUrl}${pagePath(ctx.url)}`,
    name: ctx.title,
    datePublished: d.published,
    dateModified: d.modified,
    isPartOf: { "@id": `${brand.canonicalUrl}/#website` },
    about: { "@id": entityId },
    inLanguage: "en-US",
  };
}

export function renderSchema(stubs: string[], ctx: PageSchemaContext): unknown[] {
  const d = pageDates(ctx.url);
  const c: PageSchemaContext = d ? { ...ctx, date_modified: d.modified, post_updated_at: d.modified } : ctx;
  const blocks = stubs
    .map((s) => RESOLVERS[s]?.(c))
    .filter((x) => x !== undefined && x !== null);
  if (d && !stubs.includes("blog-posting")) blocks.push(webPage(c, d));
  return blocks;
}
// rankai:page-dates end
