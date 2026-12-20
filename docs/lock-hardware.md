# Lock hardware by level

Every Microcorruption level comes with a Lockitall user manual (“User Manual: Lockitall LockIT Pro,
rev c.05” and so on). The manual names the lock's hardware version and the modules plugged into
its ports. This page collects what the 25 manuals say in one place.

Everything here comes from the description text each level shows before you start, plus the
unlock order from the site's level map. Nothing comes from the levels' code, so reading it gives
away nothing the level doesn't already tell you.

The letter in a revision is the hardware version and the digits are the software revision, so
Whitehorse (c.01), Novosibirsk (c.02) and Montevideo (c.03) share the same hardware and differ
only in firmware.

The [level dependency graph](../README.md#level-dependency-graph) in the README uses the same
colours as the hardware versions below.

## Hardware versions

| Hardware | Ports and modules | What the manual says about it | Levels |
|---|---|---|---|
| **A**, no HSM (teal) | Bluetooth, 1 port: Deadbolt | “This lock is not attached to any hardware security module.” | New Orleans a.01, Sydney a.02, Reykjavik a.03, Hollywood a.04 |
| **B**, HSM-1 (blue) | Port 1: Deadbolt, port 2: HSM-1 | HSM-1 stores the login password. The lock sends it a password, and the HSM reports whether it is correct by setting a flag in memory. | Hanoi b.01, Cusco b.02, Addis Ababa b.03, Johannesburg b.04, Santa Cruz b.05, Jakarta b.06 |
| **C**, HSM-2 (red) | Port 1: Deadbolt, port 2: HSM-2 | HSM-2 stores the login password. If the password the lock sends is correct, the HSM sends the unlock message straight to the Deadbolt; otherwise it does nothing. The function to unlock the door was removed from the lock's firmware. | Whitehorse c.01, Novosibirsk c.02, Montevideo c.03, Lagos c.04, Vladivostok c.05 |
| **D**, Account Manager (purple) | Bluetooth, 1 port: Deadbolt; the Account Manager Authorizer replaces the Deadbolt while PINs are being authorized | The Account Manager maps users to 4-digit PINs and supports hundreds of users. Accounts are not authorized by default; attaching the Authorizer authorizes them, so users can't add themselves while the lock is in use. | Algiers d.01, Chernobyl d.02 |
| **e.01**, memory protection (orange) | Port 1: Deadbolt, port 2: HSM-2 | A modified MSP430 with hardware memory protection: each of the 256 pages can be executable or writeable, but never both. The manual still says “Hardware Version C”; Vladivostok's manual calls this revision e.01. | Bangalore e.01 |
| **LockIT 2** (magenta) | Hardware Alpha, Beta, then 4; biometric and NFC input only | Lockitall is “under new management”. The old password prompt now accepts a program. Alpha takes in-field debug payloads; Beta takes only programs signed by Lockitall; Hardware 4 adds a hardened mode, disables the `0x7f` interrupt and needs the unlock key, stored only in secure memory, passed to the new interrupt `0x42`. | Vancouver (Alpha), Cold Lake, Churchill, St. John's (Beta), Halifax (HW 4) |
| **LockIT SecurePlus** (olive) | NFC reader; no hardware version given | Reads encrypted credentials from a smartphone or other compatible device, using “military strength encryption”. | Baku a.01 |

## What each manual says changed

| Level | Revision | Hardware | What the manual says is new |
|---|---|---|---|
| New Orleans | a.01 | A | The first LockIT Pro. |
| Sydney | a.02 | A | Removed the password from memory. |
| Reykjavik | a.03 | A | “Military-grade” on-device encryption. |
| Hanoi | b.01 | B + HSM-1 | First lock with the HSM-1. |
| Cusco | b.02 | B + HSM-1 | Removed a flag that passwords that were too long could set. |
| Addis Ababa | b.03 | B + HSM-1 | Passwords can't be too long; usernames are printed back. |
| Johannesburg | b.04 | B + HSM-1 | Rejects passwords that are too long. |
| Santa Cruz | b.05 | B + HSM-1 | Further checks on password length. |
| Jakarta | b.06 | B + HSM-1 | Further checks on password length. |
| Whitehorse | c.01 | C + HSM-2 | First lock with the HSM-2; unlock function removed from the firmware. |
| Novosibirsk | c.02 | C + HSM-2 | b.03's features moved to the HSM-2 hardware. |
| Montevideo | c.03 | C + HSM-2 | Rewritten to the “internal Secure Development Process”. |
| Algiers | d.01 | D + Account Manager | First lock with the Account Manager. |
| Lagos | c.04 | C + HSM-2 | Passwords may contain only letters and digits. |
| Vladivostok | c.05 | C + HSM-2 | Uses hardware randomization; drops e.01's memory protection. |
| Bangalore | e.01 | memory protection + HSM-2 | The first MSP430 with memory protection. |
| Chernobyl | d.02 | D + Account Manager | New vault-manager software. |
| Hollywood | a.04 | A | A hardware random number generator, “making it impossible to know where the password will be”. |
| Vancouver | LockIT 2 | Alpha | Runs an in-field debug payload typed at the old prompt. |
| Cold Lake | LockIT 2 | Beta | Payloads must be signed by Lockitall. |
| Churchill | LockIT 2 | Beta | Only signed programs; “all vulnerabilities in our old locks are now resolved”. |
| St. John's | LockIT 2 | Beta | Firmware updated to fix a vulnerability. |
| Halifax | LockIT 2 | 4 | Hardened mode disables `0x7f`; unlocking needs a key in secure memory passed to `0x42`. |
| Baku | SecurePlus a.01 | none given | Military-grade encryption; NFC credentials. |
