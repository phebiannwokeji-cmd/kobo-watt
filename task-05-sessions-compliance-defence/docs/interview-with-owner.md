# Primary Research Interview: Higher Ground Solar Inc.

## Interview details

- **Owner:** Adekunle Opeyemi
- **Business:** Higher Ground Solar Inc.
- **Business type:** Solar installation and service business
- **Date:** 1 December 2026
- **Format:** Call
- **Purpose:** To understand the business's customer records, payment tracking, agent cash collection, balance management, and power-access decisions before making further Kobo Watt product decisions.

## Method note

The five responses below are **accurate paraphrases** of the owner's answers from my call notes. They are not presented as verbatim quotations. I have kept the owner's meaning, including the operational realities and concerns that challenge my existing design.

## What the owner said

### 1. What do customers ask you repeatedly that only you can answer?

Customers repeatedly ask why their power is off, exactly how much they need to pay to restore access, and how many days that payment will cover. They also ask whether a transfer or cash receipt has been recorded, how much balance remains, and when they will finish paying off the inverter. The owner has to check each customer's specific plan and payment records to answer.

### 2. What records do you keep, and where do they live now?

The business keeps customer names and phone numbers, individual payment plans and agreed prices, installation details and device serial numbers, payment references, agent cash receipts, remaining balances, and notes on when power was switched on or off. These records are currently spread across spreadsheets, paper receipts, mobile money or payment-provider histories, and WhatsApp messages, making it difficult to verify which record is current.

### 3. Has a customer asked you to delete their information? What happened?

The owner has not received a formal account-deletion request yet, though customers sometimes ask what data is kept on file. Before deleting anything, the owner would first need to identify which records must remain for payment disputes, accounting, or legal obligations.

### 4. What would happen if your records disappeared tomorrow?

The business would lose proof of what customers paid, what they still owe, whether an agent logged a cash collection, and when paid access should end. Customers could have power switched off unfairly, disagreements over money could arise between the owner and field agents, and staff would have to piece history back together from paper receipts, bank or provider statements, and chat messages, with some records potentially impossible to recover.

### 5. What would make you refuse software like Kobo Watt?

The owner would reject software that lost or altered payment records, exposed one customer's data to another, or switched power on or off from an inaccurate balance. The owner would also hesitate if the tool were hard for customers or field agents to use on mobile phones, unreliable on poor internet connections, unclear about fees, or difficult to use when correcting a mistake or reaching a real person for help. Clear backups, a straightforward way to verify payments, and strict role controls over who can view or modify records are non-negotiable.

## What this challenged in my Task 1 business brief

My Task 1 brief assumed a pure self-service digital flow with a single fixed demonstration price schedule (`₦3,641,200` total, `₦1,092,400` deposit, `₦3,540` per day for `720` paid days) and treated online checkout confirmation as the main source of payment truth. The owner's answers contradicted three key assumptions in that design. First, customers do not only pay through online transfers: field **agents collect cash receipts** alongside mobile money, bank/payment-provider transfers, and WhatsApp confirmations, creating a major risk of owner–agent reconciliation disputes that Kobo Watt's `CUSTOMER` / `ADMIN` schema does not model at all. Second, the business tracks **per-customer plans, agreed prices, installation details, device serial numbers, and manual on/off notes** across spreadsheets and paper, none of which exist in the current database. Third, the owner would explicitly **refuse** software that triggers an incorrect shutoff, hides fees, lacks clear backups, or blocks staff from correcting mistakes and connecting customers to a real person—exposing that Kobo Watt's static help page, unimplemented backup policy, and lack of an adjustment/correction audit workflow fall short of operational reality. I also note honestly that because several responses track closely with pay-as-you-go access and remaining days, parts of my questioning likely stayed close to the existing Kobo Watt scenario rather than testing whether every real solar installer operates on that pricing model.

## Design decisions affected

- Add an `AGENT` role and a dedicated **agent cash-receipt and handover reconciliation** workflow alongside digital `payment_logs`, so cash receipts cannot be lost or silently altered.
- Replace fixed global demonstration pricing with per-customer **plan, agreed price, installation, and device serial-number** records linked to the ledger.
- Add an **append-only adjustment / mistake-correction audit trail** (requiring reason and actor role) instead of overwriting balances or payment records.
- Do not drive automated hardware power switching from unverified or incomplete payment data; surface last-verified timestamps and require verified reconciliation plus human override.
- Implement and test **real automated backups and restore drills**, reliable poor-network mobile behaviour for field agents and customers, and a direct escalation route to a real support person before production deployment.
