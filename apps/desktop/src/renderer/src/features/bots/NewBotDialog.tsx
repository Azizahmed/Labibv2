/**
 * LABIB: the look is Labib's face (labib/packages/ui `FacePicker`: characters, shapes, colours, expressions, eyes and
 * "Surprise me"), starting from one of the curated faces and sent as `avatarStyle`; AppuBot's shapes, colours and the
 * Generate and Image tabs (characters drawn with AppuBot's robot visor) are not offered. What follows is AppuBot's own
 * description of the dialog.
 *
 * Create new bot: one small dialog. The bot as it will look on top (it cheers at each pick), a random name of its own
 * under it (chat-core `randomBotName`; the dice picks another, or type one), the shapes drawn as the bot itself in the
 * chosen colour (LookTile), six to a row, and any characters saved before, under the side panel's own switcher
 * (2026-11-18, the owner's "Shapes, Generate and Image as three options in a switcher, here and wherever the avatar is
 * edited": `PanelTabs`, `LOOK_TABS`): Generate is the look picker's own (`GenerateTab`: describe it, pick one of three),
 * Image takes an SVG and wears its outline (`ImageTab`); a pick goes back to Shapes with it worn. Then the colours. (A Templates tab
 * beside it was taken out on 2026-11-18.)
 *
 * The bot starts on Settings' choices for new bots (agent, model, permissions; computer use on) and sets
 * the rest up itself in its first chat (`ChatService.greet`, core `renderIntroPrompt`): a few questions one at a time,
 * what it's for and how they like it done, then it saves the answers itself.
 * Everything else about it is changed afterwards in its side panel.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { randomBotName } from '@appubot/chat-core';
import { CURATED, LabibAvatar, type AvatarStyle } from '@labib/avatar';
import { FacePicker } from '@labib/ui/FacePicker';
import { Dice } from '../../components/ui/icons';
import { Button, Dialog, Icon } from '../../components/ui';
import { createBot } from '../../lib/actions';
import { getState, useStore } from '../../lib/store';
import { newBotForm, normalize } from './botForm';

const botNames = () => getState().bots.map((b) => b.name);
/** a new bot starts on one of the curated faces (the ones that were looked at and kept), a new one each time */
const curatedFace = (): AvatarStyle => ({ ...CURATED[Math.floor(Math.random() * CURATED.length)]! });

export function NewBotDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const providers = useStore((s) => s.providers);
  const settings = useStore((s) => s.settings);
  const [name, setName] = useState(() => randomBotName(botNames()));
  const [face, setFace] = useState<AvatarStyle>(curatedFace);

  // a name and a face of its own each time it opens
  useEffect(() => {
    if (!open) return;
    setName(randomBotName(botNames()));
    setFace(curatedFace());
  }, [open]);

  const reroll = () => setName((n) => randomBotName(botNames(), n));
  const form = (from: Parameters<typeof newBotForm>[2]) => newBotForm({
    providerId: settings?.defaultProviderId ?? 'claude-code',
    modelId: settings?.defaultModelId ?? '',
    effort: settings?.defaultEffort ?? 'medium',
    fast: settings?.defaultFast ?? false,
    modeId: settings?.defaultModeId ?? 'auto',
  }, providers, from);

  const create = (e?: FormEvent) => {
    e?.preventDefault();
    // a name emptied by hand is "New Bot", and the bot asks what to call it in its first chat
    // shows at once (lib/actions.ts takes it back with an error if the computer refuses); the bot greets and sets itself up
    void createBot({ ...normalize(form({ ...(name.trim() ? { name: name.trim() } : {}) })), avatarStyle: face, greet: true });
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      className="w-[520px]"
      title="Create new bot"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => create()}>Create</Button>
        </>
      )}
    >
        <form onSubmit={create} className="flex flex-col items-center pb-1">
          <div className="flex h-[112px] shrink-0 items-center justify-center">
            <LabibAvatar style={face} size={96} animate framed />
          </div>

          {/* the name sits under the bot like a caption, a random one to start; the dice picks another */}
          <div className="relative mt-2 w-full shrink-0">
            <input
              autoFocus
              data-autofocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              placeholder="Name your bot"
              aria-label="Name"
              maxLength={60}
              className="ab-pill squircle h-9 w-full rounded-control bg-transparent px-10 text-center text-lead text-fg outline-none transition-colors duration-150 placeholder:text-muted hover:bg-fg/[.04] focus:bg-fg/[.05]"
            />
            <button
              type="button"
              onClick={reroll}
              aria-label="Another name"
              className="ab-pill ab-press squircle absolute top-1/2 end-1 grid size-7 -translate-y-1/2 place-items-center rounded-control-sm text-muted outline-none transition-colors hover:bg-surface-2 hover:text-fg focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]"
            >
              <Icon icon={Dice} size={16} />
            </button>
          </div>

          {/* the face picker scrolls inside one height, so the dialog keeps its size; 4px inside the scroller each way,
              so a focus ring or a tile's outline is never cut at its edge */}
          <div className="-mx-1 mt-4 h-[300px] w-[calc(100%+8px)] shrink-0 overflow-y-auto p-1">
            <FacePicker value={face} onChange={setFace} />
          </div>
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>
    </Dialog>
  );
}
