/** What an alert's email says to do, by the problem's id (alerts.ts, watch.ts, worker.ts). First steps, not a manual. */
const ADVICE: [RegExp, string][] = [
  [/^host:.*:down$/, 'Sign in to the server and see whether it is on and whether Docker and labib-hostd run. If you can’t sign in, look at it in its provider’s console.'],
  [/^host:.*:full$/, 'Add a server in the admin console. The computers that are there go on working.'],
  [/^host:.*:memory$/, 'Add a server in the admin console, and stop giving this one new computers until it has room.'],
  [/^host:.*:image$/, 'Put the computers’ image on the server (labib/hostd/README.md, Deploy).'],
  [/^relay:down$/, 'Look at the relay where it is hosted: is it running, and what does its log say? Start it again if it stopped.'],
  [/^backups:late$/, 'See whether these computers’ server is on and has disk space, then read the log for their ids. Copies go on by themselves once the cause is gone.'],
  [/^billing\.renewals$/, 'Read the log for these subscriptions and see whether the payment service answers. The renewal is tried again by itself.'],
  [/^billing\.open$/, 'Look each order up in the payment service. Then run, where the server runs: pnpm --filter @labib/server settle <order id> paid <transaction id>, or settle <order id> unpaid. The card isn’t charged again before that.'],
  [/^billing\.paid$/, 'The money is there, so don’t charge again. Read the log for these orders and put right what stops them. Each is tried again by itself for 7 days after its payment page was opened.'],
  [/^payment:unapplied$/, 'Give the money back as the line says. If a refund isn’t what the customer wants, write to them first.'],
  [/^job:billing\.renewals$/, 'Read the log for what stopped the round, and see whether the database and the payment service answer.'],
  [/^provider\./, 'Top up the credit in the provider’s console.'],
  [/^computer\.not_applied$/, 'Apply it by hand in the admin console, or give the money back with the command above.'],
  [/^payment:leaving$/, 'See in the payment service that the money went back. If it didn’t, use the command above.'],
  [/^deletion:team$/, 'Nothing, unless the team writes to support.'],
  [/^deletion:late$|^job:account\.delete$/, 'Read the log for the account’s id and put right what stops it. It is tried again by itself.'],
  [/^job:mail\./, 'See whether the email service answers and read the log for this id. The payment and the plan are not affected.'],
  [/^job:computer\./, 'Look the computer up in the admin console and read the log for its id.'],
  [/^log$/, 'Do what the line says, or read the log around it.'],
];
export const whatToDo = (id: string): string => ADVICE.find(([re]) => re.test(id))?.[1] ?? 'Read the backend’s log at that time.';
