# apezzi — specification

Two people keep their shared expenses in one ledger and see who owes whom. For now it is entered on one phone, which keeps the data and works offline; [TODO.md](TODO.md) has what comes next.

## First start

Two different names, and which of them this phone belongs to. No login, no sample data. Both can be changed in the settings.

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
| Date | today | a calendar day, unaffected by time zones |
| Split | half and half | or exact amounts |

- **Half and half:** the payer bears an odd cent. Of 10.01 € paid by Robin, Robin bears 5.01 € and Sam 5.00 €.
- **Exact amounts:** typing one share replaces it and fills in the other, so that both always add up to the amount. Clearing it brings back the share from before.
- **Unclear amounts are refused**, not guessed: `1.234` could be a thousand or one and a bit. `1.234,56` and `1,234.56` are clear.
- Every field can be edited later. Deleting asks first.

## Settling up

Records a payment of the whole open balance, today, after asking. It appears among the entries and can be deleted, which asks too, but not edited.

## Starting balance

What one owed the other before the first entry. Set and corrected in the settings; empty or zero means none. Nobody is preselected as the one who owes, and the balance that home will show appears before saving.

## Export

Writes everything except deleted entries to `apezzi-<date>.json`: through the share sheet, or as a download where there is none or it refuses JSON, as Chrome on Android does.

## Saving and failures

Only the button saves. Enter, or the keyboard's done key, closes the keyboard.

A failed save shows an error, keeps what was entered and can be tried again.

## Everywhere

- Phones only, dark only, icons instead of text; names, amounts and dates are text in the phone's notation.
- Euro only, always two decimals, the sign behind: `12.50 €`.

## Left out

Groups and more than two people, personal expenses, other currencies, recurring expenses, receipts, statistics, notifications, imports.
