import type { Localized } from "../../i18n/locale";

/** Match alerts (NOTIFY-01): the top page's row and dialog, and the notification's line. */
export interface MatchAlertCopy {
  title: string;
  state: (sound: boolean, notify: boolean) => string;
  description: string;
  soundLabel: string;
  soundHint: string;
  notifyLabel: string;
  notifyHint: string;
  /** The browser refused notifications for this site. */
  notifyDenied: string;
  /** Phones and browsers without notifications from a page. */
  notifyUnsupported: string;
  /** Background tabs and phones may pause the connection. */
  caveat: string;
  close: string;
  /** The notification's text; the title is the brand name. Never anything about the partner. */
  notificationBody: string;
}

export const MATCH_ALERT_COPY: Localized<MatchAlertCopy> = {
  ja: {
    title: "相手が見つかったときのお知らせ",
    state: (sound, notify) =>
      sound && notify ? "音と通知" : sound ? "音" : notify ? "通知" : "オフ",
    description: "ほかのタブやアプリを見ながら待てます。",
    soundLabel: "音で知らせる",
    soundHint: "相手が見つかったとき、短い音を鳴らします。",
    notifyLabel: "通知で知らせる",
    notifyHint:
      "このページを開いていないときに、ブラウザの通知を出します。相手のことは何も表示しません。オンにするとブラウザが許可を求めます。",
    notifyDenied:
      "このサイトの通知はブラウザでブロックされています。使うには、ブラウザのサイト設定で通知を許可してください。",
    notifyUnsupported: "このブラウザでは通知を出せません。音は使えます。",
    caveat:
      "ほかのタブやアプリを開いている間は、ブラウザや端末が接続を止めることがあり、相手を見逃すことがあります。",
    close: "閉じる",
    notificationBody: "相手が見つかったよ。あいさつしよう！",
  },
  en: {
    title: "Alert me when someone is found",
    state: (sound, notify) =>
      sound && notify
        ? "Sound and notification"
        : sound
          ? "Sound"
          : notify
            ? "Notification"
            : "Off",
    description: "Wait while you look at other tabs or apps.",
    soundLabel: "Play a sound",
    soundHint: "A short sound when someone is found.",
    notifyLabel: "Show a notification",
    notifyHint:
      "A browser notification when this page isn’t in view. It never shows anything about the person. Your browser asks for permission when you turn it on.",
    notifyDenied:
      "Your browser blocks notifications from this site. To use them, allow notifications in the browser’s site settings.",
    notifyUnsupported: "This browser can’t show notifications. The sound works.",
    caveat:
      "While you’re in another tab or app, your browser or device may pause the connection, so a match can be missed.",
    close: "Close",
    notificationBody: "Someone is here — say hi!",
  },
  ko: {
    title: "상대를 찾으면 알림",
    state: (sound, notify) =>
      sound && notify ? "소리와 알림" : sound ? "소리" : notify ? "알림" : "끄기",
    description: "다른 탭이나 앱을 보면서 기다릴 수 있어요.",
    soundLabel: "소리로 알리기",
    soundHint: "상대를 찾으면 짧은 소리를 내요.",
    notifyLabel: "알림으로 알리기",
    notifyHint:
      "이 페이지를 보고 있지 않을 때 브라우저 알림을 보내요. 상대에 대한 정보는 표시하지 않아요. 켜면 브라우저가 권한을 요청해요.",
    notifyDenied:
      "브라우저에서 이 사이트의 알림이 차단되어 있어요. 사용하려면 브라우저의 사이트 설정에서 알림을 허용하세요.",
    notifyUnsupported: "이 브라우저에서는 알림을 보낼 수 없어요. 소리는 사용할 수 있어요.",
    caveat:
      "다른 탭이나 앱을 여는 동안 브라우저나 기기가 연결을 멈출 수 있어서 상대를 놓칠 수 있어요.",
    close: "닫기",
    notificationBody: "상대를 찾았어요. 인사해 보세요!",
  },
  "zh-Hans": {
    title: "找到对方时提醒我",
    state: (sound, notify) =>
      sound && notify ? "声音和通知" : sound ? "声音" : notify ? "通知" : "关闭",
    description: "可以一边看其他标签页或应用一边等待。",
    soundLabel: "用声音提醒",
    soundHint: "找到对方时，播放一段简短的声音。",
    notifyLabel: "用通知提醒",
    notifyHint:
      "没有在看这个页面时，显示浏览器通知。不会显示对方的任何信息。开启时浏览器会请求权限。",
    notifyDenied: "浏览器已阻止本网站的通知。如需使用，请在浏览器的网站设置中允许通知。",
    notifyUnsupported: "这个浏览器无法显示通知。可以使用声音。",
    caveat: "打开其他标签页或应用时，浏览器或设备可能会暂停连接，因此可能会错过对方。",
    close: "关闭",
    notificationBody: "找到对方了，打个招呼吧！",
  },
  "zh-Hant": {
    title: "找到對方時提醒我",
    state: (sound, notify) =>
      sound && notify ? "聲音和通知" : sound ? "聲音" : notify ? "通知" : "關閉",
    description: "可以一邊看其他分頁或應用程式一邊等待。",
    soundLabel: "用聲音提醒",
    soundHint: "找到對方時，播放一段簡短的聲音。",
    notifyLabel: "用通知提醒",
    notifyHint:
      "沒有在看這個頁面時，顯示瀏覽器通知。不會顯示對方的任何資訊。開啟時瀏覽器會要求權限。",
    notifyDenied: "瀏覽器已封鎖本網站的通知。如需使用，請在瀏覽器的網站設定中允許通知。",
    notifyUnsupported: "這個瀏覽器無法顯示通知。可以使用聲音。",
    caveat: "開啟其他分頁或應用程式時，瀏覽器或裝置可能會暫停連線，因此可能會錯過對方。",
    close: "關閉",
    notificationBody: "找到對方了，打個招呼吧！",
  },
  es: {
    title: "Avisarme cuando haya alguien",
    state: (sound, notify) =>
      sound && notify
        ? "Sonido y notificación"
        : sound
          ? "Sonido"
          : notify
            ? "Notificación"
            : "Desactivado",
    description: "Espera mientras miras otras pestañas o apps.",
    soundLabel: "Reproducir un sonido",
    soundHint: "Un sonido corto cuando se encuentra a alguien.",
    notifyLabel: "Mostrar una notificación",
    notifyHint:
      "Una notificación del navegador cuando esta página no está a la vista. Nunca muestra nada sobre la otra persona. Tu navegador pide permiso al activarla.",
    notifyDenied:
      "Tu navegador bloquea las notificaciones de este sitio. Para usarlas, permítelas en la configuración del sitio del navegador.",
    notifyUnsupported: "Este navegador no puede mostrar notificaciones. El sonido sí funciona.",
    caveat:
      "Mientras estás en otra pestaña o app, el navegador o el dispositivo pueden pausar la conexión y podrías perderte a alguien.",
    close: "Cerrar",
    notificationBody: "Hay alguien aquí. ¡Salúdale!",
  },
  fr: {
    title: "Me prévenir quand quelqu’un est trouvé",
    state: (sound, notify) =>
      sound && notify
        ? "Son et notification"
        : sound
          ? "Son"
          : notify
            ? "Notification"
            : "Désactivé",
    description: "Attendez en regardant d’autres onglets ou applis.",
    soundLabel: "Jouer un son",
    soundHint: "Un son court quand quelqu’un est trouvé.",
    notifyLabel: "Afficher une notification",
    notifyHint:
      "Une notification du navigateur quand cette page n’est pas affichée. Elle ne montre jamais rien sur l’autre personne. Votre navigateur demande l’autorisation à l’activation.",
    notifyDenied:
      "Votre navigateur bloque les notifications de ce site. Pour les utiliser, autorisez-les dans les paramètres du site du navigateur.",
    notifyUnsupported: "Ce navigateur ne peut pas afficher de notifications. Le son fonctionne.",
    caveat:
      "Pendant que vous êtes dans un autre onglet ou une autre appli, le navigateur ou l’appareil peut suspendre la connexion : vous pourriez manquer quelqu’un.",
    close: "Fermer",
    notificationBody: "Quelqu’un est là : dites bonjour !",
  },
  th: {
    title: "แจ้งเมื่อเจอคู่สนทนา",
    state: (sound, notify) =>
      sound && notify ? "เสียงและการแจ้งเตือน" : sound ? "เสียง" : notify ? "การแจ้งเตือน" : "ปิด",
    description: "รอไปพร้อมกับดูแท็บหรือแอปอื่นได้",
    soundLabel: "แจ้งด้วยเสียง",
    soundHint: "เล่นเสียงสั้น ๆ เมื่อเจอคู่สนทนา",
    notifyLabel: "แจ้งด้วยการแจ้งเตือน",
    notifyHint:
      "แสดงการแจ้งเตือนของเบราว์เซอร์เมื่อไม่ได้เปิดดูหน้านี้ ไม่แสดงข้อมูลใด ๆ ของคู่สนทนา เบราว์เซอร์จะขออนุญาตเมื่อเปิดใช้",
    notifyDenied:
      "เบราว์เซอร์บล็อกการแจ้งเตือนจากเว็บไซต์นี้ หากต้องการใช้ ให้อนุญาตการแจ้งเตือนในการตั้งค่าเว็บไซต์ของเบราว์เซอร์",
    notifyUnsupported: "เบราว์เซอร์นี้แสดงการแจ้งเตือนไม่ได้ แต่ใช้เสียงได้",
    caveat: "ระหว่างเปิดแท็บหรือแอปอื่น เบราว์เซอร์หรืออุปกรณ์อาจหยุดการเชื่อมต่อ จึงอาจพลาดคู่สนทนาได้",
    close: "ปิด",
    notificationBody: "เจอคู่สนทนาแล้ว ทักทายกันเลย!",
  },
};
