# apezzi — specification

Two people keep their shared expenses in one ledger and see who owes whom. Each phone keeps all of it and works offline; once shared, what one phone enters appears on the other.

## First start

The app's icon and name, then two different names, and which of them this phone belongs to: a person with a check mark is the sign for me, everywhere. No login, no sample data. Both can be changed in the settings. The same name twice shows `Robin = Robin`.

Below that a field for the link from the other phone, see [Sharing](#sharing).

On an iPhone the installed app keeps its data apart from Safari's, so install it before entering anything.

## Home

From top to bottom:

1. **Balance:** `Robin +8.30 €` above `Sam −8.30 €` means that Sam owes Robin; I come first. A check mark at zero. An arrow is kept for payments, so that owing and paying never look the same. Beside it the button to settle up.
2. **Entry form**, always open.
3. **Entries**, newest first, grouped by day. An expense shows category, note, who paid, the amount and what it changes for me. Tapping an entry opens it. The starting balance, if any, comes last.

## Expense

| Field | Default | Notes |
|---|---|---|
| Amount | – | above zero; comma or point as decimal sign |
| Category | groceries | one of a fixed list, `src/app/ledger/categories.ts` |
| Note | empty | up to 200 characters |
| Paid by | me | |
| Date | today | a calendar day, unaffected by time zones; an entry saved later keeps the day it was typed |
| Split | half and half | or exact amounts |

- **Half and half:** the payer bears an odd cent. Of 10.01 € paid by Robin, Robin bears 5.01 € and Sam 5.00 €.
- **Exact amounts:** typing one share replaces it and fills in the other, so that both always add up to the amount. Clearing it brings back the share from before.
- **A share typed before the amount** counts once the amount is there. If it is larger, `12.00 € > 10.00 €` says why saving is blocked.
- **Changing the total after the shares** blocks saving, also when editing, and shows `12.00 € + 48.00 € ≠ 70.00 €` until a share is typed again. Otherwise one person would get the whole difference unnoticed.
- **Unclear amounts are refused**, not guessed: `1.234` could be a thousand or one and a bit, so `1.23 € / 1,234.00 € ?` appears. `12 40` is refused too. `1.234,56`, `1,234.56` and `1 234,56` are clear, and a pasted `€` does no harm.
- Every field can be edited later. Deleting asks first.

## Settling up

Records a payment of the whole open balance, today, after asking. It appears among the entries and can be deleted, which asks too, but not edited.

If both phones settle before they know of the other's payment, one payment is kept: the one that reached the server first. If the phones saw different balances, what that payment doesn't cover is open again and shows on home.

## Starting balance

What one owed the other before the first entry. Set and corrected in the settings; empty or zero means none. Nobody is preselected as the one who owes, and the balance that home will show appears before saving.

## Sharing

- **Share:** a button in the settings hands a private link to the share sheet, or copies it where there is none. From then on the phone syncs. The button always gives the same link. Whoever has it can read and change everything, and it can't be revoked. A browser that opened it may keep it in its history; pasting avoids that.
- **Join:** open the link, or paste it on the first start screen or in the settings. An iPhone's installed app needs the pasting, as links open in Safari. The names appear; tapping one's own takes over the shared ledger, names and starting balance.
- **Replacing:** joining a ledger deletes what is on the phone. If that is more than names, it asks first and shows the number of entries on both sides and the balance here.
- **Both have shared:** if each followed the other's link, they would swap ledgers and never meet. So one of the two, the same on both phones, is told instead that the other should come to it, and offers its own link again. It can't join, only close this. The other joins as usual.
- **Another window open while joining:** what is typed there stays. A chosen person becomes who has the same place in the shared ledger, me or the other. Nothing is saved for people who are gone.
- **Timing:** changes arrive within about 5 seconds while both phones have the app open, otherwise when it is next opened.
- **Both changed the same entry:** changes to different fields are both kept. Of two changes to the same field, or to amount, split and payer, the first to reach the server wins. An edit wins against a deletion made without knowing of it.
- **A form being filled in** is never changed by what arrives. If its expense was deleted on the other phone, it says so and can't be saved.
- **Sign** between home and settings, only when something is off: a cloud with the number of changes that wait for a connection; a pulled plug when there is no connection; an arrow when the other phone has a newer version of the app; a red triangle when the phones can't be made to match.
- **Refused links:** damaged ones, and those that name another server than the app's own; the field says which it is.
- Records are encrypted on the phones. The server sees their number, size and times, not their content.
- A site without the server, such as GitHub Pages, shows none of this.

## Export

Writes everything except deleted entries and the private link to `apezzi-<date>.json`: through the share sheet, or as a download where there is none or it refuses JSON, as Chrome on Android does.

## Saving and failures

Only the button saves. Enter, or the keyboard's done key, closes the keyboard.

A failed save shows an error, keeps what was entered and can be tried again.

What is typed into the entry form on home stays on this phone until it is saved, also when home is left or the app is closed, whereas an edit, names or a starting balance left without saving are dropped. Without an amount, a note or a share there is nothing to keep: payer, date, category and split are the defaults again.

## Version

The settings show when the app was built. The button beside it looks for a newer version and answers with a check mark if there is none, or a pulled plug if the check failed. An update that the app fetched by itself is offered at once.

## Everywhere

- Phones only, dark only, icons instead of text; names, amounts and dates are text in the phone's notation.
- Euro only, always two decimals, the sign behind: `12.50 €`.

## Left out

Groups and more than two people, personal expenses, other currencies, recurring expenses, receipts, statistics, notifications, imports.
