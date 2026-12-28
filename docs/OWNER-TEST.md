# The owner's test before the production test

Written 2026-12-25. Payments are in test mode: no real money moves. Write "ok" or what went wrong beside each number.

**Results, 2026-12-25 evening:** the owner answered parts 1 to 5: pass, with one fault in the phone app (a scroll bar at the
edge of the lists, fixed in Android 0.2.1). Seen in the live records: Google sign-in and the upgrade Pro to Max worked.
Not seen there yet: a second customer (10 to 13), buying with a third email, a refund and a team (18 to 21).

Not in this list: EdfaPay, the iPhone app, the stores.

## A. Computer (about 10 minutes)

| # | Do this | You should see |
|---|---|---|
| 1 | Open Labib on Windows and let it update, or install it from `labib.bot` | Settings › About shows 2026.1225.3 |
| 2 | Sign out, then sign in with Google | You are in, with the same account and plan |
| 3 | Send a message to an agent | It answers once |
| 4 | Settings › Billing, open Manage billing | One browser tab opens |
| 5 | Settings › Account, press the delete account button. Don't confirm | The delete page opens |

## B. Phone (about 10 minutes)

| # | Do this | You should see |
|---|---|---|
| 6 | Download the app from `labib.bot` and install it over 0.2.1 (remove an app older than 0.2.1 first), and pair if it asks | It opens as 0.2.2, paired, with no scroll bar on the lists |
| 7 | Look at the list of agents | A golden star on leaders, no cloud badge, no Labib mark beside the name |
| 8 | Look at the pairing screens while you do 6 | The new screens, and six boxes for the code |
| 8b | Once notifications are on: allow them, close the app, and give an agent a short task | A notification arrives when it is done |
| 9 | Chat with an agent, then look at the same chat on the computer | The same messages in both, each once |

## C. A customer from start to end, with a second email (about 20 minutes)

| # | Do this | You should see |
|---|---|---|
| 10 | On `labib.bot/admin`, give the second email a free Starter on the Riyadh server (`oci1`) | The computer is ready on the Servers page |
| 11 | Sign in with that email on `run.labib.bot/app` | The code arrives by email, and Labib opens |
| 12 | Give an agent a task, and open the computer's screen | The agent works, and you see its screen |
| 13 | Close Labib for 20 minutes (the computer sleeps after 15 with nothing to do), then open it again | It wakes in a minute or two, and the files and chats are still there |
| 14 | Open the web app with an email that has no plan | The page that offers the plans |

## D. One home (about 20 minutes)

| # | Do this | You should see |
|---|---|---|
| 15 | Close the laptop, then write to an agent from the phone | It answers |
| 16 | Write to an agent's Telegram bot | One answer |
| 17 | Turn the internet off on the computer, write a message, and turn it on again | The message goes once, nothing is lost |

## E. Payments, still with test money (about 15 minutes)

Use `abdulaziz@code92.dev` here, not your own email: a refund ends the plan. Only emails on the
test-payment list can pay with test money: yours and that one.

| # | Do this | You should see |
|---|---|---|
| 18 | Buy Starter with the third email | The plan starts, and one email arrives |
| 19 | Upgrade it to Pro | The new plan shows, and one email arrives |
| 20 | Tell the main thread, and it makes the refund | The plan ends, and one email arrives |
| 21 | Make a team with the third email, invite the second one, and accept the invite | The new member sees the team |

After number 2 works, the main thread deletes the first Google secret, which was never used.
