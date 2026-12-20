import type { Localized } from "../../i18n/locale";

/**
 * Copy of the POP Passport screens (PASS-04, docs/pop-passport-plan.md §9–§10), in every shipped display
 * language. The share line is the one the operator chose in #143 (candidate A, translated).
 */
export interface PassportCopy {
  /** Link text on the top page and the product name. */
  entry: string;
  backToTop: string;
  backToPassport: string;
  settingsLink: string;
  settingsTitle: string;
  defaultTitle: string;
  titleWithNickname: (nickname: string) => string;
  /** After the big collected count: "/ 249 countries and regions collected". */
  countSuffix: (total: number) => string;
  intro: string;
  collect: string;
  /** One line under the collect switch. */
  collectHint: string;
  shareCountry: string;
  shareCountryHint: string;
  switchOn: string;
  switchOff: string;
  settingsNote: string;
  share: string;
  collected: string;
  notCollected: (count: number) => string;
  /** The locked tile's visible text (its accessible name is `notCollected`). */
  remaining: (count: number) => string;
  newBadge: string;
  /** Screen-reader text for the new badge. */
  newLabel: string;
  disabled: string;

  nickname: string;
  nicknameHint: string;
  nicknameInvalid: string;
  nicknameSaved: string;

  backup: string;
  statusOff: string;
  statusSynced: string;
  statusPending: string;
  statusUnavailable: string;
  backupOffText: string;
  backupOnText: string;
  unavailableText: string;
  lostText: string;
  restore: string;
  reissue: string;
  dataTitle: string;
  deleteBackup: string;
  resetDevice: string;
  working: string;
  errorUnavailable: string;
  errorCapacity: string;
  errorInvalid: string;
  cancel: string;

  phraseTitle: string;
  /** Under the recovery phrase heading: an installed app may keep separate storage (PWA-01). */
  appStorageNote: string;
  phraseDescription: string;
  copy: string;
  copied: string;
  copyFailed: string;
  phraseWarning: string;
  phraseDone: string;

  restoreTitle: string;
  restoreDescription: string;
  phraseLabel: string;
  phraseHint: string;
  phraseFormat: string;
  restoreFailed: string;
  restoreSubmit: string;
  restored: string;

  reissueTitle: string;
  reissueBody: string;
  reissueConfirm: string;
  signOutTitle: string;
  signOutBody: string;
  signOutConfirm: string;
  signedOut: string;
  deleteTitle: string;
  deleteBody: string;
  deleteConfirm: string;
  deleted: string;
  resetTitle: string;
  resetBody: string;
  resetConfirm: string;
  resetDone: string;

  shareTitle: string;
  shareDescription: string;
  shareButton: string;
  saveImage: string;
  copyLink: string;
  linkCopied: string;
  close: string;
  shareFailed: string;
  /** Under the count on the image: "countries and regions I talked with". */
  imageCountText: string;
  /** The share line (Q14, candidate A). */
  tagline: string;
  /** Accessible description of the image preview. */
  imageAlt: (title: string, count: number) => string;
  /** Saved file name, without extension. */
  fileName: string;
}

export const PASSPORT_COPY: Localized<PassportCopy> = {
  ja: {
    entry: "POP Passport",
    backToTop: "トップページへ戻る",
    backToPassport: "Passport へ戻る",
    settingsLink: "設定",
    settingsTitle: "Passport の設定",
    defaultTitle: "My Passport",
    titleWithNickname: (nickname) => `${nickname} の Passport`,
    countSuffix: (total) => `/ ${total} の国・地域を集めました`,
    intro:
      "チャットした相手の国・地域のスタンプを集められます。お互いに1通ずつ送ると、相手が国を提供していればスタンプが1つ届きます。国は相手の接続元（ネットワーク）から判定され、名前や会話の内容は記録されません。",
    collect: "スタンプを集める",
    collectHint: "会話した相手の国・地域のスタンプを受け取ります。",
    shareCountry: "自分の接続元の国を相手に提供する",
    shareCountryHint:
      "オンにすると、相手が自分の国のスタンプを受け取れます。接続しているネットワークの国で、VPN や旅行中は実際と違うことがあり、国籍や住んでいる場所を示すものではありません。",
    switchOn: "オン",
    switchOff: "オフ",
    settingsNote:
      "どちらもオフのままでもチャットできます。変更は次に相手を探すときから反映されます。",
    share: "Passport をシェア",
    collected: "集めた国・地域",
    notCollected: (count) => `まだ集めていない国・地域（${count}）`,
    remaining: (count) => `あと ${count}`,
    newBadge: "NEW",
    newLabel: "（新しいスタンプ）",
    disabled: "POP Passport は現在お休みしています。",

    nickname: "ニックネーム（任意）",
    nicknameHint: "Passport とシェア画像に表示されます。チャットのニックネームとは別です。",
    nicknameInvalid: "使えない文字が含まれているか、長すぎます。",
    nicknameSaved: "ニックネームを保存しました。",

    backup: "バックアップ",
    statusOff: "バックアップはオフ",
    statusSynced: "バックアップ済み",
    statusPending: "未送信の変更があります",
    statusUnavailable: "いまは同期できません",
    backupOffText:
      "バックアップがないと、ブラウザのデータを消したときにスタンプも消えます。アカウントは不要で、復活の呪文で別の端末に引き継げます。",
    backupOnText: "新しいスタンプとニックネームは自動でバックアップされます。",
    unavailableText: "変更はこの端末に残っていて、次に開いたときに送られます。",
    lostText:
      "この端末はバックアップから外れました（ほかの端末で呪文を再発行したか、バックアップが削除されました）。集めたスタンプはこの端末に残っています。",
    restore: "復活の呪文で引き継ぐ",
    reissue: "新しい復活の呪文を発行",
    dataTitle: "データの削除",
    deleteBackup: "サーバーのバックアップを削除",
    resetDevice: "この端末の Passport をリセット",
    working: "処理しています…",
    errorUnavailable: "いまはバックアップを使えません。時間をおいてお試しください。",
    errorCapacity: "いまは新しいバックアップを作れません。時間をおいてお試しください。",
    errorInvalid: "うまくいきませんでした。ページを再読み込みしてお試しください。",
    cancel: "キャンセル",

    phraseTitle: "復活の呪文",
    appStorageNote:
      "ホーム画面に追加したアプリとブラウザでは、スタンプが別々に保存されることがあります（iPhone・iPad など）。移すときは復活の呪文を使ってください。",
    phraseDescription:
      "別の端末でこの Passport を引き継ぐときに使います。表示はこの1回だけです。運営者も含め、だれも再表示や照会はできません。",
    copy: "コピー",
    copied: "コピーしました。",
    copyFailed: "コピーできませんでした。書き写してください。",
    phraseWarning: "なくすと、この端末以外から Passport を取り戻せません。",
    phraseDone: "保存しました",

    restoreTitle: "復活の呪文で引き継ぐ",
    restoreDescription: "この端末のスタンプは、引き継いだ Passport にまとめられます。",
    phraseLabel: "復活の呪文",
    phraseHint: "大文字・小文字、空白やハイフンはどちらでも構いません。",
    phraseFormat: "26 文字の呪文を入力してください。",
    restoreFailed: "呪文が見つかりませんでした。入力を確かめてください。",
    restoreSubmit: "引き継ぐ",
    restored: "Passport を引き継ぎました。",

    reissueTitle: "新しい復活の呪文を発行しますか？",
    reissueBody:
      "今の呪文は使えなくなり、ほかの端末はすべてバックアップから外れます。新しい呪文は1回だけ表示されます。",
    reissueConfirm: "発行する",
    signOutTitle: "この端末をバックアップから外しますか？",
    signOutBody:
      "この端末のスタンプとサーバーのバックアップは残ります。もう一度つなぐには復活の呪文が必要です。",
    signOutConfirm: "外す",
    signedOut: "この端末をバックアップから外しました。",
    deleteTitle: "サーバーのバックアップを削除しますか？",
    deleteBody:
      "サーバーのバックアップと、すべての端末の引き継ぎが削除されます。この端末のスタンプは残ります。元に戻せません。",
    deleteConfirm: "削除する",
    deleted: "サーバーのバックアップを削除しました。",
    resetTitle: "この端末の Passport をリセットしますか？",
    resetBody:
      "この端末のスタンプ、設定、ニックネームが消えます。サーバーのバックアップは残り、呪文で引き継げます。",
    resetConfirm: "リセットする",
    resetDone: "この端末の Passport をリセットしました。",

    shareTitle: "Passport をシェア",
    shareDescription: "画像はこの端末の中だけで作られ、どこにもアップロードされません。",
    shareButton: "シェアする",
    saveImage: "画像を保存",
    copyLink: "リンクをコピー",
    linkCopied: "リンクをコピーしました。",
    close: "閉じる",
    shareFailed: "シェアできませんでした。画像を保存するか、リンクをコピーしてください。",
    imageCountText: "の国・地域の人と話しました",
    tagline: "世界中の人と話して、世界を集めよう。",
    imageAlt: (title, count) =>
      `シェア画像：${title}、${count} の国・地域の人と話しました。集めた国旗、ロゴ、サービスの URL。`,
    fileName: "pop-passport",
  },
  en: {
    entry: "POP Passport",
    backToTop: "Back to home",
    backToPassport: "Back to Passport",
    settingsLink: "Settings",
    settingsTitle: "Passport settings",
    defaultTitle: "My Passport",
    titleWithNickname: (nickname) => `${nickname}’s Passport`,
    countSuffix: (total) => `/ ${total} countries and regions collected`,
    intro:
      "Collect a stamp for the country or region of the people you chat with. Once you have both sent a message, you get a stamp if they share their country. The country comes from their connection (network); no names or messages are recorded.",
    collect: "Collect stamps",
    collectHint: "Receive a stamp for your chat partner's country or region.",
    shareCountry: "Share my connection country",
    shareCountryHint:
      "When on, the people you chat with can get your country’s stamp. It is the country of the network you are connected through: with a VPN or while travelling it may differ, and it says nothing about your nationality or where you live.",
    switchOn: "On",
    switchOff: "Off",
    settingsNote: "You can chat with both turned off. Changes apply from your next search.",
    share: "Share your Passport",
    collected: "Collected",
    notCollected: (count) => `Not collected yet (${count})`,
    remaining: (count) => `${count} to go`,
    newBadge: "NEW",
    newLabel: " (new stamp)",
    disabled: "POP Passport is taking a break right now.",

    nickname: "Nickname (optional)",
    nicknameHint: "Shown on your Passport and its share image. Separate from your chat nickname.",
    nicknameInvalid: "It contains characters that can’t be used, or it is too long.",
    nicknameSaved: "Nickname saved.",

    backup: "Backup",
    statusOff: "Backup is off",
    statusSynced: "Backed up",
    statusPending: "Changes not sent yet",
    statusUnavailable: "Can’t sync right now",
    backupOffText:
      "Without a backup, your stamps are gone when the browser’s data is cleared. No account needed: a recovery phrase moves them to another device.",
    backupOnText: "New stamps and your nickname are backed up automatically.",
    unavailableText: "Your changes stay on this device and are sent the next time you open it.",
    lostText:
      "This device is no longer connected to the backup (the phrase was reissued on another device, or the backup was deleted). Your stamps are still on this device.",
    restore: "Restore with a recovery phrase",
    reissue: "Get a new recovery phrase",
    dataTitle: "Delete data",
    deleteBackup: "Delete the server backup",
    resetDevice: "Reset Passport on this device",
    working: "Working…",
    errorUnavailable: "The backup isn’t available right now. Please try again later.",
    errorCapacity: "New backups can’t be created right now. Please try again later.",
    errorInvalid: "Something went wrong. Please reload the page and try again.",
    cancel: "Cancel",

    phraseTitle: "Your recovery phrase",
    appStorageNote:
      "An app added to the Home Screen may keep its stamps apart from the browser (on iPhone and iPad, for example). Use the recovery phrase to move them.",
    phraseDescription:
      "Use it to restore this Passport on another device. It is shown only this once; nobody, not even the operator, can show or look it up again.",
    copy: "Copy",
    copied: "Copied.",
    copyFailed: "Couldn’t copy. Please write it down.",
    phraseWarning: "If you lose it, your Passport can’t be restored anywhere but this device.",
    phraseDone: "I saved it",

    restoreTitle: "Restore with a recovery phrase",
    restoreDescription: "The stamps on this device are merged into the restored Passport.",
    phraseLabel: "Recovery phrase",
    phraseHint: "Upper or lower case, spaces and hyphens are all fine.",
    phraseFormat: "Enter the 26-character phrase.",
    restoreFailed: "That phrase wasn’t found. Please check what you entered.",
    restoreSubmit: "Restore",
    restored: "Your Passport was restored.",

    reissueTitle: "Get a new recovery phrase?",
    reissueBody:
      "The current phrase stops working and every other device is disconnected. The new phrase is shown only once.",
    reissueConfirm: "Get new phrase",
    signOutTitle: "Disconnect this device?",
    signOutBody:
      "The stamps on this device and the server backup both stay. To connect again you need the recovery phrase.",
    signOutConfirm: "Disconnect",
    signedOut: "This device was disconnected from the backup.",
    deleteTitle: "Delete the server backup?",
    deleteBody:
      "The server backup and every device’s connection to it are deleted. The stamps on this device stay. This can’t be undone.",
    deleteConfirm: "Delete",
    deleted: "The server backup was deleted.",
    resetTitle: "Reset Passport on this device?",
    resetBody:
      "The stamps, settings and nickname on this device are removed. The server backup stays and can be restored with the phrase.",
    resetConfirm: "Reset",
    resetDone: "Passport on this device was reset.",

    shareTitle: "Share your Passport",
    shareDescription: "The image is made on this device only and is never uploaded.",
    shareButton: "Share",
    saveImage: "Save image",
    copyLink: "Copy link",
    linkCopied: "Link copied.",
    close: "Close",
    shareFailed: "Couldn’t share. Save the image or copy the link instead.",
    imageCountText: "countries & regions I’ve chatted with",
    tagline: "Talk with the world. Collect the world.",
    imageAlt: (title, count) =>
      `Share image: ${title}, chatted with people from ${count} countries and regions. Collected flags, the logo and the service URL.`,
    fileName: "pop-passport",
  },
  ko: {
    entry: "POP Passport",
    backToTop: "홈으로 돌아가기",
    backToPassport: "Passport로 돌아가기",
    settingsLink: "설정",
    settingsTitle: "Passport 설정",
    defaultTitle: "My Passport",
    titleWithNickname: (nickname) => `${nickname}의 Passport`,
    countSuffix: (total) => `/ ${total}개 국가·지역 수집`,
    intro:
      "채팅한 상대의 국가·지역 스탬프를 모을 수 있습니다. 서로 메시지를 한 번씩 보내면, 상대가 국가를 제공한 경우 스탬프가 하나 도착합니다. 국가는 상대의 접속(네트워크)으로 판단하며, 이름이나 대화 내용은 기록되지 않습니다.",
    collect: "스탬프 모으기",
    collectHint: "대화 상대의 국가·지역 스탬프를 받습니다.",
    shareCountry: "내 접속 국가를 상대에게 제공",
    shareCountryHint:
      "켜면 상대가 내 국가의 스탬프를 받을 수 있습니다. 접속한 네트워크의 국가이며, VPN이나 여행 중에는 실제와 다를 수 있고 국적이나 사는 곳을 나타내지 않습니다.",
    switchOn: "켬",
    switchOff: "끔",
    settingsNote:
      "둘 다 꺼도 채팅할 수 있습니다. 변경 사항은 다음에 상대를 찾을 때부터 적용됩니다.",
    share: "Passport 공유",
    collected: "모은 국가·지역",
    notCollected: (count) => `아직 모으지 않은 국가·지역 (${count})`,
    remaining: (count) => `${count}개 남음`,
    newBadge: "NEW",
    newLabel: " (새 스탬프)",
    disabled: "POP Passport는 지금 쉬고 있습니다.",

    nickname: "닉네임 (선택)",
    nicknameHint: "Passport와 공유 이미지에 표시됩니다. 채팅 닉네임과는 별개입니다.",
    nicknameInvalid: "사용할 수 없는 문자가 있거나 너무 깁니다.",
    nicknameSaved: "닉네임을 저장했습니다.",

    backup: "백업",
    statusOff: "백업 꺼짐",
    statusSynced: "백업됨",
    statusPending: "보내지 않은 변경이 있습니다",
    statusUnavailable: "지금은 동기화할 수 없습니다",
    backupOffText:
      "백업이 없으면 브라우저 데이터를 지울 때 스탬프도 사라집니다. 계정은 필요 없고, 복구 문구로 다른 기기에 옮길 수 있습니다.",
    backupOnText: "새 스탬프와 닉네임은 자동으로 백업됩니다.",
    unavailableText: "변경 사항은 이 기기에 남아 있고, 다음에 열 때 전송됩니다.",
    lostText:
      "이 기기는 백업에서 해제되었습니다(다른 기기에서 문구를 다시 발급했거나 백업이 삭제되었습니다). 모은 스탬프는 이 기기에 남아 있습니다.",
    restore: "복구 문구로 가져오기",
    reissue: "새 복구 문구 발급",
    dataTitle: "데이터 삭제",
    deleteBackup: "서버 백업 삭제",
    resetDevice: "이 기기의 Passport 초기화",
    working: "처리하는 중…",
    errorUnavailable: "지금은 백업을 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.",
    errorCapacity: "지금은 새 백업을 만들 수 없습니다. 잠시 후 다시 시도해 주세요.",
    errorInvalid: "문제가 발생했습니다. 페이지를 새로 고친 뒤 다시 시도해 주세요.",
    cancel: "취소",

    phraseTitle: "복구 문구",
    appStorageNote:
      "홈 화면에 추가한 앱과 브라우저는 스탬프를 따로 저장할 수 있어요(iPhone·iPad 등). 옮길 때는 복구 문구를 사용하세요.",
    phraseDescription:
      "다른 기기에서 이 Passport를 가져올 때 사용합니다. 이번 한 번만 표시되며, 운영자를 포함해 누구도 다시 보여 주거나 조회할 수 없습니다.",
    copy: "복사",
    copied: "복사했습니다.",
    copyFailed: "복사하지 못했습니다. 직접 적어 두세요.",
    phraseWarning: "잃어버리면 이 기기 외에는 Passport를 되찾을 수 없습니다.",
    phraseDone: "저장했습니다",

    restoreTitle: "복구 문구로 가져오기",
    restoreDescription: "이 기기의 스탬프는 가져온 Passport에 합쳐집니다.",
    phraseLabel: "복구 문구",
    phraseHint: "대소문자, 공백이나 하이픈은 상관없습니다.",
    phraseFormat: "26자 문구를 입력해 주세요.",
    restoreFailed: "문구를 찾지 못했습니다. 입력을 확인해 주세요.",
    restoreSubmit: "가져오기",
    restored: "Passport를 가져왔습니다.",

    reissueTitle: "새 복구 문구를 발급할까요?",
    reissueBody:
      "지금 문구는 더 이상 쓸 수 없고, 다른 기기는 모두 백업에서 해제됩니다. 새 문구는 한 번만 표시됩니다.",
    reissueConfirm: "발급하기",
    signOutTitle: "이 기기를 백업에서 해제할까요?",
    signOutBody: "이 기기의 스탬프와 서버 백업은 남습니다. 다시 연결하려면 복구 문구가 필요합니다.",
    signOutConfirm: "해제하기",
    signedOut: "이 기기를 백업에서 해제했습니다.",
    deleteTitle: "서버 백업을 삭제할까요?",
    deleteBody:
      "서버 백업과 모든 기기의 연결이 삭제됩니다. 이 기기의 스탬프는 남습니다. 되돌릴 수 없습니다.",
    deleteConfirm: "삭제하기",
    deleted: "서버 백업을 삭제했습니다.",
    resetTitle: "이 기기의 Passport를 초기화할까요?",
    resetBody:
      "이 기기의 스탬프, 설정, 닉네임이 지워집니다. 서버 백업은 남아 있어 문구로 가져올 수 있습니다.",
    resetConfirm: "초기화하기",
    resetDone: "이 기기의 Passport를 초기화했습니다.",

    shareTitle: "Passport 공유",
    shareDescription: "이미지는 이 기기 안에서만 만들어지며 어디에도 업로드되지 않습니다.",
    shareButton: "공유하기",
    saveImage: "이미지 저장",
    copyLink: "링크 복사",
    linkCopied: "링크를 복사했습니다.",
    close: "닫기",
    shareFailed: "공유하지 못했습니다. 이미지를 저장하거나 링크를 복사해 주세요.",
    imageCountText: "개 국가·지역 사람들과 이야기했어요",
    tagline: "세계 사람들과 이야기하고, 세계를 모으자.",
    imageAlt: (title, count) =>
      `공유 이미지: ${title}, ${count}개 국가·지역 사람들과 이야기함. 모은 국기, 로고, 서비스 URL.`,
    fileName: "pop-passport",
  },
  "zh-Hans": {
    entry: "POP Passport",
    backToTop: "返回首页",
    backToPassport: "返回 Passport",
    settingsLink: "设置",
    settingsTitle: "Passport 设置",
    defaultTitle: "My Passport",
    titleWithNickname: (nickname) => `${nickname} 的 Passport`,
    countSuffix: (total) => `/ ${total} 个国家和地区已收集`,
    intro:
      "可以收集聊天对象所在国家或地区的印章。双方各发送一条消息后，如果对方提供了国家，你就会收到一枚印章。国家根据对方的连接（网络）判断，不会记录名字或聊天内容。",
    collect: "收集印章",
    collectHint: "收到聊天对象所在国家或地区的印章。",
    shareCountry: "向对方提供我的连接所在国家",
    shareCountryHint:
      "开启后，对方可以获得你所在国家的印章。这是你所连接网络的国家，使用 VPN 或旅行时可能与实际不同，也不代表你的国籍或居住地。",
    switchOn: "开",
    switchOff: "关",
    settingsNote: "两项都关闭也可以聊天。更改从下次寻找对象时生效。",
    share: "分享 Passport",
    collected: "已收集的国家和地区",
    notCollected: (count) => `尚未收集的国家和地区（${count}）`,
    remaining: (count) => `还剩 ${count}`,
    newBadge: "NEW",
    newLabel: "（新印章）",
    disabled: "POP Passport 目前暂停中。",

    nickname: "昵称（可选）",
    nicknameHint: "显示在 Passport 和分享图片上。与聊天昵称相互独立。",
    nicknameInvalid: "包含无法使用的字符，或太长。",
    nicknameSaved: "昵称已保存。",

    backup: "备份",
    statusOff: "备份已关闭",
    statusSynced: "已备份",
    statusPending: "有尚未发送的更改",
    statusUnavailable: "目前无法同步",
    backupOffText:
      "没有备份时，清除浏览器数据后印章也会消失。无需账号，可以用恢复口令转移到其他设备。",
    backupOnText: "新印章和昵称会自动备份。",
    unavailableText: "更改保留在此设备上，下次打开时发送。",
    lostText:
      "此设备已与备份断开（在其他设备上重新发放了口令，或备份已被删除）。收集的印章仍保留在此设备上。",
    restore: "用恢复口令找回",
    reissue: "发放新的恢复口令",
    dataTitle: "删除数据",
    deleteBackup: "删除服务器备份",
    resetDevice: "重置此设备上的 Passport",
    working: "正在处理…",
    errorUnavailable: "目前无法使用备份。请稍后再试。",
    errorCapacity: "目前无法创建新的备份。请稍后再试。",
    errorInvalid: "出现问题。请重新加载页面后再试。",
    cancel: "取消",

    phraseTitle: "恢复口令",
    appStorageNote:
      "添加到主屏幕的应用与浏览器可能会分别保存印章（如 iPhone、iPad）。要转移时，请使用恢复口令。",
    phraseDescription:
      "在其他设备上找回此 Passport 时使用。仅显示这一次，包括运营方在内，任何人都无法再次显示或查询。",
    copy: "复制",
    copied: "已复制。",
    copyFailed: "无法复制。请手动抄写下来。",
    phraseWarning: "如果丢失，除此设备外将无法找回 Passport。",
    phraseDone: "已保存",

    restoreTitle: "用恢复口令找回",
    restoreDescription: "此设备上的印章会合并到找回的 Passport 中。",
    phraseLabel: "恢复口令",
    phraseHint: "大小写、空格和连字符都可以。",
    phraseFormat: "请输入 26 个字符的口令。",
    restoreFailed: "找不到该口令。请检查输入内容。",
    restoreSubmit: "找回",
    restored: "已找回 Passport。",

    reissueTitle: "要发放新的恢复口令吗？",
    reissueBody: "当前口令将失效，其他所有设备都会与备份断开。新口令只显示一次。",
    reissueConfirm: "发放",
    signOutTitle: "要将此设备与备份断开吗？",
    signOutBody: "此设备上的印章和服务器备份都会保留。重新连接需要恢复口令。",
    signOutConfirm: "断开",
    signedOut: "已将此设备与备份断开。",
    deleteTitle: "要删除服务器备份吗？",
    deleteBody: "服务器备份以及所有设备的连接都会被删除。此设备上的印章会保留。此操作无法撤销。",
    deleteConfirm: "删除",
    deleted: "已删除服务器备份。",
    resetTitle: "要重置此设备上的 Passport 吗？",
    resetBody: "此设备上的印章、设置和昵称将被清除。服务器备份会保留，可以用口令找回。",
    resetConfirm: "重置",
    resetDone: "已重置此设备上的 Passport。",

    shareTitle: "分享 Passport",
    shareDescription: "图片只在此设备上生成，不会上传到任何地方。",
    shareButton: "分享",
    saveImage: "保存图片",
    copyLink: "复制链接",
    linkCopied: "已复制链接。",
    close: "关闭",
    shareFailed: "无法分享。请保存图片或复制链接。",
    imageCountText: "个国家和地区的人聊过天",
    tagline: "和世界各地的人聊天，把世界收集起来。",
    imageAlt: (title, count) =>
      `分享图片：${title}，和 ${count} 个国家和地区的人聊过天。收集的国旗、标志和服务网址。`,
    fileName: "pop-passport",
  },
  "zh-Hant": {
    entry: "POP Passport",
    backToTop: "返回首頁",
    backToPassport: "返回 Passport",
    settingsLink: "設定",
    settingsTitle: "Passport 設定",
    defaultTitle: "My Passport",
    titleWithNickname: (nickname) => `${nickname} 的 Passport`,
    countSuffix: (total) => `/ ${total} 個國家和地區已收集`,
    intro:
      "可以收集聊天對象所在國家或地區的印章。雙方各傳送一則訊息後，如果對方提供了國家，你就會收到一枚印章。國家依對方的連線（網路）判斷，不會記錄名字或聊天內容。",
    collect: "收集印章",
    collectHint: "收到聊天對象所在國家或地區的印章。",
    shareCountry: "向對方提供我的連線所在國家",
    shareCountryHint:
      "開啟後，對方可以獲得你所在國家的印章。這是你所連線網路的國家，使用 VPN 或旅行時可能與實際不同，也不代表你的國籍或居住地。",
    switchOn: "開",
    switchOff: "關",
    settingsNote: "兩項都關閉也可以聊天。變更從下次尋找對象時生效。",
    share: "分享 Passport",
    collected: "已收集的國家和地區",
    notCollected: (count) => `尚未收集的國家和地區（${count}）`,
    remaining: (count) => `還剩 ${count}`,
    newBadge: "NEW",
    newLabel: "（新印章）",
    disabled: "POP Passport 目前暫停中。",

    nickname: "暱稱（選填）",
    nicknameHint: "顯示在 Passport 和分享圖片上。與聊天暱稱彼此獨立。",
    nicknameInvalid: "包含無法使用的字元，或太長。",
    nicknameSaved: "已儲存暱稱。",

    backup: "備份",
    statusOff: "備份已關閉",
    statusSynced: "已備份",
    statusPending: "有尚未傳送的變更",
    statusUnavailable: "目前無法同步",
    backupOffText:
      "沒有備份時，清除瀏覽器資料後印章也會消失。不需要帳號，可以用復原口令轉移到其他裝置。",
    backupOnText: "新印章和暱稱會自動備份。",
    unavailableText: "變更保留在此裝置上，下次開啟時傳送。",
    lostText:
      "此裝置已與備份中斷（在其他裝置上重新發放了口令，或備份已被刪除）。收集的印章仍保留在此裝置上。",
    restore: "用復原口令找回",
    reissue: "發放新的復原口令",
    dataTitle: "刪除資料",
    deleteBackup: "刪除伺服器備份",
    resetDevice: "重設此裝置上的 Passport",
    working: "處理中…",
    errorUnavailable: "目前無法使用備份。請稍後再試。",
    errorCapacity: "目前無法建立新的備份。請稍後再試。",
    errorInvalid: "發生問題。請重新載入頁面後再試。",
    cancel: "取消",

    phraseTitle: "復原口令",
    appStorageNote:
      "加入主畫面的 App 與瀏覽器可能會分別保存印章（如 iPhone、iPad）。要轉移時，請使用復原口令。",
    phraseDescription:
      "在其他裝置上找回此 Passport 時使用。只會顯示這一次，包括營運方在內，任何人都無法再次顯示或查詢。",
    copy: "複製",
    copied: "已複製。",
    copyFailed: "無法複製。請手動抄寫下來。",
    phraseWarning: "如果遺失，除了此裝置以外將無法找回 Passport。",
    phraseDone: "已儲存",

    restoreTitle: "用復原口令找回",
    restoreDescription: "此裝置上的印章會合併到找回的 Passport 中。",
    phraseLabel: "復原口令",
    phraseHint: "大小寫、空格和連字號都可以。",
    phraseFormat: "請輸入 26 個字元的口令。",
    restoreFailed: "找不到這個口令。請檢查輸入內容。",
    restoreSubmit: "找回",
    restored: "已找回 Passport。",

    reissueTitle: "要發放新的復原口令嗎？",
    reissueBody: "目前的口令將失效，其他所有裝置都會與備份中斷。新口令只會顯示一次。",
    reissueConfirm: "發放",
    signOutTitle: "要將此裝置與備份中斷嗎？",
    signOutBody: "此裝置上的印章和伺服器備份都會保留。重新連線需要復原口令。",
    signOutConfirm: "中斷",
    signedOut: "已將此裝置與備份中斷。",
    deleteTitle: "要刪除伺服器備份嗎？",
    deleteBody: "伺服器備份以及所有裝置的連線都會被刪除。此裝置上的印章會保留。此操作無法復原。",
    deleteConfirm: "刪除",
    deleted: "已刪除伺服器備份。",
    resetTitle: "要重設此裝置上的 Passport 嗎？",
    resetBody: "此裝置上的印章、設定和暱稱將被清除。伺服器備份會保留，可以用口令找回。",
    resetConfirm: "重設",
    resetDone: "已重設此裝置上的 Passport。",

    shareTitle: "分享 Passport",
    shareDescription: "圖片只在此裝置上產生，不會上傳到任何地方。",
    shareButton: "分享",
    saveImage: "儲存圖片",
    copyLink: "複製連結",
    linkCopied: "已複製連結。",
    close: "關閉",
    shareFailed: "無法分享。請儲存圖片或複製連結。",
    imageCountText: "個國家和地區的人聊過天",
    tagline: "和世界各地的人聊天，把世界收集起來。",
    imageAlt: (title, count) =>
      `分享圖片：${title}，和 ${count} 個國家和地區的人聊過天。收集的國旗、標誌和服務網址。`,
    fileName: "pop-passport",
  },
  es: {
    entry: "POP Passport",
    backToTop: "Volver al inicio",
    backToPassport: "Volver al Passport",
    settingsLink: "Ajustes",
    settingsTitle: "Ajustes del Passport",
    defaultTitle: "My Passport",
    titleWithNickname: (nickname) => `Passport de ${nickname}`,
    countSuffix: (total) => `/ ${total} países y regiones conseguidos`,
    intro:
      "Consigue un sello del país o región de las personas con quienes chateas. Cuando las dos partes han enviado un mensaje, recibes un sello si la otra persona comparte su país. El país se obtiene de su conexión (red); no se guardan nombres ni mensajes.",
    collect: "Coleccionar sellos",
    collectHint: "Recibe un sello del país o región de la persona con quien chateas.",
    shareCountry: "Compartir el país de mi conexión",
    shareCountryHint:
      "Si lo activas, las personas con quienes chateas pueden conseguir el sello de tu país. Es el país de la red a la que estás conectado: con una VPN o de viaje puede ser otro, y no indica tu nacionalidad ni dónde vives.",
    switchOn: "Sí",
    switchOff: "No",
    settingsNote:
      "Puedes chatear con los dos desactivados. Los cambios se aplican desde tu próxima búsqueda.",
    share: "Compartir tu Passport",
    collected: "Conseguidos",
    notCollected: (count) => `Aún no conseguidos (${count})`,
    remaining: (count) => `Faltan ${count}`,
    newBadge: "NUEVO",
    newLabel: " (sello nuevo)",
    disabled: "POP Passport está en pausa por ahora.",

    nickname: "Apodo (opcional)",
    nicknameHint:
      "Aparece en tu Passport y en su imagen para compartir. Es distinto de tu apodo del chat.",
    nicknameInvalid: "Contiene caracteres no permitidos o es demasiado largo.",
    nicknameSaved: "Apodo guardado.",

    backup: "Copia de seguridad",
    statusOff: "Copia desactivada",
    statusSynced: "Copia al día",
    statusPending: "Hay cambios sin enviar",
    statusUnavailable: "Ahora no se puede sincronizar",
    backupOffText:
      "Sin copia, tus sellos se pierden si borras los datos del navegador. No hace falta cuenta: una frase de recuperación los lleva a otro dispositivo.",
    backupOnText: "Los sellos nuevos y tu apodo se guardan automáticamente.",
    unavailableText:
      "Tus cambios siguen en este dispositivo y se enviarán la próxima vez que lo abras.",
    lostText:
      "Este dispositivo ya no está conectado a la copia (se emitió una frase nueva en otro dispositivo o se eliminó la copia). Tus sellos siguen en este dispositivo.",
    restore: "Recuperar con una frase",
    reissue: "Obtener una frase nueva",
    dataTitle: "Eliminar datos",
    deleteBackup: "Eliminar la copia del servidor",
    resetDevice: "Restablecer el Passport de este dispositivo",
    working: "Procesando…",
    errorUnavailable: "La copia no está disponible ahora. Inténtalo más tarde.",
    errorCapacity: "Ahora no se pueden crear copias nuevas. Inténtalo más tarde.",
    errorInvalid: "Algo salió mal. Vuelve a cargar la página e inténtalo de nuevo.",
    cancel: "Cancelar",

    phraseTitle: "Tu frase de recuperación",
    appStorageNote:
      "Una app añadida a la pantalla de inicio puede guardar sus sellos aparte del navegador (por ejemplo, en iPhone y iPad). Usa la frase de recuperación para pasarlos.",
    phraseDescription:
      "Sirve para recuperar este Passport en otro dispositivo. Solo se muestra esta vez: nadie, ni siquiera quien gestiona el servicio, puede volver a mostrarla ni consultarla.",
    copy: "Copiar",
    copied: "Copiada.",
    copyFailed: "No se pudo copiar. Anótala a mano.",
    phraseWarning: "Si la pierdes, no podrás recuperar tu Passport fuera de este dispositivo.",
    phraseDone: "Ya la guardé",

    restoreTitle: "Recuperar con una frase",
    restoreDescription: "Los sellos de este dispositivo se suman al Passport recuperado.",
    phraseLabel: "Frase de recuperación",
    phraseHint: "Da igual mayúsculas o minúsculas, espacios o guiones.",
    phraseFormat: "Escribe la frase de 26 caracteres.",
    restoreFailed: "No se encontró esa frase. Revisa lo que escribiste.",
    restoreSubmit: "Recuperar",
    restored: "Tu Passport se recuperó.",

    reissueTitle: "¿Obtener una frase nueva?",
    reissueBody:
      "La frase actual deja de funcionar y todos los demás dispositivos se desconectan. La nueva frase se muestra una sola vez.",
    reissueConfirm: "Obtener frase",
    signOutTitle: "¿Desconectar este dispositivo?",
    signOutBody:
      "Los sellos de este dispositivo y la copia del servidor se mantienen. Para volver a conectarlo necesitas la frase.",
    signOutConfirm: "Desconectar",
    signedOut: "Este dispositivo se desconectó de la copia.",
    deleteTitle: "¿Eliminar la copia del servidor?",
    deleteBody:
      "Se eliminan la copia del servidor y la conexión de todos los dispositivos. Los sellos de este dispositivo se mantienen. No se puede deshacer.",
    deleteConfirm: "Eliminar",
    deleted: "Se eliminó la copia del servidor.",
    resetTitle: "¿Restablecer el Passport de este dispositivo?",
    resetBody:
      "Se borran los sellos, los ajustes y el apodo de este dispositivo. La copia del servidor se mantiene y puede recuperarse con la frase.",
    resetConfirm: "Restablecer",
    resetDone: "Se restableció el Passport de este dispositivo.",

    shareTitle: "Compartir tu Passport",
    shareDescription: "La imagen se crea solo en este dispositivo y nunca se sube.",
    shareButton: "Compartir",
    saveImage: "Guardar imagen",
    copyLink: "Copiar enlace",
    linkCopied: "Enlace copiado.",
    close: "Cerrar",
    shareFailed: "No se pudo compartir. Guarda la imagen o copia el enlace.",
    imageCountText: "países y regiones con los que he chateado",
    tagline: "Habla con el mundo. Colecciona el mundo.",
    imageAlt: (title, count) =>
      `Imagen para compartir: ${title}, chateó con personas de ${count} países y regiones. Banderas conseguidas, el logotipo y la URL del servicio.`,
    fileName: "pop-passport",
  },
  fr: {
    entry: "POP Passport",
    backToTop: "Retour à l’accueil",
    backToPassport: "Retour au Passport",
    settingsLink: "Réglages",
    settingsTitle: "Réglages du Passport",
    defaultTitle: "My Passport",
    titleWithNickname: (nickname) => `Passport de ${nickname}`,
    countSuffix: (total) => `/ ${total} pays et régions collectés`,
    intro:
      "Collectez un tampon du pays ou de la région des personnes avec qui vous discutez. Une fois que chacun a envoyé un message, vous recevez un tampon si l’autre personne partage son pays. Le pays vient de sa connexion (réseau) ; aucun nom ni message n’est enregistré.",
    collect: "Collecter des tampons",
    collectHint: "Recevez un tampon du pays ou de la région de votre interlocuteur.",
    shareCountry: "Partager le pays de ma connexion",
    shareCountryHint:
      "Activé, les personnes avec qui vous discutez peuvent obtenir le tampon de votre pays. C’est le pays du réseau auquel vous êtes connecté : avec un VPN ou en voyage, il peut être différent, et il n’indique ni votre nationalité ni votre lieu de résidence.",
    switchOn: "Oui",
    switchOff: "Non",
    settingsNote:
      "Vous pouvez discuter avec les deux désactivés. Les changements s’appliquent à votre prochaine recherche.",
    share: "Partager votre Passport",
    collected: "Collectés",
    notCollected: (count) => `Pas encore collectés (${count})`,
    remaining: (count) => `Encore ${count}`,
    newBadge: "NOUVEAU",
    newLabel: " (nouveau tampon)",
    disabled: "POP Passport fait une pause pour le moment.",

    nickname: "Pseudo (facultatif)",
    nicknameHint:
      "Affiché sur votre Passport et son image à partager. Distinct de votre pseudo de discussion.",
    nicknameInvalid: "Il contient des caractères non autorisés ou il est trop long.",
    nicknameSaved: "Pseudo enregistré.",

    backup: "Sauvegarde",
    statusOff: "Sauvegarde désactivée",
    statusSynced: "Sauvegardé",
    statusPending: "Modifications pas encore envoyées",
    statusUnavailable: "Synchronisation impossible pour le moment",
    backupOffText:
      "Sans sauvegarde, vos tampons disparaissent si les données du navigateur sont effacées. Aucun compte nécessaire : une phrase de récupération les transfère sur un autre appareil.",
    backupOnText: "Les nouveaux tampons et votre pseudo sont sauvegardés automatiquement.",
    unavailableText:
      "Vos modifications restent sur cet appareil et seront envoyées à la prochaine ouverture.",
    lostText:
      "Cet appareil n’est plus relié à la sauvegarde (la phrase a été renouvelée sur un autre appareil, ou la sauvegarde a été supprimée). Vos tampons restent sur cet appareil.",
    restore: "Récupérer avec une phrase",
    reissue: "Obtenir une nouvelle phrase",
    dataTitle: "Supprimer des données",
    deleteBackup: "Supprimer la sauvegarde du serveur",
    resetDevice: "Réinitialiser le Passport de cet appareil",
    working: "Traitement…",
    errorUnavailable: "La sauvegarde n’est pas disponible pour le moment. Réessayez plus tard.",
    errorCapacity:
      "Impossible de créer une nouvelle sauvegarde pour le moment. Réessayez plus tard.",
    errorInvalid: "Un problème est survenu. Rechargez la page et réessayez.",
    cancel: "Annuler",

    phraseTitle: "Votre phrase de récupération",
    appStorageNote:
      "Une app ajoutée à l’écran d’accueil peut garder ses tampons à part du navigateur (sur iPhone et iPad, par exemple). Utilisez la phrase de récupération pour les transférer.",
    phraseDescription:
      "Elle sert à récupérer ce Passport sur un autre appareil. Elle n’est affichée que cette fois : personne, pas même l’exploitant, ne peut la réafficher ni la consulter.",
    copy: "Copier",
    copied: "Copiée.",
    copyFailed: "Copie impossible. Notez-la à la main.",
    phraseWarning:
      "Si vous la perdez, votre Passport ne pourra être récupéré que sur cet appareil.",
    phraseDone: "Je l’ai notée",

    restoreTitle: "Récupérer avec une phrase",
    restoreDescription: "Les tampons de cet appareil sont ajoutés au Passport récupéré.",
    phraseLabel: "Phrase de récupération",
    phraseHint: "Majuscules ou minuscules, espaces et tirets : tout convient.",
    phraseFormat: "Saisissez la phrase de 26 caractères.",
    restoreFailed: "Cette phrase est introuvable. Vérifiez votre saisie.",
    restoreSubmit: "Récupérer",
    restored: "Votre Passport a été récupéré.",

    reissueTitle: "Obtenir une nouvelle phrase ?",
    reissueBody:
      "La phrase actuelle ne fonctionnera plus et tous les autres appareils seront déconnectés. La nouvelle phrase n’est affichée qu’une fois.",
    reissueConfirm: "Obtenir la phrase",
    signOutTitle: "Déconnecter cet appareil ?",
    signOutBody:
      "Les tampons de cet appareil et la sauvegarde du serveur sont conservés. Pour le reconnecter, il faut la phrase.",
    signOutConfirm: "Déconnecter",
    signedOut: "Cet appareil a été déconnecté de la sauvegarde.",
    deleteTitle: "Supprimer la sauvegarde du serveur ?",
    deleteBody:
      "La sauvegarde du serveur et la connexion de tous les appareils sont supprimées. Les tampons de cet appareil sont conservés. Action irréversible.",
    deleteConfirm: "Supprimer",
    deleted: "La sauvegarde du serveur a été supprimée.",
    resetTitle: "Réinitialiser le Passport de cet appareil ?",
    resetBody:
      "Les tampons, réglages et pseudo de cet appareil sont effacés. La sauvegarde du serveur est conservée et peut être récupérée avec la phrase.",
    resetConfirm: "Réinitialiser",
    resetDone: "Le Passport de cet appareil a été réinitialisé.",

    shareTitle: "Partager votre Passport",
    shareDescription:
      "L’image est créée uniquement sur cet appareil et n’est jamais envoyée en ligne.",
    shareButton: "Partager",
    saveImage: "Enregistrer l’image",
    copyLink: "Copier le lien",
    linkCopied: "Lien copié.",
    close: "Fermer",
    shareFailed: "Partage impossible. Enregistrez l’image ou copiez le lien.",
    imageCountText: "pays et régions avec qui j’ai discuté",
    tagline: "Parlez au monde. Collectionnez le monde.",
    imageAlt: (title, count) =>
      `Image à partager : ${title}, a discuté avec des personnes de ${count} pays et régions. Drapeaux collectés, logo et URL du service.`,
    fileName: "pop-passport",
  },
  th: {
    entry: "POP Passport",
    backToTop: "กลับหน้าแรก",
    backToPassport: "กลับไปที่ Passport",
    settingsLink: "ตั้งค่า",
    settingsTitle: "ตั้งค่า Passport",
    defaultTitle: "My Passport",
    titleWithNickname: (nickname) => `Passport ของ ${nickname}`,
    countSuffix: (total) => `/ ${total} ประเทศและภูมิภาคที่สะสมแล้ว`,
    intro:
      "สะสมแสตมป์ของประเทศหรือภูมิภาคของคนที่คุณแชทด้วย เมื่อทั้งสองฝ่ายส่งข้อความกันคนละครั้ง คุณจะได้รับแสตมป์หากอีกฝ่ายแชร์ประเทศ ประเทศดูจากการเชื่อมต่อ (เครือข่าย) ของอีกฝ่าย และไม่มีการบันทึกชื่อหรือข้อความ",
    collect: "สะสมแสตมป์",
    collectHint: "รับแสตมป์ประเทศหรือภูมิภาคของคู่สนทนา",
    shareCountry: "แชร์ประเทศของการเชื่อมต่อของฉัน",
    shareCountryHint:
      "เมื่อเปิด คนที่คุณแชทด้วยจะได้รับแสตมป์ประเทศของคุณ เป็นประเทศของเครือข่ายที่คุณเชื่อมต่ออยู่ หากใช้ VPN หรือเดินทางอาจไม่ตรงกับความจริง และไม่ได้บอกสัญชาติหรือที่อยู่ของคุณ",
    switchOn: "เปิด",
    switchOff: "ปิด",
    settingsNote: "ปิดทั้งสองอย่างก็ยังแชทได้ การเปลี่ยนแปลงมีผลตั้งแต่การค้นหาครั้งถัดไป",
    share: "แชร์ Passport",
    collected: "ประเทศและภูมิภาคที่สะสมแล้ว",
    notCollected: (count) => `ยังไม่ได้สะสม (${count})`,
    remaining: (count) => `อีก ${count}`,
    newBadge: "NEW",
    newLabel: " (แสตมป์ใหม่)",
    disabled: "POP Passport หยุดพักชั่วคราว",

    nickname: "ชื่อเล่น (ไม่บังคับ)",
    nicknameHint: "แสดงบน Passport และรูปสำหรับแชร์ แยกจากชื่อเล่นในแชท",
    nicknameInvalid: "มีตัวอักษรที่ใช้ไม่ได้ หรือยาวเกินไป",
    nicknameSaved: "บันทึกชื่อเล่นแล้ว",

    backup: "การสำรองข้อมูล",
    statusOff: "ปิดการสำรองข้อมูล",
    statusSynced: "สำรองข้อมูลแล้ว",
    statusPending: "มีการเปลี่ยนแปลงที่ยังไม่ได้ส่ง",
    statusUnavailable: "ซิงค์ไม่ได้ในขณะนี้",
    backupOffText:
      "หากไม่มีการสำรองข้อมูล แสตมป์จะหายไปเมื่อล้างข้อมูลเบราว์เซอร์ ไม่ต้องมีบัญชี ใช้วลีกู้คืนเพื่อย้ายไปยังอุปกรณ์อื่นได้",
    backupOnText: "แสตมป์ใหม่และชื่อเล่นจะถูกสำรองโดยอัตโนมัติ",
    unavailableText: "การเปลี่ยนแปลงยังอยู่ในอุปกรณ์นี้ และจะถูกส่งเมื่อเปิดครั้งถัดไป",
    lostText:
      "อุปกรณ์นี้ไม่ได้เชื่อมต่อกับข้อมูลสำรองแล้ว (มีการออกวลีใหม่บนอุปกรณ์อื่น หรือข้อมูลสำรองถูกลบ) แสตมป์ที่สะสมไว้ยังอยู่ในอุปกรณ์นี้",
    restore: "กู้คืนด้วยวลีกู้คืน",
    reissue: "ขอวลีกู้คืนใหม่",
    dataTitle: "ลบข้อมูล",
    deleteBackup: "ลบข้อมูลสำรองบนเซิร์ฟเวอร์",
    resetDevice: "รีเซ็ต Passport ในอุปกรณ์นี้",
    working: "กำลังดำเนินการ…",
    errorUnavailable: "ใช้การสำรองข้อมูลไม่ได้ในขณะนี้ โปรดลองอีกครั้งภายหลัง",
    errorCapacity: "สร้างข้อมูลสำรองใหม่ไม่ได้ในขณะนี้ โปรดลองอีกครั้งภายหลัง",
    errorInvalid: "เกิดข้อผิดพลาด โปรดโหลดหน้าใหม่แล้วลองอีกครั้ง",
    cancel: "ยกเลิก",

    phraseTitle: "วลีกู้คืนของคุณ",
    appStorageNote:
      "แอปที่เพิ่มไปยังหน้าจอโฮมอาจเก็บแสตมป์แยกจากเบราว์เซอร์ (เช่น บน iPhone และ iPad) ใช้วลีกู้คืนเพื่อย้ายแสตมป์",
    phraseDescription:
      "ใช้เพื่อกู้คืน Passport นี้บนอุปกรณ์อื่น จะแสดงเพียงครั้งนี้เท่านั้น ไม่มีใคร รวมถึงผู้ดูแลบริการ ที่จะแสดงหรือค้นหาได้อีก",
    copy: "คัดลอก",
    copied: "คัดลอกแล้ว",
    copyFailed: "คัดลอกไม่ได้ โปรดจดไว้ด้วยตนเอง",
    phraseWarning: "หากทำหาย จะกู้คืน Passport ได้เฉพาะในอุปกรณ์นี้เท่านั้น",
    phraseDone: "บันทึกแล้ว",

    restoreTitle: "กู้คืนด้วยวลีกู้คืน",
    restoreDescription: "แสตมป์ในอุปกรณ์นี้จะถูกรวมเข้ากับ Passport ที่กู้คืน",
    phraseLabel: "วลีกู้คืน",
    phraseHint: "ตัวพิมพ์ใหญ่หรือเล็ก ช่องว่างหรือขีดกลาง ใช้ได้ทั้งหมด",
    phraseFormat: "โปรดป้อนวลี 26 ตัวอักษร",
    restoreFailed: "ไม่พบวลีนี้ โปรดตรวจสอบสิ่งที่ป้อน",
    restoreSubmit: "กู้คืน",
    restored: "กู้คืน Passport แล้ว",

    reissueTitle: "ขอวลีกู้คืนใหม่หรือไม่",
    reissueBody: "วลีปัจจุบันจะใช้ไม่ได้ และอุปกรณ์อื่นทั้งหมดจะถูกยกเลิกการเชื่อมต่อ วลีใหม่จะแสดงเพียงครั้งเดียว",
    reissueConfirm: "ขอวลีใหม่",
    signOutTitle: "ยกเลิกการเชื่อมต่ออุปกรณ์นี้หรือไม่",
    signOutBody: "แสตมป์ในอุปกรณ์นี้และข้อมูลสำรองบนเซิร์ฟเวอร์ยังคงอยู่ หากต้องการเชื่อมต่ออีกครั้งต้องใช้วลีกู้คืน",
    signOutConfirm: "ยกเลิกการเชื่อมต่อ",
    signedOut: "ยกเลิกการเชื่อมต่ออุปกรณ์นี้แล้ว",
    deleteTitle: "ลบข้อมูลสำรองบนเซิร์ฟเวอร์หรือไม่",
    deleteBody: "ข้อมูลสำรองบนเซิร์ฟเวอร์และการเชื่อมต่อของทุกอุปกรณ์จะถูกลบ แสตมป์ในอุปกรณ์นี้ยังคงอยู่ ยกเลิกไม่ได้",
    deleteConfirm: "ลบ",
    deleted: "ลบข้อมูลสำรองบนเซิร์ฟเวอร์แล้ว",
    resetTitle: "รีเซ็ต Passport ในอุปกรณ์นี้หรือไม่",
    resetBody: "แสตมป์ การตั้งค่า และชื่อเล่นในอุปกรณ์นี้จะถูกลบ ข้อมูลสำรองบนเซิร์ฟเวอร์ยังอยู่และกู้คืนได้ด้วยวลี",
    resetConfirm: "รีเซ็ต",
    resetDone: "รีเซ็ต Passport ในอุปกรณ์นี้แล้ว",

    shareTitle: "แชร์ Passport",
    shareDescription: "รูปสร้างขึ้นในอุปกรณ์นี้เท่านั้น และไม่มีการอัปโหลด",
    shareButton: "แชร์",
    saveImage: "บันทึกรูป",
    copyLink: "คัดลอกลิงก์",
    linkCopied: "คัดลอกลิงก์แล้ว",
    close: "ปิด",
    shareFailed: "แชร์ไม่ได้ โปรดบันทึกรูปหรือคัดลอกลิงก์",
    imageCountText: "ประเทศและภูมิภาคที่ได้คุยด้วย",
    tagline: "คุยกับคนทั่วโลก สะสมทั้งโลก",
    imageAlt: (title, count) =>
      `รูปสำหรับแชร์: ${title} ได้คุยกับคนจาก ${count} ประเทศและภูมิภาค ธงที่สะสม โลโก้ และ URL ของบริการ`,
    fileName: "pop-passport",
  },
};
