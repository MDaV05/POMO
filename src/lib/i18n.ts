import type {
  HostilityMode,
  IncidentEventType,
  IncidentPayload,
  NightTitleKey,
} from '@/types/database';
import { formatLocaleNumber } from '@/lib/dates';

export interface IncidentDescriptor {
  event_type: IncidentEventType;
  payload: IncidentPayload;
}

export interface TranslationDict {
  app: {
    name: string;
    tagline: string;
    supabaseMissingTitle: string;
    supabaseMissingBody: string;
    loading: string;
    retry: string;
    save: string;
    cancel: string;
    delete: string;
    edit: string;
    add: string;
    close: string;
    confirm: string;
    general: string;
    none: string;
    copied: string;
  };
  nav: {
    desk: string;
    lessons: string;
    calendar: string;
    leaderboard: string;
    feed: string;
    profile: string;
    admin: string;
    more: string;
    signOut: string;
  };
  scene: {
    label: string;
    dusk: string;
    starlit: string;
    noir: string;
  };
  telemetry: {
    friendsAwake: string;
    whisper333: string;
    muteAlerts: string;
    unmuteAlerts: string;
  };
  desk: {
    panelShort: string;
    openSidebar: string;
    closeSidebar: string;
    sidebarSections: string;
  };
  nightTitles: Record<NightTitleKey, string>;
  auth: {
    checkpointTitle: string;
    checkpointSubtitle: string;
    gateTag: string;
    gateOffline: string;
    signInTab: string;
    signUpTab: string;
    username: string;
    usernameHint: string;
    displayName: string;
    password: string;
    inviteCode: string;
    inviteCodeHint: string;
    longerCode: string;
    gridCode: string;
    signInSubmit: string;
    signUpSubmit: string;
    lobbyActive: string;
    lobbyTonight: string;
    manifest: string;
    noPublicIndex: string;
    invalidInvite: string;
    invalidCredentials: string;
    usernameTaken: string;
    showPassword: string;
    hidePassword: string;
    forgotPasswordHint: string;
  };
  timer: {
    focusCore: string;
    pomodoro: string;
    stopwatch: string;
    focus: string;
    breakLabel: string;
    start: string;
    stopAndLog: string;
    stopEarly: string;
    customMinutes: string;
    minutesUnit: string;
    lessonLabel: string;
    subjectLabel: string;
    lightsOut: string;
    lightsOn: string;
    statusIdle: string;
    statusLockedIn: string;
    statusVerified: string;
    statusSignalLost: string;
    statusDiscarded: string;
    confirmLongRunTitle: string;
    confirmLongRunBody: string;
    capNotice: string;
    startBreak: string;
    doneReset: string;
    loggedSummary: string;
    discardedSummary: string;
  };
  nightShift: {
    title: string;
    empty: string;
    you: string;
    today: string;
    activeCount: string;
  };
  calendar: {
    heading: string;
    subtitle: string;
    newEvent: string;
    editEvent: string;
    today: string;
    prevMonth: string;
    nextMonth: string;
    selectedDayAgenda: string;
    noEventsForDay: string;
    upcoming: string;
    upcomingHint: string;
    filterLabel: string;
    filterAll: string;
    filterPublic: string;
    filterHosting: string;
    filterJoined: string;
    noUpcoming: string;
    publicBadge: string;
    privateBadge: string;
    join: string;
    leave: string;
    startFocus: string;
    confirmDelete: string;
    participants: string;
    participantCount: string;
    noParticipants: string;
    creditedMinutes: string;
    scheduledMinutes: string;
    totalCredited: string;
    ownerBadge: string;
    joinedBadge: string;
    statusUpcoming: string;
    statusLive: string;
    statusEnded: string;
    notes: string;
    titleLabel: string;
    notesLabel: string;
    startsAt: string;
    endsAt: string;
    lessonLabel: string;
    subjectLabel: string;
    noLesson: string;
    noSubject: string;
    publicLabel: string;
    publicHint: string;
    privateHint: string;
    timeHint: string;
    save: string;
    creating: string;
    saving: string;
    loadError: string;
    eventLabel: string;
    joinRequired: string;
    tooEarly: string;
    ended: string;
    eventUnavailable: string;
    savedNotice: string;
    joinedNotice: string;
    leftNotice: string;
    deletedNotice: string;
    eventNotFound: string;
    nextUp: string;
    liveNow: string;
    noUpcomingCompact: string;
    openCalendar: string;
    statsHosted: string;
    statsJoined: string;
    statsEventMinutes: string;
    errTitle: string;
    errNotes: string;
    errWindow: string;
    errDuration: string;
    errSubjectLesson: string;
    errSave: string;
    errJoin: string;
    errLeave: string;
    errDelete: string;
    errWindowClosed: string;
    errNotParticipant: string;
    errNotAccessible: string;
    errPublicLesson: string;
    errLessonAccess: string;
    errSubjectMismatch: string;
    registeredCount: string;
    addOnSelectedDay: string;
    pickDateHint: string;
    startClock: string;
    endClock: string;
    clockHint: string;
    overnightTag: string;
    moreOptions: string;
    hideOptions: string;
    errStartClock: string;
    errEndClock: string;
    errSameClock: string;
    errLessonUsedByPublic: string;
    errEventHasParticipants: string;
    detachEvent: string;
    missingEvent: string;
  };
  pulse: {
    title: string;
    subtitle: string;
    codePrompt: string;
    verifyButton: string;
    expiredNotice: string;
    wrongCode: string;
    secondsLeft: string;
  };
  audio: {
    title: string;
    rain: string;
    brownNoise: string;
    vinylCrackle: string;
    masterMute: string;
    off: string;
    testChime: string;
  };
  lessons: {
    heading: string;
    dossierShort: string;
    addLesson: string;
    editLesson: string;
    defaultBadge: string;
    sharedBadge: string;
    privateBadge: string;
    shareToggle: string;
    lessonTitle: string;
    lessonCode: string;
    examDate: string;
    jalaliMode: string;
    gregorianMode: string;
    clearExam: string;
    addSubject: string;
    subjectTitle: string;
    totalPages: string;
    pagesProgress: string;
    markDone: string;
    paceOnTrack: string;
    paceToday: string;
    pacePassed: string;
    paceDone: string;
    paceNoExam: string;
    examCountdownTitle: string;
    examPassed: string;
    emptyLessons: string;
    emptySubjects: string;
    confirmDelete: string;
    viewAll: string;
    sectionCore: string;
    sectionShared: string;
    sectionMine: string;
    urgent: string;
    doneBadge: string;
  };
  leaderboard: {
    heading: string;
    rollCallShort: string;
    today: string;
    week: string;
    allTime: string;
    allTimeShort: string;
    allLessons: string;
    allShort: string;
    verifiedHours: string;
    progressLabel: string;
    studyingNow: string;
    afkShort: string;
    empty: string;
    expandSubjects: string;
    openProfile: string;
    liveObjective: string;
    refresh: string;
    filesShort: string;
  };
  feed: {
    heading: string;
    empty: string;
    dismissBanner: string;
    hostilityLabel: string;
    refresh: string;
    now: string;
    browserNotifTitle: string;
    browserNotifHint: string;
    browserNotifOn: string;
    browserNotifOff: string;
    browserNotifDenied: string;
    browserNotifUnsupported: string;
    browserNotifError: string;
  };
  roasts: {
    stampCalendarDue: string;
    stampExamBehind: string;
    stampRankShame: string;
    stampPeersLive: string;
    stampInactive: string;
    stampCustomRule: string;
    ctaStartNow: string;
    ctaOpenTask: string;
    ctaOpenCalendar: string;
    ctaOpenBoard: string;
    notifTitlePrefix: string;
  };
  notifStudio: {
    heading: string;
    subtitle: string;
    openStudioBtn: string;
    unsavedBadge: string;
    savedNotice: string;
    saveBtn: string;
    savingBtn: string;
    resetAllBtn: string;
    resetTriggerBtn: string;
    confirmResetAll: string;
    globalSection: string;
    suppressStudyingLabel: string;
    suppressStudyingHint: string;
    quietHoursLabel: string;
    quietHoursHint: string;
    quietStart: string;
    quietEnd: string;
    triggersSection: string;
    triggersHint: string;
    enabledLabel: string;
    disabledBadge: string;
    cooldownLabel: string;
    minutesUnit: string;
    thresholdCalendar: string;
    thresholdExam: string;
    thresholdInactivity: string;
    hoursUnit: string;
    daysUnit: string;
    modeLabel: string;
    modeDefault: string;
    modeMix: string;
    modeReplace: string;
    customMessagesLabel: string;
    customMessagePlaceholder: string;
    addMessageBtn: string;
    removeMessageBtn: string;
    messagesLimitHint: string;
    varsLabel: string;
    previewLabel: string;
    testBtn: string;
    emptyCustomMessages: string;
    customRulesSection: string;
    customRulesHint: string;
    addRuleBtn: string;
    newRuleTitle: string;
    editRuleTitle: string;
    ruleTitleLabel: string;
    ruleTitlePlaceholder: string;
    ruleMessageLabel: string;
    ruleMessagePlaceholder: string;
    ruleTimeLabel: string;
    ruleDaysLabel: string;
    ruleLessonLabel: string;
    noRules: string;
    deleteRuleBtn: string;
    validationError: string;
    ruleValidationError: string;
    loadError: string;
    saveError: string;
    triggerNames: Record<RoastTriggerKind, string>;
    triggerDescs: Record<RoastTriggerKind, string>;
    weekdayShort: Record<string, string>;
    varLabels: Record<string, string>;
  };
  hostility: Record<HostilityMode, string>;
  hostilityDesc: Record<HostilityMode, string>;
  stamps: {
    verified: string;
    signalLost: string;
    overtake: string;
    cleared: string;
    solidarity: string;
    silent: string;
    ghosted: string;
    open: string;
    urgent: string;
    passed: string;
    locked: string;
    sealed: string;
    live: string;
    accessDenied: string;
    runtimeFault: string;
    profileError: string;
  };
  profile: {
    heading: string;
    avatarLabel: string;
    avatarHint: string;
    uploadAvatar: string;
    displayNameLabel: string;
    graveyardRatio: string;
    streakDays: string;
    totalVerified: string;
    afkCount: string;
    activity24h: string;
    lastSession: string;
    alertsMutedLabel: string;
    mutedBadge: string;
    savedNotice: string;
    noSessionsYet: string;
  };
  admin: {
    heading: string;
    subtitle: string;
    defaultLessonsSection: string;
    inviteSection: string;
    newInviteCode: string;
    rotateInviteBtn: string;
    inviteRotatedNotice: string;
    forbidden: string;
    setDate: string;
    sharedNote: string;
  };
  err: {
    unknown: string;
    consoleFault: string;
    reload: string;
    retryView: string;
    recordReadFail: string;
    notAuthenticated: string;
    pulseRequired: string;
    eventLocked: string;
    eventHasLoggedStudy: string;
    lessonInPublicEvent: string;
    forbiddenTimezone: string;
  };
}

/**
 * Single Persian UI dictionary. Edit wording right here — every screen,
 * button, stamp, empty state, and feed message reads from this object.
 */
export const t: TranslationDict = {
  app: {
    name: 'پومو',
    tagline: 'تایمر مطالعه مشترک',
    supabaseMissingTitle: 'تنظیمات اتصال کامل نیست',
    supabaseMissingBody:
      'مقادیر \u2066VITE_SUPABASE_URL\u2069 و \u2066VITE_SUPABASE_ANON_KEY\u2069 را در فایل \u2066.env\u2069 وارد کنید.',
    loading: 'در حال بارگذاری…',
    retry: 'تلاش دوباره',
    save: 'ذخیره',
    cancel: 'لغو',
    delete: 'حذف',
    edit: 'ویرایش',
    add: 'افزودن',
    close: 'بستن',
    confirm: 'تایید',
    general: 'عمومی',
    none: 'هیچ‌کدام',
    copied: 'کپی شد',
  },
  nav: {
    desk: 'تایمر',
    lessons: 'درس‌ها',
    calendar: 'تقویم',
    leaderboard: 'رده‌بندی',
    feed: 'گزارش‌ها',
    profile: 'پروفایل',
    admin: 'مدیریت',
    more: 'بیشتر',
    signOut: 'خروج',
  },
  scene: {
    label: 'فضا',
    dusk: 'غروب گرم',
    starlit: 'شب پرستاره',
    noir: 'کلاسیک سیاه',
  },
  telemetry: {
    friendsAwake: 'در حال مطالعه',
    whisper333: '۰۳:۳۳ — هنوز بیداری؟',
    muteAlerts: 'بی‌صدا کردن اعلان‌ها',
    unmuteAlerts: 'فعال کردن اعلان‌ها',
  },
  desk: {
    panelShort: 'پنل',
    openSidebar: 'باز کردن پنل کناری',
    closeSidebar: 'بستن پنل کناری',
    sidebarSections: 'بخش‌های پنل کناری',
  },
  nightTitles: {
    daywalker: 'روزکار',
    night_owl: 'جغد شب',
    insomniac: 'بی‌خواب',
    phantom_4am: 'بیدار ۴ صبح',
  },
  auth: {
    checkpointTitle: 'پومو',
    checkpointSubtitle: 'ورود به گروه مطالعه',
    gateTag: 'فقط با کد دعوت',
    gateOffline: 'اتصال قطع است',
    signInTab: 'ورود',
    signUpTab: 'ثبت‌نام',
    username: 'نام کاربری',
    usernameHint: '۳ تا ۲۰ حرف انگلیسی کوچک، عدد یا _',
    displayName: 'نام نمایشی',
    password: 'رمز عبور',
    inviteCode: 'کد دعوت',
    inviteCodeHint: 'فقط برای ثبت‌نام',
    longerCode: 'کد طولانی‌تر',
    gridCode: 'حالت ۸ خانه',
    signInSubmit: 'ورود',
    signUpSubmit: 'ثبت‌نام',
    lobbyActive: 'فعال الان',
    lobbyTonight: 'مطالعه امشب',
    manifest: 'آمار کلی',
    noPublicIndex: 'بدون نمایش عمومی',
    invalidInvite: 'کد دعوت اشتباه است.',
    invalidCredentials: 'نام کاربری یا رمز عبور اشتباه است.',
    usernameTaken: 'این نام کاربری قبلاً ثبت شده.',
    showPassword: 'نمایش رمز عبور',
    hidePassword: 'مخفی کردن رمز عبور',
    forgotPasswordHint: 'رمز را فراموش کردی؟ به ادمین گروه پیام بده.',
  },
  timer: {
    focusCore: 'تمرکز',
    pomodoro: 'پومودورو',
    stopwatch: 'کرنومتر',
    focus: 'تمرکز',
    breakLabel: 'استراحت',
    start: 'شروع',
    stopAndLog: 'پایان و ثبت',
    stopEarly: 'توقف و ثبت',
    customMinutes: 'دقیقه دلخواه',
    minutesUnit: 'دقیقه',
    lessonLabel: 'درس',
    subjectLabel: 'سرفصل',
    lightsOut: 'نور کم',
    lightsOn: 'حالت عادی',
    statusIdle: 'آماده',
    statusLockedIn: 'در حال مطالعه',
    statusVerified: 'تایید شد',
    statusSignalLost: 'بی‌پاسخ',
    statusDiscarded: 'ثبت نشد',
    confirmLongRunTitle: 'هنوز هستی؟',
    confirmLongRunBody: 'کرنومتر از ۱۲۰ دقیقه رد شده. زمان ثبت شود؟',
    capNotice: 'حداکثر ۲۴۰ دقیقه در هر نوبت',
    startBreak: 'استراحت',
    doneReset: 'دوباره',
    loggedSummary: 'ثبت شد.',
    discardedSummary: 'کمتر از ۱ دقیقه — ثبت نشد.',
  },
  nightShift: {
    title: 'شیفت شب',
    empty: 'فعلاً کسی در حال مطالعه نیست',
    you: 'تو',
    today: 'امشب',
    activeCount: 'فعال',
  },
  calendar: {
    heading: 'تقویم مطالعه',
    subtitle: 'برنامه‌های زمان‌دار مطالعه و همراهی گروه',
    newEvent: 'برنامه جدید',
    editEvent: 'ویرایش برنامه',
    today: 'امروز',
    prevMonth: 'ماه قبل',
    nextMonth: 'ماه بعد',
    selectedDayAgenda: 'برنامه‌های این روز',
    noEventsForDay: 'برای این روز برنامه‌ای ثبت نشده',
    upcoming: 'برنامه‌های پیش‌رو',
    upcomingHint: 'برنامه‌های عمومی، میزبانی‌های خودت و برنامه‌هایی که عضو شده‌ای',
    filterLabel: 'فیلتر برنامه‌ها',
    filterAll: 'همه',
    filterPublic: 'عمومی',
    filterHosting: 'میزبانی من',
    filterJoined: 'عضو شده‌ام',
    noUpcoming: 'برنامه‌ای در این فیلتر نیست',
    publicBadge: 'عمومی',
    privateBadge: 'خصوصی',
    join: 'عضویت',
    leave: 'خروج',
    startFocus: 'شروع تمرکز',
    confirmDelete: 'حذف این برنامه؟',
    participants: 'شرکت‌کنندگان',
    participantCount: '{count} نفر',
    noParticipants: 'هنوز کسی عضو نشده',
    creditedMinutes: 'دقیقه تاییدشده',
    scheduledMinutes: 'دقیقه برنامه',
    totalCredited: 'مجموع مطالعه تاییدشده',
    ownerBadge: 'میزبان',
    joinedBadge: 'عضو',
    statusUpcoming: 'پیش‌رو',
    statusLive: 'در حال اجرا',
    statusEnded: 'تمام شده',
    notes: 'یادداشت',
    titleLabel: 'عنوان برنامه',
    notesLabel: 'یادداشت (اختیاری)',
    startsAt: 'شروع',
    endsAt: 'پایان',
    lessonLabel: 'درس مرتبط',
    subjectLabel: 'سرفصل مرتبط',
    noLesson: 'بدون درس',
    noSubject: 'بدون سرفصل',
    publicLabel: 'نمایش عمومی برای گروه',
    publicHint: 'برنامه‌های عمومی فقط به درس‌های پیش‌فرض یا مشترک وصل می‌شوند.',
    privateHint: 'برنامه خصوصی فقط برای خودت دیده می‌شود.',
    timeHint: 'زمان‌ها به وقت محلی مرورگر ثبت می‌شوند؛ مدت برنامه بین ۱۵ دقیقه تا ۱۲ ساعت است.',
    save: 'ذخیره برنامه',
    creating: 'در حال ثبت…',
    saving: 'در حال ذخیره…',
    loadError: 'خطا در دریافت تقویم',
    eventLabel: 'برنامه',
    joinRequired: 'برای شروع تمرکز روی این برنامه ابتدا عضو شو.',
    tooEarly: 'شروع تمرکز از ۱۵ دقیقه قبل از برنامه فعال می‌شود.',
    ended: 'این برنامه تمام شده است.',
    eventUnavailable: 'این برنامه در دسترس نیست.',
    savedNotice: 'برنامه ذخیره شد.',
    joinedNotice: 'به برنامه پیوستی.',
    leftNotice: 'از برنامه خارج شدی.',
    deletedNotice: 'برنامه حذف شد.',
    eventNotFound: 'این برنامه پیدا نشد.',
    nextUp: 'برنامه بعدی',
    liveNow: 'در حال اجرا',
    noUpcomingCompact: 'برنامه‌ای در پیش نیست',
    openCalendar: 'دیدن تقویم',
    statsHosted: 'میزبانی برنامه‌ها',
    statsJoined: 'شرکت در برنامه‌ها',
    statsEventMinutes: 'مطالعه تاییدشده در برنامه‌ها',
    errTitle: 'عنوان برنامه باید بین ۱ تا ۸۰ کاراکتر باشد.',
    errNotes: 'یادداشت حداکثر ۲۸۰ کاراکتر است.',
    errWindow: 'زمان پایان باید بعد از شروع باشد.',
    errDuration: 'مدت برنامه باید بین ۱۵ دقیقه تا ۱۲ ساعت باشد.',
    errSubjectLesson: 'برای انتخاب سرفصل ابتدا درس را انتخاب کن.',
    errSave: 'ذخیره برنامه انجام نشد.',
    errJoin: 'عضویت در برنامه انجام نشد.',
    errLeave: 'خروج از برنامه انجام نشد.',
    errDelete: 'حذف برنامه انجام نشد.',
    errWindowClosed: 'خارج از بازه شروع تمرکز این برنامه هستی.',
    errNotParticipant: 'برای شروع تمرکز ابتدا عضو برنامه شو.',
    errNotAccessible: 'این برنامه برای تو قابل دسترسی نیست.',
    errPublicLesson: 'برنامه عمومی فقط به درس‌های مشترک یا پیش‌فرض وصل می‌شود.',
    errLessonAccess: 'این درس برای تو قابل دسترسی نیست.',
    errSubjectMismatch: 'این سرفصل به درس انتخاب‌شده تعلق ندارد.',
    registeredCount: '{count} عضو',
    addOnSelectedDay: 'ثبت برنامه در این روز',
    pickDateHint: 'برای تغییر تاریخ، روی خانه روز در تقویم کلیک کن.',
    startClock: 'ساعت شروع',
    endClock: 'ساعت پایان',
    clockHint: 'مثال: 18:30 یا ۱۸:۳۰ · اگر پایان قبل از شروع باشد، روز بعد حساب می‌شود.',
    overnightTag: 'تا روز بعد',
    moreOptions: 'یادداشت و درس',
    hideOptions: 'بستن جزئیات',
    errStartClock: 'ساعت شروع معتبر نیست (مثال: 18:00).',
    errEndClock: 'ساعت پایان معتبر نیست (مثال: 19:30).',
    errSameClock: 'ساعت شروع و پایان نمی‌تواند یکسان باشد.',
    errLessonUsedByPublic: 'این درس به یک برنامه عمومی فعال وصل است و تا پایان آن قابل خصوصی‌سازی نیست.',
    errEventHasParticipants: 'تا وقتی کاربران دیگر در این برنامه فعال عضو هستند، نمی‌توان آن را خصوصی کرد.',
    detachEvent: 'جدا کردن برنامه',
    missingEvent: 'برنامه انتخاب‌شده دیگر در دسترس نیست',
  },
  pulse: {
    title: 'تایید حضور',
    subtitle: 'قبل از تمام شدن ۹۰ ثانیه تایید کن.',
    codePrompt: 'کد ۳ حرفی زیر را وارد کن.',
    verifyButton: 'تایید',
    expiredNotice: 'زمان تمام شد',
    wrongCode: 'کد اشتباه است. دوباره بزن.',
    secondsLeft: 'ثانیه مانده',
  },
  audio: {
    title: 'صدا',
    rain: 'باران',
    brownNoise: 'نویز قهوه‌ای',
    vinylCrackle: 'خش وینیل',
    masterMute: 'بی‌صدا',
    off: 'خاموش',
    testChime: 'تست زنگ',
  },
  lessons: {
    heading: 'درس‌ها',
    dossierShort: 'درس‌ها',
    addLesson: 'درس جدید',
    editLesson: 'ویرایش درس',
    defaultBadge: 'پیش‌فرض',
    sharedBadge: 'مشترک',
    privateBadge: 'شخصی',
    shareToggle: 'اشتراک با گروه',
    lessonTitle: 'نام درس',
    lessonCode: 'کد',
    examDate: 'زمان امتحان',
    jalaliMode: 'شمسی',
    gregorianMode: 'میلادی',
    clearExam: 'حذف تاریخ',
    addSubject: 'افزودن سرفصل',
    subjectTitle: 'عنوان سرفصل',
    totalPages: 'تعداد صفحه',
    pagesProgress: 'صفحه',
    markDone: 'تمام شد',
    paceOnTrack: 'روزی {pages} صفحه · {days} روز مانده',
    paceToday: '{pages} صفحه امروز',
    pacePassed: 'گذشته · {pages} صفحه مانده',
    paceDone: 'تمام شد',
    paceNoExam: '{pages} صفحه مانده',
    examCountdownTitle: 'امتحان‌ها',
    examPassed: 'گذشت',
    emptyLessons: 'هنوز درسی ثبت نشده',
    emptySubjects: 'هنوز سرفصلی ندارد',
    confirmDelete: 'تایید حذف',
    viewAll: 'همه',
    sectionCore: 'درس‌های اصلی',
    sectionShared: 'اشتراکی',
    sectionMine: 'شخصی',
    urgent: 'فوری',
    doneBadge: 'تکمیل شده',
  },
  leaderboard: {
    heading: 'رده‌بندی',
    rollCallShort: 'رده‌بندی',
    today: 'امروز',
    week: 'هفته',
    allTime: 'کل',
    allTimeShort: 'کل',
    allLessons: 'همه درس‌ها',
    allShort: 'همه',
    verifiedHours: 'مطالعه',
    progressLabel: 'پیشرفت',
    studyingNow: 'الان',
    afkShort: 'غیبت',
    empty: 'هنوز مطالعه‌ای ثبت نشده',
    expandSubjects: 'سرفصل‌ها',
    openProfile: 'پروفایل',
    liveObjective: 'درس فعلی:',
    refresh: 'بروزرسانی',
    filesShort: 'سرفصل',
  },
  feed: {
    heading: 'گزارش‌ها',
    empty: 'هنوز اتفاقی ثبت نشده',
    dismissBanner: 'بستن',
    hostilityLabel: 'لحن اعلان‌ها',
    refresh: 'بروزرسانی',
    now: 'الان',
    browserNotifTitle: 'اعلان مرورگر',
    browserNotifHint: 'وقتی تب در پس‌زمینه است، هشدارها را روی سیستم نشان می‌دهد.',
    browserNotifOn: 'روشن',
    browserNotifOff: 'خاموش',
    browserNotifDenied: 'مجوز اعلان در مرورگر مسدود است. از تنظیمات سایت آن را فعال کن.',
    browserNotifUnsupported: 'این مرورگر از اعلان سیستم پشتیبانی نمی‌کند.',
    browserNotifError: 'ارسال یا فعال‌سازی اعلان مرورگر ناموفق بود.',
  },
  roasts: {
    stampCalendarDue: 'تسک',
    stampExamBehind: 'امتحان',
    stampRankShame: 'رده‌بندی',
    stampPeersLive: 'رقابت',
    stampInactive: 'غیبت',
    stampCustomRule: 'یادآوری',
    ctaStartNow: 'شروع همین الان',
    ctaOpenTask: 'شروع تسک',
    ctaOpenCalendar: 'باز کردن تقویم',
    ctaOpenBoard: 'دیدن رده‌بندی',
    notifTitlePrefix: 'پومو',
  },
  notifStudio: {
    heading: 'استودیو اعلان‌ها',
    subtitle: 'متن‌ها، زمان‌بندی، آستانه‌ها و یادآورهای اختصاصی خودت را بساز و بین دستگاه‌ها همگام کن.',
    openStudioBtn: 'سفارشی‌سازی اعلان‌ها',
    unsavedBadge: 'تغییرات ذخیره‌نشده',
    savedNotice: 'تنظیمات اعلان‌ها ذخیره شد.',
    saveBtn: 'ذخیره تنظیمات',
    savingBtn: 'در حال ذخیره…',
    resetAllBtn: 'بازنشانی همه',
    resetTriggerBtn: 'بازنشانی پیش‌فرض',
    confirmResetAll: 'تایید بازنشانی',
    globalSection: 'زمان‌بندی و ارسال کلی',
    suppressStudyingLabel: 'سکوت هنگام مطالعه',
    suppressStudyingHint: 'وقتی تایمر فعال داری، هشدار و توهین جدید نمایش نده.',
    quietHoursLabel: 'ساعات سکوت',
    quietHoursHint: 'در این بازه محلی هیچ اعلان خودکاری ارسال نمی‌شود (عبور از نیمه‌شب هم پشتیبانی می‌شود).',
    quietStart: 'از ساعت',
    quietEnd: 'تا ساعت',
    triggersSection: 'اعلان‌های هوشمند پیش‌فرض',
    triggersHint: 'هر کدام را روشن/خاموش کن، زمان تکرار و آستانه را تغییر بده و پیام‌های خودت را اضافه کن.',
    enabledLabel: 'فعال',
    disabledBadge: 'خاموش',
    cooldownLabel: 'فاصله تکرار',
    minutesUnit: 'دقیقه',
    thresholdCalendar: 'یادآوری قبل از شروع',
    thresholdExam: 'شروع هشدار قبل از امتحان',
    thresholdInactivity: 'آستانه غیبت',
    hoursUnit: 'ساعت',
    daysUnit: 'روز',
    modeLabel: 'نحوه استفاده از متن‌ها',
    modeDefault: 'فقط پیش‌فرض',
    modeMix: 'ترکیب با پیش‌فرض',
    modeReplace: 'جایگزین پیش‌فرض',
    customMessagesLabel: 'پیام‌های سفارشی',
    customMessagePlaceholder: 'متن فارسی خودت را بنویس… می‌توانی از متغیرهای زیر استفاده کنی.',
    addMessageBtn: 'افزودن متن',
    removeMessageBtn: 'حذف متن',
    messagesLimitHint: 'حداکثر ۱۲ متن برای هر مورد (۲۸۰ کاراکتر)',
    varsLabel: 'متغیرها (کلیک برای درج):',
    previewLabel: 'پیش‌نمایش',
    testBtn: 'تست اعلان',
    emptyCustomMessages: 'هنوز پیام سفارشی اضافه نکردی؛ در این حالت متن پیش‌فرض نمایش داده می‌شود.',
    customRulesSection: 'یادآورهای زمان‌بندی‌شده من',
    customRulesHint: 'اعلان‌های روزانه یا هفتگی اختصاصی بساز. اگر تب را دیر باز کنی، تا ۶۰ دقیقه بعد هم نمایش داده می‌شوند.',
    addRuleBtn: 'یادآور جدید',
    newRuleTitle: 'ساخت یادآور جدید',
    editRuleTitle: 'ویرایش یادآور',
    ruleTitleLabel: 'عنوان کوتاه',
    ruleTitlePlaceholder: 'مثلاً: مرور شبانه فیزیک',
    ruleMessageLabel: 'متن اعلان',
    ruleMessagePlaceholder: 'مثلاً: وقت مرور {lesson} شد، هنوز {pages} صفحه مونده!',
    ruleTimeLabel: 'ساعت (محلی)',
    ruleDaysLabel: 'روزهای هفته',
    ruleLessonLabel: 'لینک به درس (اختیاری)',
    noRules: 'هنوز یادآور اختصاصی نساخته‌ای.',
    deleteRuleBtn: 'حذف یادآور',
    validationError: 'مقادیر واردشده نامعتبر است؛ بازه ساعت، فاصله تکرار و طول متن‌ها را بررسی کن.',
    ruleValidationError: 'عنوان، متن، ساعت معتبر و حداقل یک روز هفته برای یادآور الزامی است.',
    loadError: 'خواندن تنظیمات اعلان‌ها ناموفق بود.',
    saveError: 'ذخیره تنظیمات اعلان‌ها ناموفق بود.',
    triggerNames: {
      calendar_event_due: 'تسک تقویم نزدیک یا فعال',
      exam_behind_pace: 'عقب ماندن از امتحان',
      rank_shame: 'ته جدول رده‌بندی',
      peers_studying_now: 'مطالعه هم‌زمانی دوستان',
      inactivity_afk: 'غیبت و بی‌خبری',
    },
    triggerDescs: {
      calendar_event_due: 'وقتی زمان شروع تسکی که عضو شدی نزدیک یا فعال است.',
      exam_behind_pace: 'وقتی نزدیک امتحان هستی و هنوز صفحه‌ای باقی مانده.',
      rank_shame: 'وقتی در رده‌بندی هفتگی نفر آخر هستی.',
      peers_studying_now: 'وقتی دوستانت تایمر فعال دارند و تو بیکاری.',
      inactivity_afk: 'وقتی چند ساعت از آخرین مطالعه تاییدشده‌ات گذشته.',
    },
    weekdayShort: {
      '6': 'ش',
      '0': 'ی',
      '1': 'د',
      '2': 'س',
      '3': 'چ',
      '4': 'پ',
      '5': 'ج',
    },
    varLabels: {
      event: 'نام تسک',
      minutes: 'دقیقه مانده',
      status: 'وضعیت تسک',
      lesson: 'نام درس',
      days: 'روز مانده',
      pages: 'صفحه مانده',
      pace: 'صفحه در روز',
      rank: 'رتبه تو',
      total: 'تعداد اعضا',
      above: 'نفر بالایی',
      leader: 'نفر اول',
      gap: 'فاصله با بالایی',
      leader_gap: 'فاصله با اول',
      peer: 'نام دوست',
      count: 'تعداد افراد',
      hours: 'ساعت غیبت',
      afk: 'تعداد غیبت',
      name: 'نام تو',
    },
  },
  hostility: {
    quiet: 'آرام',
    passive_aggressive: 'کنایه‌دار',
    unhinged: 'تند',
  },
  hostilityDesc: {
    quiet: 'فقط اطلاع‌رسانی ساده.',
    passive_aggressive: 'کمی شوخی و کنایه.',
    unhinged: 'فحش و تحقیر بی‌رحمانه برای بیدار شدن.',
  },
  stamps: {
    verified: 'تایید',
    signalLost: 'بی‌پاسخ',
    overtake: 'سبقت',
    cleared: 'تمام',
    solidarity: 'بیدار',
    silent: 'غیبت',
    ghosted: 'بی‌پاسخ',
    open: 'باز',
    urgent: 'فوری',
    passed: 'گذشت',
    locked: 'قفل',
    sealed: 'خصوصی',
    live: 'فعال',
    accessDenied: 'عدم دسترسی',
    runtimeFault: 'خطای اجرا',
    profileError: 'خطای حساب',
  },
  profile: {
    heading: 'پروفایل',
    avatarLabel: 'عکس پروفایل',
    avatarHint: '۱۲۸×۱۲۸ سیاه‌وسفید. حداکثر ۵۰ کیلوبایت.',
    uploadAvatar: 'انتخاب عکس',
    displayNameLabel: 'نام نمایشی',
    graveyardRatio: 'درصد مطالعه شب (۰۰ تا ۰۵)',
    streakDays: 'روز متوالی',
    totalVerified: 'مجموع مطالعه',
    afkCount: 'تعداد بی‌پاسخ',
    activity24h: 'فعالیت ۲۴ ساعته',
    lastSession: 'آخرین مطالعه',
    alertsMutedLabel: 'بی‌صدا کردن اعلان‌ها',
    mutedBadge: 'بی‌صدا',
    savedNotice: 'ذخیره شد.',
    noSessionsYet: 'هنوز مطالعه‌ای ثبت نشده',
  },
  admin: {
    heading: 'مدیریت',
    subtitle: 'ویرایش درس‌های اصلی، زمان امتحان و کد دعوت.',
    defaultLessonsSection: 'درس‌های اصلی',
    inviteSection: 'کد دعوت',
    newInviteCode: 'کد دعوت جدید',
    rotateInviteBtn: 'تغییر کد',
    inviteRotatedNotice: 'کد دعوت عوض شد.',
    forbidden: 'دسترسی ندارید.',
    setDate: 'ثبت تاریخ',
    sharedNote: 'درس‌های اشتراکی را سازنده آن‌ها ویرایش می‌کند.',
  },
  err: {
    unknown: 'خطای ناشناخته',
    consoleFault: 'خطای غیرمنتظره',
    reload: 'بارگذاری مجدد',
    retryView: 'تلاش دوباره',
    recordReadFail: 'خطا در بارگذاری حساب',
    notAuthenticated: 'ابتدا وارد حساب کاربری شوید.',
    pulseRequired: 'برای ثبت این جلسه ابتدا تایید حضور را انجام بده.',
    eventLocked: 'زمان یا وضعیت عمومی این برنامه پس از شروع یا ثبت مطالعه قفل است.',
    eventHasLoggedStudy: 'چون برای این برنامه مطالعه ثبت شده، امکان انصراف وجود ندارد.',
    lessonInPublicEvent: 'این درس به یک برنامه عمومی فعال متصل است و قابل حذف نیست.',
    forbiddenTimezone: 'منطقه زمانی گروه توسط ادمین مدیریت می‌شود.',
  },
};

export const TRANSLATIONS = { fa: t } as const;

export function getTranslations(): TranslationDict {
  return t;
}

export function interpolate(
  template: string,
  values: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : ''
  );
}

/* -------------------------------------------------------------------------- */
/*                       Incident Feed Copy × Hostility                       */
/* -------------------------------------------------------------------------- */

export interface FormattedIncident {
  stamp: string;
  message: string;
}

type CopyTemplateFn = (vars: {
  actor: string;
  target: string;
  mins: string;
  lesson: string;
  subject: string;
  hours: string;
  peers: string;
}) => string;

const INCIDENT_STAMPS: Record<IncidentEventType, string> = {
  session_verified: t.stamps.verified,
  session_signal_lost: t.stamps.signalLost,
  rank_overtaken: t.stamps.overtake,
  subject_completed: t.stamps.cleared,
  solidarity_ping: t.stamps.solidarity,
  inactivity_threat: t.stamps.silent,
};

const INCIDENT_COPY: Record<
  IncidentEventType,
  Record<HostilityMode, CopyTemplateFn>
> = {
  session_verified: {
    quiet: ({ actor, mins, lesson }) =>
      `${actor} ${mins} دقیقه ${lesson} خواند.`,
    passive_aggressive: ({ actor, mins, lesson }) =>
      `${actor} ${mins} دقیقه ${lesson} خواند. تو چی؟`,
    unhinged: ({ actor, mins, lesson }) =>
      `${actor} ${mins} دقیقه ${lesson} را تمام کرد. جا نمونی.`,
  },
  session_signal_lost: {
    quiet: ({ actor, lesson }) =>
      `${actor} تایید حضور ${lesson} را نزد.`,
    passive_aggressive: ({ actor, lesson }) =>
      `${actor} وسط ${lesson} غیبش زد. استراحت خوبی بود؟`,
    unhinged: ({ actor, lesson }) =>
      `${actor} پای ${lesson} خوابش برد و ۰ دقیقه گرفت.`,
  },
  rank_overtaken: {
    quiet: ({ actor, target }) =>
      `${actor} در جدول هفتگی از ${target} جلو زد.`,
    passive_aggressive: ({ actor, target }) =>
      `${actor} بی‌سر‌وصدا جای ${target} را گرفت.`,
    unhinged: ({ actor, target }) =>
      `${actor} ${target} را در جدول رد کرد. وقت جبران است.`,
  },
  subject_completed: {
    quiet: ({ actor, subject, lesson }) =>
      `${actor} سرفصل ${subject} از ${lesson} را تمام کرد.`,
    passive_aggressive: ({ actor, subject, lesson }) =>
      `${actor} ${subject} را در ${lesson} بست. تو هنوز اولشی؟`,
    unhinged: ({ actor, subject, lesson }) =>
      `${actor} ${subject} را از ${lesson} جمع کرد. بقیه هنوز عقب‌اند.`,
  },
  solidarity_ping: {
    quiet: ({ actor, peers }) =>
      `${actor} کنار ${peers} نفر دیگر در حال مطالعه شبانه است.`,
    passive_aggressive: ({ actor, peers }) =>
      `${actor} هم به ${peers} نفر دیگر که هنوز نخوابیده‌اند اضافه شد.`,
    unhinged: ({ actor, peers }) =>
      `${actor} با ${peers} نفر دیگر تا الان بیدار است. نخواب.`,
  },
  inactivity_threat: {
    quiet: ({ hours }) =>
      `${hours} ساعت از آخرین مطالعه تو گذشته.`,
    passive_aggressive: ({ hours }) =>
      `${hours} ساعت است چیزی ثبت نکرده‌ای. درس‌ها منتظر نمی‌مانند.`,
    unhinged: ({ hours }) =>
      `${hours} ساعت غیبت! تا امتحان زیاد نمانده.`,
  },
};

export const BIDI_CONTROL_RE =
  /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g;

export function stripBidiControls(value: string): string {
  return value.replace(BIDI_CONTROL_RE, '');
}

export function isolateBidiIfLatin(value: string): string {
  const clean = stripBidiControls(value);
  return /[A-Za-z]/.test(clean) ? `\u2066${clean}\u2069` : clean;
}

export function formatIncidentCopy(
  incident: IncidentDescriptor,
  hostilityMode: HostilityMode
): FormattedIncident {
  const p = incident.payload;
  const vars = {
    actor: isolateBidiIfLatin(p.actor_name || p.actor_username || 'یکی از اعضا'),
    target: isolateBidiIfLatin(p.target_name || p.target_username || 'دوستت'),
    mins: formatLocaleNumber(p.duration_minutes ?? 0, 'fa'),
    lesson: isolateBidiIfLatin(p.lesson_code || p.lesson_title || t.app.general),
    subject: isolateBidiIfLatin(p.subject_title || 'یک سرفصل'),
    hours: formatLocaleNumber(p.silent_hours ?? 0, 'fa'),
    peers: formatLocaleNumber(p.active_peers ?? 1, 'fa'),
  };

  return {
    stamp: INCIDENT_STAMPS[incident.event_type],
    message: INCIDENT_COPY[incident.event_type][hostilityMode](vars),
  };
}

/* -------------------------------------------------------------------------- */
/*                  Personalized Roast Copy × Hostility                       */
/* -------------------------------------------------------------------------- */

export type RoastTriggerKind =
  | 'calendar_event_due'
  | 'exam_behind_pace'
  | 'rank_shame'
  | 'peers_studying_now'
  | 'inactivity_afk';

export interface RoastCopyVars {
  eventTitle?: string;
  isLive?: boolean;
  minutesUntil?: number;
  lessonLabel?: string;
  daysLeft?: number;
  pagesLeft?: number;
  pagesPerDay?: number;
  isZeroProgress?: boolean;
  rank?: number;
  totalUsers?: number;
  aboveName?: string;
  leaderName?: string;
  gapMinutes?: number;
  leaderGapMinutes?: number;
  peerName?: string;
  peerCount?: number;
  silentHours?: number;
  afkCount?: number;
}

interface RoastTemplateContext {
  eventTitle: string;
  isLive: boolean;
  minutesUntil: string;
  lesson: string;
  daysLeftNum: number;
  daysLeft: string;
  whenText: string;
  pagesLeft: string;
  pagesPerDay: string;
  isZeroProgress: boolean;
  rank: string;
  totalUsers: string;
  aboveName: string;
  leaderName: string;
  gapMinutesNum: number;
  gapMinutes: string;
  leaderGapMinutes: string;
  peerName: string;
  peerCountNum: number;
  peerCount: string;
  silentHours: string;
  afkCountNum: number;
  afkCount: string;
}

type RoastTemplateFn = (ctx: RoastTemplateContext) => string;

const ROAST_STAMPS: Record<RoastTriggerKind, string> = {
  calendar_event_due: t.roasts.stampCalendarDue,
  exam_behind_pace: t.roasts.stampExamBehind,
  rank_shame: t.roasts.stampRankShame,
  peers_studying_now: t.roasts.stampPeersLive,
  inactivity_afk: t.roasts.stampInactive,
};

const ROAST_TEMPLATES: Record<
  RoastTriggerKind,
  Record<HostilityMode, RoastTemplateFn[]>
> = {
  calendar_event_due: {
    quiet: [
      ({ eventTitle, isLive, minutesUntil }) =>
        isLive
          ? `تسک «${eventTitle}» همین الان در حال اجراست.`
          : `تسک «${eventTitle}» تا ${minutesUntil} دقیقه دیگر شروع می‌شود.`,
      ({ eventTitle, isLive, minutesUntil }) =>
        isLive
          ? `وقت تسک «${eventTitle}» شروع شده و می‌توانی تمرکز را بزنی.`
          : `یادآوری: ${minutesUntil} دقیقه تا شروع «${eventTitle}».`,
    ],
    passive_aggressive: [
      ({ eventTitle, isLive, minutesUntil }) =>
        isLive
          ? `توی «${eventTitle}» اسم نوشتی ولی هنوز هیچ غلطی نکردی. شروع نمی‌کنی؟`
          : `فقط ${minutesUntil} دقیقه تا «${eventTitle}» مونده. بازم می‌خوای پیچش بزنی؟`,
      ({ eventTitle, isLive, minutesUntil }) =>
        isLive
          ? `«${eventTitle}» شروع شده و بقیه منتظر تنبلی تو نیستن.`
          : `«${eventTitle}» تا ${minutesUntil} دقیقه دیگه شروع می‌شه. فقط برای آمار ثبت‌نام کردی؟`,
    ],
    unhinged: [
      ({ eventTitle, isLive, minutesUntil }) =>
        isLive
          ? `گشاد بی‌عرضه! «${eventTitle}» همین الان شروع شده. گمشو تایمر لعنتی رو بزن!`
          : `هوی تنبل! فقط ${minutesUntil} دقیقه تا «${eventTitle}» مونده. پاشو خودتو جمع کن!`,
      ({ eventTitle, isLive, minutesUntil }) =>
        isLive
          ? `احمق برای چی توی «${eventTitle}» عضو شدی که الان بخوابی؟ همین الان شروع کن لعنتی!`
          : `${minutesUntil} دقیقه دیگه «${eventTitle}» استارت می‌خوره. یه بارم که شده مثل آدم به‌موقع بیا!`,
    ],
  },
  exam_behind_pace: {
    quiet: [
      ({ lesson, whenText, pagesLeft, pagesPerDay }) =>
        `${whenText} تا امتحان ${lesson} · ${pagesLeft} صفحه مانده (روزی ${pagesPerDay} صفحه).`,
      ({ lesson, whenText, pagesLeft, isZeroProgress }) =>
        isZeroProgress
          ? `${whenText} تا امتحان ${lesson} و هنوز صفحه‌ای ثبت نشده (${pagesLeft} صفحه مانده).`
          : `${lesson}: ${pagesLeft} صفحه تا ${whenText} باقی مانده.`,
    ],
    passive_aggressive: [
      ({ lesson, whenText, pagesLeft, pagesPerDay }) =>
        `${whenText} تا امتحان ${lesson} مونده و هنوز ${pagesLeft} صفحه رو نخوندی (روزی ${pagesPerDay} صفحه). قراره شب امتحان معجزه بشه؟`,
      ({ lesson, whenText, pagesLeft, isZeroProgress }) =>
        isZeroProgress
          ? `${lesson} حتی باز هم نشده، ${pagesLeft} صفحه مونده و ${whenText} امتحان داری. اعتمادبه‌نفست جالبه.`
          : `بازم عقب افتادی: ${whenText} تا ${lesson}، ${pagesLeft} صفحه باقی‌مونده. این‌طوری می‌خوای پاس شی؟`,
    ],
    unhinged: [
      ({ lesson, whenText, pagesLeft, pagesPerDay }) =>
        `آخه تنبل گشاد! ${whenText} تا امتحان لعنتی ${lesson} مونده و هنوز ${pagesLeft} صفحه ازش دست‌نخورده (روزی ${pagesPerDay} صفحه)! گمشو الان بخون!`,
      ({ lesson, whenText, pagesLeft, isZeroProgress }) =>
        isZeroProgress
          ? `خاک تو سرت بی‌عرضه! حتی یک صفحه از ${lesson} نخوندی و ${pagesLeft} صفحه ریخته سرت، ${whenText} هم امتحانه! پاشو لعنتی!`
          : `گند زدی احمق! ${pagesLeft} صفحه از ${lesson} مونده و فقط ${whenText} وقت داری. بس کن این مسخره‌بازی رو و بشین سر کتاب!`,
      ({ lesson, whenText, pagesLeft, pagesPerDay }) =>
        `دلقک بیدار شو! ${whenText} دیگه امتحان ${lesson} پدرتو درمیاره، هنوز ${pagesLeft} صفحه عقبی (روزی ${pagesPerDay} صفحه). همین الان استارت بزن!`,
    ],
  },
  rank_shame: {
    quiet: [
      ({ rank, totalUsers, aboveName, gapMinutes, gapMinutesNum }) =>
        gapMinutesNum > 0
          ? `رتبه ${rank} از ${totalUsers} در این هفته · ${gapMinutes} دقیقه عقب‌تر از ${aboveName}.`
          : `رتبه ${rank} از ${totalUsers} در رده‌بندی هفتگی (برابر با ${aboveName}).`,
      ({ leaderName, leaderGapMinutes }) =>
        `فاصله تو با نفر اول (${leaderName}) در این هفته ${leaderGapMinutes} دقیقه است.`,
    ],
    passive_aggressive: [
      ({ totalUsers, aboveName, gapMinutes, gapMinutesNum }) =>
        gapMinutesNum > 0
          ? `توی جمع ${totalUsers} نفره ته جدول جا خوش کردی، ${gapMinutes} دقیقه عقب‌تر از ${aboveName}. قشنگ داره خوش می‌گذره؟`
          : `چسبیدی به آخر جدول کنار ${aboveName}. حتی یه ربع بخونی هم از ته درمیای.`,
      ({ leaderName, leaderGapMinutes }) =>
        `${leaderName} داره هفته رو جمع می‌کنه و تو ${leaderGapMinutes} دقیقه عقبی. کف جدول جات گرمه؟`,
    ],
    unhinged: [
      ({ totalUsers, aboveName, gapMinutes, gapMinutesNum }) =>
        gapMinutesNum > 0
          ? `آخرین نفری بین ${totalUsers} تا رفیقت، آبروریزی لعنتی! ${gapMinutes} دقیقه عقب‌تر از ${aboveName} افتادی. گشاد بی‌عرضه پاشو همین الان بخون!`
          : `توی ${totalUsers} نفر چسبیدی به کف جدول! حتی از ${aboveName} هم جلو نزدی. خجالت بکش احمق، گمشو تایمر رو بزن!`,
      ({ leaderName, leaderGapMinutes }) =>
        `خاک تو سرت تنبل! ته جدولی و ${leaderGapMinutes} دقیقه از ${leaderName} عقب افتادی. یه ذره غیرت نداری لعنتی؟ الان شروع کن!`,
      ({ rank, totalUsers, aboveName, gapMinutes, gapMinutesNum }) =>
        gapMinutesNum > 0
          ? `رتبه ${rank} از ${totalUsers}! ته ته جدول مثل یه دلقک نشستی و ${gapMinutes} دقیقه عقبی. بس کن این گندکاری رو، پاشو درس بخون!`
          : `رتبه ${rank} از ${totalUsers}! ته ته جدول کنار ${aboveName} مثل یه دلقک نشستی. بس کن این گندکاری رو، پاشو درس بخون!`,
    ],
  },
  peers_studying_now: {
    quiet: [
      ({ peerName, peerCountNum, peerCount }) =>
        peerCountNum > 1
          ? `${peerCount} نفر (از جمله ${peerName}) در حال مطالعه هستند.`
          : `${peerName} همین الان در حال مطالعه است.`,
      ({ peerCount }) =>
        `${peerCount} نفر از دوستانت الان تایمر فعال دارند.`,
    ],
    passive_aggressive: [
      ({ peerName, peerCountNum, peerCount }) =>
        peerCountNum > 1
          ? `${peerCount} نفر (از جمله ${peerName}) دارن می‌خونن. تو هنوز داری صفحه رو تماشا می‌کنی؟`
          : `${peerName} الان پای درسه و تو بیکاری. قراره کی بیدار شی؟`,
      ({ peerName }) =>
        `تایمر ${peerName} روشنه، تایمر تو خاموش. فاصله‌تون هم‌الان داره زیادتر می‌شه.`,
    ],
    unhinged: [
      ({ peerName, peerCountNum, peerCount }) =>
        peerCountNum > 1
          ? `${peerCount} نفر (از جمله ${peerName}) همین الان دارن جون می‌کَنن و می‌خونن، تو کثافت گشاد داری چیکار می‌کنی؟ گمشو تایمر لعنتی رو بزن!`
          : `${peerName} الان داره مثل سگ می‌خونه و تو احمق ول چرخیدی! از رو نمی‌ری؟ پاشو همین الان شروع کن!`,
      ({ peerName, peerCount }) =>
        `ببین! ${peerCount} نفر بیدارن و ${peerName} داره جلو می‌افته، تو هنوز خوابی بی‌عرضه! جمع کن خودتو لعنتی!`,
    ],
  },
  inactivity_afk: {
    quiet: [
      ({ silentHours, afkCountNum, afkCount }) =>
        afkCountNum > 0
          ? `${silentHours} ساعت از آخرین مطالعه تو گذشته (${afkCount} غیبت ثبت شده).`
          : `${silentHours} ساعت از آخرین مطالعه تاییدشده تو گذشته.`,
      ({ silentHours }) =>
        `بیش از ${silentHours} ساعت مطالعه ثبت نشده و امتحان پیش رو داری.`,
    ],
    passive_aggressive: [
      ({ silentHours, afkCountNum, afkCount }) =>
        afkCountNum > 0
          ? `${silentHours} ساعته هیچ‌چی نخوندی، ${afkCount} بار هم سر تایمر غیب شدی. عالیه.`
          : `${silentHours} ساعت سکوت مطلق. امتحان خودش خودکار پاس نمی‌شه.`,
      ({ silentHours }) =>
        `قریب به ${silentHours} ساعته دست به کتاب نزدی. اسم این دیگه استراحت نیست.`,
    ],
    unhinged: [
      ({ silentHours, afkCountNum, afkCount }) =>
        afkCountNum > 0
          ? `${silentHours} ساعته عین جنازه هیچ غلطی نکردی، تازه ${afkCount} بارم مثل دلقک غیبت زدی! پاشو تنبل بی‌عرضه، گند زدی!`
          : `${silentHours} ساعته حتی یک دقیقه هم نخوندی گشاد لعنتی! امتحان داره می‌رسه، خجالت بکش و همین الان استارت بزن!`,
      ({ silentHours }) =>
        `احمق ${silentHours} ساعت گذشت و یه جلسه تاییدشده نداری! با این وضعیت فاتحه‌ت خوندست. گمشو تایمر رو روشن کن!`,
    ],
  },
};

export function buildRoastTemplateVars(
  vars: RoastCopyVars
): Record<string, string> {
  const daysLeftNum = Math.max(0, Math.floor(vars.daysLeft ?? 0));
  const gapMinutesNum = Math.max(0, Math.floor(vars.gapMinutes ?? 0));
  const leaderGapMinutesNum = Math.max(
    0,
    Math.floor(vars.leaderGapMinutes ?? gapMinutesNum)
  );
  const peerCountNum = Math.max(1, Math.floor(vars.peerCount ?? 1));
  const afkCountNum = Math.max(0, Math.floor(vars.afkCount ?? 0));

  return {
    event: isolateBidiIfLatin(vars.eventTitle || 'تسک برنامه'),
    minutes: formatLocaleNumber(Math.max(0, Math.floor(vars.minutesUntil ?? 0)), 'fa'),
    status: vars.isLive ? 'در حال اجرا' : 'نزدیک به شروع',
    lesson: isolateBidiIfLatin(vars.lessonLabel || t.app.general),
    days:
      daysLeftNum === 0
        ? 'همین امروز'
        : formatLocaleNumber(daysLeftNum, 'fa'),
    pages: formatLocaleNumber(Math.max(0, Math.floor(vars.pagesLeft ?? 0)), 'fa'),
    pace: formatLocaleNumber(Math.max(1, Math.floor(vars.pagesPerDay ?? 1)), 'fa'),
    rank: formatLocaleNumber(Math.max(1, Math.floor(vars.rank ?? 1)), 'fa'),
    total: formatLocaleNumber(Math.max(2, Math.floor(vars.totalUsers ?? 2)), 'fa'),
    above: isolateBidiIfLatin(vars.aboveName || 'نفر بالایی'),
    leader: isolateBidiIfLatin(vars.leaderName || 'نفر اول'),
    gap: formatLocaleNumber(gapMinutesNum, 'fa'),
    leader_gap: formatLocaleNumber(leaderGapMinutesNum, 'fa'),
    peer: isolateBidiIfLatin(vars.peerName || 'یکی از رفیقات'),
    count: formatLocaleNumber(peerCountNum, 'fa'),
    hours: formatLocaleNumber(Math.max(1, Math.floor(vars.silentHours ?? 18)), 'fa'),
    afk: formatLocaleNumber(afkCountNum, 'fa'),
  };
}

export function getRoastDefaultPool(
  kind: RoastTriggerKind,
  hostilityMode: HostilityMode,
  vars: RoastCopyVars
): { stamp: string; messages: string[] } {
  const ctx = buildRoastTemplateContext(vars);
  return {
    stamp: ROAST_STAMPS[kind],
    messages: ROAST_TEMPLATES[kind][hostilityMode].map((fn) => fn(ctx)),
  };
}

function buildRoastTemplateContext(vars: RoastCopyVars): RoastTemplateContext {
  const daysLeftNum = Math.max(0, Math.floor(vars.daysLeft ?? 0));
  const gapMinutesNum = Math.max(0, Math.floor(vars.gapMinutes ?? 0));
  const leaderGapMinutesNum = Math.max(
    0,
    Math.floor(vars.leaderGapMinutes ?? gapMinutesNum)
  );
  const peerCountNum = Math.max(1, Math.floor(vars.peerCount ?? 1));
  const afkCountNum = Math.max(0, Math.floor(vars.afkCount ?? 0));

  return {
    eventTitle: isolateBidiIfLatin(vars.eventTitle || 'تسک برنامه'),
    isLive: Boolean(vars.isLive),
    minutesUntil: formatLocaleNumber(Math.max(0, Math.floor(vars.minutesUntil ?? 0)), 'fa'),
    lesson: isolateBidiIfLatin(vars.lessonLabel || t.app.general),
    daysLeftNum,
    daysLeft: formatLocaleNumber(daysLeftNum, 'fa'),
    whenText:
      daysLeftNum === 0
        ? 'همین امروز'
        : `فقط ${formatLocaleNumber(daysLeftNum, 'fa')} روز`,
    pagesLeft: formatLocaleNumber(Math.max(0, Math.floor(vars.pagesLeft ?? 0)), 'fa'),
    pagesPerDay: formatLocaleNumber(Math.max(1, Math.floor(vars.pagesPerDay ?? 1)), 'fa'),
    isZeroProgress: Boolean(vars.isZeroProgress),
    rank: formatLocaleNumber(Math.max(1, Math.floor(vars.rank ?? 1)), 'fa'),
    totalUsers: formatLocaleNumber(Math.max(2, Math.floor(vars.totalUsers ?? 2)), 'fa'),
    aboveName: isolateBidiIfLatin(vars.aboveName || 'نفر بالایی'),
    leaderName: isolateBidiIfLatin(vars.leaderName || 'نفر اول'),
    gapMinutesNum,
    gapMinutes: formatLocaleNumber(gapMinutesNum, 'fa'),
    leaderGapMinutes: formatLocaleNumber(leaderGapMinutesNum, 'fa'),
    peerName: isolateBidiIfLatin(vars.peerName || 'یکی از رفیقات'),
    peerCountNum,
    peerCount: formatLocaleNumber(peerCountNum, 'fa'),
    silentHours: formatLocaleNumber(Math.max(1, Math.floor(vars.silentHours ?? 18)), 'fa'),
    afkCountNum,
    afkCount: formatLocaleNumber(afkCountNum, 'fa'),
  };
}

export function formatRoastCopy(
  kind: RoastTriggerKind,
  hostilityMode: HostilityMode,
  vars: RoastCopyVars,
  variantIndex = 0
): FormattedIncident {
  const { stamp, messages } = getRoastDefaultPool(kind, hostilityMode, vars);
  const safeIdx = Math.abs(Math.floor(variantIndex)) % messages.length;

  return {
    stamp,
    message: messages[safeIdx],
  };
}
