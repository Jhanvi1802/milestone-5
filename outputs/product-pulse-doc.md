# Groww - Weekly Product Pulse (internal notes)


---

## Entry appended 2026-12-06 (approved by Jhanvi Chaturvedi (PM))

**Week of:** 6 Dec 2026

**Top themes:** App reliability & order execution | Charges & fee transparency | Support unresponsive

**Identified fee issue:** Brokerage on an equity order

# Weekly Product Pulse - Groww
**Week of 6 Dec 2026** | 10,832 public Play Store reviews, 2026-09-13 to 2026-12-05

## Top themes
1. **App reliability & order execution** - 179 reviews, 65% rated 1-2 star
2. **Charges & fee transparency** - 164 reviews, 66% rated 1-2 star
3. **Support unresponsive** - 135 reviews, 81% rated 1-2 star

## What users said
> "poor services, order placing gets stuck. many times loss booked due to platform inconvenience. even..."
> - 1-star 2026-09-18, 126 upvotes

> "Groww is not beginner-friendly. The app looks simple, but its charges and fee structure are confusing..."
> - 1-star 2026-11-19, 6 upvotes

> "For the past three days I have not been able to open the dashboard in Mutual Fund. I have been calling..."
> - 1-star 2026-10-08, 8 upvotes

## Key observation
Volume is not the whole story: **support unresponsive** has the worst negative rate at 81%. Within charges, **brokerage on equity orders** is named in 59 of 164 reviews. The complaint is rarely the amount - it is that the number was not predictable before the order.

## Three things we could do
1. Show a **pre-trade cost breakdown** on the order screen: brokerage, STT, stamp duty, exchange, SEBI and GST as separate lines.
2. Add a **"why was I charged this?"** link on every contract note, deep-linked to the matching pricing row.
3. Route charge-pattern reviews to a **support macro** built from the explainer below, so the answer never varies.


### Fee explainer
- Groww charges the **lower of ₹20 or 0.1% of the order value** per executed order, not a flat ₹20. The stated minimum is the lower of ₹5 or 2.5% of trade value.
- It is charged **per executed order**. Several orders in one day each carry their own brokerage, so a day of active trading totals well above ₹20.
- For **delivery**, brokerage applies to **both the buy and the sell** leg. Buying for delivery is not brokerage-free.
- Statutory and exchange levies are charged **on top of brokerage**: STT (0.1% on buy and sell for delivery; 0.025% on the sell leg for intraday), stamp duty (0.015% on buy for delivery, 0.003% intraday), exchange transaction charges (NSE 0.00307%, BSE 0.00375%) and the SEBI turnover fee (0.0001%).
- **GST at 18%** applies to brokerage, DP, exchange and SEBI charges - but **not** to STT or stamp duty.
- Selling from **delivery** also attracts a **DP charge**: ₹16.5 from Groww plus the depository's ₹3.5 (₹3.25 for women investors), plus GST. Account opening and annual maintenance are listed at ₹0.

**Sources:**
- https://groww.in/pricing
- https://groww.in/help/payments-&-withdrawals/payments-charges/why-is-my-brokerage-more-than-20-rupees--71
