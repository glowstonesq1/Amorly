# 0005. Devices hold a random token; there are no accounts

Date: 2026-11-30 · Status: accepted

## Context
Couples often share or check each other's phones, and the product promises privacy without email or phone numbers. We still need to know which Partner a request comes from and to recover from a lost phone.

## Decision
Pairing issues each Device a random 256-bit token. The Space stores only its SHA-256 hash; the Device keeps the token in IndexedDB. Pairing Codes are 8 characters from an alphabet without 0/O/1/I, single use, valid ten minutes, stored only as a hash, and each lives in its own `PairingCodeDO` so redemption is atomic and an alarm deletes it. Recovery is "Re-invite my partner": the remaining Partner creates a new code that rebinds the other slot and revokes the old token.

## Alternatives
- **Passkeys**: better recovery, but WebAuthn on cheap Android browsers and shared phones is uneven; deferred.
- **Email magic links**: needs an identity we promised not to collect.

## Consequences
- Losing both Devices at once loses the Space. This is accepted and stated in the UI.
- A stolen token works until the other Partner re-invites. Tokens are never shown or logged.
