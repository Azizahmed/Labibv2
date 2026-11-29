/**
 * Labib's one seam in the desktop app's main process (docs/PLAN.md, section 8.4).
 *
 * AppuBot's core takes its parts from outside (`CoreDeps`, apps/desktop/src/main/core/context.ts). Labib adds its own
 * here instead of editing AppuBot's files: the Office manager (`office`, phase 4), learning from conversations
 * (`learning`, @labib/learning), the VM computer (`computerBackends`,
 * `liveScreen`, phase 7), the backend address (`cloudBackendUrl`, phase 5), the relay (`connect`, phase 5).
 * apps/desktop/src/main/index.ts spreads this into `createCore` with one `// LABIB:` line (registered in
 * docs/UPSTREAM.md).
 *
 * The Office manager and the cards (`genui`) are always on. The computer is added when its parts are passed in: `createLabibVm` makes them, and
 * `labibMainOverrides({ vm })` gives them to the core:
 *
 *   const vm = createLabibVm({ dataDir, onDoorRequest: (req) => askThePerson(req) });
 *   const deps = { ...coreDeps, ...labibMainOverrides({ vm }) };
 *   app.on('before-quit', () => void vm.dispose());
 */
import type { ComputerBackend } from '../../../../apps/desktop/src/main/core/services/computerBackend';
import type { ScreenSource } from '../../../../apps/desktop/src/main/core/context';
import { VmService, type DoorHandler, type LocateOptions } from '@labib/vm-client';
import { createOfficeHost, type OfficeCore, type OfficeHostApi } from '@labib/office-mcp';
import { genuiFromCore, type GenuiHostApi } from '@labib/genui/host';
import { createLearningHost, type LearningCore, type LearningHostApi } from '@labib/learning';
import { RpcError } from '../../../../apps/desktop/src/main/core/util';

export interface LabibMainOverrides {
  /** the thin backend's address (`CoreDeps.cloudBackendUrl`), once phase 5 has one */
  cloudBackendUrl?: string;
  /** Labib's computer as a computer-use backend (`CoreDeps.computerBackends`), phase 7 */
  computerBackends?: () => ComputerBackend[];
  /** live view's pictures of the computer's screen (`CoreDeps.liveScreen`), phase 7 */
  liveScreen?: () => ScreenSource | null;
  /** the Office manager's host (`CoreDeps.office`): its built-in bot, its tools, its audit */
  office?: (ctx: OfficeCore) => OfficeHostApi;
  /** the host of a bot's cards (`CoreDeps.genui`): show_component and the user's clicks and edits on them */
  genui?: (ctx: Parameters<typeof genuiFromCore>[0]) => GenuiHostApi;
  /** learning from conversations (`CoreDeps.learning`): signals, the reflection, the learned items, `learning.*` */
  learning?: (ctx: LearningCore) => LearningHostApi;
}

export interface LabibVmOptions {
  /** Labib's data folder: the machine lives in `<dataDir>/computer/` */
  dataDir: string;
  /**
   * The person's yes or no when the machine wants to reach a host (a card in the app). Without it every request is
   * refused: the computer reaches the internet only with approval.
   */
  onDoorRequest?: DoorHandler;
  /** where labib-vmd is (default: beside the app in `lib/labib/`; `LABIB_VMD` overrides) */
  locate?: LocateOptions;
  /** the fake hypervisor, for demos and tests: no machine boots */
  fake?: boolean;
  log?: (level: 'info' | 'warn', msg: string) => void;
}

/** What the main process holds for the computer: the service (status, set-up, settings for the pages) and its parts. */
export interface LabibVm {
  service: VmService;
  computerBackends: () => ComputerBackend[];
  liveScreen: () => ScreenSource | null;
  /** stops the machine and labib-vmd (on quit) */
  dispose(): Promise<void>;
}

export function createLabibVm(o: LabibVmOptions): LabibVm {
  const service = new VmService({
    dataDir: o.dataDir,
    ...(o.onDoorRequest ? { onDoorRequest: o.onDoorRequest } : {}),
    ...(o.locate ? { locate: o.locate } : {}),
    ...(o.fake ? { fake: true } : {}),
    ...(o.log ? { log: o.log } : {}),
  });
  return {
    service,
    // one backend per call: ComputerService shuts the ones it does not use, and this one's `shutdown` leaves the machine alone
    computerBackends: () => [service.backend()],
    liveScreen: () => service.screenSource(),
    dispose: () => service.dispose(),
  };
}

export function labibMainOverrides(o: { vm?: LabibVm } = {}): LabibMainOverrides {
  return {
    office: (ctx) => createOfficeHost(ctx),
    genui: (ctx) => genuiFromCore(ctx),
    learning: (ctx) => createLearningHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
    ...(o.vm ? { computerBackends: o.vm.computerBackends, liveScreen: o.vm.liveScreen } : {}),
  };
}
