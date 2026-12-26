// LABIB: the whole file is Labib's (registered in docs/UPSTREAM.md)
// The folders of the computer on screen (`folders.browse`), for the places a folder is chosen in while it is a cloud
// one. Its connection closes while nobody is at the window, so a click waits for it to be back.
import type { BrowseFolder } from '@labib/ui/hire';
import { GatewayError, activeComputer, rpc } from '../../lib/gateway';
import { whenCloudReady } from '../../lib/outbox';

export const browseFolder: BrowseFolder = async (path) => {
  if (activeComputer() === 'cloud' && !(await whenCloudReady())) throw new GatewayError('not_connected', 'Your Labib computer didn’t answer in time.');
  return rpc('folders.browse', path === undefined ? {} : { path });
};
