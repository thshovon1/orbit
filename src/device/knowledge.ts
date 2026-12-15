/**
 * Offline package knowledge base: friendly names and removal-safety tiers.
 *
 * recommended — removing it has no side effect beyond losing that app
 * advanced    — removable, but a feature you might use goes with it
 * expert      — can break integrations (sign-in, sync, payments, OEM features)
 * unsafe      — system-critical; removal can bootloop or break telephony/UI
 */
export type Tier = "recommended" | "advanced" | "expert" | "unsafe" | "unknown";

export interface Knowledge {
  label: string;
  tier: Tier;
  note: string;
  vendor?: string;
}

const K: Record<string, [string, Tier, string, string?]> = {
  // ---- Core (unsafe) ----
  android: ["Android System", "unsafe", "The framework itself."],
  "com.android.systemui": ["System UI", "unsafe", "Status bar, quick settings, navigation."],
  "com.android.settings": ["Settings", "unsafe", "System settings app."],
  "com.android.phone": ["Phone Services", "unsafe", "Telephony stack; removing kills calls and data."],
  "com.android.providers.settings": ["Settings Storage", "unsafe", "Stores every system setting."],
  "com.android.providers.media": ["Media Storage", "unsafe", "Media index used by every gallery and camera."],
  "com.android.providers.media.module": ["Media Provider (Mainline)", "unsafe", "Mainline media index."],
  "com.android.providers.contacts": ["Contacts Storage", "unsafe", "Contact database."],
  "com.android.providers.telephony": ["Phone & Messaging Storage", "unsafe", "SMS/MMS and carrier database."],
  "com.android.packageinstaller": ["Package Installer", "unsafe", "Installs and uninstalls apps."],
  "com.google.android.packageinstaller": ["Package Installer", "unsafe", "Installs and uninstalls apps."],
  "com.android.permissioncontroller": ["Permission Controller", "unsafe", "Runtime permission prompts."],
  "com.google.android.permissioncontroller": ["Permission Controller", "unsafe", "Runtime permission prompts."],
  "com.android.shell": ["Shell", "unsafe", "Required by adb shell itself."],
  "com.android.bluetooth": ["Bluetooth", "unsafe", "Bluetooth stack."],
  "com.android.nfc": ["NFC Service", "expert", "Required for tap-to-pay and NFC pairing."],
  "com.android.networkstack": ["Network Stack", "unsafe", "Wi-Fi and mobile connectivity checks."],
  "com.google.android.networkstack": ["Network Stack", "unsafe", "Wi-Fi and mobile connectivity checks."],
  "com.android.launcher3": ["Launcher", "unsafe", "Home screen. Install another launcher first."],
  "com.google.android.apps.nexuslauncher": ["Pixel Launcher", "unsafe", "Home screen. Install another launcher first."],
  "com.sec.android.app.launcher": ["One UI Home", "unsafe", "Home screen. Install another launcher first."],
  "com.miui.home": ["System Launcher", "unsafe", "Home screen. Install another launcher first."],
  "com.android.inputmethod.latin": ["AOSP Keyboard", "expert", "Keep at least one keyboard."],
  "com.google.android.inputmethod.latin": ["Gboard", "expert", "Keep at least one keyboard."],
  "com.samsung.android.honeyboard": ["Samsung Keyboard", "expert", "Keep at least one keyboard."],
  "com.google.android.gms": ["Google Play services", "unsafe", "Sign-in, location, push, Play Integrity."],
  "com.google.android.gsf": ["Google Services Framework", "unsafe", "Device registration for Google services."],
  "com.android.vending": ["Google Play Store", "expert", "Updates and app installs from Play."],
  "com.google.android.webview": ["Android System WebView", "unsafe", "Renders web content inside apps."],
  "com.android.webview": ["Android System WebView", "unsafe", "Renders web content inside apps."],
  "com.google.android.ext.services": ["Android Services Library", "unsafe", "Notification ranking and autofill helpers."],
  "com.android.externalstorage": ["External Storage", "unsafe", "Storage access framework root."],
  "com.android.documentsui": ["Files (Documents UI)", "expert", "System file picker used by many apps."],
  "com.google.android.documentsui": ["Files (Documents UI)", "expert", "System file picker used by many apps."],
  "com.android.server.telecom": ["Telecom", "unsafe", "Call routing."],
  "com.android.mms.service": ["MMS Service", "unsafe", "Sends and receives MMS."],
  "com.qualcomm.qti.telephonyservice": ["Qualcomm Telephony", "unsafe", "Modem bridge on Snapdragon."],
  "com.samsung.android.providers.context": ["Samsung Context Provider", "expert", "Usage data for Samsung features."],
  "com.android.camera2": ["Camera", "advanced", "Stock camera."],
  "com.android.dialer": ["Phone", "expert", "Default dialer."],
  "com.google.android.dialer": ["Phone by Google", "expert", "Default dialer."],
  "com.samsung.android.dialer": ["Samsung Phone", "expert", "Default dialer."],
  "com.google.android.apps.messaging": ["Google Messages", "expert", "Default SMS/RCS app."],
  "com.samsung.android.messaging": ["Samsung Messages", "expert", "Default SMS app."],
  "com.android.chrome": ["Chrome", "advanced", "Browser; may also provide WebView on older devices."],
  // ---- Google ----
  "com.google.android.youtube": ["YouTube", "recommended", "Can be reinstalled from Play."],
  "com.google.android.apps.youtube.music": ["YouTube Music", "recommended", "Can be reinstalled from Play."],
  "com.google.android.videos": ["Google TV", "recommended", "Movie store."],
  "com.google.android.apps.tachyon": ["Google Meet (Duo)", "recommended", "Video calling."],
  "com.google.android.apps.podcasts": ["Google Podcasts", "recommended", "Discontinued app."],
  "com.google.android.apps.books": ["Google Play Books", "recommended", "E-books."],
  "com.google.android.apps.magazines": ["Google News", "recommended", "News reader."],
  "com.google.android.apps.subscriptions.red": ["Google One", "recommended", "Cloud storage plan manager."],
  "com.google.android.apps.docs": ["Google Drive", "advanced", "Also used for backups."],
  "com.google.android.apps.maps": ["Google Maps", "advanced", "Navigation."],
  "com.google.android.gm": ["Gmail", "advanced", "Mail client."],
  "com.google.android.apps.photos": ["Google Photos", "advanced", "Gallery and backup."],
  "com.google.android.apps.wellbeing": ["Digital Wellbeing", "advanced", "Screen time and bedtime mode."],
  "com.google.android.feedback": ["Google Feedback", "recommended", "Crash report UI."],
  "com.google.android.printservice.recommendation": ["Print Service Recommender", "recommended", "Suggests printer plugins."],
  "com.google.android.apps.googleassistant": ["Assistant", "advanced", "Voice assistant shortcut."],
  "com.google.android.googlequicksearchbox": ["Google App", "expert", "Search, Discover, Assistant engine."],
  "com.google.android.apps.restore": ["Restore", "advanced", "Setup-time data restore."],
  "com.google.android.marvin.talkback": ["TalkBack", "advanced", "Screen reader for accessibility."],
  "com.google.ar.core": ["Google Play Services for AR", "recommended", "ARCore runtime."],
  "com.google.android.apps.turbo": ["Device Health Services", "advanced", "Adaptive battery predictions."],
  "com.google.android.projection.gearhead": ["Android Auto", "advanced", "Car projection."],
  "com.google.android.calendar": ["Google Calendar", "advanced", "Calendar app."],
  "com.google.android.keep": ["Google Keep", "recommended", "Notes."],
  "com.google.android.apps.walletnfcrel": ["Google Wallet", "advanced", "Tap to pay."],
  "com.google.android.apps.chromecast.app": ["Google Home", "recommended", "Smart-home control."],
  "com.google.android.apps.fitness": ["Google Fit", "recommended", "Fitness tracking."],
  "com.google.android.apps.bard": ["Gemini", "advanced", "AI assistant."],
  // ---- Samsung ----
  "com.samsung.android.bixby.agent": ["Bixby Voice", "recommended", "Voice assistant.", "Samsung"],
  "com.samsung.android.bixby.wakeup": ["Bixby Wake-up", "recommended", "Hotword listener.", "Samsung"],
  "com.samsung.android.app.spage": ["Samsung Free", "recommended", "Left home-screen feed.", "Samsung"],
  "com.samsung.android.visionintelligence": ["Bixby Vision", "recommended", "Camera lens features.", "Samsung"],
  "com.samsung.android.bixbyvision.framework": ["Bixby Vision Framework", "advanced", "Used by camera lens features.", "Samsung"],
  "com.samsung.android.app.routines": ["Modes and Routines", "advanced", "Automation.", "Samsung"],
  "com.samsung.android.game.gamehome": ["Game Launcher", "recommended", "Game hub.", "Samsung"],
  "com.samsung.android.game.gametools": ["Game Booster", "advanced", "In-game overlay.", "Samsung"],
  "com.samsung.android.app.tips": ["Tips", "recommended", "Feature tips.", "Samsung"],
  "com.samsung.android.arzone": ["AR Zone", "recommended", "AR effects.", "Samsung"],
  "com.samsung.android.aremoji": ["AR Emoji", "recommended", "Avatar stickers.", "Samsung"],
  "com.samsung.android.ardrawing": ["AR Doodle", "recommended", "AR drawing.", "Samsung"],
  "com.samsung.android.app.watchmanagerstub": ["Galaxy Wearable stub", "recommended", "Installer stub.", "Samsung"],
  "com.samsung.android.kidsinstaller": ["Samsung Kids installer", "recommended", "Kids mode installer.", "Samsung"],
  "com.samsung.android.mdx": ["Link to Windows", "advanced", "Phone Link integration.", "Samsung"],
  "com.samsung.android.forest": ["Digital Wellbeing (Samsung)", "advanced", "Screen time.", "Samsung"],
  "com.samsung.android.voc": ["Samsung Members", "recommended", "Community and diagnostics.", "Samsung"],
  "com.samsung.android.scloud": ["Samsung Cloud", "advanced", "Backup and sync.", "Samsung"],
  "com.samsung.android.spay": ["Samsung Wallet", "advanced", "Payments and passes.", "Samsung"],
  "com.samsung.android.samsungpass": ["Samsung Pass", "advanced", "Password autofill.", "Samsung"],
  "com.sec.android.app.sbrowser": ["Samsung Internet", "recommended", "Browser.", "Samsung"],
  "com.samsung.android.email.provider": ["Samsung Email", "recommended", "Mail client.", "Samsung"],
  "com.samsung.android.app.notes": ["Samsung Notes", "advanced", "Notes; keep if you use S Pen.", "Samsung"],
  "com.samsung.android.calendar": ["Samsung Calendar", "advanced", "Calendar app.", "Samsung"],
  "com.samsung.android.oneconnect": ["SmartThings", "recommended", "Smart-home and Quick Share devices.", "Samsung"],
  "com.samsung.android.smartswitchassistant": ["Smart Switch Agent", "recommended", "Phone transfer helper.", "Samsung"],
  "com.sec.android.easyMover": ["Smart Switch", "recommended", "Phone transfer.", "Samsung"],
  "com.samsung.android.themestore": ["Galaxy Themes", "advanced", "Themes and icons.", "Samsung"],
  "com.sec.android.app.samsungapps": ["Galaxy Store", "expert", "Updates Samsung system apps.", "Samsung"],
  "com.samsung.android.app.sharelive": ["Quick Share", "advanced", "Nearby file sharing.", "Samsung"],
  "com.samsung.android.dynamiclock": ["Dynamic Lock Screen", "recommended", "Rotating wallpapers.", "Samsung"],
  "com.samsung.android.stickercenter": ["Sticker Center", "recommended", "Keyboard stickers.", "Samsung"],
  "com.samsung.sree": ["Samsung Global Goals", "recommended", "Charity wallpapers.", "Samsung"],
  "com.samsung.android.service.peoplestripe": ["Edge People", "recommended", "Edge panel contacts.", "Samsung"],
  "com.samsung.android.da.daagent": ["Dual Messenger", "advanced", "Clone apps.", "Samsung"],
  "com.samsung.android.knox.containercore": ["Knox Container Core", "expert", "Secure Folder and work profiles.", "Samsung"],
  "com.samsung.android.lool": ["Device Care", "expert", "Battery and storage optimisation.", "Samsung"],
  "com.samsung.android.app.galaxyfinder": ["Finder", "advanced", "Global search.", "Samsung"],
  "com.samsung.android.bixby.service": ["Bixby Service", "advanced", "Bixby framework.", "Samsung"],
  "com.samsung.android.app.reminder": ["Reminder", "recommended", "Reminders app.", "Samsung"],
  "com.samsung.android.tvplus": ["Samsung TV Plus", "recommended", "Streaming channels.", "Samsung"],
  "com.samsung.android.wellbeing": ["Samsung Health Platform", "advanced", "Health data store.", "Samsung"],
  "com.sec.android.app.shealth": ["Samsung Health", "recommended", "Fitness tracking.", "Samsung"],
  "com.samsung.android.app.contacts": ["Samsung Contacts", "expert", "Contacts UI.", "Samsung"],
  "com.sec.android.gallery3d": ["Samsung Gallery", "expert", "Gallery; camera uses it for previews.", "Samsung"],
  "com.sec.android.app.camera": ["Samsung Camera", "expert", "Stock camera.", "Samsung"],
  "com.samsung.android.authfw": ["Samsung Authentication", "unsafe", "Biometrics framework.", "Samsung"],
  // ---- Xiaomi / MIUI / HyperOS ----
  "com.miui.analytics": ["MIUI Analytics", "recommended", "Usage telemetry.", "Xiaomi"],
  "com.miui.msa.global": ["MIUI System Ads", "recommended", "Serves ads in system apps.", "Xiaomi"],
  "com.miui.daemon": ["MIUI Daemon", "advanced", "Performance telemetry.", "Xiaomi"],
  "com.miui.videoplayer": ["Mi Video", "recommended", "Video player.", "Xiaomi"],
  "com.miui.player": ["Mi Music", "recommended", "Music player.", "Xiaomi"],
  "com.mi.globalbrowser": ["Mi Browser", "recommended", "Browser.", "Xiaomi"],
  "com.xiaomi.glgm": ["Games", "recommended", "Game hub.", "Xiaomi"],
  "com.xiaomi.mipicks": ["GetApps", "advanced", "Xiaomi app store; updates some system apps.", "Xiaomi"],
  "com.miui.cleanmaster": ["Cleaner", "recommended", "Storage cleaner.", "Xiaomi"],
  "com.miui.weather2": ["Weather", "advanced", "Weather widget.", "Xiaomi"],
  "com.miui.yellowpage": ["Yellow Pages", "recommended", "Caller ID directory.", "Xiaomi"],
  "com.xiaomi.joyose": ["Joyose", "advanced", "Thermal and game tuning; some report better battery without it.", "Xiaomi"],
  "com.miui.bugreport": ["Bug Report", "recommended", "Feedback app.", "Xiaomi"],
  "com.miui.notes": ["Notes", "recommended", "Notes app.", "Xiaomi"],
  "com.miui.compass": ["Compass", "recommended", "Compass app.", "Xiaomi"],
  "com.miui.securitycenter": ["Security", "unsafe", "Permissions and app management.", "Xiaomi"],
  // ---- OnePlus / OPPO / realme ----
  "com.oneplus.brickmode": ["Zen Mode", "recommended", "Focus timer.", "OnePlus"],
  "com.heytap.market": ["App Market", "advanced", "OEM store.", "OPPO"],
  "com.heytap.browser": ["Browser", "recommended", "OEM browser.", "OPPO"],
  "com.heytap.music": ["Music", "recommended", "OEM music player.", "OPPO"],
  "com.coloros.gamespaceui": ["Game Space", "advanced", "Game hub.", "OPPO"],
  "com.oplus.games": ["Games", "recommended", "Game hub.", "OPPO"],
  "com.heytap.cloud": ["HeyTap Cloud", "advanced", "Backup.", "OPPO"],
  "com.coloros.weather2": ["Weather", "advanced", "Weather widget.", "OPPO"],
  "com.realme.link": ["realme Link", "recommended", "IoT app.", "realme"],
  // ---- Third-party preloads ----
  "com.facebook.katana": ["Facebook", "recommended", "Social app."],
  "com.facebook.appmanager": ["Facebook App Manager", "recommended", "Silently updates Facebook apps."],
  "com.facebook.services": ["Facebook Services", "recommended", "Background Facebook services."],
  "com.facebook.system": ["Facebook App Installer", "recommended", "Preload installer."],
  "com.facebook.orca": ["Messenger", "recommended", "Chat app."],
  "com.instagram.android": ["Instagram", "recommended", "Social app."],
  "com.whatsapp": ["WhatsApp", "advanced", "Messaging; your chats are stored here."],
  "com.netflix.mediaclient": ["Netflix", "recommended", "Streaming."],
  "com.netflix.partner.activation": ["Netflix Activation", "recommended", "Partner preload."],
  "com.spotify.music": ["Spotify", "recommended", "Music streaming."],
  "com.microsoft.office.officehubrow": ["Microsoft 365", "recommended", "Office suite."],
  "com.microsoft.skydrive": ["OneDrive", "recommended", "Cloud storage."],
  "com.microsoft.appmanager": ["Link to Windows", "advanced", "Phone Link companion."],
  "com.linkedin.android": ["LinkedIn", "recommended", "Social app."],
  "com.amazon.mShop.android.shopping": ["Amazon Shopping", "recommended", "Shopping app."],
  "com.amazon.appmanager": ["Amazon App Manager", "recommended", "Preload installer."],
  "com.booking": ["Booking.com", "recommended", "Travel app."],
  "com.tiktok.android": ["TikTok", "recommended", "Social app."],
  "com.zhiliaoapp.musically": ["TikTok", "recommended", "Social app."],
  "com.ironsource.appcloud.oobe": ["AppCloud", "recommended", "Carrier app installer that pushes ads."],
  "com.aura.oobe.samsung": ["AppCloud (Samsung)", "recommended", "Carrier app installer that pushes ads."],
  "com.dti.folderlauncher": ["Digital Turbine Folder", "recommended", "Promoted-app folder."],
  "com.digitalturbine.ignite": ["Digital Turbine Ignite", "recommended", "Silent app installer."],
};

const UNSAFE_PREFIXES = ["com.android.providers.", "com.android.server.", "com.qualcomm.qti.", "vendor.qti.", "com.mediatek.", "com.android.internal.", "com.android.ims", "com.sec.ims", "com.android.wifi", "com.android.se", "com.android.cellbroadcast"];

export function knowledgeOf(name: string, system: boolean): Knowledge {
  const k = K[name];
  if (k) return { label: k[0], tier: k[1], note: k[2], vendor: k[3] };
  const label = humanize(name);
  if (UNSAFE_PREFIXES.some((p) => name.startsWith(p)) || name.startsWith("android.")) return { label, tier: "unsafe", note: "Core platform component." };
  if (/overlay|\.rro\.|resoverlay/i.test(name)) return { label, tier: "expert", note: "Resource overlay; usually harmless but pointless to remove." };
  if (!system) return { label, tier: "recommended", note: "User-installed app." };
  return { label, tier: "unknown", note: "Not in Orbit's knowledge base. Research before removing." };
}

const STOP = new Set(["com", "android", "google", "app", "apps", "sec", "samsung", "miui", "xiaomi", "org", "net", "the", "mobile", "client"]);
export function humanize(pkg: string): string {
  const parts = pkg.split(".").filter((p) => !STOP.has(p.toLowerCase()));
  const pick = parts[parts.length - 1] ?? pkg;
  return pick
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export const TIER_META: Record<Tier, { label: string; tone: string; desc: string }> = {
  recommended: { label: "Safe", tone: "emerald", desc: "No side effects beyond losing the app." },
  advanced: { label: "Caution", tone: "amber", desc: "A feature you may use goes with it." },
  expert: { label: "Expert", tone: "orange", desc: "Can break sign-in, sync or OEM features." },
  unsafe: { label: "Core", tone: "rose", desc: "System-critical. Orbit blocks removal." },
  unknown: { label: "Unknown", tone: "slate", desc: "Not catalogued. Research first." },
};

export const DEMO_PACKAGES = Object.keys(K);
