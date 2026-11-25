// LABIB: Labib draws a bot with its own face (labib/packages/avatar, through labib/packages/ui), never AppuBot's robot: a
// body wearing a visor, which is AppuBot's trademark (TRADEMARKS.md). This file keeps AppuBot's name and props, so its ~30
// callers stay as they were; AppuBot's drawing, its motion hook and its cheer are no longer here (registered in docs/UPSTREAM.md).
export { BotAvatar, type BotPresence } from '@labib/ui/BotAvatar';
