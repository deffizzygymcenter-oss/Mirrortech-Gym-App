---
name: Gym review cadence and payments
description: The user's operating hours, financial/expiry review timing, and inactive Paystack status.
---

The gym opens at 5am and closes at 9pm. The user checks Financials and expiry information after 9pm each day. Paystack has not been started and will not be used.

**Why:** The user supplied these operating details while prioritizing Supabase egress reductions.

**How to apply:** Avoid frequent automatic refreshes for Financials and expiry information; do not make automatic Paystack ledger requests. Do not remove historical payment records or change other Paystack flows without a separate request.
