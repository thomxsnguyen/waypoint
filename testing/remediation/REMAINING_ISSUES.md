# External pilot gates and future work

1. Verify real registration, session expiry and reauthentication in staging.
2. Verify production-restricted Maps and Places keys, city relevance, quotas, and map gestures on a physical phone.
3. Test screen-reader navigation and draft cancellation with external travelers.
4. Exercise database restart and restore on a disposable staging snapshot. Browser reload and transaction tests do not exercise operational disaster recovery.
5. Measure dashboard discovery and long-route performance with many accounts and distinct venues. The existing 15-visit workload repeats two venues.

Named scenario storage is a separate product proposal. Current previews support safe exploration, cancellation and explicit approval.
