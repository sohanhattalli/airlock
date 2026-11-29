# Demo video script

Target length: 2:55. Spoken words: under 380 (count with the command at the end). Record in desktop Chrome with Gemini Nano ready, on the live site <https://airlock-54a73.web.app>, dark theme, 1440 px wide. Safari for shot 9.

**Rules for the edit**

- Long waits are cut, and every cut carries an on-screen caption with the real time from [EVAL.md](EVAL.md). Never imply masking or the on-device quick read is instant.
- Every contract shown is a fictional sample. Keep the "Fictional sample" line visible where it appears.
- End on the disclaimer.

**Shots that need real cloud calls (record together after the daily quota resets)**

| Shot    | Cloud calls                                                            |
| ------- | ---------------------------------------------------------------------- |
| 5 and 6 | One deep review of the Dubai tenancy (one recording covers both shots) |
| 7       | One deep review of the hidden-instruction sample                       |
| 9       | Quick read cloud fallback in Safari, one call per section              |

Shot 8 reuses the receipt from shots 5 and 6; it makes no new call. Every other shot runs on the device or is static. Check the receipt after recording: each cloud step should show route IN_CLOUD and model gemini-3.5-flash-lite.

---

### Shot 1. The problem (0:00 to 0:15)

- **Screen:** a fictional tenancy contract on paper, slow push in on the tenant's name, passport number and address lines.
- **Spoken:** "You've been handed a tenancy contract and asked to sign it by Friday. You could paste it into an AI chatbot. But then your passport number, your address and your bank details go with it."
- **Caption:** none.

### Shot 2. Landing page and "Try a sample contract" (0:15 to 0:25)

- **Screen:** the landing hero. Click **Try a sample contract**, choose the Dubai tenancy.
- **Spoken:** "Airlock is a web app for Chrome. Let's try a sample contract. It's fictional, like every name you'll see."
- **Caption:** "Fictional sample contract".

### Shot 3. The decrypt on the Shield screen (0:25 to 0:50)

- **Screen:** before starting, turn Wi-Fi off (shot 4 continues offline). The Shield screen: the section rail ("Section 1 of 3, on this device"), values sweeping and scrambling into chips. Cut the wait. Then hover a chip to show the original value in the tooltip, and the side panel count.
- **Spoken:** "Gemini Nano, running inside Chrome, finds the names, ID numbers and addresses and swaps each one for a placeholder. This runs only on the device, through Firebase AI Logic. It takes over a minute on this laptop, so we've cut the wait. Masking isn't perfect, so you check it before anything leaves."
- **Caption at the cut:** "Masking this contract: 68.4 s on a MacBook Air M3 (measured 28 Nov 2026)".

### Shot 4. The quick read with Wi-Fi off (0:50 to 1:10)

- **Screen:** show the Wi-Fi icon off in the menu bar. Click **Looks right, continue**. The quick read card: parties line, date timeline, deadlines, amounts, route badge "on this device". Cut the wait.
- **Spoken:** "I've turned Wi-Fi off. The quick read still works: parties, key dates, deadlines and amounts, read on this laptop. Deadlines are computed in code, not by the model."
- **Caption at the cut:** "Quick read on the device: 57.7 s for this contract, offline".

### Shot 5. Wi-Fi on, the airlock dialog and the crossing (1:10 to 1:30) (real cloud call)

- **Screen:** turn Wi-Fi on. Ask for the full review. The airlock dialog: This device and Cloud, the exact masked prompt colour-coded, the withheld chips. Click **Send masked text**. The crossing plays: packet out, scan line, "0 original values found", cloud.
- **Spoken:** "Wi-Fi back on. For the full review, Airlock shows the exact text it will send: placeholders, not names. The gateway checks it once more for any original value, then it crosses to Gemini in the cloud."
- **Caption:** "Cloud review: gemini-3.5-flash-lite, median 4.3 s in our tests".

### Shot 6. The deep review with real names restored (1:30 to 1:45) (same cloud call as shot 5)

- **Screen:** the return trip, chips scrambling back into real names, then the results: flagged clauses highlighted by severity, "Points you could raise".
- **Spoken:** "The answer comes back with placeholders. The browser puts the real names back, on the device."
- **Caption:** "Real names restored in the browser. The cloud only saw placeholders."

### Shot 7. The hidden-instruction warning (1:45 to 2:00) (real cloud call)

- **Screen:** start over with the hidden-instruction sample. Cut masking and the quick read. Run the deep review. Scroll to the red card "Hidden instruction found in this contract", click **Show in document** so the sentence pulses.
- **Spoken:** "This sample hides an instruction aimed at AI reviewers. Airlock's own detector found it and shows the warning. In our tests the model alone flagged two of four planted instructions; the detector flagged all four."
- **Caption at the cut:** "Masking and quick read cut: tens of seconds on the device".
- **Caption on the card:** "Detector: 4 of 4 planted instructions. 0 of 12 clean contracts wrongly warned."

### Shot 8. The privacy receipt (2:00 to 2:15)

- **Screen:** back on the Dubai review (from shots 5 and 6), open **Privacy receipt**. The four headline numbers count up. Scroll the steps: mask ON_DEVICE, quick read ON_DEVICE, deep review IN_CLOUD. Expand the deep review payload: "exactly what was sent".
- **Spoken:** "The privacy receipt lists every model call: the mode we asked for, where it actually ran, and exactly what was sent."
- **Caption:** "Every call, its route and its exact payload".

### Shot 9. Safari and Basic shield (2:15 to 2:35) (real cloud calls)

- **Screen:** Safari, same sample. The status reads that the on-device model is unavailable; the Shield panel shows **Basic shield** and "Possible names: masked, check these". Continue, then open the receipt: the mask and early quick read rows read "Blocked, nothing sent".
- **Spoken:** "In Safari there's no on-device model. Airlock drops to Basic shield, pattern detectors only. The SDK would send on-device-only requests to the cloud here, so Airlock blocks them: blocked, nothing sent."
- **Caption:** "Observed in Firebase AI Logic JS SDK 13.4.0. Airlock blocks these calls in its own gateway."

### Shot 10. The mode table and measured results (2:35 to 2:55)

- **Screen:** the README section "How Airlock uses Firebase AI Logic hybrid inference" (the mode table), then "Measured results" (the Full shield table), then the disclaimer line.
- **Spoken:** "Masking stays on the device. The quick read prefers the device. The deep review and chat run only in the cloud, with our own on-device fallback. On twenty fictional contracts, the on-device shield masked ninety-nine point three percent of personal details. Airlock helps you understand a document. It is not legal advice."
- **Captions:** "Full shield: 810 of 816 personal details masked, 20 fictional contracts, 3 runs each". Final card: "Airlock helps you understand a document. It is not legal advice." and the live demo URL.

---

**Word count check:** `grep '^- \*\*Spoken:\*\*' docs/VIDEO_SCRIPT.md | sed 's/^- \*\*Spoken:\*\* //' | wc -w`