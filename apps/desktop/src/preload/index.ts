import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron';
import type { AppuBotDesktopApi } from './api';

const api: AppuBotDesktopApi = {
  getGateway: () => ipcRenderer.invoke('appubot:getGateway'),
  platform: process.platform as AppuBotDesktopApi['platform'],
  version: process.env.APPUBOT_VERSION ?? '0.1.0',
  openExternal: (url) => ipcRenderer.invoke('appubot:openExternal', url),
  authRelay: (req) => ipcRenderer.invoke('appubot:authRelay', req),
  authRelayCancel: (port) => ipcRenderer.invoke('appubot:authRelayCancel', port),
  // LABIB: no Crisp support chat panel (support is email to Labib's own address)
  showInFolder: (p) => ipcRenderer.invoke('appubot:showInFolder', p),
  openNotices: () => ipcRenderer.invoke('appubot:openNotices'),
  remoteFile: (req) => ipcRenderer.invoke('appubot:remoteFile', req),
  chatPicture: (req) => ipcRenderer.invoke('appubot:chatPicture', req),
  pickFiles: (opts) => ipcRenderer.invoke('appubot:pickFiles', opts ?? {}),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  imageToJpeg: (p) => ipcRenderer.invoke('appubot:imageToJpeg', p),
  fileThumbnail: (p) => ipcRenderer.invoke('appubot:fileThumbnail', p),
  setTheme: (t) => ipcRenderer.invoke('appubot:setTheme', t),
  onNativeTheme: (cb) => {
    const h = (_e: unknown, dark: boolean) => cb(dark);
    ipcRenderer.on('appubot:nativeTheme', h);
    return () => ipcRenderer.off('appubot:nativeTheme', h);
  },
  getNativeTheme: () => ipcRenderer.invoke('appubot:getNativeTheme'),
  windowControl: (a) => ipcRenderer.send('appubot:windowControl', a),
  zoom: { get: () => webFrame.getZoomFactor(), set: (f) => ipcRenderer.send('appubot:zoom', f) },
  titleBar: (c) => ipcRenderer.send('labib:titleBar', c), // LABIB: the window buttons on the theme's colour (@labib/ui titleBar)
  language: (lang) => ipcRenderer.send('labib:language', lang), // LABIB: the window's language, for main's own notifications
  isDesktop: true, // LABIB: distinguishes Electron desktop from web browser capture
  setMeetingActive: (active) => ipcRenderer.send('labib:meetingActive', Boolean(active)), // LABIB: prevent suspend during live meetings
  listScreens: () => ipcRenderer.invoke('labib:listScreens'), // LABIB: Share screen picker on desktop
  pickScreen: (id) => ipcRenderer.send('labib:pickScreen', id), // LABIB: chosen screen/window id for next loopback capture
  // LABIB: an app an agent made, open inside this window (labib/packages/wiring/src/jadawelView.ts)
  appView: {
    call: (c) => ipcRenderer.send('labib:appView', c),
    onState: (cb) => {
      const h = (_e: unknown, s: { url: string; state: 'loading' | 'ready' | 'missing' | 'failed' | 'signedOut' }) => cb(s);
      ipcRenderer.on('labib:appView', h);
      return () => ipcRenderer.off('labib:appView', h);
    },
  },
  // LABIB: the glass half of AppuBot's windowChrome (macOS: Settings › Appearance › Translucent sidebar, electron/windowGlass.ts)
  windowChrome: {
    windowGlass: (on) => ipcRenderer.invoke('appubot:windowGlass', on),
    windowActive: () => ipcRenderer.invoke('appubot:windowActive'),
    onWindowActive: (cb) => {
      const h = (_e: unknown, active: boolean) => cb(active);
      ipcRenderer.on('appubot:windowActive', h);
      return () => ipcRenderer.off('appubot:windowActive', h);
    },
    reducedTransparency: () => ipcRenderer.invoke('appubot:reducedTransparency'),
    onReducedTransparency: (cb) => {
      const h = (_e: unknown, on: boolean) => cb(on);
      ipcRenderer.on('appubot:reducedTransparency', h);
      return () => ipcRenderer.off('appubot:reducedTransparency', h);
    },
  },
  openTerminal: (cmd) => ipcRenderer.invoke('appubot:openTerminal', cmd),
  openSystemSettings: (pane) => ipcRenderer.invoke('appubot:openSystemSettings', pane),
  requestMicrophone: () => ipcRenderer.invoke('appubot:requestMicrophone'),
  microphoneAccess: () => ipcRenderer.invoke('appubot:microphoneAccess'),
  computerName: () => ipcRenderer.invoke('appubot:computerName'),
  atComputer: () => ipcRenderer.invoke('appubot:atComputer'),
  usedApp: () => { ipcRenderer.send('appubot:usedApp'); },
  relaunch: () => ipcRenderer.send('appubot:relaunch'),
  onQuitRequest: (cb) => {
    const h = (_e: unknown, req: { id: number; working: number }) => cb(req);
    ipcRenderer.on('appubot:quitRequest', h);
    return () => ipcRenderer.off('appubot:quitRequest', h);
  },
  onQuitCancel: (cb) => {
    const h = (_e: unknown, id: number) => cb(id);
    ipcRenderer.on('appubot:quitCancel', h);
    return () => ipcRenderer.off('appubot:quitCancel', h);
  },
  quitAck: (id) => ipcRenderer.send('appubot:quitAck', id),
  answerQuit: (id, ok) => ipcRenderer.send('appubot:quitAnswer', id, ok),
  voiceBarSize: (size) => ipcRenderer.send('appubot:voiceBarSize', size),
  voiceBarIgnore: (ignore) => ipcRenderer.send('appubot:voiceBarIgnore', ignore),
  voiceBarClose: () => ipcRenderer.send('appubot:voiceBarClose'),
  onVoiceBarEnd: (cb) => {
    const h = () => cb();
    ipcRenderer.on('appubot:voiceBarEnd', h);
    return () => ipcRenderer.off('appubot:voiceBarEnd', h);
  },
  showApp: () => ipcRenderer.send('appubot:showApp'),
  onEndVoice: (cb) => {
    const h = () => cb();
    ipcRenderer.on('appubot:endVoice', h);
    return () => ipcRenderer.off('appubot:endVoice', h);
  },
  endVoiceBar: () => ipcRenderer.send('appubot:voiceBarHangUp'),
  onNavigate: (cb) => {
    const h = (_e: Electron.IpcRendererEvent, to: { to: 'settings' | 'bot' | 'join' /* LABIB: a team's join link */ | 'agent' /* LABIB: a shared agent's link */; id?: string }) => cb(to);
    ipcRenderer.on('appubot:navigate', h);
    return () => ipcRenderer.off('appubot:navigate', h);
  },
  onAppsSignedIn: (cb) => {
    const h = (_e: Electron.IpcRendererEvent, back: { code?: string; state?: string; error?: string }) => cb(back);
    ipcRenderer.on('appubot:appsSignedIn', h);
    return () => ipcRenderer.off('appubot:appsSignedIn', h);
  },
  onImessageSignedIn: (cb) => {
    const h = (_e: Electron.IpcRendererEvent, back: { code?: string; state?: string; error?: string }) => cb(back);
    ipcRenderer.on('appubot:imessageSignedIn', h);
    return () => ipcRenderer.off('appubot:imessageSignedIn', h);
  },
};
contextBridge.exposeInMainWorld('appubot', api);
