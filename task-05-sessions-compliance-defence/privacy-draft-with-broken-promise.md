# Kobo Watt Privacy Notice (Draft with Broken Promise)

**Note on this document:** This draft contains a broken promise that our system cannot actually honour, recorded deliberately for assessment Step 8 before correction.

---

## 1. What Information We Collect
We collect your full name, telephone number, email address, Lagos physical service installation address, and records of electricity token payments made to your prepaid solar meter.

## 2. How Long We Keep Your Data
When you request account deletion through your dashboard:
- Your account is immediately locked and all active sessions are revoked.
- We observe a **30-day grace period** in case you requested deletion by mistake or need to resolve an active meter inquiry.
- After 30 days, our automated system permanently purges your name, telephone number, email address, physical address, and password credentials from our live system.
- Historical payment amounts, references, and timestamps are retained permanently in our accounting ledger to comply with Nigerian corporate tax (FIRS) and statutory reporting laws.

## 3. How to Request Account Deletion (The Broken Promise)
To delete your Kobo Watt account, you can submit a deletion request from your online dashboard with your account password. 

> **[BROKEN PROMISE — UNVERIFIABLE WORKFLOW]:**
> Alternatively, you can request immediate account deletion in person by asking any Kobo Watt certified solar field technician during a meter installation or home inspection visit, or by sending a direct SMS with the word "DELETE" to our dispatch number. Our field technicians will wipe your account on the spot.

---

## Why This Promise Was Broken & How It Got Written

### The Technical & Operational Failure:
Our system cannot honour deletion requests made to field technicians or via SMS. 
Field technicians carry mobile installation toolkits for wiring inverters and reading physical current transformers; they have zero authenticated administrative access to our backend database, and allowing them to trigger account deletions would create massive authorization loopholes. Furthermore, an unauthenticated SMS from a spoofable phone number cannot verify account ownership or safely confirm deletion consent.

### How Promises Like This Get Written in the First Place:
Promises like this get written when well-meaning product managers or copywriters draft customer-facing text based on empathy rather than technical architecture. The writer wants the service to feel frictionless, accessible, and accommodating to non-technical users in the field, so they invent promises ("just tell our technician!") without consulting the engineers who build the authorization and audit systems.

