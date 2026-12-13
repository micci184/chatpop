import type { Localized } from "../../i18n/locale";

/**
 * Top-screen wording, in every display language.
 *
 * PROVISIONAL: the Terms / Privacy texts are drafts (features/legal, I-31) and the age policy is an
 * open operator decision (docs/legal-review.md). When the age policy is decided, the consent wording
 * and the age groups may need to change with it. The usage rules themselves are shown where they
 * matter, at the top of every conversation (features/chat/MessageList.tsx, CHAT_SAFETY_NOTE), and in
 * the Terms.
 */
export interface LandingCopy {
  readonly consent: string;
  readonly cta: string;
  readonly profileLegend: string;
  readonly nickname: string;
  readonly nicknamePlaceholder: string;
  readonly nicknameInvalid: string;
  readonly ageGroup: string;
  readonly region: string;
  readonly unset: string;
  /** The subdivision field's placeholder when it cannot be used yet (GEO-02). */
  readonly subdivisionNeedsCountry: string;
  readonly subdivisionNotAvailable: string;
  readonly subdivisionLoading: string;
  readonly subdivisionLoadFailed: string;
  /** The country / subdivision comboboxes (UI-09): clear button, and the match count once typing settles. */
  readonly clearSelection: string;
  /** `{count}` is replaced by the number of matches. */
  readonly resultCount: string;
  readonly noResults: string;
  readonly displayLanguage: string;
  readonly terms: string;
  readonly privacy: string;
  readonly contact: string;
  readonly siteInfo: string;
}

export const LANDING_COPY_I18N: Localized<LandingCopy> = {
  ja: {
    // Starting is the consent (no checkbox, as in comparable services); the footer links both pages.
    consent: "はじめると、利用規約とプライバシーポリシーに同意したものとみなします。",
    cta: "はじめる",
    profileLegend: "相手に表示するプロフィール（すべて任意）",
    nickname: "ニックネーム",
    nicknamePlaceholder: "未入力なら「匿名」",
    nicknameInvalid:
      "16文字以内で、空白だけにせず、改行や制御文字などの使えない文字を含めないでください。",
    ageGroup: "年代",
    region: "国・地域",
    unset: "選ばない",
    subdivisionNeedsCountry: "先に国・地域を選択",
    subdivisionNotAvailable: "選択肢なし",
    subdivisionLoading: "読み込み中…",
    subdivisionLoadFailed: "読み込めませんでした",
    clearSelection: "選択を解除",
    resultCount: "{count}件の候補",
    noResults: "候補はありません",
    displayLanguage: "表示言語",
    terms: "利用規約",
    privacy: "プライバシーポリシー",
    contact: "お問い合わせ",
    siteInfo: "サイト情報",
  },
  en: {
    consent: "By starting, you agree to the Terms of Use and the Privacy Policy.",
    cta: "Start",
    profileLegend: "Shown to your partner (all optional)",
    nickname: "Nickname",
    nicknamePlaceholder: "“Anonymous” if left empty",
    nicknameInvalid:
      "Use up to 16 characters, not only spaces, and no control or other unsupported characters.",
    ageGroup: "Age",
    region: "Country / region",
    unset: "Not set",
    subdivisionNeedsCountry: "Choose a country first",
    subdivisionNotAvailable: "None available",
    subdivisionLoading: "Loading…",
    subdivisionLoadFailed: "Couldn't load",
    clearSelection: "Clear",
    resultCount: "Results: {count}",
    noResults: "No results",
    displayLanguage: "Display language",
    terms: "Terms of Use",
    privacy: "Privacy Policy",
    contact: "Contact",
    siteInfo: "Site information",
  },
  ko: {
    consent: "시작하면 이용약관과 개인정보 처리방침에 동의한 것으로 간주합니다.",
    cta: "시작하기",
    profileLegend: "상대에게 표시할 프로필 (모두 선택)",
    nickname: "닉네임",
    nicknamePlaceholder: "비워 두면 ‘익명’",
    nicknameInvalid:
      "16자 이내로, 공백만 입력하지 말고, 줄바꿈이나 제어 문자 등 사용할 수 없는 문자를 넣지 마세요.",
    ageGroup: "연령대",
    region: "국가·지역",
    unset: "선택 안 함",
    subdivisionNeedsCountry: "국가·지역을 먼저 선택",
    subdivisionNotAvailable: "선택지 없음",
    subdivisionLoading: "불러오는 중…",
    subdivisionLoadFailed: "불러오지 못했습니다",
    clearSelection: "선택 해제",
    resultCount: "후보 {count}개",
    noResults: "결과 없음",
    displayLanguage: "표시 언어",
    terms: "이용약관",
    privacy: "개인정보 처리방침",
    contact: "문의",
    siteInfo: "사이트 정보",
  },
  "zh-Hans": {
    consent: "开始即表示你同意使用条款和隐私政策。",
    cta: "开始",
    profileLegend: "向对方显示的资料（均为选填）",
    nickname: "昵称",
    nicknamePlaceholder: "不填则显示“匿名”",
    nicknameInvalid: "请输入 16 个字符以内，不能只有空格，也不能包含换行或控制字符等不可用的字符。",
    ageGroup: "年龄段",
    region: "国家/地区",
    unset: "不选择",
    subdivisionNeedsCountry: "请先选择国家/地区",
    subdivisionNotAvailable: "无可选项",
    subdivisionLoading: "加载中…",
    subdivisionLoadFailed: "加载失败",
    clearSelection: "清除选择",
    resultCount: "{count} 个结果",
    noResults: "没有结果",
    displayLanguage: "显示语言",
    terms: "使用条款",
    privacy: "隐私政策",
    contact: "联系我们",
    siteInfo: "网站信息",
  },
  "zh-Hant": {
    consent: "開始即表示你同意使用條款和隱私權政策。",
    cta: "開始",
    profileLegend: "向對方顯示的個人資料（皆為選填）",
    nickname: "暱稱",
    nicknamePlaceholder: "未填寫則顯示「匿名」",
    nicknameInvalid:
      "請輸入 16 個字元以內，不能只有空白，也不能包含換行或控制字元等無法使用的字元。",
    ageGroup: "年齡層",
    region: "國家/地區",
    unset: "不選擇",
    subdivisionNeedsCountry: "請先選擇國家/地區",
    subdivisionNotAvailable: "無可選項目",
    subdivisionLoading: "載入中…",
    subdivisionLoadFailed: "無法載入",
    clearSelection: "清除選擇",
    resultCount: "{count} 個結果",
    noResults: "沒有結果",
    displayLanguage: "顯示語言",
    terms: "使用條款",
    privacy: "隱私權政策",
    contact: "聯絡我們",
    siteInfo: "網站資訊",
  },
  es: {
    consent: "Al empezar, aceptas los Términos de uso y la Política de privacidad.",
    cta: "Empezar",
    profileLegend: "Se muestra a la otra persona (todo opcional)",
    nickname: "Apodo",
    nicknamePlaceholder: "“Anónimo” si lo dejas vacío",
    nicknameInvalid:
      "Usa hasta 16 caracteres, no solo espacios, y sin caracteres de control ni otros no admitidos.",
    ageGroup: "Edad",
    region: "País / región",
    unset: "Sin indicar",
    subdivisionNeedsCountry: "Elige primero un país",
    subdivisionNotAvailable: "No disponible",
    subdivisionLoading: "Cargando…",
    subdivisionLoadFailed: "No se pudo cargar",
    clearSelection: "Borrar",
    resultCount: "Resultados: {count}",
    noResults: "Sin resultados",
    displayLanguage: "Idioma de la interfaz",
    terms: "Términos de uso",
    privacy: "Política de privacidad",
    contact: "Contacto",
    siteInfo: "Información del sitio",
  },
  fr: {
    consent:
      "En commençant, vous acceptez les Conditions d’utilisation et la Politique de confidentialité.",
    cta: "Commencer",
    profileLegend: "Visible par l’autre personne (tout est facultatif)",
    nickname: "Pseudo",
    nicknamePlaceholder: "« Anonyme » si vide",
    nicknameInvalid:
      "16 caractères maximum, pas uniquement des espaces, sans caractères de contrôle ni autres caractères non pris en charge.",
    ageGroup: "Âge",
    region: "Pays / région",
    unset: "Non précisé",
    subdivisionNeedsCountry: "Choisissez d’abord un pays",
    subdivisionNotAvailable: "Aucun choix",
    subdivisionLoading: "Chargement…",
    subdivisionLoadFailed: "Chargement impossible",
    clearSelection: "Effacer",
    resultCount: "Résultats : {count}",
    noResults: "Aucun résultat",
    displayLanguage: "Langue d’affichage",
    terms: "Conditions d’utilisation",
    privacy: "Politique de confidentialité",
    contact: "Contact",
    siteInfo: "Informations du site",
  },
  th: {
    consent: "เมื่อเริ่มใช้งาน ถือว่าคุณยอมรับข้อกำหนดการใช้งานและนโยบายความเป็นส่วนตัว",
    cta: "เริ่ม",
    profileLegend: "ข้อมูลที่แสดงให้คู่สนทนาเห็น (ไม่บังคับทั้งหมด)",
    nickname: "ชื่อเล่น",
    nicknamePlaceholder: "ถ้าเว้นว่างจะแสดงเป็น “ไม่ระบุชื่อ”",
    nicknameInvalid: "ใช้ได้ไม่เกิน 16 ตัวอักษร ห้ามมีแต่ช่องว่าง และห้ามมีอักขระควบคุมหรืออักขระที่ไม่รองรับ",
    ageGroup: "อายุ",
    region: "ประเทศ / ภูมิภาค",
    unset: "ไม่ระบุ",
    subdivisionNeedsCountry: "เลือกประเทศก่อน",
    subdivisionNotAvailable: "ไม่มีให้เลือก",
    subdivisionLoading: "กำลังโหลด…",
    subdivisionLoadFailed: "โหลดไม่สำเร็จ",
    clearSelection: "ล้าง",
    resultCount: "ผลลัพธ์: {count}",
    noResults: "ไม่พบผลลัพธ์",
    displayLanguage: "ภาษาที่แสดง",
    terms: "ข้อกำหนดการใช้งาน",
    privacy: "นโยบายความเป็นส่วนตัว",
    contact: "ติดต่อเรา",
    siteInfo: "ข้อมูลเว็บไซต์",
  },
};

/** The Japanese copy (the default language); kept for tests and server-free previews. */
export const LANDING_COPY = LANDING_COPY_I18N.ja;
