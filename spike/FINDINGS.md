# M0 spike findings

Baileys `@whiskeysockets/baileys` 7.0.0 (exact), Node 24, Windows 11. Fill each result from `data/summary.json`, the terminal log and `fixtures/`, not from memory.

Result values: **yes**, **no**, **partial**, or **not tested**.

## How to run

```powershell
cd "C:\Users\PC\Documents\WEB DEV\PERSONAL PROJECTS\whatsapp-ai-gateway\spike"
copy .env.example .env
npm.cmd start
```

- Scan the QR code from WhatsApp on the phone: Linked devices > Link a device. Or set `PAIRING_NUMBER` in `.env` to get a pairing code.
- After the first scan WhatsApp asks for a restart. The script reconnects by itself (logged as `restartRequired`).
- Stop it with Ctrl+C. That writes `data/summary.json` (it is also written every minute). Ctrl+C does not unlink the device.
- To unlink: phone > Linked devices > tap the device > Log out. Then delete `spike/data/auth`.
- Log lines show labels like `group#1a2b3c4d`. Same chat, same label, across restarts. No text, names or numbers are printed.

What stays on this machine, all git-ignored: `data/auth` (the session, treat it as a password), `data/summary.json`, `data/hash-salt`, `fixtures/` (redacted payloads; read them before copying any into tests).

## Checklist

| # | Test | How | Result | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Link the account | Scan QR or use a pairing code | **yes** | QR scan, 2 Dec 13:37. One `515 restartRequired` right after the scan, then connected (expected). |
| 2 | Session survives restart | Ctrl+C, `npm.cmd start` again; no QR should appear | **yes** | `auth=saved session`, connected in 2 s, no QR. Ctrl+C also wrote `summary.json`. |
| 3 | 1:1 incoming text | Have someone message you | **yes** | 2 Dec 13:40: `messages.upsert/notify lid#51779746 extendedTextMessage addressing=lid chatAlt=pn from=them`. Chat arrives as a LID with the phone JID as `remoteJidAlt`. |
| 4 | 1:1 media with caption | Image with caption | | |
| 5 | Group incoming text | Message in a group you are in. Priority: the target job group (`TARGET_GROUP=reerac`, matched 1 of 2 groups as `group#934ac5b5`). Lines are tagged `TARGET` with text length and link count. | | |
| 5c | Self contact (other number) | Send "testing 1 2 3" from the other number; later forward a job post to it | **yes** | 2 Dec 13:44: marker detected, saved as `lid#51779746` + `pn#05d2cd9d` in `data/targets.json`. 13:46: forwarded job post arrived in full as `extendedTextMessage`, `textLength=1038 links=0 email=yes`, `contextInfo.isForwarded=true`, `forwardingScore=1`. The post gave an email to apply, not a link. Fixture: `messages.upsert__notify-target-self-extendedTextMessage__2.json`. |
| 5a | Target group in history | INITIAL_BOOTSTRAP history fixture | **yes** | The first history chat is the target group (`934ac5b5@g.us`, name present, 14 chars). Its history messages include text posts (`conversation`) and image posts (`imageMessage`), senders as LIDs with no `participantAlt`. So the group uses image flyers too: OCR matters in M4. |
| 5b | Target group job post | A job post pasted in the target group: does the full text arrive (`textLength` > 0, `links` > 0)? Is it text or an image flyer? | | |
| 6 | Group sender identity | Look at `sender=` and `senderAlt=` on group lines (lid or pn?) | | |
| 7 | Channel post | Follow a busy channel; wait for a post; look for `CHANNEL POST` or any `newsletter.*` event | | |
| 8 | Edit | Sender edits a message (look for `protocolMessage:MESSAGE_EDIT` or `messages.update`) | | |
| 9 | Delete for everyone | Sender deletes (look for `protocolMessage:REVOKE` or `messages.delete`) | | |
| 10 | Reaction | React to a message | | |
| 11 | Own messages from phone | Send from your phone; check `from=me` lines | | |
| 12 | History on first link | `history:*` counters in summary.json | **partial** | `data/summary-first-link.json`. INITIAL_BOOTSTRAP: 96 chats (52 lid, 41 pn, 3 group), 353 messages. RECENT: 91 chats, 471 messages. PUSH_NAME: 552 contacts. No channel chats in history. |
| 13 | Network drop | Turn Wi-Fi off 2 min, back on; it should reconnect without a QR | | |
| 13b | Messages sent while offline | Stop the spike, send from the other number, restart | **yes** | 2 Dec: stopped 13:52:30, message sent while offline, restarted 13:52:57. Delivered at 13:52:58 as `messages.upsert/append` (not `notify`), `textLength=23`, before the `Connected.` line. Ingest must accept both `append` and `notify`. Longest gap tested: under 1 minute. |
| 14 | 24 hour run | Leave it running; compare `disconnect` counters and `connectedSince` | | |
| 15 | Phone notifications still arrive | Normal phone use while linked | | |

## Observations

- 1:1 chats arrive under both `lid` and `pn` JIDs (52 vs 41 in history). The same person may appear under either, so M2 must merge on the LID/PN mapping (`lidPnMappings` and `lid-mapping.update`).
- Your own linked-device sync traffic arrives as `messages.upsert` protocol messages from your own LID chat (`HISTORY_SYNC_NOTIFICATION`, `APP_STATE_SYNC_KEY_SHARE` and others). Ingest must ignore `protocolMessage` types other than REVOKE and MESSAGE_EDIT.
- Extra events seen: `settings.update`, `labels.edit` (business labels), `messaging-history.status`.
- `encHandle` and `nonce` (media handles) were not redacted at first. Added to the redaction list and scrubbed from saved samples on 2 Dec.
- Windows: PowerShell blocks `npm.ps1`, so use `npm.cmd start`. Ctrl+C then shows "Terminate batch job (Y/N)?"; answer Y.

## Verdict

| Source | Status after spike |
| --- | --- |
| Individual chats | |
| Groups | |
| Channels | |

Decision for M1: proceed with Baileys / proceed without Channels / switch to fallback.
