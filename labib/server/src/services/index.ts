import type { Ctx } from '../context';
import { AppRequestService } from './appRequests';
import { AuthService } from './auth';
import { BillingService } from './billing';
import { ComputerService } from './computers';
import { TeamService } from './teams';
import { MoveService } from './moves';
import { OffsiteService } from './offsite';
import { CleanupService } from './cleanup';
import { DeletionService } from './deletion';
import { FreeModelService } from './freeModels';
import { PlanNews } from './planNews';
import { RunnerService } from './runner';
import { SealedService } from './sealed';
import { JadawelService } from './jadawel';
import { VoiceService } from './voice';
import { PhotoService } from './photos';
import { TeamWorkspaceService } from './workspaces';
import { PanelService } from '../panel/service';

export interface Services { ctx: Ctx; auth: AuthService; /** sign-in requests sent to the person's Labib apps */ appRequests: AppRequestService; computers: ComputerService; /** moving computers between servers */ moves: MoveService; /** the computers' copies off their servers */ offsite: OffsiteService; billing: BillingService; /** the emails about a plan and its money */ planNews: PlanNews; teams: TeamService; workspaces: TeamWorkspaceService; /** the operator panel (src/panel) */ panel: PanelService; voice: VoiceService; /** included photos */ photos: PhotoService; /** which copy runs (docs/SYNC-PLAN.md, Phase 3) */ runner: RunnerService; /** the copies' sealed secrets (Phase 4) */ sealed: SealedService; /** which of OpenCode's free models agents start on */ freeModels: FreeModelService; /** deleting an account */ deletion: DeletionService; /** old rows */ cleanup: CleanupService; /** one account with Jadawel */ jadawel: JadawelService }

export function createServices(ctx: Ctx): Services {
  const computers = new ComputerService(ctx);
  const moves = new MoveService(ctx, computers);
  computers.moves = moves;
  const offsite = new OffsiteService(ctx);
  computers.offsite = moves.offsite = offsite;
  const planNews = new PlanNews(ctx);
  const billing = new BillingService(ctx, computers, planNews);
  const teams = new TeamService(ctx, computers, billing);
  const auth = new AuthService(ctx);
  return { ctx, auth, appRequests: new AppRequestService(ctx), computers, moves, offsite, billing, planNews, teams, workspaces: new TeamWorkspaceService(ctx, teams, billing, computers), panel: new PanelService(ctx, billing, auth, offsite), voice: new VoiceService(ctx), photos: new PhotoService(ctx), runner: new RunnerService(ctx, computers), sealed: new SealedService(ctx), freeModels: new FreeModelService(ctx), deletion: new DeletionService(ctx, auth, computers, teams, billing), cleanup: new CleanupService(ctx), jadawel: new JadawelService(ctx) };
}
