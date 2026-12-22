// LABIB: a browser asking to sign in to the person's account (Labib in Chrome; the card is @labib/ui's SignInRequests).
// Asked of this computer's own gateway, whichever computer is on screen: it holds the account.
import { SignInRequests, type SignInBridge, type SignInItem } from '@labib/ui/signIn';
import { localGateway } from '../../lib/gateway';

const bridge: SignInBridge = {
  call: (method, params) => localGateway().call(method, params),
  onChanged: (fn) => localGateway().onAny((event, payload) => { if (event === 'signin.changed') fn((payload as { items: SignInItem[] }).items); }),
  onReady: (fn) => localGateway().onState((s) => { if (s === 'connected') fn(); }),
};

export function SignInAsk() { return <SignInRequests bridge={bridge} />; }
