# BBQOne

A **Chrome extension** (Manifest V3) for **notes**, **bookmarks**, a **calendar**, and **password & encryption tools**—with a distinctive retro / terminal-inspired UI. Use it **without an account** (local-first), or **sign in** when you want cloud sync and backup.

**Version:** 2.5.2

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-BBQOne-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/bbqone/ceapgalokgiaajogfjjkcaidnkpmplll)

---

## Table of contents

- [Overview](#overview)
- [Features](#features)
- [What changed in 2.5.2](#what-changed-in-252)
- [What changed in 2.5.1](#what-changed-in-251)
- [What changed in 2.5.0](#what-changed-in-250)
- [What changed in 2.4.0](#what-changed-in-240)
- [What changed in 2.3.2](#what-changed-in-232)
- [What changed in 2.3.1](#what-changed-in-231)
- [What changed in 2.3.0](#what-changed-in-230)
- [What changed in 2.2.0](#what-changed-in-220)
- [What changed in 2.1.2](#what-changed-in-212)
- [What changed in 2.1.1](#what-changed-in-211)
- [What changed in 2.1.0](#what-changed-in-210)
- [What changed in 2.0.1](#what-changed-in-201)
- [What changed in 2.0.0](#what-changed-in-200)
- [What changed in 1.3.3](#what-changed-in-133)
- [What changed in 1.3.2](#what-changed-in-132)
- [What changed in 1.2.2](#what-changed-in-122)
- [What changed in 1.2.1](#what-changed-in-121)
- [What changed in 1.2.0](#what-changed-in-120)
- [Privacy & data](#privacy--data)
- [Install](#install)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Development](#development)
- [Configuration](#configuration)
- [License](#license)

---

## Overview

BBQOne brings together everyday knowledge capture and daily planning inside the browser: organized notes, optional encrypted folders, bookmark snapshots, a simple calendar, and tools for creating passwords and encrypting text—all in one extension popup and dashboard.

**Design goals:**

- **Local-first** — work offline or without signing in; your data stays on the device by default.
- **Optional cloud** — sign in to sync and back up notes, bookmarks, and calendar events to your own Supabase project.
- **Focused UX** — resizable panels, search, and keyboard shortcuts for people who live in the keyboard.
- **Minimal surface area** — the extension runs entirely inside its popup and extension pages. It does **not** inject content scripts into the websites you visit.

---

## Features

| Area | What you get |
|------|----------------|
| **Notes** | Folders, rich-text editing, code-friendly blocks (Shiki highlighting), full-text search, copy-to-clipboard. Settings menu on rows (rename / move / delete); double-click or F2 still renames. Move between **regular** folders only (secure-folder moves deferred). |
| **Address bar search** | Type `bbq` + Space in Chrome's address bar, then a keyword: matching notes appear as suggestions — **one row per section** for notes with several sections. **Enter** opens the note at that section in BBQOne; **Alt+Enter** copies that section to the clipboard (✓ flashes on the toolbar icon). Searches only the data on this device — no network request. |
| **Secure folders** | Optional passphrase-protected folders; sensitive titles and bodies are AES-GCM encrypted client-side before leaving your device. |
| **Passwords & encryption** | **Random:** a new random password is ready when you open the section (16 characters by default; choose the length and the kinds of characters). **From master password:** the same master password + settings → always the same strong password (20 characters by default; Argon2id, deterministic); add a site name under the advanced options for a different one per site. **Encrypt / Decrypt:** text with a password, AES-256-GCM with an Argon2id-derived key. All of it runs on the device — nothing is stored, no network. Save a random password yourself (it cannot be created again); a forgotten master or encryption password cannot be recovered. |
| **Bookmarks** | Snapshot your Chrome bookmark tree, browse, search, restore, and export as HTML; backups sync to your account when signed in. |
| **Backup files** | Without an account: **Back up now** saves a file to Downloads only when you click it; optional automatic daily backup to `Downloads/BBQOne` (off by default — turn it on in Settings › Backup; last 7 days kept); **Restore from file** (replace everything — preview, two confirmations, safety backup first). Optionally **encrypt** backup files with a password (off by default) — automatic backups then need no prompt, and restoring needs only the file and that password. Settings › Backup. |
| **Calendar** | Month grid with per-day events, today/tomorrow banner on the dashboard, search across all events, and local-first storage. Event chips use pastel fills in light mode and softer solid chips with a left color rail in dark mode. |
| **Cloud sync (optional)** | Sign in via Supabase Auth (email + password) to sync notes, folders, bookmarks, and calendar events across devices, protected by Row Level Security. |
| **Theme** | Light + dark UI (`data-theme`); dark uses a deeper charcoal stack and a mid blue accent tuned for dense popup chrome. |

---

## What changed in 2.5.2

A safety update for signed-in use and secure folders, found by independent test rounds. No new permission, no database migration (`specs/QC8-sign-out-and-former-key.spec.md`, `specs/QC9-shared-machine.spec.md`, `specs/QC10-old-store.spec.md`, `specs/QC11-drafts-on-disk.spec.md`).

- **Signing out leaves nothing readable:** notes, folders and events that were not sent yet are put away under your account, instead of staying on the calendar, in address-bar suggestions or in a backup file made while signed out. Sign in again on this device and they come back and are sent.
- **Secure folder password changed on another device:** unlocking here while notes are still loading no longer fills *Sync conflicts* with false entries, which could push out a real saved copy. That box now keeps up to 500 copies for each account.
- **Text typed before a password change is not lost** when the window is closed before unlocking: after you unlock with the new password, BBQOne asks for the old one to bring that text back, also when the password was changed while this device was off or signed out. Only the old salt is remembered on the device, never a password or a key.
- **Closing Chrome too early no longer loses text:** what you typed but was not saved yet is also kept on the device, under your account, and comes back the next time you open BBQOne (or sign in again). Text of secure folders is kept encrypted.
- **2-step verification turned on from another device:** BBQOne now asks for the code here instead of showing an empty app.
- **A new note whose folder was deleted on another device is not lost:** it is kept whole in *Sync conflicts*, where you can copy it.
- **Nothing stays open after sign-out:** dialogs, forms and search boxes in every BBQOne window close when the account changes.
- **Shared computers:** what someone writes while signed out goes to the account they sign in to next, not to the person who used the device before. This also holds when BBQOne is open in two windows, and when you stop at the 2-step verification code.
- **Unsent items left by 2.5.1 or earlier:** the old version did not record who wrote them. What an account clearly wrote waits for that account. The rest, including unsent edits to synced notes when nothing shows who typed them, is kept separately on the device: not deleted, not shown, not added to any account and not part of backup files. This version has no way to take it back yet, because signing in proves who you are, not who wrote it (Settings › Older data on this device).
- **Sign out ends the session on the device first,** then tells the server, so a server that does not answer cannot keep you signed in here.
- **Repeating events are created together:** closing BBQOne or signing out right after creating (or renaming) a series no longer leaves part of it behind.
- **Clearer messages:** a slow server is no longer reported as a wrong password, and an unanswered password change is no longer reported as "nothing was changed".

## What changed in 2.5.1

A calendar, notes and interface update. No new permission, no database migration; the lunar dates and well-known days are built in, so nothing is downloaded.

- **Vietnamese lunar dates:** each day in the month grid shows its lunar date in the top right corner (day 1 and day 15 highlighted), and the day window shows the full lunar date with the year name, for example *29/8 Đinh Mùi*. On by default; turn it off in Settings › Calendar. Display only — events still use the regular calendar (`specs/L1-lunar-dates.spec.md`).
- **Well-known days:** eight fixed days known around the world, such as New Year's Day, Valentine's Day, Halloween and Christmas, appear on the calendar. They are not events: they cannot be edited or deleted, are never overdue, and are not synced or backed up (`specs/L2-solar-holidays.spec.md`).
- **Simpler event window:** the event name is now the main line, the date is short ("Sunday, December 27"), and repeated labels, counts and the date preview are gone (`specs/U37-event-form-simple.spec.md`). Clicking a day without events opens the new-event form right away (`specs/U39-empty-day-opens-form.spec.md`).
- **New notes without a dialog:** ＋ opens a title line right in the editor — type the title, press Enter, keep typing. One click instead of three. The title is required, and nothing is created until you type one (`specs/U40-new-note-inline.spec.md`).
- **Tidier Notes tab:** a new folder is named in place and leads straight to its first note; opening a folder shows its first note; code is coloured inside the note instead of in a second copy below it (`specs/U42-notes-tidy.spec.md`).
- **Sign-in:** a wrong password is cleared so you type it again from the start; messages follow the interface language; the blinking cursor next to the title is gone (`specs/U41-login-wrong-password.spec.md`).
- **Header:** logo only (`specs/U38-header-logo-only.spec.md`).
- **Your text is kept:** closing BBQOne right after typing, a slow or failing server, or an expired session no longer loses a new note, its title or the last words. When the same note is edited in two places, the version that was replaced is kept so you can restore it, and a second BBQOne window follows along. If the server refuses some text, signing out asks first (`specs/QC1-no-lost-text.spec.md`, `specs/U43-sync-lock-signout.spec.md`).
- **Secure folders:** securing a folder or changing its password first loads the latest notes, so text just written on another device is no longer overwritten; notes that were not sent yet, and copies in the *Sync conflicts* box, move to the new password too. If the folder changes elsewhere while you are typing, this window locks and tells you, and your text is back when you unlock it there. A wrong folder password is cleared, with the message in the interface language (`specs/QC5-folder-key-change.spec.md`, `specs/QC6-change-elsewhere.spec.md`).
- **Restoring from a file:** notes in a secure folder can be read again after a restore; before, they showed encrypted characters even with the right password. If you already restored with an older version, just unlock the folder.
- **Safer bookmark restore:** your current bookmarks are backed up first, new ones are added before old ones are removed, and an interrupted restore is finished or undone the next time BBQOne runs (`specs/B1-bookmarks-safe.spec.md`).
- **Privacy:** with account encryption on, words typed in the notes search box stay on this device; another person signing in on the same browser no longer sees leftovers of the previous account.
- **Small fixes:** opening a note never changes its formatting; locking a secure folder now saves and closes the note that is open (its text used to stay on screen); a note title typed while creating a note in a secure folder is no longer lost; Ctrl+N no longer creates an invisible empty note from another tab; the "Title required" message disappears as soon as you type; short Vietnamese dates are written `31/12` everywhere (some showed `31-12`).

## What changed in 2.5.0

A security and maintenance release: backup files can be encrypted with a password, and account changes are safer. No new permission, no database migration.

- **Encrypted backup files (optional, off by default):** choose *Set a password to encrypt…* in Settings › Backup and every new backup file — manual, automatic, and the safety copy made before a restore — is encrypted on your device. Each file uses **ECDH P-256** + HKDF-SHA256 + **AES-256-GCM**; the private key is wrapped with a key derived from your password by **Argon2id** (64 MiB, 3 passes). Automatic backup never asks for the password, and restoring on any computer needs only the file and the password. If you forget the password, encrypted files cannot be opened — BBQOne does not store it and cannot recover it. Changing the password replaces the whole key pair: files saved earlier still open with the old password, newer ones do not. Old plain-text files still restore, and they stay plain text until you delete them (`specs/S3-backup-encrypt.spec.md`, `specs/Y2-audit-followups.spec.md`).
- **Default language:** until you choose a language with the language button in the top bar, BBQOne follows your browser — Vietnamese when Chrome's interface language or your preferred languages include Vietnamese, English otherwise. The languages are read from the browser itself: no network request, no IP lookup. A language you have chosen is always kept (`specs/Y4-default-language.spec.md`).
- **Language button:** the text **VI** / **EN** in the top bar, between the light / dark button and Settings, shows the language in use; click it to open a menu with flags and choose Vietnamese or English. The Language section in Settings is gone, and the page now declares the language in use (`<html lang>`) for screen readers (`specs/Y5-header-language-menu.spec.md`).
- **Changing your account password keeps you signed in:** the current password and the 6-digit code are now checked in a separate temporary session, so a mistyped password or code only shows an error and leaves your session alone. When the change succeeds, a confirmation line appears and your other devices are signed out (`specs/SEC15-change-password-detached.spec.md`, `specs/SEC15b-password-change-edges.spec.md`).
- **Two-step verification asks about the secret:** before you can turn on *two-step verification*, you must confirm that you saved the setup secret, which lets you add the account to a new phone (`specs/SEC16a-mfa-secret-saved.spec.md`).
- **Decrypt fix:** *Decrypt* now opens text from the reference AES tool when its Base64 has no trailing `=` padding; before, most of those strings were rejected as "not encrypted by this tool" even with the right password (`specs/A6-compat-unpadded-base64.spec.md`).
- **Small fixes:** the welcome card no longer appears when this device already has data; typing a password length no longer flashes an error; "copied" marks disappear when the content changes (`specs/Y1-small-fixes.spec.md`).
- **Maintenance:** `vue-tsc` 3 brings `npm audit` to **0 vulnerabilities** including build tools, and CI now blocks moderate-severity issues in build tools too; Tiptap 3.35.2 and `vue-router` 4.6.5; the GitHub Actions used by CI are pinned to commit SHAs; Dependabot skips the major upgrades that were tested and declined (`specs/T5-vue-tsc-3.spec.md`, `specs/T6-tiptap-3.35.spec.md`, `specs/T7-vue-router-4.6.5.spec.md`, `specs/SEC17-pin-actions-sha.spec.md`).

## What changed in 2.4.0

A new section for passwords and encryption, and an easier start. No new permission, no database migration.

- **Random passwords:** the fourth section on the side rail, *Passwords & encryption*, opens with a new *random password* ready to copy. Choose the length (8–64) and any of four character sets, leave out look-alike characters, forbid repeats, or add other symbols; every change makes a new password. Random numbers come from `crypto.getRandomValues` without modulo bias. The password is **never stored** and cannot be created again, so save it yourself — for example when Chrome offers to (`specs/A4-random-password.spec.md`).
- **From a master password:** type one *master password* and get a strong password that is always the same for the same settings (Argon2id, deterministic) — nothing is stored, so you must remember the master password and any setting you changed. Without a site name it is **the same password everywhere**, so do not reuse it on several sites; the advanced options (site name, account, change number) give a different password per site, and must then be entered the same way again (`m.facebook.com` and `facebook.com` are different sites). A weak master password weakens every password made from it (`specs/A2-site-password.spec.md`, `specs/A5-master-only.spec.md`).
- **Text encryption:** *Encrypt* / *Decrypt* text with a password — **AES-256-GCM**, key derived with **Argon2id** (64 MiB, 3 passes), output starting with `bbqaes:1:`. It also decrypts plain Base64 `salt ‖ iv ‖ ciphertext` (AES-GCM + PBKDF2-SHA256, 150,000 iterations). Text and passwords are not stored or sent, and a forgotten password cannot be recovered (`specs/A1-aes-text-tool.spec.md`).
- **Keyboard shortcut:** **Alt+Shift+O** opens BBQOne from anywhere in Chrome. The new Settings › Keyboard shortcuts lists BBQOne's shortcuts and links to Chrome's page for changing this one (`specs/X1-shortcuts.spec.md`).
- **Easier start:** new users see a short *welcome* card with five tips once; *empty* folder, note and backup lists now have a button for the next step (`specs/X2-welcome-empty-states.spec.md`).
- **Vietnamese on the Chrome Web Store:** `_locales` for English and Vietnamese — Chrome shows the short description in the browser's language, and the Store listing can have a full *Vietnamese* description (`specs/X3-store-vietnamese.spec.md`).

Build tools patched: vite 6.4.6, and `node-html-parser` 9 through `overrides` (`specs/T4-build-tools-audit.spec.md`). This does not change the package users install.

Security hardening before release (`specs/SEC20-hardening-2.4.0.spec.md`): when `VITE_SUPABASE_URL` is a valid `https://<project-ref>.supabase.co` address, the build narrows the Content Security Policy to that one Supabase host. The random password is hidden until you click the eye icon. About 60 seconds after you copy a password or decrypted text from *Passwords & encryption*, BBQOne overwrites the clipboard — whatever it holds by then, unless you have since copied something non-secret with BBQOne (a note, the encrypted text…), which cancels the overwrite; the operating system's clipboard history (Windows: Win+V) is not cleared. *From master password* warns before you create a password without a site name.

## What changed in 2.3.2

Two changes requested after 2.3.1 reached the Chrome Web Store. No new permission, no database migration.

- **Address bar search — one row per section:** for a note with several sections, `bbq` + a keyword now lists each section as its own suggestion (`Title [2/5] — Folder · snippet of that section`) instead of one row that runs all sections together. **Enter** opens the note at that section; **Alt+Enter** copies only that section. Notes with one section work as before; *Title only* mode shows `Title [2/5]` without the snippet (`specs/F4-omnibox-sections.spec.md`).
- **Backup files — no more surprise downloads:** opening BBQOne no longer saves a backup file to Downloads by itself (people could mistake an unexpected download for malware). Save a backup with **Back up now** in Settings › Backup. The automatic daily backup is still available but **off by default** — including on installs where it was on before (`specs/B2-backup-manual-default.spec.md`).

## What changed in 2.3.1

Fix from the pre-release security review (`specs/SEC-REDTEAM-2026-10-30.md` SEC-13). No new permission.

- **Secure folders — no more lost notes on a bad connection:** turning protection on, *Upgrade* and changing a folder's password now re-encrypt everything first and save it in **one** step (a single database transaction when signed in, a single storage write otherwise). If the connection drops, nothing changes and you can simply try again — before, notes saved before the drop could become unreadable.
- Signed-in users need the server function from `supabase/migrations/020_secure_folder_rekey.sql` (run it once in the Supabase SQL editor; the file ends with a self-test that leaves no data behind).

## What changed in 2.3.0

Optional two-step verification for signed-in accounts (`specs/ROADMAP-SEC.md` S2). No new permission.

- **Two-step verification (optional):** Settings › Two-step verification — scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…), confirm a 6-digit code, done. Save the secret shown next to the QR code in a password manager: it is how you add the account to a new phone.
- **Sign-in:** after the password, accounts with two-step verification are asked for a 6-digit code. Until then BBQOne treats you as signed out — nothing syncs and nothing is written to the cloud. Reopening the popup mid-way returns to the code step.
- **Enforced on the server:** `supabase/migrations/019_mfa_enforce.sql` adds a restrictive row-level-security policy, so a stolen password alone cannot read or change data through the API. Order: turn on TOTP in the Supabase dashboard → update every device to 2.3.0 → run the migration → turn on two-step verification.
- Changing the account password and turning two-step verification off both ask for a code.

## What changed in 2.2.0

Safer actions and stronger secure folders (`specs/ROADMAP-SEC.md` S11, S12, S9). No new permission.

- **Delete all bookmarks is no longer one click away:** BBQOne first saves a `before-delete` backup (if the backup fails, nothing is deleted), the button stays disabled until you type **DELETE** (Vietnamese UI: **XOA**), and afterwards it tells you how many bookmarks were removed and which backup restores them.
- **Address-bar search privacy (`bbq` + Space):** Settings › Address-bar search — *Title + snippet* (default, as before), *Title only* (no folder or note text in the suggestions — safer when sharing your screen) or *Off*.
- **Secure folders:** new folders and password changes use PBKDF2 with **600,000** iterations (older folders keep opening with their own setting; an *Upgrade* strip re-encrypts them with the same password). New passwords need at least 10 characters and common passwords are refused.
- **Password changed on another device:** a device that still holds the old key in memory now locks the folder and asks for the new password instead of saving notes with the old key (which made them unreadable). This also works between two tabs on the same computer.
- **Fixes:** changing a secure folder's password while it is unlocked no longer fails with "Current passphrase is wrong"; the Supabase "lock option is deprecated" warning on chrome://extensions is gone.

## What changed in 2.1.2

Clean libraries and automated security checks (`specs/ROADMAP-SEC.md` T1–T3). No new permission, no change to how notes are stored.

- **Editor: Tiptap 3** (3.32.1) — clears the remaining moderate Tiptap advisories (`mergeAttributes` / `__proto__`). The note schema is unchanged (links and underline stay off, so pasted / synced / restored `<a href>` is still removed); opening a note still never triggers a save.
- **Build tools: vite 6** (6.4.5, esbuild 0.25) — fixes the dev-server advisories. `npm audit` now reports **0 vulnerabilities**.
- **CI (GitHub Actions) + Dependabot:** every push, pull request and a weekly run check `npm audit`, build (`vue-tsc`) and run every `specs/*.test.mjs`; Dependabot proposes library and action updates.

## What changed in 2.1.1

Security hardening (from an internal "think like an attacker" review — `specs/SEC-REDTEAM-2026-10-29.md`). No new permission.

- **Libraries patched:** `prosemirror-view` 1.42.8 (fixes an XSS in paste handling of the note editor), Vue 3.5.44, Tiptap 2.27.3 and build tools — `npm audit --omit=dev` has no high-severity issue left. (Remaining: moderate Tiptap advisories that need the Tiptap 3 upgrade; a `vite` dev-server advisory that does not affect the built extension.)
- **Stricter Content Security Policy (CSP):** `default-src 'self'`; images only from the extension or `data:`; no frames, `<base>` or form posts.
- **Bookmarks:** restoring a backup never re-creates `javascript:` / `data:` links (the confirmation tells you how many are skipped); exported HTML escapes every link.
- **Calendar link (Google Calendar):** control characters in event titles / descriptions can no longer inject lines into the calendar file (redeploy the `calendar-feed` Edge Function).
- **No silent image loads:** note HTML is parsed in an inert document when extracting text or pasting, so images inside notes or pasted content are never fetched in the background.

## What changed in 2.1.0

- **New — backup files (not signed in):** Settings › Backup, Termius-style — an **automatic backup** switch (on by default), "Last backup" time and **Back up now**. Automatic backup runs at most once a day when you open BBQOne and your data changed, into `Downloads/BBQOne` (one file per weekday, overwritten the next week → the last 7 days are kept). Secure-folder notes stay encrypted in the file.
- **New — restore from file:** replaces everything on this device. It opens in a tab (Chrome closes the popup when a file picker opens), shows a preview (what is in the file, what will be deleted, what was skipped), then asks twice; a safety backup of the current data is saved to Downloads first.
- **Security:** a backup file is treated as untrusted input — only known fields with the right types and lengths are kept; ids must be UUIDs; note content goes through the editor's own schema (scripts, images, iframes, links, inline handlers and styles are removed); bookmark links other than http(s) / ftp / file (e.g. `javascript:`, `data:`) are dropped; `__proto__` keys cannot pollute objects; limits on file size (50 MB), rows, tree depth and PBKDF2 iterations.
- **Versioning:** new features bump the middle number (2.0.1 → 2.1.0); big refactors / upgrades bump the first.

## What changed in 2.0.1

- **Faster with large libraries:** opening a folder of 600 notes ~3 s → ~0.2 s; searching 2,000 notes ~12 s → ~0.3 s (searches the text you wrote, not the HTML markup); the popup no longer rewrites its cache on every open; the extension package shrank from 11 MB to 3.2 MB.
- **Bundled font:** Inter ships with the extension — no Google Fonts request, so without signing in BBQOne makes no network requests at all, and the popup draws instantly on slow networks.
- **New — address bar search:** type `bbq` + Space in Chrome's address bar, then a keyword. **Enter** opens the note in BBQOne; **Alt+Enter** copies the whole note.
- **Calendar:** up to 6 events per day — a day cell shows 2 plus a full-width "+n more" row that opens the day; the header chip shows how many events the day has ("5 events"; a single event shows its title, and hovering lists every title); the Upcoming panel lists all of today and 3 of tomorrow with "Show n more". Edit or delete a whole repeating series (this event / this and following / all).
- **Layout:** the header spans the full width with the logo top-left; the side rail below shows icons only, with a tooltip on hover. Bookmarks: backup is the ☁↑ icon in the Backups header, and the search box sits at the top of the browser column.
- **Dialogs:** Esc closes only the innermost dialog or menu — never the extension; clicking outside a dialog no longer closes it (close with ✕ or Esc), so half-typed text is never lost.
- **Fix:** without signing in, deleted notes, sections, and events no longer come back after reopening the popup.

## What changed in 2.0.0

- **New layout:** vertical navigation rail (icons; ☰ opens labels as an overlay; Settings + account at the bottom). The header now holds the brand, a wider calendar chip, theme and sync.
- **Calendar:** redesigned event dialog (segmented repeat, occurrences stepper, date chips), tap a title to mark done (✎ edits), overdue items can be ticked one by one in the Upcoming panel, chip shows whole titles + "+n".
- **Google Calendar link:** one-way private iCalendar link per account (Settings › Google Calendar).
- **One icon language:** a single icon set — delete is always 🗑, close is ✕; flat "popover" styling everywhere; input dialogs drop the redundant Cancel button (✕ / Esc close them).
- **Bookmarks:** the bookmark PIN was removed; the tab opens directly and auto-backup is never blocked.
- **Fixes:** Esc closes confirm dialogs; cached folders / events no longer saved as objects; English / Vietnamese copy cleaned up (no more "[ X ]" labels).

## What changed in 1.3.3

- **Notes UX:** Settings menu on folder/note rows (rename / move between regular folders / delete). Double-click and F2 rename unchanged; folder right-click secure menu unchanged. Move is regular-folder only (secure moves deferred).
- **Dark mode:** Deeper charcoal surfaces, mid blue accent (`#3b82f6`), clearer delete-warning copy, and calendar event chips that stay readable on dark cells (soft solid fill + left color rail).
- **Login:** Removed redundant `SECURE · ENCRYPTED` footer line.

## What changed in 1.3.2

- **Icon:** Refreshed extension icons (16/32/48/128) with tighter framing for Chrome toolbar and store listing.
- **Sync hardening:** Quota-aware local storage (`unlimitedStorage`), offline edit safety, and CWS polish from the N-series work.

## What changed in 1.2.2

- **Undo delete:** Closing the extension popup during the 5s undo window **commits** the delete (no spurious revert when reopening). Pending deletes are flushed via background + storage queue.
- **Calendar:** Subtle per-event pastel colors on the month grid (stable per event id).

---

## What changed in 1.2.1

- **Performance:** Dashboard loads from cache first; network refresh runs in the background with timeouts.
- **Offline:** Local edits while offline; auto-sync when the network returns (signed-in users).
- **Calendar:** Overdue-events reminder on sign-in; click event opens day list (not edit form); tooltips for truncated titles.
- **UI:** Header brand/tab hierarchy polish; privacy policy page restyle.

---

## What changed in 1.2.0

- **Added:** Calendar tab (month grid + today/tomorrow banner + per-day events, max 3/day in v1).
- **Added:** UI refresh across notes, bookmarks, and dashboard surfaces.
- **Removed:** In-page translation feature, personal dictionary, and the associated content script on `<all_urls>`.
- **Removed:** Host permission `https://api.dictionaryapi.dev/*`.
- **Removed:** Permissions `scripting`, `activeTab`, `tabs`, `identity` (no longer needed without translation/dictionary).
- **Remaining permissions:** `storage`, `unlimitedStorage`, `contextMenus`, `alarms`, `clipboardWrite`, `offscreen`, `bookmarks`, `downloads`, and host `https://*.supabase.co/*`.

See [`docs/CHROME-STORE-PERMISSIONS.md`](docs/CHROME-STORE-PERMISSIONS.md) for the full per-permission justification.

---

## Privacy & data

- **Anonymous / not signed in (default):** notes, bookmark snapshots, and calendar events are stored **locally** in `chrome.storage.local`. No account is required for core workflows. No network requests are made. Backup files (Settings › Backup) are saved only to your own Downloads folder.
- **Signed in:** data syncs to **your** configured Supabase project; access is gated per user by Row Level Security (`auth.uid() = user_id`).
- **Encrypted surfaces:** Secure Folder notes (and notes of accounts that turned on account encryption) are encrypted client-side (AES-GCM) before upload. Other notes, folders, bookmark backups, and calendar events are stored as plaintext under your account (isolated by RLS, not end-to-end encrypted). Calendar events stay unencrypted on purpose so the optional Google Calendar link can work.
- **Passwords & encryption tools:** the master password, random and generated passwords, and the text and passwords used for encryption stay in the extension page's memory only — never stored, never sent, never synced.
- **Google Calendar link (optional):** a private, one-way iCalendar link (Settings › Google Calendar). Anyone with the link can read your calendar; create a new link or turn it off anytime.
- **No content scripts.** BBQOne does not inject scripts into the pages you visit.
- **No tracking, no analytics, no ads.**

Full policy: [`docs/privacy-policy.html`](docs/privacy-policy.html) — also hosted at <https://hghungdev.github.io/bbq-one/privacy-policy.html>.

---

## Install

**End users:** install BBQOne from the [**Chrome Web Store**](https://chromewebstore.google.com/detail/bbqone/ceapgalokgiaajogfjjkcaidnkpmplll), then pin the extension and open it from the toolbar.

**Developers / testers:** see [Development](#development) to load an unpacked build from `dist/`.

---

## Keyboard shortcuts

`Alt+Shift+O` works anywhere in Chrome and `bbq` in the address bar; the other shortcuts apply inside BBQOne (where supported). Settings › Keyboard shortcuts shows the full list.

| Shortcut | Action |
|----------|--------|
| `Alt+Shift+O` | Open BBQOne — change it at `chrome://extensions/shortcuts` (Chrome leaves it unset if another extension already uses it) |
| `F2` | Rename the selected note, or the active folder if no note is selected |
| `Ctrl` + `F` | Focus search |
| `Ctrl` + `N` | Create a new note in the active folder (blocked if the folder is locked) |
| `Ctrl` + `S` | Flush save for the open editor |
| `Ctrl+Enter` | In Passwords & encryption: create a password, encrypt, or decrypt |
| `bbq` + `Space` (address bar) | Search notes (one row per section); **Enter** opens it, **Alt+Enter** copies that section |
| `Esc` | Closes the innermost dialog / menu / search — never the extension (click outside to close it) |

On macOS, use `⌘` instead of `Ctrl` where the browser maps it.

---

## Development

### Prerequisites

- **Node.js** 24.7 or later (CI uses 24; the crypto test harnesses in `specs/` need `crypto.argon2Sync`)
- **npm**
- A modern **Chromium-based** browser (Chrome, Edge, etc.)

### Setup

```bash
git clone <repository-url>
cd bbq-one
npm install
cp .env.example .env
# Edit .env per .env.example comments (required for cloud/auth features in dev builds)
```

### Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Development build with hot reload |
| `npm run build` | Type-check + production bundle (extension output) |
| `npm run build:store` | Release build for the Chrome Web Store: same as `build`, but fails if the CSP cannot be pinned to the Supabase host in `VITE_SUPABASE_URL` |
| `npm run type-check` | TypeScript only |
| `npm run preview` | Preview CLI (optional; primary workflow is loading `dist/` in Chrome) |
| `npm run sync-version` | Copy the extension version from `public/manifest.json` into `package.json` (runs before every build) |

### Load in Chrome

1. Run `npm run build`.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. **Load unpacked** → select the **`dist/`** directory.
5. After changing `.env`, rebuild and click **Reload** on the extension card.

### Tech stack

- **Vue 3** (Composition API + `<script setup>`) + **Pinia** + **Vue Router**
- **TypeScript** (strict mode via `vue-tsc`)
- **Vite** + **@crxjs/vite-plugin** (MV3 bundler)
- **Tiptap** (note editor) + **Shiki** (syntax highlighting)
- **Supabase** (optional cloud sync — Auth + Postgres + RLS)

---

## Configuration

- **Environment:** copy `.env.example` to `.env` and set the variables documented there. Never commit secrets.
- **Backend:** database schema and migration scripts live under `supabase/` for teams that self-host the data plane.

The repository is **public**; keep deployment specifics, keys, and architecture runbooks out of this README.

---

## Contributing

Issues and pull requests are welcome. Please:

1. Keep changes focused and match existing code style.
2. Run `npm run type-check` (and `npm run build` before submitting larger changes).
3. Avoid committing `.env` or credentials.

---

## License

See **`package.json`** (`private` field and any future `license` entry) or add a **`LICENSE`** file to the repository for explicit terms.

---

<p align="center"><strong>BBQOne</strong> — notes, bookmarks, calendar, and passwords, your way.</p>
