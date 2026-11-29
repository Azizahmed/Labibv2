/**
 * @labib/inspector: the developer Inspector's main-process side (the window's panel is `@labib/ui/inspector`).
 * `createInspectorHost` is what `@labib/wiring/main` gives AppuBot's core as `CoreDeps.inspector`.
 */
export { createInspectorHost, SETTINGS_FILE, type AcpTrace, type InspectorHostOptions, type LabibInspector } from './host';
export { Recorder, type ReadParams, type ReadResult, type RecorderOptions, type Status } from './recorder';
export { Ring } from './ring';
export { DEFAULT_LIMITS, REDACTED, isSecretName, makeRedactor, secretList, type RedactLimits, type Redactor } from './redact';
export { KINDS, classify, oneLine, type Classified, type JsonRpc, type Kind } from './classify';
