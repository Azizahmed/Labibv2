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

---

# The final touches, one by one (2026.1229.1)

Written 2026-12-29. The numbers are those of `docs/FEEDBACK.md`, "2026-12-28 · final touches". Write "ok" or what went wrong beside each test.

Seen already on 2026-12-29 in the packaged Windows app, in a separate data folder on the owner’s PC: 9 (light Mono on a first start), 12 (an existing sign-in read as OpenCode Go), 17 (OpenCode Go’s numbers), 18 (a reply on Muse Ember 1.1 Free) and 22. A new sign-in, a second account and a restart are still for the owner.

## 1. Website: can be tested now

| Test | Item | Do this | You should see |
|---|---|---|---|
| 1 | 1 | Open `labib.bot` and scroll to «الأجهزة المدعومة» | Each device with its own logo |
| 2 | 1b | Open `labib.bot/download` | The same logos; each download button starts a file |
| 3 | 3 | Open `labib.bot` in a private window, on a device set to dark | Light. The button at the top turns it dark, and it stays dark after a reload |
| 4 | 10b | Press the Licences link at the foot of the website | A page in Arabic and English, with no old voices in it |
| 5 | 11 | Look at the browser tab, the header, the footer and the sign-in page | The charcoal logo with white eyes, no green logo |
| 6 | 11 | Sign out and in with a code by email | The email has the new logo |
| 7 | 9 | Admin panel, «النموذج المجاني» | Muse Ember 1.1 Free in use, and a list to choose from |

## 2. Windows: with the 2026.1229.1 installer

**Passed: the owner said so on 2026-12-29.** That version was never made public; 2026.1229.2 takes its place.

| Test | Item | Do this | You should see |
|---|---|---|---|
| 8 | 11 | Install, then look at the desktop icon, the taskbar and the opening screen | The new logo. Settings › About says 2026.1229.1 |
| 9 | 4 | Settings › Appearance | No Labib theme. Mono is first (on the right in Arabic) |
| 10 | 4 | Choose Orange theme, then open a chat | Your messages, links and buttons are orange. Try light and dark |
| 11 | 6 | Look at the computer or cloud button in the side rail | No dot |
| 12 | 8 | Settings › Engines, OpenCode, sign in with OpenCode Go | The row shows the account and stops asking you to log in |
| 13 | 8 | Close Labib and open it again | Still signed in |
| 14 | 8 | OpenCode › Accounts, add a second account, then move an agent to it | Both accounts, with the agents on each. Old chats still open |
| 15 | 7 | Look at the usage rings in the side rail, make the window short, restart | The same rings in the same order |
| 16 | 7 | Settings › Usage › In the side rail, turn one off | Only that ring goes |
| 17 | 7 | Look at OpenCode's ring | Numbers with OpenCode Go. Without it, an empty ring that says "No plan limits" |
| 18 | 9 | Make a new agent with no account and send it a message | It answers on Muse Ember 1.1 Free |
| 19 | 5 | Ask an agent to explain something with a chart | The chart is in the chat, not in Pages |
| 20 | 5 | Ask an agent to build you a page | It is in Pages |
| 21 | 5 | Press "Add to Pages" on the chart, then "Remove from Pages" in Pages | It comes, then goes, and stays in its chat |
| 22 | 10 | Settings › About | No "View credits" button |

## 3. After the next releases

| Test | Item | Do this | You should see |
|---|---|---|---|
| 23 | 2 | Phone, in Arabic: the agents list | The gold star at the top right of the face. Then the same in English |
| 24 | 4, 11 | Phone: the icon, the opening screen, the colours | The new logo and light Mono |
| 25 | 6 | Phone: the cloud button | No dot |
| 26 | 10b | Phone: speak a message | Your words are written |
| 27 | 8 | Cloud computer: tests 12 to 14 again | The same as on Windows |
| 28 | 5, 9 | Cloud computer: tests 18 to 21 again | The same as on Windows |

## 4. Windows: with the 2026.1229.2 installer

Tests 32 and 33 need the cloud computer updated and the website published first.

| Test | Do this | You should see |
|---|---|---|
| 29 | Settings › Appearance, choose the dark look | A warm grey, not black. In Arabic, Mono is «أحادي» and Ivory is «كريمي» |
| 30 | Open the Dashboard | A list of dashboards. Ask for a new one in the chat box; it opens in its own tab when ready |
| 31 | Right click a page, then a dashboard | A menu with Share and Delete. Delete asks first |
| 32 | Share a page with a password, open its link in a private window | It asks for the password, then shows the page |
| 33 | Share a dashboard the same way, then delete it | The link shows live numbers, then stops working |
| 34 | Look at the chat box in Pages, Dashboard and Workflows | Each says what it does. With a workflow open, it says Edit, not Build |

## 5. With version 2026.1229.3 (Android 0.2.10)

| Test | Do this | You should see |
|---|---|---|
| 35 | Settings › Appearance, choose each theme and look at your messages | A cool colour with white words. Mono is a lighter black |
| 36 | Make a new agent and look at its chat before you write | The usual button beside the microphone, not a black square |
| 37 | Open a team's chat | Every message between the agents is open under its title |
| 38 | On `labib.bot`, press a team, then «توظيف الفريق» | Labib opens on that team in the Marketplace |
| 39 | The same on a device without Labib | The page says Labib didn't open, and offers the download |
| 40 | Phone: tests 35 and 36 again | The same as on the computer |

## 6. With version 2026.1231.2 (Android 0.2.12)

| Test | Do this | You should see |
|---|---|---|
| 41 | Press Jadawel in the side bar, then connect | It connects without permission questions, and says so |
| 42 | Ask an agent for a new app for your clinic | A card with two or three first screens. Pick one |
| 43 | Wait until the agent says it is ready, then open it | The app opens inside Labib in the look you picked |
| 44 | On Jadawel's page, ask for a change in the box | The open app changes while you watch |
| 45 | Phone: open the same chat | The card shows the ideas in words, and choosing works |

## 7. With version 2027.101.1 (Android 0.2.13)

| Test | Do this | You should see |
|---|---|---|
| 46 | Settings › Computer use: turn on "Let your agents use this computer", then press Check now | It says your computer answered |
| 47 | Ask an agent to open Notepad and write a line | It asks to use your computer. After you allow it, a bar with its name shows at the top of the screen |
| 48 | While it works, press Stop on the bar | The agent stops and says so |
| 49 | Ask it again in the same chat | It asks for your permission again |
| 50 | Close Labib on the computer, then ask from the phone or the web | The agent says your computer can't be reached |
| 51 | Ask an agent, in one message, to open a website, type in its search box and press search | The page opens at the right address, and the whole job takes far less time than before |
| 52 | Make a new team with three agents | A section with the team's name shows in the sidebar with the three agents under it. The team's chat stays outside it |
| 53 | On the cloud computer, open a chat and press the screen button at the top | You see your cloud computer live |

## 8. With version 2027.102.1 (Android 0.2.14)

| Test | Do this | You should see |
|---|---|---|
| 54 | Ask an agent for something with three steps | The answer appears word by word, with one line that says what it is doing now |
| 55 | Ask any agent "what do I have today?" | It answers from My tasks: what is due, what is late, what to start with |
| 56 | Ask for a quotation as a Word file, with 15% VAT | A clean Word file with the right total, ready to send |
| 57 | Open Settings | Four short groups, and the rest under Advanced |
| 58 | Search for a file by its name | The file is in the results and opens |
| 59 | On the cloud computer, ask an agent to make a small text file and send it to you | The file arrives at the first try |

## 9. With version 2027.102.2 (Android 0.2.16)

| Test | Do this | You should see |
|---|---|---|
| 60 | On `labib.bot/pricing`, press «أفراد», then «أعمال» | The plans, prices and the line above them change with your choice |
| 61 | Under «أعمال», choose 6 people, then press «إنشاء الفريق» | Labib opens in the browser on the business plans, with 6 people already chosen |
| 62 | Phone, signed out: press start, sign in with Google or an email code | The plans page opens by itself |
| 63 | Phone: choose «أعمال» and press the button without a company name | It asks for the name and opens its field |
| 64 | Ask an agent for something that takes a while | Its face moves while it thinks, works and writes. No count of seconds |
| 65 | Open the admin page on `labib.bot` | What can't wait is first, and going back keeps your place |
