import { BRANDING } from "../../../config/branding";
import type { Locale } from "../../i18n/locale";
import { TAGLINES } from "../landing/taglines";

/** What sharing chatpop itself sends (SHARE-01): the brand's name and tagline and the service URL, nothing else. */
export interface ServiceSharePayload {
  title: string;
  text: string;
  url: string;
}

/**
 * The service URL: `BRANDING.siteUrl` when set, otherwise the page's own origin. Always the root path with no
 * query or fragment, so no session, Passport or visitor data can ride along.
 */
export function serviceShareUrl(siteUrl: string | null, origin: string): string {
  return new URL("/", siteUrl ?? origin).href;
}

export function serviceSharePayload(
  locale: Locale,
  origin: string,
  siteUrl: string | null = BRANDING.siteUrl,
): ServiceSharePayload {
  return {
    title: BRANDING.name,
    text: `${BRANDING.name} – ${TAGLINES[locale]}`,
    url: serviceShareUrl(siteUrl, origin),
  };
}

/** The X web intent for the payload: a plain link, no script or SDK. */
export function xIntentUrl({ text, url }: ServiceSharePayload): string {
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
}
