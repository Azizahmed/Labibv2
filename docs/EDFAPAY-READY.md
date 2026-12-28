# EdfaPay: what is left before real payments

Written 2026-12-25 from the code (`labib/server/src/adapters/payment/edfapay.ts`, `src/config.ts`) and the live settings.
The code for checkout, renewals, upgrades, refunds and lost webhooks is built and tested against a fake payment service.
It has never talked to the real EdfaPay. The live server uses test payments (`PAYMENT_PROVIDER=fake`).

## 1. Ask EdfaPay (before anything is switched on)

1. Is recurring payment with a saved card (card token) enabled for our merchant account?
2. In the recurring charge, what goes in `transactionId`: a new id of ours, or the transaction that saved the card?
3. Which address is right for it: `/api/v1/payment-gateway/recurring` or `/api/v2/payment-gateway/recurring`?
4. Does a recurring charge send a webhook, and does it carry the order id we sent (`order.number`)?
5. Can `filterTransaction` be asked by `orderId`, and does it list payments made on the hosted page, with the same transaction id as the webhook?
6. Do they send the customer the VAT invoice? Is there an address or id for it that we can link to?
7. Is there a test mode with test cards, and does it have its own key and address?

Answers 2 to 5 may need a small change in `edfapay.ts`.

## 2. The owner does

1. In EdfaPay's dashboard, Configuration, Webhook: the address `https://run.labib.bot/v1/webhooks/edfapay`, a secret, and transaction events.
2. Gives the API key and that secret in a private box, never in a chat.
3. Has the terms, refund and privacy pages checked, with the new company's details in them.

## 3. We do, in this order

1. Back up the database.
2. Give the owner's own account a free plan in the admin console. Its Pro plan was started with a test payment, so its card can't be charged for real and its renewal would fail.
   Look at every other plan started with a test payment in the same way.
3. On `labib-api` in CranL, all in one change: `PAYMENT_PROVIDER=edfapay`, `EDFAPAY_API_KEY`, `EDFAPAY_WEBHOOK_SECRET`, `NODE_ENV=production`, and remove `TEST_CHECKOUT_EMAILS`.
   With `NODE_ENV=production` the server refuses to start with any test setting left, so try the same settings on a copy first.
4. Check that the server starts, signing in works, and the old test payment pages are gone.

## 4. One real test, with the owner's card

| Step | What must happen |
|---|---|
| Buy the cheapest plan | The plan starts, the card is kept, one email |
| Look the order up in EdfaPay's list | It is there under our order id, with the webhook's transaction id |
| Charge the saved card once (an upgrade does that) | Paid once, and the webhook has our order id |
| Refund the upgrade | The money goes back, the plan goes on |
| Refund the first payment in full | The plan ends, the files are kept 60 days, one email |
| Let a renewal come due on a second account | Charged once, not twice |

If a step fails, `PAYMENT_PROVIDER` doesn't go back to `fake` while real plans exist: new sales are closed until it is put right.
