/** A file of another computer: which one (`own`, `team-<id>`), its id there, its name and size. */
export interface RemoteFileRef { computer: string; id: string; name: string; size?: number }

/** Shape of `window.appubot` exposed by the preload script. Renderer talks to the gateway over WebSocket like any other client. */
export interface AppuBotDesktopApi {
  /** Local gateway endpoint for this desktop (loopback) + the owner token. */
  getGateway(): Promise<{ url: string; token: string; deviceId: string }>;
  platform: 'darwin' | 'win32' | 'linux';
  version: string;
  openExternal(url: string): Promise<void>;
  /**
   * An agent's sign-in run on another computer that comes back to a port there (`DeviceLogin.relay`): listens on that
   * port here, opens `url` in this computer's browser and resolves with the address the sign-in came back to (main's
   * electron/authRelay.ts). Absent from a main process older than the window.
   */
  authRelay?(req: { url: string; port: number; path: string }): Promise<string>;
  authRelayCancel?(port: number): Promise<void>;
  // LABIB: no Crisp support chat panel (support is email to Labib's own address)
  showInFolder(path: string): Promise<void>;
  /** Opens the file of every package's licence this build carries (THIRD_PARTY_NOTICES.txt); false where it has none. */
  openNotices(): Promise<boolean>;
  /**
   * Another computer's files on this one (main's electron/remoteFiles.ts, a folder per computer: `own`, `team-<id>`):
   * whether a copy is here (its path), its bytes to show, saving fetched bytes, opening the copy in its own app, and
   * putting it in Downloads (shown in Finder). `forget`: one computer's copies, or every one's. Absent from a main
   * process older than the window (a dev reload): the window then keeps the bytes in memory and the browser saves them.
   */
  remoteFile?(req:
    | { op: 'cached' | 'open' | 'download'; ref: RemoteFileRef }
    | { op: 'read'; ref: RemoteFileRef }
    | { op: 'save'; ref: RemoteFileRef; bytes: Uint8Array }
    | { op: 'forget'; computer?: string }): Promise<string | Uint8Array | null>;
  /** The custom picture behind the chat (Settings › Appearance › Chat background). */
  chatPicture?(req: { op: 'pick' | 'load' } | { op: 'save'; bytes: Uint8Array } | { op: 'clear' }): Promise<Uint8Array | boolean | null>;
  pickFiles(opts?: { multiple?: boolean; directories?: boolean; filters?: { name: string; extensions: string[] }[] }): Promise<string[]>;
  /** Where a dropped or pasted file lives on disk ('' for one that has no file, like a copied screenshot). */
  pathForFile(file: File): string;
  /** A picture on disk the window can't decode (HEIC, TIFF…) as a JPEG ≤2048px (macOS `sips`, else nativeImage); null when it can't. */
  imageToJpeg(path: string): Promise<{ data: string; mimeType: string } | null>;
  /** a file's thumbnail as the system draws it (a data: URL), null where there is none */
  fileThumbnail(path: string): Promise<string | null>;
  setTheme(theme: 'system' | 'light' | 'dark'): Promise<void>;
  onNativeTheme(cb: (dark: boolean) => void): () => void;
  getNativeTheme(): Promise<boolean>;
  windowControl(action: 'minimize' | 'maximize' | 'close'): void;
  /** the window's zoom, 1 for 100% (Settings › Appearance › Interface size) */
  zoom?: { get(): number; set(factor: number): void };
  // LABIB: the window buttons on the theme's colour
  /**
   * Windows and Linux: the colours painted under the window buttons and the ink (`#rrggbb`), and whether the window is
   * dark; main puts the buttons on them (@labib/ui `titleBar`). Optional: a preload from before.
   */
  titleBar?(colors: { color: string; symbolColor: string; dark: boolean }): void;
  // LABIB: the window's language (`en`, `ar`), so main says a bot's question as a notification in it. Optional: a preload from before.
  language?(lang: string): void;
  /** LABIB: true inside the Electron desktop app, false in the web fallback. */
  isDesktop?: boolean;
  /** LABIB: tells Electron whether a live meeting is recording so a hidden window is kept alive. */
  setMeetingActive?(active: boolean): void;
  /** LABIB: list shareable screens and windows (Windows/Linux desktop picker for Share screen mode). */
  listScreens?(): Promise<{ id: string; name: string }[]>;
  /** LABIB: remember which screen/window the next display-media capture request should pick. */
  pickScreen?(id: string | null): void;
  /**
   * LABIB: an app an agent made, open inside this window, over the page area given (CSS px): `warm` readies one out of
   * sight, `hide` takes it away. How it is doing is heard back. Absent in a browser: there it opens in a tab.
   */
  appView?: {
    call(c: { op: 'open' | 'reload'; url: string; bounds: { x: number; y: number; width: number; height: number }; radius?: number } | { op: 'warm'; url: string } | { op: 'hide' }): void;
    onState(cb: (s: { url: string; state: 'loading' | 'ready' | 'missing' | 'failed' | 'signedOut' }) => void): () => void;
  };
  /**
   * LABIB: only the glass half of AppuBot's windowChrome (Labib places its own window buttons, @labib/ui windowButtons).
   * macOS: `windowGlass` lays Liquid Glass (macOS 26 and later) under the whole page, or takes it away; it resolves
   * whether the glass is there (false before macOS 26, where the window's vibrancy shows instead). `windowActive` is
   * whether the window is in front, and `reducedTransparency` the system's Reduce transparency, each heard again as it
   * changes. Optional: a preload from before.
   */
  windowChrome?: {
    windowGlass?(on: boolean): Promise<boolean>;
    windowActive?(): Promise<boolean>;
    onWindowActive?(cb: (active: boolean) => void): () => void;
    reducedTransparency?(): Promise<boolean>;
    onReducedTransparency?(cb: (on: boolean) => void): () => void;
  };
  /** Opens Terminal.app running a command (used for provider login flows). */
  openTerminal(command: string): Promise<void>;
  openSystemSettings(pane: 'accessibility' | 'screen_recording' | 'input_monitoring' | 'microphone'): Promise<void>;
  /** Asks the OS to let AppuBot use the microphone (macOS prompts once); elsewhere 'unknown' and the browser's own prompt applies. */
  requestMicrophone(): Promise<'granted' | 'denied' | 'unknown'>;
  /** Whether macOS lets AppuBot use the microphone, without asking ('not-asked' until it has); elsewhere 'unknown'. */
  microphoneAccess(): Promise<'granted' | 'denied' | 'not-asked' | 'unknown'>;
  /** This Mac's name as Finder shows it ("Sarthak’s MacBook Pro"), read again on every ask. Optional: a preload from before. */
  computerName?(): Promise<string>;
  /** Whether the person is at this Mac: the window in front, or the keyboard or mouse used lately with the screen unlocked. Optional: a preload from before. */
  atComputer?(): Promise<boolean>;
  /**
   * The person just typed or clicked in the window: an update waiting to install doesn't restart AppuBot under them.
   * The Mac's own gateway only hears of work done on this Mac, so with an AppuBot computer on screen nothing else
   * says the app is in use.
   */
  usedApp?(): void;
  relaunch(): void;
  /** Main asks before quitting (`working`: bots mid-turn). Ack at once if the dialog can show, then answer. */
  onQuitRequest(cb: (req: { id: number; working: number }) => void): () => void;
  /** Main stopped waiting for that request (no ack in time, the window hung, or the app is stopping): drop its dialog. */
  onQuitCancel(cb: (id: number) => void): () => void;
  quitAck(id: number): void;
  answerQuit(id: number, ok: boolean): void;
  /** The menu bar's call bar (`?view=voicebar`): its content size, so the window fits it with its bottom edge kept. */
  voiceBarSize(size: { width: number; height: number }): void;
  /** Clicks go through the call bar's window to what's behind it (around the bar), or are taken again. */
  voiceBarIgnore(ignore: boolean): void;
  voiceBarClose(): void;
  /** The menu bar's "End call": hang up (the page then closes its window). */
  onVoiceBarEnd(cb: () => void): () => void;
  /** Brings the main window forward. */
  showApp(): void;
  /** The main window: a menu bar call opened, so voice mode here ends (one conversation at a time). */
  onEndVoice(cb: () => void): () => void;
  /** the menu bar menu opens a place in the window: Settings, the support chat or a bot */
  onNavigate(cb: (to: { to: 'settings' | 'bot' | 'join' /* LABIB: a team's join link, `id` its code */ | 'agent' /* LABIB: a shared agent's link, `id` the link */ | 'team' /* LABIB: the website's link to a ready-made team, `id` the team */; id?: string }) => void): () => void;
  /**
   * A Composio sign-in the window started for the cloud computer came back to `appubot://apps/signed-in` (main checked
   * the link): hand it to the cloud with `apps.finishSignIn`.
   */
  onAppsSignedIn(cb: (back: { code?: string; state?: string; error?: string }) => void): () => void;
  /** The browser came back from Photon's iMessage sign-in via `appubot://imessage/signed-in`. */
  onImessageSignedIn(cb: (back: { code?: string; state?: string; error?: string }) => void): () => void;
  /** The main window's voice mode started: an open menu bar call hangs up through its own end path. */
  endVoiceBar(): void;
  /** Optional detached Dashboard window controls (present when enabled in main process). */
  openDashboardWindow?(): void;
  openInApp?(target: { botId: string }): void;
}
declare global { interface Window { appubot: AppuBotDesktopApi } }
export {};
