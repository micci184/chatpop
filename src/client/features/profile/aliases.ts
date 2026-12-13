import type { Region } from "../../../shared/schemas";

/**
 * Short forms people type for a country that its names in the shipped display languages
 * (`Intl.DisplayNames`) do not contain (UI-09). Reviewed and static: no external data, no guess. Each
 * alias carries the language it is written in, for `lang` on the hint that shows it. Extended on request;
 * documented in docs/geo-data.md. A new display language (#98) adds its own short forms here.
 */
export interface Alias {
  readonly text: string;
  readonly lang: string;
}

export const COUNTRY_ALIASES: Readonly<Partial<Record<Region, readonly Alias[]>>> = {
  US: [
    { text: "USA", lang: "en" },
    { text: "America", lang: "en" },
    { text: "米国", lang: "ja" },
  ],
  GB: [
    { text: "UK", lang: "en" },
    { text: "Britain", lang: "en" },
    { text: "England", lang: "en" },
    { text: "英国", lang: "ja" },
  ],
  KR: [
    { text: "Korea", lang: "en" },
    { text: "한국", lang: "ko" },
    { text: "남한", lang: "ko" },
    { text: "南韩", lang: "zh-Hans" },
    { text: "韓國", lang: "zh-Hant" },
  ],
  KP: [
    { text: "DPRK", lang: "en" },
    { text: "조선", lang: "ko" },
  ],
  CN: [{ text: "PRC", lang: "en" }],
  TW: [{ text: "臺灣", lang: "zh-Hant" }],
  JP: [
    { text: "Nippon", lang: "en" },
    { text: "Nihon", lang: "en" },
  ],
  AE: [{ text: "UAE", lang: "en" }],
  NL: [{ text: "Holland", lang: "en" }],
  CZ: [{ text: "Czech Republic", lang: "en" }],
  CI: [{ text: "Ivory Coast", lang: "en" }],
  TR: [{ text: "Turkey", lang: "en" }],
  SZ: [{ text: "Swaziland", lang: "en" }],
  MK: [{ text: "Macedonia", lang: "en" }],
  CV: [{ text: "Cape Verde", lang: "en" }],
  TL: [{ text: "East Timor", lang: "en" }],
  RU: [{ text: "Russian Federation", lang: "en" }],
  DE: [{ text: "Deutschland", lang: "de" }],
  ES: [{ text: "España", lang: "es" }],
};
