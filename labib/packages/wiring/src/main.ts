/**
 * Labib's one seam in the desktop app's main process (docs/PLAN.md, section 8.4).
 *
 * AppuBot's core takes its parts from outside (`CoreDeps`, apps/desktop/src/main/core/context.ts). Labib adds its own
 * here instead of editing AppuBot's files: the VM computer (`computerBackends`, `liveScreen`, phase 7), the backend
 * address (`cloudBackendUrl`, phase 5), the relay (`connect`, phase 5). apps/desktop/src/main/index.ts calls this with one
 * `// LABIB:` line (registered in docs/UPSTREAM.md once it is added, phase 1).
 *
 * Without options it returns no overrides, so the app runs exactly as AppuBot does. `createLabibVm` (phase 7) makes the
 * computer's parts; passing its result to `labibMainOverrides({ vm })` is the whole wiring:
 *
 *   const vm = createLabibVm({ dataDir, onDoorRequest: (req) => askThePerson(req) });
 *   const deps = { ...coreDeps, ...labibMainOverrides({ vm }) };
 *   app.on('before-quit', () => void vm.dispose());
 */
import type { ComputerBackend } from '../../../../apps/desktop/src/main/core/services/computerBackend';
import type { ScreenSource } from '../../../../apps/desktop/src/main/core/context';
import { VmService, type DoorHandler, type LocateOptions } from '@labib/vm-client';

export interface LabibMainOverrides {
  /** the thin backend's address (`CoreDeps.cloudBackendUrl`), once phase 5 has one */
  cloudBackendUrl?: string;
  /** Labib's computer as a computer-use backend (`CoreDeps.computerBackends`), phase 7 */
  computerBackends?: () => ComputerBackend[];
  /** live view's pictures of the computer's screen (`CoreDeps.liveScreen`), phase 7 */
  liveScreen?: () => ScreenSource | null;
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
  return o.vm ? { computerBackends: o.vm.computerBackends, liveScreen: o.vm.liveScreen } : {};
}
