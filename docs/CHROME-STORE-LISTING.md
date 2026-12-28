# BBQOne — Chrome Web Store Listing Copy

## Short Description (132 chars max)

Set by `extDescription` in `public/_locales/<language>/messages.json` (the Store shows the text for the user's language).

**English:**

Local-first notes, bookmarks, calendar, a password generator and AES encryption. Optional cloud sync. Private, works offline.

**Vietnamese:**

Ghi chú, bookmark, lịch, tạo mật khẩu và mã hóa AES ngay trên máy. Đồng bộ tùy chọn. Riêng tư, dùng được khi mất mạng.

_(125 and 118 characters — both fit the 132 limit.)_

**Paste-ready plain text** (Chrome “Detailed description” box — same layout as legacy listing, ASCII separators):

→ English: [`chrome-store-detailed-description.txt`](./chrome-store-detailed-description.txt)  
→ Vietnamese: [`chrome-store-detailed-description.vi.txt`](./chrome-store-detailed-description.vi.txt)

---

## Detailed Description (store / long form)

**BBQOne** is a privacy-minded productivity extension with **local-first defaults**: notes, bookmark backups, a **calendar**, and **password & encryption tools** — from one clean, compact popup dashboard (side rail for Calendar / Notes / Bookmarks / Passwords & encryption; settings and account in the header).

**Release 2.5.2 (highlights):** Safety update — signing out puts unsent notes and events away until you sign in again, text typed before a secure folder's password was changed elsewhere can be brought back with the old password, and repeating events are never left half created. No new permission.

**Release 2.5.1 (highlights):** Calendar update — Vietnamese lunar dates in the month grid (on by default, switch in Settings › Calendar), well-known days such as New Year's Day and Christmas shown on the calendar, a simpler window for adding events, new notes created straight in the editor, and a wrong password cleared at sign-in. No new permission.

**Release 2.5.0 (highlights):** Optional password encryption for backup files (off by default) — ECDH P-256 and AES-256-GCM, with the private key protected by an Argon2id-derived key; automatic backups never ask for the password, restoring needs only the file and the password, and a forgotten password cannot be recovered. Changing the account password no longer disturbs the current session when the password or the 6-digit code is mistyped, and it confirms when done; turning on two-step verification asks you to confirm that you saved the secret. Small fixes to the welcome card and the password length box, plus updated editor, router and build tools. No new permission.

**Release 2.4.0 (highlights):** Random passwords — one is ready when you open Passwords & encryption, with a choice of length and characters (save it: it cannot be created again); passwords from a master password — the same master password and settings always give the same strong password, with an optional site name for a different one per site; nothing is stored; text encryption with a password (AES-256-GCM, key derived with Argon2id), on the device; keyboard shortcut Alt+Shift+O to open BBQOne from anywhere in Chrome, with a Keyboard shortcuts list in Settings; welcome tips on first use and empty lists that suggest the next step; Vietnamese Store listing. No new permission.

**Release 2.3.2 (highlights):** Address-bar search shows each section of a note as its own suggestion (Enter opens it, Alt+Enter copies just that section), and backup files are no longer downloaded automatically — only when you click "Back up now" (automatic backup is optional, off by default). No new permission.

**Release 2.3.1 (highlights):** Reliability fix for secure folders — turning protection on, upgrading and changing the folder password are saved in a single step, so a dropped connection can no longer leave notes unreadable. No new permission.

**Release 2.3.0 (highlights):** Optional two-step verification (TOTP authenticator apps) for signed-in accounts, enforced on the server so a leaked password alone is not enough; changing the password and turning it off ask for a code. No new permission.

**Release 2.2.0 (highlights):** Safer actions — "Delete all bookmarks" backs up first and requires typing DELETE; address-bar search privacy modes (Title + snippet / Title only / Off); secure folders use 600,000 PBKDF2 iterations with an in-place upgrade for older folders, refuse weak passwords, and lock themselves when the password was changed on another device. No new permission.

**Release 2.1.2 (highlights):** Security maintenance — the note editor moves to Tiptap 3 and the build tools to vite 6, so `npm audit` reports no known vulnerabilities; automated checks (audit, build, tests) now run on every change and weekly. Notes look and behave the same. No new permission.

**Release 2.1.1 (highlights):** Security hardening — patched editor libraries (paste XSS fix in ProseMirror), stricter content security policy (no external images, frames or form posts), unsafe bookmark links (`javascript:`, `data:`) never restored and exported links escaped, calendar-link hardening against injected control characters, note HTML parsed without loading images. No new permission.

**Release 2.1.0 (highlights):** Backup files for use without an account — automatic daily backup to Downloads/BBQOne (last 7 days kept), "Back up now", and "Restore from file" with a preview, two confirmations and a safety backup of the current data; restored files are validated and cleaned (no scripts, images, links or unsafe bookmark links). No new permission.

**Release 2.0.1 (highlights):** Much faster with large libraries (folders and search in a fraction of a second; package 11 MB → 3 MB, Inter font bundled — no network requests without sign-in); search notes from the address bar (`bbq` + Space — Enter opens, Alt+Enter copies); up to 6 events per day and edit / delete a whole repeating series; full-width header with an icon-only side rail; Esc and clicks outside never discard a half-filled dialog; fix for deleted items reappearing when not signed in.

**Release 2.0.0 (highlights):** New vertical navigation rail and flat, modern UI with one icon set; redesigned calendar event dialog, per-item overdue check-off, and a private one-way Google Calendar link (Settings › Google Calendar); bookmark PIN removed so backups are never blocked.

**Release 1.3.3 (highlights):** Notes settings menu (rename / move between regular folders / delete); deeper dark-mode UI and clearer calendar event chips.

**Release 1.3.2 (highlights):** Refreshed extension icon; local-first sync hardening with `unlimitedStorage` for large offline caches.

**Release 1.2.2 (highlights):** Delete commits when you close the popup during the 5s undo window (no spurious revert); subtle pastel colors per calendar event.

**Release 1.2.1 (highlights):** Faster dashboard load (cache-first), offline edits with auto-sync when back online, calendar overdue reminder on sign-in, and header/calendar UX polish.

**Release 1.2.0 (highlights):** Translation, personal dictionary, and page-injected “quick translate” flows have been **removed** so the surface area stays smaller: no third-party translation or dictionary APIs, and **no content scripts** on sites you visit for those features. Optional **Supabase** sign-in remains for cloud sync; the dashboard includes **English / Vietnamese** UI and theme controls.

---

═══════════════════════════════════════════════════  
**KEY FEATURES**  
═══════════════════════════════════════════════════  

**NOTES**

- Rich text editing with sensible formatting for everyday writing and technical notes  
- Code-friendly highlighting for many languages (bundled with the in-app editor)  
- Folders + full-text search  
- **Address bar search:** type `bbq` + Space, then a keyword — one suggestion per note section; Enter opens it, Alt+Enter copies that section  
- Rename, move between regular folders, and delete from a compact settings menu on each row  
- Optional **encrypted secure folders** (passphrase-gated content; AES‑GCM client-side where applicable)  

**PASSWORDS & ENCRYPTION**

- **Random passwords:** one is ready when you open the section — choose the length (8–64) and the kinds of characters, copy with one click; it cannot be created again, so save it  
- **From a master password:** the same master password and settings always give the same strong password (20 characters by default); it is the same everywhere unless you add a site name under the advanced options  
- Nothing is stored, so there is no password list to leak or sync — remember the master password, and enter the same site name and settings next time  
- A weak master password weakens every password made from it; `m.facebook.com` and `facebook.com` count as different sites  
- **Text encryption:** encrypt and decrypt text with a password — AES-256-GCM, key derived with Argon2id  
- All three run on the device and make no network requests; a forgotten master or encryption password cannot be recovered  

**BOOKMARKS**

- Snapshot, browse, filter, and search your Chrome bookmark tree  
- Safety net: backups and restores aligned with Chrome’s bookmarks model  
- **Export** bookmark trees as **HTML** where supported (Bookmarks tab)  

**CALENDAR**

- Month grid with events stored **locally** by default — up to 6 events per day  
- Repeat events weekly, monthly, or yearly; search across all events  
- Today / tomorrow chip in the header; mark done with one click; tick off overdue items one by one  
- Optional sync to your account when signed in (same Supabase backend as notes/bookmarks)  
- Optional **private one-way Google Calendar link** (Settings › Google Calendar) — Google decides when to refresh; anyone with the link can read the calendar  

---

═══════════════════════════════════════════════════  
**PRIVACY-FIRST DESIGN**  
═══════════════════════════════════════════════════  

By default BBQOne keeps **notes, bookmark backups, and calendar events** on your machine unless you explicitly **sign in** for sync.

- **No mandatory account.** No analytics or ads bundled for product tracking.  
- **Optional sync:** Sign in through **Supabase** when you want multi-device continuity — **HTTPS** in transit plus **Row Level Security** so only your account can read/write your rows.  

**Network use (plain language):**  
Without signing in, the extension does **not** need your browsing history as a feature. Normal use talks to **`*.supabase.co`** only when you opt into cloud sync (auth + sync). Fonts (Inter) are bundled with the extension, so without sign-in it makes **no** network requests — see the Privacy Policy.  

BBQOne does **not** run a behavioral ad network inside the extension. Read the Privacy Policy below for hosting, accountability, and what Supabase sign-in implies.

---

═══════════════════════════════════════════════════  
**LOOK & FEEL**  
═══════════════════════════════════════════════════  

Clean, flat layout: a compact **side rail** for Calendar / Notes / Bookmarks / Passwords & encryption (☁ sync at its foot), **theme, settings + account** in the header, one consistent icon set. **Alt+Shift+O** opens BBQOne from anywhere in Chrome. Manual **light / dark** theme synced to storage; interface copy in **English** and **Vietnamese**.

---

═══════════════════════════════════════════════════  
**WHY BBQONE?**  
═══════════════════════════════════════════════════  

- Defaults to **offline-capable** core workflows  
- **No** in-page translation or personal dictionary stack — fewer third parties and clearer data story  
- **Declared** remote endpoints (see manifest `host_permissions`: Supabase when you sync)  
- Public repository you can skim for reassurance (deployment keys stay yours)  
- **Bookmark HTML export** for portability from the dashboard  
- Uninstall follows Chrome’s normal extension storage semantics for local data  

---

═══════════════════════════════════════════════════  
**PRIVACY POLICY**  
═══════════════════════════════════════════════════  

**Authoritative policy:**  
https://hghungdev.github.io/bbq-one/privacy-policy.html  

The policy names **Supabase** (auth + optional sync), the optional **Google Calendar** link, **clipboard/offscreen** (copy-to-clipboard helper), **`downloads`** (e.g. bookmark export), **`bookmarks`** and **`chrome.storage`** — aligned with current permissions.

---

═══════════════════════════════════════════════════  
**SUPPORT & FEEDBACK**  
═══════════════════════════════════════════════════  

Questions, bugs, or feature requests:  
**Email:** hghungdev@gmail.com  

**GitHub:** https://github.com/hghungdev/bbq-one  

---

═══════════════════════════════════════════════════  
**GETTING STARTED**  
═══════════════════════════════════════════════════  

1. Install the extension  
2. Pin **BBQOne** in Chrome’s toolbar  
3. Open the popup (or press **Alt+Shift+O**) → **Dashboard** (calendar, notes, bookmarks, passwords & encryption)  
4. Create notes / manage bookmarks / add events anytime — **no account** required  
5. **Optional:** Sign in to enable cloud backup & sync (Supabase)  

---

## Permissions Explained (for reviewers / Privacy tab)

Aligned with **`manifest.json`**:

| Permission        | Why |
|-------------------|-----|
| `storage`         | Local-first data (`chrome.storage.local` / session) |
| `bookmarks`       | Read/sync bookmark tree for backup & restore |
| `downloads`       | Save bookmark exports (HTML) and similar file downloads |
| `clipboardWrite` + `offscreen` | Reliable clipboard copy from the popup when needed (notes, Google Calendar link, 2FA secret, Passwords & encryption) |
| `contextMenus`    | Toolbar context menu entry (e.g. open dashboard) |
| `alarms`          | Scheduled background sync for signed-in users |

**Host:** `https://*.supabase.co/*` — only when you use optional cloud sync and auth.

**No `<all_urls>` content scripts** for translation or reading page selection in this release.

---

## Category

Productivity  

## Language

**Listing:** English + Vietnamese (`_locales/en` + `_locales/vi`). In the Developer Dashboard, choose **Vietnamese** and paste [`chrome-store-detailed-description.vi.txt`](./chrome-store-detailed-description.vi.txt).  
**UI:** English + Vietnamese (follows the browser language by default; switch with the language button in the header)  
