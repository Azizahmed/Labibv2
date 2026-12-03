/**
 * @labib/genui: the cards a bot shows in Labib's chat. What both sides share (schemas, the declarative layout's
 * reading, the update operations, the card in words); the core's host is `@labib/genui/host`, the bridge's tools
 * `@labib/genui/bridge`, the drawing `@labib/ui/genui`.
 */
export * from './schema';
export * from './a2ui';
export * from './ops';
export * from './text';
export * from './money';
export * from './card';
export * from './words';
export { sampleCards } from './samples';
