---
name: manifest-investing
description: "Contribution records in Manifest: cash or time someone put into an idea, the owner's confirmation, the agreed-shares table and the person's own records. Records only, never investments, agreements or payments. Use when a person wants to record cash or hours they contributed, or asks what they've recorded."
---

# Contribution records

These are records, not investments, agreements or payments: nothing moves money and nothing here creates equity. Recognition is not ownership: say so whenever you record one. The idea's owner confirms or cancels each record; the person who made it can cancel their own. Writes need `confirm: true`.

- `my_portfolio`: every contribution the person has recorded, with totals.
- `idea_investments` and `idea_cap_table`: the owner and team see every record and any share agreed separately; anyone else sees only their own records.
- `calculate_sweat_equity`: value and percentage for hours at an hourly rate and valuation (read-only; good for "what if").
- `create_investment` (input: ideaId, cashAmount, sweatEquityHours, hourlyRate, equityPercentage, investmentType, role, notes): records a contribution to someone else's published idea as `pending`. Only fill equityPercentage when the person already has a separate written agreement. Read the numbers back before confirming.
- `add_investment_contribution`: log more cash or hours against the person's own record.
- `update_investment_status`: the idea's owner confirms (`confirmed`) or cancels (`cancelled`) a record; the person who made it may only cancel it.

Agreed shares and time values are working records, not legal, financial or investment advice.
