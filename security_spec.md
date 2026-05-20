# Security Specification for CareSync Hospital System

## Data Invariants
- A patient must have a non-empty name, age, and phone number.
- Age must be a positive integer.
- An appointment must reference a patient name (or ID) and a doctor name.
- Appointment dates must be in YYYY-MM-DD format.
- Timestamps (createdAt) must be validated using server time.

## The "Dirty Dozen" Payloads (Attacks)
1.  **Identity Spoofing**: Attempt to create a patient record with a forced ID.
2.  **Resource Poisoning**: Use a 1MB string as a patient name.
3.  **State Shortcutting**: Manually set an appointment status to 'completed' without proper workflow.
4.  **PII Leak**: Unauthenticated user trying to read all patient records.
5.  **Invalid Type**: Setting 'age' to a string instead of an integer.
6.  **Missing Fields**: Creating an appointment without a doctor name.
7.  **Over-Posting**: Adding an `isAdmin` field to a patient document during update.
8.  **Timestamp Fraud**: Setting `createdAt` to a date in the past.
9.  **ID Poisoning**: Using `/` or other special characters in document IDs.
10. **Shadow Field**: Adding `isVerified: true` to an appointment.
11. **Mass Deletion**: Unauthenticated user trying to delete the entire collection.
12. **Wrong Format**: Setting a date as "Yesterday" instead of "2026-05-14".

## Test Runner (Conceptual)
The `firestore.rules` will be designed to block all these payloads via schema validation and auth checks.
