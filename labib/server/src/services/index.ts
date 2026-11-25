import type { Ctx } from '../context';
import { AuthService } from './auth';
import { BillingService } from './billing';
import { ComputerService } from './computers';
import { TeamService } from './teams';

export interface Services { ctx: Ctx; auth: AuthService; computers: ComputerService; billing: BillingService; teams: TeamService }

export function createServices(ctx: Ctx): Services {
  const computers = new ComputerService(ctx);
  const billing = new BillingService(ctx, computers);
  return { ctx, auth: new AuthService(ctx), computers, billing, teams: new TeamService(ctx, computers, billing) };
}
