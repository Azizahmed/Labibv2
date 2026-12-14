/** Renderer analytics shim (Labib keeps renderer telemetry disabled). */
export function track(_event: string, _props?: Record<string, unknown>): void { /* no-op in Labib */ }
export function trackRoutineMade(_deliverTo: string | undefined): void { /* no-op in Labib */ }
