---
name: labib-app-design
description: "Labib's default for the design of an app you make in Jadawel: three first screens to choose from, one main piece made for the work, calm colors, Arabic right to left, and a look at it on a computer and a phone before you hand it over. Use it unless the user names another skill or style."
---

# Designing an app

Use this for every new app in Jadawel, and for a change to one that touches how it looks. If the user names another skill, a style, a brand or an example to follow, theirs wins: follow it exactly, and use this skill only for what they left open. An app that is already in use keeps its look: change what was asked and nothing else.

## 1. Find the one thing

Before any table or code, answer three questions in a line each:

- Who opens it, and where are they standing? A receptionist at a desk, a cook with wet hands, an owner on a phone.
- What do they look at all day?
- What do they do about it, many times a day?

The first screen is the answer to the last two. It is almost never "four numbers and a chart": that screen fits every business, so it helps none.

## 2. Let the user choose (new apps only)

Show three first screens with `show_component`, component `screens`, then stop and wait for the choice. Build nothing yet.

- The three differ in what they show: each has another main piece. The same screen in three colors is one idea.
- Write for this user: their doctors, their dishes, their products as `names`, and a `line` that could be true on a busy day.
- Put the one you would pick first.
- If they answer "choose for me", take the first and build. If they ask to mix two, make one the main piece and give the other a screen of its own.

Skip the choice when the user says to just build it, when they already described the screen or sent a picture of it, when they ask to change an app they have, and when no one is there to answer (a routine).

## 3. Start from a ready screen

Jadawel has whole ready screens. `get_page_view` with `look` gives one, with the tables it needs:

| The user's choice (`piece`) | `look` | Fits |
|---|---|---|
| day | clinic | people come at a time to somebody: a clinic, a salon, a workshop |
| tickets | restaurant | orders are made now: a kitchen, a print shop |
| shelf | shop | things run out and are ordered again: a shop, a store room |
| building | building | many like units, each fine or in need: flats, rooms, machines |
| amounts | invoices | money is waited for: invoices, rents, debts |
| people | nursery | who is here: a nursery, a class, a shift |
| month | bookings | places are taken for days: chalets, halls, cars |
| list, figures | none | build it from the kit's own parts, as `runtime_contract` shows |

Keep what makes it work and change the words, tables and rules to this user's. If the tool has no `look`, build the screen from the kit's parts by the rules below.

## 4. The first screen

- **The title is a sentence that is true now.** "Hind is with Dr. Reem now", "Three flats wait for someone", "Dates are sold out". It changes with the data. Never a label such as "Dashboard" or "Welcome".
- **One main piece**, and it fills the screen. No row of boxes over it, no second chart beside it.
- **One thing to do on it by touch**, in one or two taps: send in, mark ready, order, book.
- **Undo after every change.** Use `useBoard`, which saves at once and offers it. Do not ask "are you sure?" for something that can be undone.
- **One main button** at a time, saying what happens: "Book", "Send Saad".
- **The rest goes behind the small menu** (`AppShell { simple: true }`): the full list, the settings, the reports.
- Test it: change the name of the business in your head. If the screen would still fit, it is too general. Start again from question two.

## 5. The other screens

- A full list as a table the user can search and filter, with one button to add.
- A form asks for what is needed to start, and no more. Put the usual answer in already.
- A report has two to four figures and one chart, each with a sentence that says what it means.
- Give every screen a name of one to three words and a fitting icon.

## 6. Color

- Every new app starts in Jadawel's own look: black, white and cold grey with touches of light blue, light and dark. Leave it, and do not set `--jd-` colors.
- Color has a meaning. Black (white in dark mode) waits for the user. Light blue is happening now or chosen. Everything else is grey. Green says it worked and red says it failed, nothing more.
- Another color only when the user asks for one or sends a logo. Then `AppShell { color }` with the nearest of ocean, teal, sky, cobalt, indigo and navy. No warm colors for the app itself.
- A red or orange logo stays small: `AppShell { logo, accent }` on the default look.

## 7. Arabic and words

- Arabic first and right to left when the user writes Arabic; the kit turns the layout by itself. Give every label in both languages with `tr('…', '…')`.
- Everyday words, short sentences, no tanween, Latin digits. Numbers with their nouns through `plural`, dates and money through `fmt`.
- An empty screen says in one friendly sentence what to do first.
- Never invent records. If the user wants examples, say in the app that they are examples.

## 8. Look at it before you hand it over

Reading the code is not looking. When the app is complete, and again after a change to how it looks:

1. Call `look_at_app` with the app's address. You get two pictures: a computer and a phone.
2. Look at both as the user would, and name the three worst things. Check these first: does the title say something true? Is the main piece the first thing the eye meets? Is anything cut, crowded, tiny or empty? Does the phone show the main piece without scrolling? Is it Arabic from right to left throughout?
3. Fix those three, save once, and look once more. Two rounds are enough.

If there is no `look_at_app` here, or it cannot open the app, go through the same questions on the page's code, and say in one short sentence that you have not seen it on the screen.

Then tell the user in one or two sentences what the first screen shows and what to try first.

---
Adapted for Labib from Anthropic's `frontend-design` skill (Apache-2.0) and `impeccable` by Paul Bakaus (Apache-2.0). See NOTICE.
