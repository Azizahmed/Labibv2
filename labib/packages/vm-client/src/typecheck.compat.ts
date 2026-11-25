/**
 * Type-level checks that this package keeps in step with AppuBot's own types (nothing runs): the backend is a
 * `ComputerBackend`, and the screen source is a `ScreenSource` of `CoreDeps.liveScreen`. If AppuBot changes either
 * interface in a merge, `pnpm typecheck` fails here, not in the app.
 */
import type { ComputerBackend } from '../../../../apps/desktop/src/main/core/services/computerBackend';
import type { CoreDeps } from '../../../../apps/desktop/src/main/core/context';
import type { VmBackend } from './backend';
import type { VmScreenSource } from './screenSource';

type Assert<T extends true> = T;
export type BackendFits = Assert<VmBackend extends ComputerBackend ? true : false>;
type LiveScreen = NonNullable<ReturnType<NonNullable<CoreDeps['liveScreen']>>>;
export type ScreenSourceFits = Assert<VmScreenSource extends LiveScreen ? true : false>;
type Backends = ReturnType<NonNullable<CoreDeps['computerBackends']>>;
export type BackendIsOffered = Assert<VmBackend extends Backends[number] ? true : false>;
