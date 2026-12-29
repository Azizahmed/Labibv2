import { CLOUD_PHOTO_PICTURES_MAX_CHARS, type CloudPhotoAllowance, type CloudPhotoCheckoutResponse, type CloudPhotoMakeRequest, type CloudPhotoMakeResponse } from '@appubot/protocol';
import { PhotoError } from '@labib/photos';
import type { Ctx } from '../context';
import { UniqueViolation } from '../db/table';
import type { AccountRow, PaymentRow, PhotoUsageRow } from '../db/tables';
import { E } from '../errors';
import { PLANS, priceOf } from '../plans';
import { Room } from '../room';
import { DAY, newId } from '../util';
import { extraCheckout } from './extras';
import { refuseLeaving } from './leaving';
import { subOf } from './views';
import type { VoicePayer } from './voice';

/**
 * Included photos (the owner's decision, 2026-12-27), counted as the spoken minutes are (voice.ts): the agents that
 * make no photos themselves have them made here, by the photo provider whose key is in this server's settings alone.
 * - `PHOTO_FREE_COUNT` (10), once per account;
 * - a paid plan's photos each month (`PlanDef.photosMonthly`: 100, 200, 400, 1000 by price);
 * - packs bought on top (`PHOTO_PACK_COUNT` for `PHOTO_PACK_HALALAS`: 100 for SAR 10), which never run out by date.
 * A photo is taken from the plan's month first, then the free ones, then the bought ones. It is taken before the
 * provider is asked, so two at once can't share the last one, and given back when no photo came.
 *
 * A team's cloud computer spends the team's plan first (counted on a row by the team's id), then the free and bought
 * photos of the team's owner, as with minutes.
 */

/** a plan's photos count in months of 30 days from the subscription's start */
const MONTH = 30 * DAY;
/** photos one account may have under way at once (one `generate_photo` call asks for up to four) */
const AT_ONCE = 4;
/**
 * The requests held in memory at once, everyone's together (bytes): each is there a few times over until its photo is
 * made (as sent, taken apart, and as asked of the provider), so two of the largest, or about ten with one usual picture.
 * One up to `SMALL` (words alone, or a small picture) never waits. The rest wait in line, within the 100 s an app waits.
 */
const ROOM = 2 * (CLOUD_PHOTO_PICTURES_MAX_CHARS + 64_000);
const SMALL = 1024 * 1024;
const ROOM_WAIT_MS = 30_000;
/** a photo's request before it is read: its size, how to read it, and when who sent it is gone */
export interface PhotoRequest { size: number; read: () => Promise<CloudPhotoMakeRequest>; signal?: AbortSignal }

/** what an account may have made, by source */
export interface PhotoGrants { free: number; plan: number; planWindowStart: number | null; bought: number }
export type PhotoSource = 'plan' | 'free' | 'bought';

const planUsedIn = (row: PhotoUsageRow, g: PhotoGrants): number => (g.planWindowStart !== null && row.planWindowStart === g.planWindowStart ? row.planUsed : 0);

export function photosLeft(row: PhotoUsageRow, g: PhotoGrants): Record<PhotoSource | 'total', number> {
  const plan = Math.max(0, g.plan - planUsedIn(row, g));
  const free = Math.max(0, g.free - row.freeUsed);
  const bought = Math.max(0, g.bought - row.boughtUsed);
  return { plan, free, bought, total: plan + free + bought };
}

/** a paid order for a pack is written down once (the order's id is the row's), whatever the gateway delivers twice */
export async function creditPhotoPack(ctx: Ctx, pay: PaymentRow): Promise<void> {
  try {
    await ctx.repo.photoPurchases.insert({ id: pay.id, accountId: pay.accountId, photos: pay.meta.photos ?? ctx.config.PHOTO_PACK_COUNT, amount: pay.amount, currency: pay.currency, paidAt: ctx.clock() });
  } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
}

export class PhotoService {
  private underWay = new Map<string, number>();
  private room = new Room(ROOM, ROOM_WAIT_MS);

  constructor(private ctx: Ctx) {}

  private async grants(p: VoicePayer, now: number): Promise<PhotoGrants> {
    const sub = await subOf(this.ctx, p.teamId ? { kind: 'team', id: p.teamId } : { kind: 'account', id: p.account.id });
    const plan = sub && sub.status === 'active' ? PLANS[sub.plan].photosMonthly : 0;
    const bought = (await this.ctx.repo.photoPurchases.find({ accountId: p.account.id })).reduce((n, x) => n + x.photos, 0);
    return {
      free: this.ctx.config.PHOTO_FREE_COUNT, plan, bought,
      planWindowStart: plan > 0 && sub ? sub.periodStart + Math.floor(Math.max(0, now - sub.periodStart) / MONTH) * MONTH : null,
    };
  }

  private zero(id: string): PhotoUsageRow { return { id, freeUsed: 0, planUsed: 0, planWindowStart: null, boughtUsed: 0, updatedAt: this.ctx.clock() }; }
  private async one(id: string): Promise<PhotoUsageRow> { return (await this.ctx.repo.photoUsage.get(id)) ?? this.zero(id); }

  /** the payer's counters as one row: the account's, with the plan's month read from the team's row on a team's computer */
  private async row(p: VoicePayer): Promise<PhotoUsageRow> {
    const own = await this.one(p.account.id);
    if (!p.teamId) return own;
    const team = await this.one(p.teamId);
    return { ...own, planUsed: team.planUsed, planWindowStart: team.planWindowStart };
  }

  /** `GET /v1/photos/allowance` */
  async allowance(p: VoicePayer): Promise<CloudPhotoAllowance> {
    const g = await this.grants(p, this.ctx.clock());
    const row = await this.row(p);
    const left = photosLeft(row, g);
    return {
      available: !!this.ctx.photo,
      remaining: left.total,
      free: { photos: g.free, used: Math.min(g.free, row.freeUsed) },
      ...(g.planWindowStart !== null ? { plan: { photos: g.plan, used: g.plan - left.plan, renewsAt: g.planWindowStart + MONTH } } : {}),
      bought: { photos: g.bought, used: Math.min(g.bought, row.boughtUsed) },
      pack: { photos: this.ctx.config.PHOTO_PACK_COUNT, price: priceOf(this.ctx.config.PHOTO_PACK_HALALAS, 'once') },
    };
  }

  /** one photo off the payer's count, and where it came from; null: nothing is left */
  private async take(p: VoicePayer, g: PhotoGrants): Promise<PhotoSource | null> {
    const from = async (id: string, sources: readonly PhotoSource[]): Promise<PhotoSource | null> => {
      let took: PhotoSource | null = null;
      await this.ctx.repo.changePhotoUsage(this.zero(id), (r) => {
        const left = photosLeft(r, g);
        took = sources.find((s) => left[s] > 0) ?? null;
        if (!took) return null;
        return {
          updatedAt: this.ctx.clock(),
          ...(took === 'plan' ? { planUsed: planUsedIn(r, g) + 1, planWindowStart: g.planWindowStart } : took === 'free' ? { freeUsed: r.freeUsed + 1 } : { boughtUsed: r.boughtUsed + 1 }),
        };
      });
      return took;
    };
    if (!p.teamId) return from(p.account.id, ['plan', 'free', 'bought']);
    // the owner's own plan is never touched from a team's computer
    return (await from(p.teamId, ['plan'])) ?? from(p.account.id, ['free', 'bought']);
  }

  /** a photo that never came goes back where it was taken from (a plan's month that ended meanwhile has nothing to give back to) */
  private async giveBack(p: VoicePayer, g: PhotoGrants, source: PhotoSource): Promise<void> {
    await this.ctx.repo.changePhotoUsage(this.zero(source === 'plan' && p.teamId ? p.teamId : p.account.id), (r) => {
      if (source === 'plan') return r.planWindowStart === g.planWindowStart ? { planUsed: Math.max(0, r.planUsed - 1), updatedAt: this.ctx.clock() } : null;
      return source === 'free' ? { freeUsed: Math.max(0, r.freeUsed - 1), updatedAt: this.ctx.clock() } : { boughtUsed: Math.max(0, r.boughtUsed - 1), updatedAt: this.ctx.clock() };
    });
  }

  /** `POST /v1/photos/make`: one photo, from words or from pictures. The request is read once it has its place */
  async make(p: VoicePayer, asked: PhotoRequest): Promise<CloudPhotoMakeResponse> {
    const photo = this.ctx.photo;
    if (!photo) throw E.photoUnavailable('Included photos aren’t turned on.');
    const id = p.account.id;
    const n = this.underWay.get(id) ?? 0;
    if (n >= AT_ONCE) throw E.rateLimited(5, 'Too many photos at once. Try again in a moment.');
    this.underWay.set(id, n + 1);
    let leave: (() => void) | null = null;
    try {
      if (asked.size > SMALL && !(leave = await this.room.take(asked.size, asked.signal))) throw E.rateLimited(10, 'Many photos are being made right now. Try again in a moment.');
      const req = await asked.read();
      const g = await this.grants(p, this.ctx.clock());
      const source = await this.take(p, g);
      if (!source) throw E.photoAllowanceEnded();
      const t0 = Date.now();
      let bytes: Buffer;
      try {
        bytes = await photo.make({ prompt: req.prompt, pictures: req.pictures ?? [], ...(req.shape ? { shape: req.shape } : {}) });
      } catch (e) {
        await this.giveBack(p, g, source);
        if (!(e instanceof PhotoError)) throw e;
        // the provider's words hold no key (labib/packages/photos http.ts `scrub`); never the person's own words here
        this.ctx.log(`photos: ${photo.name} couldn’t make one (${e.kind}) after ${Date.now() - t0} ms: ${e.message}`);
        if (e.kind === 'rejected') throw E.invalid(`The photo service turned this request down: ${e.message}`);
        // the key or its credit: nobody gets a photo until an operator puts it right
        if (e.kind === 'auth' || e.kind === 'credit') void this.ctx.alerts.event('photos:provider', 'Included photos can’t be made', { key: e.kind, text: `${photo.name} answered: ${e.message}. Check its key and credit` });
        throw E.photoUnavailable();
      }
      this.ctx.log(`photos: ${photo.name} made one from ${req.pictures?.length ?? 0} pictures in ${Date.now() - t0} ms (${bytes.byteLength} bytes, ${source})`);
      return { photo: bytes.toString('base64'), model: photo.model, allowance: await this.allowance(p) };
    } finally {
      leave?.();
      const left = (this.underWay.get(id) ?? 1) - 1;
      if (left > 0) this.underWay.set(id, left); else this.underWay.delete(id);
    }
  }

  /** `POST /v1/photos/checkout`: a hosted checkout for one more pack (the same gateway and return page as an hour of voice) */
  async checkout(account: AccountRow, web = false): Promise<CloudPhotoCheckoutResponse> {
    // nothing is sold that can't be used
    if (!this.ctx.photo) throw E.photoUnavailable('Photos can’t be bought yet.');
    if (!account.emailVerified) throw E.emailUnverified();
    await refuseLeaving(this.ctx, account.id);
    const now = this.ctx.clock();
    return extraCheckout(this.ctx, account, {
      id: newId('ord'), subscriptionId: null, ownerKind: 'account', ownerId: account.id, accountId: account.id, purpose: 'photo_pack', amount: this.ctx.config.PHOTO_PACK_HALALAS, currency: 'SAR',
      status: 'pending', providerTxnId: null, meta: { photos: this.ctx.config.PHOTO_PACK_COUNT, ...(web ? { web: true } : {}) }, createdAt: now, updatedAt: now,
    });
  }
}
