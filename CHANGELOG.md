# Changelog

Newest version first.

## 3.1.1 – 2026-12-25

- Fixed: the bars for money in and money left were empty in the month report after the redesign. A new test stops colours that are used but no longer defined.

## 3.1.0 – 2026-12-25

- The colours of the bills can be chosen in the settings: Klara, Pastell, Neon or Dova. A test makes sure that the text can be read on every colour.

## 3.0.1 – 2026-12-25

- Fixed: a short name and its amount could end up on two lines although there was room for both on one.

## 3.0.0 – 2026-12-25

- A new look from the ground up, with one idea: colour means left to pay. A bill that has to be paid is a ticket in the colour of its category. When it is ticked off the colour drains away, and its page gets a stamp.
- The start page leads with what is left, in very large numbers, and a strip with one piece per bill, as wide as the bill is big. Paid bills are listed there too.
- Everything around the bills is black and white with narrow numbers (Big Shoulders). Lists lie straight on the page instead of in boxes, green is only used for what is paid, and the menu is a plain bar.
- The light theme follows the same idea. New app icon.
- Long names and large amounts have room on narrow phones.
- Nothing about what is saved has changed.

## 2.13.1 – 2026-12-25

- Fixed: on the first day of a month, such as payday, the search counted shared bills in full instead of only your part.

## 2.13.0 – 2026-12-25

- A salary that varies: when it has arrived, the start page asks what it became, so that the plan and the forecast use the real amount instead of a guess.
- The page of an income no longer talks about price.

## 2.12.0 – 2026-12-25

- Unlock with a face or a finger instead of typing the code, on phones that can. The phone does the checking and keeps the key; the app only hears yes or no. The code always works too.

## 2.11.1 – 2026-12-25

- Fixed: on phones the keyboard covered the bottom of a sheet, with the save button and sometimes the field being typed in. Sheets now keep to the part of the screen that can be seen.

## 2.11.0 – 2026-12-25

- Free trials: say what it is, until when it is free and what it costs after that. The app counts the days, puts a reminder in the calendar and asks "keep it or cancel?" during the last week.
- A price that is known to change can be entered in advance, such as a rent increase from 1 February or a campaign price that ends. Forecast, months and yearly cost follow, and the app says so before it happens.
- The budget page lists everyday categories first, and the ones used most at the top.

## 2.10.0 – 2026-12-25

- The search answers questions: "mat i november", "obetalda", "över 500 kr i höst", "när betalade jag hyran", "Willys i år". It shows the sum, the average per month and a chart, and tapping a month asks about that month.
- It understands endings and spelling mistakes, times such as "senaste två veckorna", and amounts, OCR and giro numbers. When it has to guess, it says so.
- It also finds pages and settings, savings goals and loans.
- Search is on the start page too.
- New tests: the answers must equal the numbers on the analysis page, and 4,000 random questions must not break it.

## 2.9.0 – 2026-12-25

- Reminders are put in the phone's calendar once and then go on by themselves, instead of being added again every three months. The day-by-day list with amounts is still there.
- The app remembers which bills have been handed to the calendar. Next time only new ones are added, and it says which ones to remove there because they were changed, paused or deleted.
- The rules for when a bill comes back are checked against an independent calendar library: 72 rhythms, six years each.
- Fixed: "1 räkningar", "1 dagar" and similar now follow the number.

## 2.8.0 – 2026-12-25

- A Swish code on the screen: the other person scans it and pays their part, with receiver, amount and message in place. The codes are drawn by the app itself and checked against two independent readers.
- Bills can be handed over the same way. The other phone opens Bra koll, taps Skanna and points at the screen.
- Fixed: a message such as "Hyra betald" could cover a button for up to seven seconds. It now goes away as soon as something new is opened.

## 2.7.1 – 2026-12-25

- Fixed: the same days read again as another kind of file, such as first PDF and then CSV, could add a purchase twice when it had been typed in by hand or was a Swish payment.
- Fixed: when a bill had been paid in parts and then ticked off, the last payment in the bank file was added as a purchase.
- New test: 300 random economies where the bank statement is the answer. Every krona must be counted exactly once after an import, whatever was ticked, paid in parts or typed in before.
- A segment in the ring is drawn in green when its bill is ticked off.

## 2.7.0 – 2026-12-25

- The year ahead: what the bills cost month by month for the next twelve months, which month is the most expensive and which rare bills make it so.
- A termination letter for a subscription, with the right last day from the binding time and the notice period, ready to send.
- A permanent test with everything the first release saved. It opens every page with the new version and compares each record, so a release that changes what is saved cannot be published.

## 2.6.0 – 2026-12-25

- Payday plan: what the next salary has to cover, step by step. Bills until the salary after that, savings and what is left per day, compared with what a day usually costs. The start page points to it when the salary has arrived.
- Several purchases from one line of text, typed or dictated: "willys 245, kaffe 45 i går". What the app understood is shown while typing.
- Budget limits can be suggested from the last three full months, as usual or 10 or 20 percent less.
- The page Mer and the sheet behind the plus button are grids instead of long lists.

## 2.5.0 – 2026-12-25

- Month report: what came in, where it went step by step, what changed since the month before, the largest purchases, days without a purchase, raised prices and late payments. The start page points to it when a month has ended.
- Swish: shared bills and purchases have a button that opens Swish with receiver, amount and message in place, or a message to send with a link that pays you back. Bills paid with Swish open the same way.
- Search covers purchases and income too, and is also on the page Mer.

## 2.4.0 – 2026-12-25

- One bank file sets up the app. Salary and benefits are found like bills are, the balance is read from the file, and payments already made become the history of the bills that are added.
- Everyday spending in the forecast is worked out from the last two months of purchases when nothing is typed in. The page says what it counts with.
- Purchases that are in the app twice, from before 2.3.0, are found and can be removed together.

## 2.3.0 – 2026-12-25

- Account statements as PDF. Rows are found by date and amount, and the balance column proves itself by arithmetic, so it works for statements with separate columns for money in and out, for card invoices and for dates without a year.
- A bill can be paid in parts. What is left is counted everywhere, and the segment in the ring fills up.
- Saved PDF invoices can be read inside the app, and opened or shared from there.
- Fixed: a bill ticked off by hand was also added as a purchase when the bank file was read. Purchases typed in by hand were added twice in the same way. The import now lists what is already in the app.
- Fixed: a bank row was paired with a bill of the same amount even when the shop was clearly something else.
- Names from the bank are no longer in capitals, and the category in the import list is easier to change.

## 2.2.1 – 2026-12-25

- The start page opens about four times faster with several years of bills, and the forecast about twice as fast.

## 2.2.0 – 2026-12-25

- PDF invoices: choose the file from the mail and the form is filled in with sender, amount, due date, account number and OCR. The PDF is kept with the bill. Files protected against editing work too, and scanned ones are read through their QR code. Everything happens in the phone, with a reader of our own and no libraries.
- An invoice that belongs to a bill already in the app is put there instead of becoming a second bill. This goes for QR codes, pasted text and PDF files. The app always asks first.
- The sender of a pasted invoice is found by how often and how early the name appears, so a word in the small print no longer wins.

## 2.1.0 – 2026-12-25

- Payments that come back every month in the bank file become bills with one tap, all at once if you like. The app also looks among earlier purchases and shows forgotten subscriptions on the page Abonnemang.
- About 200 more Swedish shops, cafés, petrol stations and apps get the right category by themselves. They are not used when reading an invoice, where such names appear in the small print.
- The menu steps aside while setting up bills, so nothing shows between the button and the menu.
- Fixed: anyone called Max was filed as a hamburger restaurant.

## 2.0.0 – 2026-12-25

- A new look throughout. Dark by default, one colour and icon per category, a floating menu, larger figures and a new app icon. Light and automatic are still in the settings.
- The start page shows the month as a ring with one segment per bill. Tap a segment to open the bill. The ring lights up when everything is paid.
- Buttons on the start page for paying, scanning, adding a purchase and reading a bank file.
- Budgets and savings goals are round meters, and categories are shown as a ring.
- The forecast line turns red below zero.
- A loan can be linked to the bill that pays it, and shrinks when that bill is ticked off.
- Purchases can be shared, not only bills. The page Delat med andra nets everything between two people.
- Shorter dates in the lists, and a layout for phones as narrow as 320 pixels.
- Fixed: opening the example could leave the page scrolled down.

## 1.7.1 – 2026-12-25

- Pasted invoices: reads headings with the values on the row below, ignores invoice and customer numbers as amounts, understands "den 27", and no longer takes words such as "Påminnelse" for the sender. Twelve invoice layouts are now permanent tests.

## 1.7.0 – 2026-12-25

- Subscriptions: tick what you could do without and see what it saves per year.
- Buttons for things bought often when adding an expense.
- The update line stays on screen while scrolling, and the settings page gets its own update button.
- Correct ordinals for the 2nd, 21st and 22nd.
- Changing the category of a purchase can change every purchase from the same shop, and is remembered for the next bank file.

## 1.6.0 – 2026-12-25

- Tap the lower part of the slip to see how the month adds up, line by line.
- Swipe the slip sideways to change month.
- Receipts on purchases, with return date and warranty. The app warns before they run out, and everything is collected under Receipts and warranties.

## 1.5.0 – 2026-12-25

- Shared bills know who pays the invoice. When the other person does, only my part is shown, as a payment to them, and the page for shared bills nets what both owe.
- Links with shared bills turn around both the percentage and who pays.
- iPhone users get told to use the home screen icon, because Safari may clear a website's storage after a week without a visit. Other browsers get an install button.
- The browser is asked to protect the storage after the first save.
- Categories learned from bank rows can be seen and forgotten in the settings.
- Fixed: a direct debit the user had unticked was ticked again at the next start.
- Fixed: a payment made on the same day as the balance was typed in did not lower the forecast.
- Fixed: the trash was never emptied. Things are now removed for good after 90 days.

## 1.4.0 – 2026-12-25

- Bills that vary are estimated from history: last year's bill for the same month scaled by this year's level, or the mean of the last three. Guesses are marked "ca" and are never saved as real amounts without the user.
- A varying direct debit that settles itself asks afterwards what was really drawn.
- Loans count themselves down every month from the date the balance was typed in.
- A bill's page compares the latest amount with the same month a year earlier.
- Devices that are too old get an explanation instead of a blank page.

## 1.3.0 – 2026-12-25

- Quick start: tick the bills you have in a list, fill in amount and day, and add them all at once.

## 1.2.0 – 2026-12-25

- Send bills to another phone as a link. The bills are inside the part of the link that browsers never send to a server, and a shared percentage is turned around for the receiver.
- Year in review: total cost, dearest and cheapest month, raised prices, share of bills paid on time, categories.
- Spending pace: tells when a category differs clearly from the same days last month.
- The history of a bill lists dates instead of repeating the name.
- A due date moved more than 100 days is no longer lost from its new month.

## 1.1.0 – 2026-12-25

- Scan the QR code on an invoice with the camera or from a photo. The reader is part of the app (`src/core/qr.ts`) because Safari has none.
- Payment round: overdue and current bills one at a time with giro, OCR and amount ready to copy.
- Undo messages disappear when switching between the example and real data.

## 1.0.0 – 2026-12-25

First version.

- Bills with any rhythm, price history, direct debit, e-invoice, card and Swish. One tap marks a bill as paid, with undo.
- Swedish bank days: shows the last safe day to pay when the due date is a weekend or holiday.
- Paste an invoice (or its QR code content, or a short note) and the form is filled in.
- Bank file import (CSV and Excel) that ticks off bills, adds purchases and finds unregistered monthly bills.
- Balance forecast day by day, "can I afford it", monthly statistics and categories.
- Subscriptions, budget, saving goals, loan plan, shared bills, bill account, calendar reminders.
- Backup with optional password, merge between phones, daily snapshots and a trash.
- Works offline, installable, light and dark theme, code lock, example mode in its own database.
