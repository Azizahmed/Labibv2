import type { Ctx } from '../context';
import { AuthService } from './auth';
import { BillingService } from './billing';
import { ComputerService } from './computers';
import { TeamService } from './teams';
import { VoiceService } from './voice';
import { TeamWorkspaceService } from './workspaces';

export interface Services { ctx: Ctx; auth: AuthService; computers: ComputerService; billing: BillingService; teams: TeamService; workspaces: TeamWorkspaceService; voice: VoiceService }

export function createServices(ctx: Ctx): Services {
  const computers = new ComputerService(ctx);
  const billing = new BillingService(ctx, computers);
  const teams = new TeamService(ctx, computers, billing);
  return { ctx, auth: new AuthService(ctx), computers, billing, teams, workspaces: new TeamWorkspaceService(ctx, teams, billing, computers), voice: new VoiceService(ctx) };
}
