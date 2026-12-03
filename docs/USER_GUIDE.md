# Pass tracker: user guide

Pass tracker keeps track of the multi-entry climbing passes your group shares:
who bought them, who used them, how many are left, when they expire, and who
owes whom.

The pictures in this guide use a made-up group.

## Before you start: the link is the key

There are no accounts or passwords. Your group has one long link. **Anyone who
has the link can see everything and can add, change or delete entries.** Only
share it with the people in your group, and treat it like a house key.

The app also cannot tell who is making a change. It trusts whoever opens the
link.

## Opening the group and picking your name

1. Open the group link on your phone.
2. The first time, you are asked **Who are you?** Tap your name.

Your phone remembers the choice. It decides what "my passes" means on Home and
who is filled in by default on forms. To switch, tap **Viewing as …** at the
top of Home. Picking a name is a convenience, not a login: you can still log
entries for other people.

### Putting it on your home screen

You can install Pass tracker so it opens like an app, full screen from its own
icon. Open the group link first, then:

- **iPhone**: in Safari, tap **Share**, then **Add to Home Screen**.
- **Android**: in Chrome, tap the menu, then **Install app** (or **Add to Home
  screen**).

The app remembers the last group opened on that device and goes straight back
to it. On an iPhone the installed app keeps its own memory, separate from
Safari, so the first time you open it you may land on the start page: paste
the group link under **Open a group link** once, and it is remembered from
then on.

The app needs an internet connection to show and save entries.

### More than one group, or a shared phone

**Settings → Switch group or start a new one** opens the start page. It lists
the groups this device has opened, lets you paste another group's link, or
start a new group. **Remove** only takes a group off that device's list; the
group and its entries are not deleted. Use it on a phone that isn't yours,
because the list gives whoever holds the phone a way back into the group.

## Home: your passes

![Home](images/1-home.png)

- **You are owed / You owe**: your totals across everyone, and with whom. If
  your group uses more than one currency, each currency has its own line
  (for example S$34.90 and RM 45.00); they are never added together.
  "plus 1 pass not priced yet" means there is also a pass whose cost can't be
  worked out yet (see [Price not set](#price-not-set)).
- **Expiring soon**: your batches of passes that expire within 90 days.
- **Balances**: for each gym, how many of your passes are left out of all you
  have bought there, and the next expiry date. "Show … gyms with no passes"
  lists the rest.
- **Log a use** and **Add purchase** are the two things you will do most.

### Reading the punch card

Each gym's balance is drawn as a punch card, with one hole for every pass you
have bought there:

- **Empty holes** are passes that have been **used**.
- **Solid holes**, in the gym's colour, are passes you still have **left**.
- A hole with a **line through it** is a pass that **expired unused**.

The numbers above the holes ("7 of 10 left") say the same thing. A card with
more than 150 passes shows a bar instead of holes.

Every gym has its own colour, used wherever that gym appears. The app picks
the colours; to choose one yourself, see [Settings](#settings).

## Logging a use

Tap **Log a use** whenever passes are used.

![Log a use](images/2-log-use.png)

1. **Gym** and **Outlet**: where you climbed.
2. **Whose pass**: only people who have passes at that gym are shown, with how
   many each has left. The person chosen is shown with their punch card; the
   holes ringed in orange are the passes this use will take.
3. **Who climbed**: the person who used the pass, or **Outside the group**
   (see below).
4. **Passes**: how many (use − and +).
5. **Date**: today unless you change it.
6. **Comment (optional)**: a short note about this use.

The form starts from your last entry, so often you only need to check it and
save.

**Using someone else's pass.** Choose their name under *Whose pass* and yours
under *Who climbed*. The note at the bottom tells you what that means, for
example "Ben will owe Ana S$34.90 for these 2 passes." Saving adds that amount
to what is owed. If the owner uses their own pass, nobody owes anything.

**A pass sold or given to someone who isn't in the group.** Choose the owner
under *Whose pass* and **Outside the group** under *Who climbed*. The pass
comes off the owner's balance and nobody in the group owes anything for it.
Say what happened in the comment, for example "Sold to a friend".

**Comments.** Type anything up to 200 characters, or tap **Sold**, **Gifted**
or **Guest** to start from one of those and then add to it. A comment is only
a note: it never changes how many passes are left or what anyone owes. If a
pass was sold, the app does not record the money from the sale; put the amount
in the comment if you want a record of it. Comments show under the entry in
History and can be changed or removed there.

**Not enough passes.** If the owner does not have enough passes on that date,
the note explains why and Save is switched off. Lower the count, pick another
person's pass, or add a purchase first. The same happens if you date a use
before the passes were bought, or after they expired.

**Buying and using on the same visit.** If nobody has passes at that gym, or
someone buys new ones at the counter, tap **New purchase: buy passes and use
them now**. Fill in the purchase and save; you come back to the use form with
the buyer already selected under *Whose pass*.

## Adding a purchase

Tap **Add purchase** when someone buys a batch of passes.

![Add purchase](images/3-add-purchase.png)

1. **Gym** and **Bought at** (the outlet).
2. **Paid by**: this person owns the passes.
3. **Number of passes** and **Total paid**. The app shows the price per pass;
   that is what others repay when they use one.
4. **Bought on** and **Expires on**. If the gym has a default validity, the
   expiry is filled in for you; change it if this batch is different.

You may leave **Total paid** or **Expires on** blank if you don't know them
yet, and fill them in later from History.

**Total paid is in the gym's currency.** The label shows which: "Total paid
(S$)" for a gym on the group's currency, "Total paid (RM)" for a gym set to
Malaysian ringgit, and so on. Picking a different gym switches it. For a
currency with no cents (Japanese yen, Korean won, Indonesian rupiah,
Vietnamese dong) enter a whole amount such as 15000; the app will not accept
a decimal point. See [More than one currency](#more-than-one-currency).

## How expiry works

- Each purchase is a separate batch with its own expiry date.
- When a pass is used, it comes from the owner's batch that **expires
  soonest**. Batches with no expiry date are used last.
- A batch can still be used on its expiry date. From the next day, any passes
  left in it are **lost to the owner**: they disappear from the balance, and
  nobody else is charged for them. Home shows them as "expired unused".

## Group overview

From Home, tap **Group overview** to see every gym: total passes left out of
total bought, and how the remaining passes split between people. Each gym is
one punch card with everyone's passes together.

![Group overview](images/7-group-overview.png)

## Money: who owes whom

- Every time someone uses a pass that belongs to someone else, they owe the
  owner the per-pass price of the batch it came from (total paid ÷ number of
  passes).
- Amounts are **netted per pair**. If Ana owes Ben S$20 and Ben owes Ana S$5,
  the app shows only "Ana owes Ben S$15".
- Fractions of a cent are kept while adding up; only the final figure for each
  pair is rounded to the cent (or to the whole unit, for a currency with no
  cents).
- Each currency is kept on its own. See
  [More than one currency](#more-than-one-currency).

### Settle up

![Settle up](images/5-settle-up.png)

**Outstanding** lists each pair with money between them and how the figure was
reached. When someone pays, tap **Record repayment**, check who paid whom and
the amount, and save. Paying part of what is owed is fine; the rest stays
outstanding. If someone pays more than they owed, the difference shows as owed
back to them.

**Recent repayments** are listed below. Tap one to correct or delete it.

Pass tracker only records repayments. It does not move money; pay each other
however you normally do.

### Price not set

A purchase saved without a total has no per-pass price. If someone else uses a
pass from it, the app knows a pass is owed but not how much. It shows the
number of passes and "Price not set for this batch" instead of an amount.

To fix it, tap **Set batch price** on Settle up (or open the purchase from
History), enter the total paid, and save. The amount owed is worked out
straight away.

Purchases brought over from the old spreadsheet have no price or expiry
unless someone adds them.

### More than one currency

A group has one **main currency**, chosen when the group is created
(Singapore dollars unless you pick another). Every gym uses it, unless you
give a gym its **own currency**, which is what you do for a gym abroad. Every
purchase at a gym is in that gym's currency.

**Nothing is ever converted.** There are no exchange rates anywhere in the
app. What people owe is kept separately for each currency:

- A pair of people can have one amount per currency, for example "Ben owes
  Ana S$34.90" and "Ben owes Ana RM 25.00". Settle up shows these as separate
  entries, and Home lists one amount per currency.
- Netting only happens **within** a currency. If Ben owes Ana S$20 and Ana
  owes Ben RM 45, both stay as they are; neither cancels the other.
- A repayment is recorded in **one** currency and only reduces what is owed in
  that currency. **Record repayment** opens in the currency of the entry you
  tapped. The **Currency** choice on the form lists the currencies your group
  uses (the main one and each gym's own); it only appears when there is more
  than one.

![Settle up with two currencies and a repayment in ringgit](images/8-settle-two-currencies.png)

In the picture, Ben repaid RM 20.00, so only the ringgit amount went down.

**Giving an overseas gym its own currency.** In Settings, tap the gym (or
**Add a gym**), choose the currency under **Currency**, and save. "Group
currency" means the gym follows the group's main currency.

**The currencies you can choose** are SGD, MYR, USD, EUR, GBP, AUD, NZD, CAD,
HKD, CNY, TWD, THB, PHP, INR and CHF, and four with no cents: JPY, KRW, IDR
and VND. Amounts are shown with a symbol that says which currency it is, such
as S$, RM, US$, A$, HK$, NT$, CN¥ or JP¥.

**Why a currency can become locked.** The app stores an amount as a number;
the currency comes from the gym (or the group). Changing the currency later
would turn S$174.50 into RM 174.50 without anyone noticing, and change what
people owe. So:

- A **gym's currency is locked** once that gym has a purchase with a price.
- The **group's main currency is locked** once there is a priced purchase at a
  gym that uses the main currency, or a repayment recorded in the main
  currency.
- A **purchase with a price can't be moved to a gym that uses another
  currency.** When editing a purchase, switching the gym to one in a different
  currency shows a message and Save does nothing. Clear the price and save,
  then open the purchase again and enter the price in the new currency. A
  purchase with no price can be moved freely.

The form says so when this has happened. Set currencies before entering
prices. If a gym really was entered in the wrong currency, either add a new
gym with the right one, or clear the prices on that gym's purchases in
History, change the currency, and enter the prices again.

History and the CSV export show each amount in its own currency.

## Plan: climbing history

![Plan: a month calendar with a dot for each gym climbed](images/9-plan.png)

The **Plan** tab is a calendar of the days your group climbed. **For now it
shows past climbing only**, taken from the uses already logged. Planning a
session ahead of time is coming later; there is nothing to add or join here
yet.

- Weeks start on Monday. **‹** and **›** move a month back or forward, and
  **Back to this month** returns to today. Today has a ring round it; the day
  you have chosen is filled in. The grey days at the start and end belong to
  the months either side.
- Under a day there is **one dot per gym climbed that day**, in the gym's
  colour. If more gyms were climbed than fit, you see the first two and
  "+2" for the rest. Any logged use counts, including one by someone outside
  the group. Buying passes does not.
- **Tap a day** to see it underneath: one card per gym and outlet, marked
  **CLIMBED**, with who climbed and how many passes they used. Tap a card to
  open that entry and correct it. If the card covers more than one entry it
  opens History instead.
- **Last climbed** lists every gym the group has climbed at, with the date of
  the most recent visit and how long ago that was, most recent first.
- The **Everyone** filter at the top narrows all of this to one person: only
  the days, gyms and visits where that person was the one climbing (whoever's
  pass it was).

The calendar goes by the date written on each use, so everyone sees a visit
on the same day wherever they are.

## History: checking and correcting entries

![History](images/4-history.png)

History lists every use and purchase, newest first, grouped by month. Use the
three filters at the top to narrow it by person, gym, or type. The bar at the
start of each entry is the gym's colour. Purchases are labelled **PURCHASE**,
and carry a **PRICE NOT SET** or **EXPIRY NOT SET** label when one of those is
missing. A use with a comment shows
it in quotes underneath; choose **Uses with a comment** in the type filter to
see only those, for example to find every pass that was sold.

Tap any entry to **edit** it or **delete** it. Nothing is locked in: balances
and amounts owed are always worked out again from what is in History, so a
correction takes effect everywhere at once.

If a use is marked "more than were available", it was logged for more passes
than the owner had on that date. Check the date and count, or add the missing
purchase.

## Settings

![Settings](images/6-settings.png)

- **Members**: tap **Add member** to add someone. Tap a name to rename them or
  to deactivate them. Deactivated people no longer appear in the pickers, but
  their history and anything owed stay. You can reactivate them the same way.
- **Gyms**: tap a gym to change its name, its outlets, or its **default
  validity** (how many days a new batch lasts, used to fill in the expiry date
  on new purchases). Tap **Add a gym** for a new one. A gym or outlet that
  already has entries can't be deleted.
- **Gym colour**: each gym has a colour, shown as a dot beside its name here
  and used for its punch card, its button on the forms and its entries in
  History. It starts on **Automatic**: the app gives every gym a different
  colour, and the form tells you which one that is. To change it, tap the gym,
  tap one of the twelve colours under **Colour**, and save. Tap **Automatic**
  to hand the choice back to the app. The colour is the same for everyone in
  the group, and is only for telling gyms apart.
- **Share link**: tap **Copy link** to send the group link to someone. See the
  warning at the top of this guide.
- **Gym currency**: under **Currency** on the same form. Leave it on **Group
  currency** for a local gym, or choose the currency an overseas gym charges.
  A gym with its own currency shows the code (for example MYR) in the gym
  list. It locks once the gym has a purchase with a price; see
  [More than one currency](#more-than-one-currency).
- **Currency** (under **Group**): the group's main currency. Choose another
  from the list to change it. It shows **LOCKED** once prices or repayments
  have been recorded in it, and can't be changed after that.
- **Appearance** (under **This device**): choose **System**, **Light** or
  **Dark**. System follows your phone or computer's own light/dark setting and
  is the default. The choice is remembered on that device only, so everyone in
  the group can pick their own.
- **Export everything as CSV**: downloads all purchases, uses and repayments
  as one file you can open in a spreadsheet, for your own backup.

## Starting a new group

Open the app's start page (the address without `/g/…`), enter a group name and
the people in it, choose the group's **Main currency** (Singapore dollars
unless you change it; it is what your passes are usually paid in), and tap
**Create group**. You are shown the group's link:
copy it and send it to the others. Keep it somewhere safe. There is no way to
look it up again if everyone loses it.

## Current limits

- Anyone with the link can view and edit everything. There are no individual
  logins yet.
- The app does not record who made a change.
- Amounts in different currencies are never converted or added together, and
  a currency can't be changed once prices are recorded in it.
- You need an internet connection to see or save entries.
- The Plan calendar shows past climbing only. Planning sessions ahead is
  coming later.
