import { useEffect, useRef, useState } from 'react';
import { PhoneAppCodes } from './PhoneApps';
// LABIB: #14 (Jadawel 1171): pairing a phone
import { Check, Copy, RefreshCw, Smartphone, Wifi } from '../../components/ui/icons';
import { PAIRED_DEVICES_MAX, type Device, type PairingInfo } from '@appubot/protocol';
import { Badge, Button, Icon, SettingsCard, Spinner, cn, type BadgeTone } from '../../components/ui';
import { toastCallError } from '../../lib/actions';
import { useCloud } from '../cloud/cloudAccount';
// LABIB: #14 (Jadawel 1171): pairing a phone
import { useCloudLink } from '../cloud/cloudClient'; // LABIB: in the interface's language
import { useT } from '../../lib/i18n'; // LABIB: in the interface's language
import { phonePaired, startCloudPhonePairing } from './cloudPhonePairing'; // LABIB: in the interface's language
import { PairSignIn } from './PairSignIn';
import { GatewayError, rpc } from '../../lib/gateway';
import { useNow } from '../../lib/hooks';
import { here, rich, st } from './settingsWords'; // LABIB: in the interface's language (labib.set.pair.*, العربية 6)
import { setState, useStore } from '../../lib/store';
import { TailscaleGuide } from './TailscaleGuide';
import { loadSystemInfo } from './TailscaleSettingRow';

/* ---------- session bookkeeping shared across mounts (StrictMode-safe) ---------- */
let inflight: Promise<PairingInfo | 'sign_in' | undefined> | null = null;
let mountCount = 0;
let cancelTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Start a pairing. `sign_in`: this computer isn't signed in to AppuBot, which pairing needs (the core refuses with
 * `sign_in_required`): the views show Sign in instead of a code and start again once signed in.
 */
function startPairing(): Promise<PairingInfo | 'sign_in' | undefined> {
  // LABIB: a cloud computer on screen is paired with a phone through the account (its own addresses are no use to a phone)
  const link = useCloudLink.getState();
  if (link.computer === 'cloud') {
    const team = link.team;
    const teamName = team ? useCloud.getState().view?.teams?.find((t) => t.team.id === team)?.team.name : undefined;
    const q = startCloudPhonePairing(team, teamName).then(
      (info) => info,
      (e: unknown) => { toastCallError(e, st('pair.couldNotStart')); return undefined; }, // LABIB: in the interface's language
    );
    inflight = q;
    return q;
  }
  const p = rpc('pairing.start', { ttlSec: 300 }).then(
    (info) => {
      if (info && inflight === p) setState({ pairing: info });
      return info;
    },
    (e: unknown) => {
      if (e instanceof GatewayError && e.code === 'sign_in_required') return 'sign_in' as const;
      toastCallError(e, st('pair.couldNotStart')); // LABIB: in the interface's language
      return undefined;
    },
  );
  inflight = p;
  return p;
}

const HOST_TONE: Record<PairingInfo['hosts'][number]['kind'], BadgeTone> = {
  tailscale: 'success', magicdns: 'success', lan: 'neutral', loopback: 'warning',
};
const HOST_LABEL: Record<PairingInfo['hosts'][number]['kind'], string> = {
  // LABIB: said when drawn (Loopback in the interface's language)
  tailscale: 'Tailscale', magicdns: 'MagicDNS', lan: 'Wi-Fi', get loopback() { return st('pair.loopback'); },
};

/**
 * A pairing session while mounted (shared across views, cancelled when the last one goes): the code, its QR, the
 * countdown, and the phone that paired meanwhile. PairingView draws it for Settings, onboarding's Pair step its own way.
 */
export function usePairingSession(onConnected?: (device: Device) => void) {
  const localPairing = useStore((s) => s.pairing);
  // LABIB: a cloud computer's pairing for a phone is kept here, not in the store (see cloudPhonePairing.ts)
  const remote = useCloudLink((s) => s.computer === 'cloud');
  const [cloudPairing, setCloudPairing] = useState<PairingInfo | null>(null);
  const pairing = remote ? cloudPairing : localPairing;
  const devices = useStore((s) => s.devices);
  const now = useNow(1000);

  // Snapshot of what existed when the view opened, so we can spot the newly paired device.
  const hydrated = useStore((s) => s.hydrated);
  const [baseline] = useState(() => ({ at: Date.now(), hydrated, ids: new Set(devices.map((d) => d.id)) }));
  const [loading, setLoading] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const signedIn = useCloud((s) => !!s.view?.signedIn);
  const [qr, setQr] = useState<string | null>(null);
  const [connected, setConnected] = useState<Device | null>(null);
  const connectedRef = useRef(false);
  const onConnectedRef = useRef(onConnected);
  onConnectedRef.current = onConnected;

  /* start (or reuse) a pairing session; cancel it when the last view goes away */
  useEffect(() => {
    mountCount++;
    if (cancelTimer) { clearTimeout(cancelTimer); cancelTimer = null; }
    let alive = true;
    const reuse = inflight;
    setLoading(true);
    // LABIB: #14 (Jadawel 1171): pairing a phone
    void (reuse ?? startPairing()).then((r) => { if (alive) { setNeedsSignIn(r === 'sign_in'); setCloudPairing(remote && r && r !== 'sign_in' ? r : null); } }).finally(() => { if (alive) setLoading(false); });
    return () => {
      alive = false;
      mountCount--;
      if (cancelTimer) clearTimeout(cancelTimer);
      cancelTimer = setTimeout(() => {
        cancelTimer = null;
        if (mountCount > 0) return;
        inflight = null;
        setState({ pairing: null });
        if (!connectedRef.current) rpc('pairing.cancel').catch(() => undefined);
      }, 120);
    };
  }, []);

  /* signed in meanwhile (the browser came back): the code now */
  useEffect(() => {
    if (!needsSignIn || !signedIn) return;
    let alive = true;
    setLoading(true);
    // LABIB: #14 (Jadawel 1171): pairing a phone
    void startPairing().then((r) => { if (alive) { setNeedsSignIn(r === 'sign_in'); setCloudPairing(remote && r && r !== 'sign_in' ? r : null); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [needsSignIn, signedIn, remote]);

  /* QR image */
  useEffect(() => {
    if (!pairing?.url) { setQr(null); return; }
    let alive = true;
    // the QR encoder loads with the first pairing (it was drawn asynchronously already)
    import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(pairing.url, { margin: 1, width: 440, color: { dark: '#1f1f1f', light: '#ffffff' } }))
      .then((url) => { if (alive) setQr(url); })
      .catch(() => { if (alive) setQr(null); });
    return () => { alive = false; };
  }, [pairing?.url]);

  /* detect the newly paired device */
  useEffect(() => {
    if (connectedRef.current) return;
    const fresh = devices
      // pairedAt after we opened (small slack for clock skew), or an id we hadn't seen (only trustworthy if the list was loaded)
      .filter((d) => d.pairedAt > baseline.at - 5_000 || (baseline.hydrated && !baseline.ids.has(d.id)))
      .sort((a, b) => b.pairedAt - a.pairedAt)[0];
    if (!fresh) return;
    connectedRef.current = true;
    if (remote) phonePaired(); // LABIB: the next phone is another device, not this one again
    setConnected(fresh);
    onConnectedRef.current?.(fresh);
  }, [devices, baseline]);

  const regenerate = async () => {
    setLoading(true);
    // LABIB: #14 (Jadawel 1171): pairing a phone
    const r = await startPairing();
    setNeedsSignIn(r === 'sign_in');
    setCloudPairing(remote && r && r !== 'sign_in' ? r : null);
    setLoading(false);
  };

  const remaining = pairing ? pairing.expiresAt - now : 0;
  return {
    pairing, qr, loading, regenerate, remaining,
    /** LABIB: the pairing is for a phone with the cloud computer on screen (a link to scan, no code to type) */
    remote,
    /** this computer must sign in to AppuBot before it can pair a phone */
    needsSignIn,
    expired: !!pairing && remaining <= 0,
    /** the phone that paired while this was open (as it is now in the list) */
    connected: connected ? devices.find((d) => d.id === connected.id) ?? connected : null,
  };
}

/** "4:59" */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function PairingView({ onConnected, className }: { onConnected?: (device: Device) => void; className?: string }) {
  const tailscale = useStore((s) => s.system?.tailscale);
  const systemLoaded = useStore((s) => !!s.system);
  useEffect(() => { if (!systemLoaded) void loadSystemInfo(); }, [systemLoaded]);
  const { pairing, qr, loading, regenerate, remaining, expired, connected, needsSignIn, remote } = usePairingSession(onConnected);
  const full = useStore((s) => s.devices.length >= PAIRED_DEVICES_MAX) && !remote; // LABIB: a cloud computer makes room by itself
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copyLink = () => {
    if (!pairing) return;
    navigator.clipboard.writeText(pairing.url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500); }, () => undefined);
  };

  if (needsSignIn) return <PairSignIn className={className} />;

  if (connected) {
    const live = connected;
    return (
      <div className={cn('flex flex-col items-center gap-3 px-4 py-10 text-center', className)}>
        <div className="flex size-14 items-center justify-center rounded-full bg-success-soft text-success">
          <Icon icon={Check} size={28} />
        </div>
        <div className="font-display text-[19px] font-medium tracking-heading text-fg">{st('pair.connected') /* LABIB: in the interface's language */}</div>
        <div className="flex items-center gap-1.5 text-copy text-fg-2">
          <Icon icon={Smartphone} size={16} className="text-muted" />
          {live.name}
        </div>
        <p className="max-w-[320px] text-copy leading-relaxed text-muted">
          {st('pair.connectedBody') /* LABIB: in the interface's language */}
        </p>
      </div>
    );
  }

  const digits = pairing?.code.split('') ?? [];

  return (
    <div className={cn('flex flex-col items-center gap-4', className)}>
      <div className="relative">
        <div className="flex size-[212px] items-center justify-center rounded-[14px] bg-white p-2.5 shadow-[0_0_0_.5px_rgba(0,0,0,.14),0_8px_28px_-12px_rgba(0,0,0,.25)]">
          {qr && pairing ? (
            <img src={qr} alt={st('pair.qr') /* LABIB: in the interface's language */} width={192} height={192} className={cn('size-[192px] transition-[filter,opacity] duration-200', expired && 'opacity-25 blur-[3px]')} draggable={false} />
          ) : (
            <Spinner size={20} className="text-[#999]" />
          )}
        </div>
        {expired ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
            {/* LABIB: in the interface's language */}
            <span className="text-ui font-medium text-[#3d3d3d]">{st('pair.expired')}</span>
            <Button size="sm" variant="primary" icon={RefreshCw} loading={loading} onClick={() => void regenerate()} className="!bg-[#0d0d0d] !text-white">{st('pair.newCode')}</Button>
          </div>
        ) : null}
      </div>

      <div className="flex flex-col items-center gap-2">
        {/* LABIB: a cloud computer is paired by scanning (or opening the link): the phone can't use six digits without its address */}
        {/* LABIB: the six digits always read left to right, labelled in the interface's language */}
        {remote ? null : <div dir="ltr" className="selectable flex items-center gap-1" aria-label={pairing ? st('pair.code', { code: pairing.code }) : st('pair.codeLoading')}>
          {(digits.length ? digits : Array.from({ length: 6 }, () => '')).map((d, i) => (
            <span
              key={i}
              className={cn(
                'ab-pill flex h-10 w-8 items-center justify-center rounded-[8px] bg-surface-2 font-mono text-[20px] font-medium text-fg shadow-[inset_0_0_0_.5px_var(--ab-hairline),inset_0_-1px_0_var(--ab-hairline)]',
                i === 3 && 'ms-2',
                expired && 'text-muted line-through',
              )}
            >
              {d}
            </span>
          ))}
        {/* LABIB: #14 (Jadawel 1171): pairing a phone */}
        </div>}
        <div className="flex h-6 items-center gap-2 text-note text-muted">
          {pairing && !expired ? (
            <>
              {/* LABIB: in the interface's language, the countdown kept whole */}
              <span>{rich('pair.expiresIn', { time: <bdi className="tabular-nums text-fg-2">{countdown(remaining)}</bdi> })}</span>
              <span aria-hidden>·</span>
              <button type="button" className="text-fg-2 underline decoration-[var(--ab-hairline)] underline-offset-2 hover:text-fg disabled:opacity-50" disabled={loading} onClick={() => void regenerate()}>
                {/* LABIB: in the interface's language (العربية 6) */}
                {st('pair.newCode')}
              </button>
            </>
          ) : !pairing && !loading ? (
            // LABIB: in the interface's language (العربية 6)
            <Button size="xs" variant="secondary" icon={RefreshCw} onClick={() => void regenerate()}>{st('pair.generate')}</Button>
          ) : expired ? (
            // LABIB: in the interface's language (العربية 6)
            <span>{st('pair.noLonger')}</span>
          ) : (
            // LABIB: in the interface's language (العربية 6)
            <span>{st('pair.generating')}</span>
          )}
        </div>
      </div>

      {/* LABIB: #14 (Jadawel 1171): pairing a phone */}
      {remote && pairing && !expired ? (
        <div className="flex flex-col items-center gap-1.5">
          <Button size="xs" variant="secondary" icon={copied ? Check : Copy} onClick={copyLink}>{copied ? t('labib.pair.cloud.copied') : t('labib.pair.cloud.copy')}</Button>
          <p className="max-w-[320px] text-center text-note leading-snug text-muted">{t('labib.pair.cloud.copyHint')}</p>
        </div>
      ) : null}

      {/* no app on the phone yet: the stores' codes */}
      <div className="flex flex-col items-center gap-1 pt-1">
        <div className="text-note text-muted">{st('pair.noApp') /* LABIB: in the interface's language */}</div>
        <PhoneAppCodes size={64} />
      </div>

      {full ? (
        <div className="flex max-w-[360px] items-start gap-2.5 rounded-card bg-warning-soft px-3.5 py-2.5 text-note leading-snug text-warning">
          <Icon icon={Smartphone} size={15} className="mt-px shrink-0" />
          <span>{pairedFullText()}</span>
        </div>
      ) : null}

      {/* LABIB: #14 (Jadawel 1171): pairing a phone */}
      {remote ? (
        <div className="flex w-full max-w-[360px] flex-col items-center gap-2">
          <p className="text-center text-copy leading-relaxed text-fg-2">{t('labib.pair.cloud.steps')}</p>
          <div className="flex items-start gap-2.5 rounded-control-lg bg-surface-2 px-3.5 py-2.5 text-note leading-snug text-fg-2">
            <Icon icon={Wifi} size={15} className="mt-px shrink-0 text-success" />
            <span>{t('labib.pair.cloud.reach')}</span>
          </div>
          <p className="px-1 text-center text-note leading-snug text-muted">{t('labib.pair.cloud.once')}</p>
        </div>
      ) : (
      <p className="max-w-[340px] text-center text-copy leading-relaxed text-fg-2">
        {rich('pair.steps', { pair: <span className="font-medium text-fg">{st('pair.pairButton')}</span> }) /* LABIB: arrows point the way the steps read */}
      </p>
      // LABIB: #14 (Jadawel 1171): pairing a phone
      )}

      {!remote && pairing?.hosts.length ? (
        <div className="flex w-full flex-col gap-2">
          {/* LABIB: in the interface's language; each address kept whole */}
          <SettingsCard className="text-start">
            <div className="px-3.5 pt-2.5 pb-2 text-note font-medium text-muted">{st('pair.willTry')}</div>
            {pairing.hosts.map((h) => (
              <div key={`${h.kind}-${h.host}-${h.port}`} className="flex h-9 items-center gap-2.5 px-3.5">
                <Badge tone={HOST_TONE[h.kind]} className="w-[72px] justify-center">{HOST_LABEL[h.kind]}</Badge>
                {/* LABIB: in the interface's language (العربية 6) */}
                <bdi className="selectable min-w-0 truncate font-mono text-note text-fg-2">{h.host}:{h.port}</bdi>
              </div>
            ))}
            {pairing.connectId ? (
              <div className="flex h-9 items-center gap-2.5 px-3.5">
                <Badge tone="accent" className="w-[72px] justify-center">Connect</Badge>
                <span className="min-w-0 truncate text-note text-fg-2">{st('pair.anywhere') /* LABIB: in the interface's language */}</span>
              </div>
            ) : null}
          </SettingsCard>
          {pairing.connectId ? (
            <p className="px-1 text-center text-note leading-snug text-muted">{st('pair.viaConnect', here()) /* LABIB: in the interface's language */}</p>
          ) : (tailscale ? !tailscale.running : !pairing.hosts.some((h) => h.kind === 'tailscale' || h.kind === 'magicdns')) ? (
            <div className="flex items-start gap-2.5 rounded-card bg-warning-soft px-3.5 py-2.5 text-note leading-snug text-warning">
              <Icon icon={Wifi} size={15} className="mt-px shrink-0" />
              <span>
                {/* LABIB: in the interface's language */}
                {st(tailscale?.installed === false ? 'pair.noTailscale' : 'pair.tailscaleOff', here())}
              </span>
            </div>
          ) : (
            <p className="px-1 text-center text-note leading-snug text-muted">
              {st('pair.direct') /* LABIB: in the interface's language */}
            </p>
          )}
        </div>
      ) : null}

      {/* LABIB: #14 (Jadawel 1171): pairing a phone */}
      {remote ? null : <TailscaleGuide compact defaultOpen={tailscale ? !tailscale.installed : false} />}
    </div>
  );
}

/** Shown over the code while this computer keeps the most devices it allows (`PAIRED_DEVICES_MAX`). */
export function pairedFullText(): string {
  return st('pair.full', { max: PAIRED_DEVICES_MAX, ...here() }); // LABIB: in the interface's language
}
