# Airlock product specification

This is the source of truth for scope. If a feature is not described here, it is not built (AGENTS.md R9).

## 1. Product

Airlock helps a person understand a contract before signing, without the contract leaving the device.

- **Audience:** renters, new hires and freelancers.
- **Moment of use:** the day they are handed a tenancy contract, job offer or services agreement.

## 2. Pipeline

### Step 1: Ingest

Sources:

- pasted text;
- a `.txt` file;
- a text-based `.pdf`: text is extracted in the browser with `pdfjs-dist`, with no AI;
- one photo of a page (prompt 7, later).

Documents longer than `max_doc_chars` are rejected with a friendly message.

### Step 2: Chunk

Split on paragraph boundaries into chunks of at most `chunk_chars` characters. Never split inside a sentence, unless a single paragraph exceeds the limit; then split that paragraph on sentence ends.

### Step 3: Mask

**3a. Detectors** (deterministic, always run):

- email addresses;
- phone numbers;
- IBAN-shaped strings: two letters, two digits, then 11 to 30 letters or digits (single spaces allowed). They are masked even when the mod-97 check fails, because a mistyped IBAN still identifies someone. Whether the check passed is recorded on the entity, for the lab report only;
- organisations: 1 to 5 capitalised words (allowing "&" and "of") followed by a legal suffix (LLC, L.L.C., Ltd, Limited, PJSC, PSC, Inc, Corp, plc, FZE, FZ-LLC, GmbH, SA, AG, LLP, Co. or Co, but not "Co-op"), or a capitalised sequence of 2 to 6 words containing "Bank"; never across a line break, and not when every name word is a role word ("the Company Ltd"); typed ORG;
- UK sort codes: `NN-NN-NN` starting within 20 characters after the words "sort code" (any case), typed ACCOUNT;
- payment card numbers;
- national ID patterns, including UK National Insurance numbers and Indian GSTIN ("07AAAAA0000A1Z5") and PAN ("ABCPR0000K", fourth letter a valid holder type);
- passport numbers near the word "passport";
- licence and registration numbers: an ID-like token (5 to 24 letters, digits or dashes, at least one digit) starting within 20 characters after "licence number", "license number", "driver's licence", "driver's license", "company number", "registration number", "VAT number", "tax number", "TRN number", "identification number", "employee number" or "staff number" (any case; "no." for "number");
- street addresses, without any model: a unit ("Villa 17", "Office 1204", "Flat 2", "Apartment 3B", "Unit 14", "Suite 600", "Building 7"), a PO Box, a numbered street ("44 Palm Shade Road"), "Street 4B" or a named tower ("Lantern Tower 2"), joined with up to six following comma-separated pieces of capitalised words or numbers (area, city, postcode, country), stopping at a label such as "Email:" or "Emirates ID", at a piece that holds an ID, account, phone or email match (so the ID stays its own ID entity), a date or lowercase text. Masked by default, so a Basic shield masks addresses too;
- URLs;
- any run of 8 or more digits.

**3b. Model extraction** (on-device only). Per chunk, extract people, organisations, street addresses and other identifying numbers as exact text spans, using structured output. Spans that do not occur in the chunk are dropped (hallucinated). Spans the prompt forbids are dropped by code too: role words, defined terms, a place on its own, job titles, dates, amounts and common words. With prompt `mask.v2`, detector hits (including dates and amounts) are replaced with placeholders before the chunk is sent, and spans containing a placeholder are dropped. Address pieces in one chunk that are separated only by a comma and whitespace are joined into one span, together with a leading unit designator ("Unit 4") and up to two trailing city or postcode segments (", Dubai"). Progress is reported after each chunk so the Shield screen can show sections as they finish.

**3c. Merge** into an entity map with stable placeholders:

| Placeholder   | Entity                     |
| ------------- | -------------------------- |
| `[PERSON_1]`  | person                     |
| `[ORG_1]`     | organisation               |
| `[ADDRESS_1]` | street address             |
| `[ID_1]`      | ID or registration number  |
| `[EMAIL_1]`   | email address              |
| `[PHONE_1]`   | phone number               |
| `[ACCOUNT_1]` | bank account, IBAN or card |
| `[URL_1]`     | URL                        |

The same value always gets the same placeholder across the whole document. Dates and money are detected but not masked by default, because the review needs them. The user can switch masking on for either type.

**3d. Shield level:**

- `full`: 3b ran on-device for every chunk;
- `basic`: the on-device model was unavailable and only 3a ran.

**3f. Missed-name safety net.** After 3b and 3c, code lists capitalised sequences of 2 to 4 words on one line (never across a line break) that are still visible (hyphens, apostrophes, initials and particles such as "bin" or "van der" allowed), excluding position-capitalised leading words, role words, defined terms, months and days, places, job titles, common words, and organisation, legal and address keywords. For each, the on-device model answers "is this exact text the name of a person?" (yes or no, `ONLY_ON_DEVICE`, part of the mask step). Confirmed names are masked as PERSON. In a Full shield the rest are shown on the Shield screen as "possible name", not masked (the on-device model's yes or no decides; the measured recall and false-positive numbers are for this behaviour). In a Basic shield no model checks them, so every candidate is masked by default as PERSON marked suspected, and listed as "Possible names: masked, check these", where one click unmasks a false positive. Single-word names cannot be caught this way.

**3e. Review.** The user reviews the masked document and can unmask an item, or mask a new selection, before continuing.

**3g. Basic shield check.** In a Basic shield no model has checked the names, and the next step can reach the cloud (the quick read's cloud fallback, then the deep review on the same masking). So "Looks right, continue" first lists any name-like sequence the masking leaves visible (3f's candidate rules, including values the person unmasked) and asks: "Mask these" is the default; "Send anyway" continues and is recorded in the ledger as a count, never the names. Chat questions in a Basic shield get the same check ("Edit question" by default, or "Send anyway"). A one-word name is not caught without the on-device model.

### Step 4: Quick read

Per chunk, mode `PREFER_ON_DEVICE`, structured output, then a deterministic merge in code. Input is masked text only. When `cloud_enabled` is false, it runs as `ONLY_ON_DEVICE` instead, so it can never fall back to the cloud.

The merge keeps a money amount or a date only if it contains a digit, drops a date whose label just repeats the date and a party that is only a role in brackets ("[Tenant]"), and drops any item that mentions a placeholder not in the entity map. A watch-out saying the document contains instructions aimed at AI is kept only when the deterministic detector (`core/injection.ts` `findInjections`: a sentence that names an AI or review software and tells it what to do) finds such text; when it does, that warning is always shown. The quick read prompt is versioned separately; the default is `quickRead.v2` (at most 3 obligations and 2 watch-outs per section; the merge still caps the document at 5 and 3).

To shorten the wait, the quick read starts on each masked section as soon as masking finishes, while the person is still on the Shield screen. Until they confirm the masking, it runs `ONLY_ON_DEVICE`, so nothing reaches the cloud before they have approved what is masked. Changing the masking rereads only the sections whose masked text changed. After confirmation, any section still missing runs normally (`PREFER_ON_DEVICE`).

**Parties, key dates and deadlines (in code).** The quick read card's parties line is built in code from the contract, not by the model: "Role: Name" line labels, `"Role" means Name` definitions and `Name … (the "Role")` clauses, where a person or organisation from the entity map stands next to the role (`core/keyTerms.ts`). Banks, witnesses and bare role words are never listed. "Key dates" keep calendar dates only. "Deadlines and notice periods" are found in code from the wording ("days' notice", "within", "at least … before"), each labelled with who must act and what for. Where a period counts from the term's stated start or end, the date is computed in code ("by 18 July 2027"); no model does date arithmetic. Periods that are really amounts ("three months' rent") go to Amounts. Periods inside an "if …" condition are not deadlines.

### Step 5: Deep review

Runs only after the user confirms a screen that shows what will be sent. Cloud first on the whole masked document, structured output. The request is sent `ONLY_IN_CLOUD`: with `PREFER_IN_CLOUD` the SDK silently re-ran the whole review on the device after a cloud error such as 429 (it falls back on any fetch error). The on-device fallback is instead the explicit lite review below, which runs only when offline or after a network failure, records why, and waits for the quick read to finish so the on-device model is never used twice at once.

On 429 (rate limit or quota) the deep review and chat never back off and retry the same model, and never fall back to the device: they move to the next model in `deep_models` (each at most once). A per-day quota (quota ID containing "PerDay") also marks that model as skipped until the reset (the response's retry delay, otherwise midnight Pacific), remembered in this browser, so it is not called again that day. If every model is out for the day: "Today's free cloud review limit has been reached. Masking and the quick read still work on this device." The pipeline pauses (`deepBlocked`) and offers the on-device lite review as an explicit choice, with that reason in its banner. For per-minute limits only: "The cloud review is busy. Try again in a minute." The ledger records the status, the model, the retry-after value and the quota named in the response, when given. The same one-time switch applies when a deep model has not answered within `deep_timeout_s` (the call is abandoned; if every model is too slow: "The cloud review is slow right now. Try again in a minute.") and on HTTP 500, 502, 503 or 504. A 500 or 503 is first retried once on the same model after about 2 seconds (2.0 to 2.4 s, recorded in the ledger); a 502, a 504 or a second failure switches at once. If every model fails with a server error, the labelled lite review runs. When every deep model answered 429 per-minute ("busy") or timed out ("slow"), the deep review stops with that message and also offers the on-device lite review as an explicit choice ("Run the lite review on this device"), with that reason in its banner, like the daily-limit state. A 429 and other 4xx are never retried on the same model. The confirm screen may appear while the quick read is still running; the deep review then runs in the cloud while the quick read finishes on-device (pipeline state `reviewing`).

If the review cannot reach the cloud, rerun per chunk with a lighter prompt on the device and label it **"Lite review"** with its reason: "Offline" or "Cloud unavailable while online". The lite prompt (`liteReview.v3`) is given the contract's own defined roles, found in code (quoted terms such as (the "Client"), "X means" definitions, and party labels such as "Landlord:"), as a data block, and must use only those roles or "you"; a flag whose "why" names any other role is dropped in code and logged. It also skips governing law, jurisdiction, schedules, inventories and meeting logistics as boilerplate. Like v2, it refers to people only by contract role (enforced: a placeholder or name in "why" is retried once, then that section's flags are dropped and logged), allows zero flags per section, skips standard boilerplate, and the lite review shows at most six flags, highest severity first. When the browser already reports being offline, or the cloud call fails with a network error, go straight to the lite review. A prompt too large for the on-device budget runs as `ONLY_IN_CLOUD`, because it could not fall back anyway. `cloud_enabled = false` never becomes a lite review: the deep review stops with its clear message.

Every review, cloud or lite, passes the same injection check: a flag pointing at a sentence `findInjections` found is marked as an injection (the red "Hidden instruction found" card); a flag whose explanation claims a hidden instruction the detector did not find is dropped and the drop is written to the ledger. Model output alone never raises the warning.

Each flag's quote is checked against the masked document (whitespace and quotation marks normalised). A near match (at least 80% of the quote's words in one sentence) is replaced by that sentence and marked repaired; anything else is kept and labelled unverified.

Thinking counts against the output limit, and `gemini-4-hydrogen` cannot turn thinking off, so the cloud steps set explicit limits: deep review 16,384 output tokens with thinking level HIGH, chat 8,192 with HIGH, quick read fallback 4,096 with the fast model's default. A cloud response that stops with finish reason `MAX_TOKENS` is never retried with the same settings: it is retried once with double the limit, then fails with a clear "review was too long" error. On-device responses report no finish reason; a cut-off one fails the schema check and is retried once.

An output guard rejects a response that contains a placeholder not in the entity map, a URL or email address not in the masked document, an original value from the entity map, or more than ten flags. It retries once, then fails with a clear error; the broken rule is written to the ledger.

### Step 6: Follow-up chat

Multi-turn, mode `ONLY_IN_CLOUD`. Models, in order: `cloud_model_fast`, then each model in `deep_models` (skipping repeats and models out of quota for the day). Each attempt has a deadline of `deep_timeout_s` for the first text and for every gap between streamed pieces; when it passes, the request is aborted (AbortController), the stream stops being read, and the next model is tried. A 500 or 503 is retried once on the same model after about 2 seconds; any other failure moves to the next model. Text already streamed from a failed attempt is withdrawn. Every attempt is written to the ledger with the model tried and its outcome. If every model fails, the person sees a clear error with Retry; a failed question does not use up a turn. Context: the masked document plus the deep review. User messages are masked with the existing entity map before sending. Unavailable offline, with a clear reason. The system instruction is fixed per prompt version; the document and each question are sent inside data blocks. The leak check runs on the whole payload before every turn, and replies stream. At most `max_chat_turns` questions.

### Step 7: Unmask

Replace placeholders with the original values in the browser before display.

### Step 8: Receipt

Built from the ledger and the entity map. The masked contract text is called "masked" only when nothing was sent unmasked by the person's choice; otherwise "masked, except N items you chose to send", where N counts values the person unmasked that appear in what was sent plus name-like values sent with "Send anyway" (the same in the copied text and in the saved receipt counts). A failed or timed-out call names the model that was tried (and, in the copied text, "tried gemini-3.8-flash" and how it ended: timed out, rate limited, HTTP status).

## 3. Inference modes and why

This table goes in the README later.

| Step               | Mode                                                                | Why                                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| mask               | `ONLY_ON_DEVICE`                                                    | Raw text must never reach the cloud.                                                                                                                                             |
| transcribe (photo) | `ONLY_ON_DEVICE`                                                    | The image must never reach the cloud.                                                                                                                                            |
| quickRead          | `PREFER_ON_DEVICE` (`ONLY_ON_DEVICE` when `cloud_enabled` is false) | Instant, free and offline where possible; cloud fallback reaches every device.                                                                                                   |
| deepReview         | `ONLY_IN_CLOUD`, with an explicit on-device lite review as fallback | Needs whole-document reasoning; degrades to a lite on-device review offline. The SDK's own fallback is not used, so a cloud error can never silently become an on-device review. |
| chat               | `ONLY_IN_CLOUD`                                                     | Multi-turn is not supported on-device.                                                                                                                                           |

## 4. Data types

Defined in `web/src/core/types.ts`.

```ts
EntityType = PERSON | ORG | ADDRESS | ID | EMAIL | PHONE | ACCOUNT | URL | DATE | MONEY

Entity {
  id, type, placeholder, value,
  variants: string[],
  source: detector | model | user,
  enabled: boolean
}

EntityMap { docId, entities: Entity[], shieldLevel: full | basic }

Chunk { index, text, start, end }

Step  = transcribe | mask | quickRead | deepReview | liteReview | chat | diagnostic   // diagnostic: /lab only
Route = ON_DEVICE | IN_CLOUD

LedgerEntry {
  id, docId,
  kind: call | blocked | event,   // blocked: refused before sending; event: e.g. a re-chunk
  step, modeRequested, routeUsed,
  charsIn, charsOut, payload, ms, at, promptVersion,
  settings: { cloudModel, maxOutputTokens, schema, thinkingLevel },   // AGENTS.md R11
  attempt, ok, error?, note?,
  finishReason?,                                   // cloud only, e.g. STOP or MAX_TOKENS
  usage?: { promptTokens?, outputTokens?, thoughtsTokens? }   // cloud only
}

QuickRead {
  docType,
  parties: string[],
  keyDates: { label, date }[],
  money: { label, amount }[],
  obligations: string[]   // max 5
  watchOuts: string[]     // max 3
  routes: Route[]
}

Flag {
  clauseQuote,
  severity: low | medium | high,
  why, askBeforeSigning,          // askBeforeSigning is empty in a lite review
  quoteVerified: boolean,
  quoteRepaired?: boolean          // the quote was replaced by the nearest real sentence
}

DeepReview {
  summary, flags: Flag[], missingClauses: string[],
  negotiationPoints: string[], lite: boolean, route: Route
}

Receipt {
  shieldLevel, withheldByType, charsDocument,
  contractCharsSent,       // headline: masked contract text sent to the cloud
  instructionCharsSent,    // Airlock's prompt text outside the data blocks
  otherCharsSent,          // chat questions and the earlier review
  charsSentToCloud,        // the sum of the three
  routes: { step, route, count }[],
  entries: LedgerEntry[]
}
```

## 5. Storage

**Browser only** (IndexedDB, via the `idb` package): raw text, photos, the `EntityMap` and full ledger payloads.

**Firestore:** `users/{uid}/reviews/{reviewId}` with these fields:

- `title`
- `createdAt`
- `updatedAt`
- `shieldLevel`
- `maskedText`
- `quickRead`
- `deepReview`
- `receiptSummary` (counts only)
- `promptVersion`

Everything stored in Firestore contains placeholders, never original values.

## 6. Remote Config keys and in-code defaults

Fetched and activated when Firebase starts (the first app screen), then re-fetched in the background at most every 5 minutes in production (`minimumFetchIntervalMillis`), so `cloud_enabled = false` reaches open tabs within minutes. The gateway reads `cloud_enabled` before every cloud attempt, retries and model switches included.

| Key                         | Default                   | Purpose                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cloud_model_fast`          | `"gemini-3.5-flash-lite"` | Quick read cloud fallback, and the first chat model                                                                                                                                                                                                                                                                                                                                                        |
| `deep_models`               | `"gemini-3.5-flash-lite"` | Deep review and chat models, in order. Flash-Lite only: gemini-3.8-flash at LOW thinking did not complete within 35 s: 0 of 7 in the evaluation (EVAL.md), plus 2 live timeouts on Nov 28 (free tier). The chain (next model on 429, timeout or 5xx) is kept, so Remote Config can list more models, such as `gemini-3.8-flash` or `gemini-4-hydrogen` (which timed out at 60 s on employment-fixed-term). |
| `deep_thinking`             | `"gemini-3.8-flash:LOW"`  | Thinking level per deep model, `model:LEVEL` pairs (MINIMAL, LOW, MEDIUM, HIGH). Models not listed use their family default: Gemini 4.x HIGH, 3.8/3.7 Flash MEDIUM, others the model default.                                                                                                                                                                                                              |
| `chunk_chars`               | `2500`                    | Maximum chunk size in characters                                                                                                                                                                                                                                                                                                                                                                           |
| `max_doc_chars`             | `60000`                   | Maximum document size in characters                                                                                                                                                                                                                                                                                                                                                                        |
| `prompt_version`            | `"v1"`                    | Prompt set in use                                                                                                                                                                                                                                                                                                                                                                                          |
| `deep_timeout_s`            | `35`                      | Seconds a deep model may take before the deep review abandons it and moves to the next model in `deep_models`. Chat uses the same deadline per model, for the first text and between streamed pieces.                                                                                                                                                                                                      |
| `cloud_enabled`             | `true`                    | Kill switch for every cloud route. When false: mask and transcribe are unaffected (on-device only), quick read runs `ONLY_ON_DEVICE`, and deep review and chat are refused with a clear message before anything is sent.                                                                                                                                                                                   |
| `max_chat_turns`            | `10`                      | Follow-up chat limit                                                                                                                                                                                                                                                                                                                                                                                       |
| `ondevice_max_input_tokens` | `6000`                    | Safety budget below the documented on-device input limit                                                                                                                                                                                                                                                                                                                                                   |

## 7. Screens and routes

| Route               | Screen                                                                                                                                                                                                                                                                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                 | Home (landing page)                                                                                                                                                                                                                                                                                               |
| `/start`            | Home input: paste, drop a .txt or .pdf, or open a sample (`?samples=open` opens the sample menu). Every "Try" and "Paste" action leads here.                                                                                                                                                                      |
| `/shield/:id`       | Shield                                                                                                                                                                                                                                                                                                            |
| `/review/:id`       | Results: quick read, deep review and chat. The receipt is a drawer on this screen.                                                                                                                                                                                                                                |
| `/history`          | History                                                                                                                                                                                                                                                                                                           |
| `/lab`, `/lab/eval` | Diagnostics, not linked from the UI, and absent from production builds. In development builds only, panel 6 records each successful cloud deep review (masked text only, checked against the truth file) to `web/src/lab/recordings/` and can replay recordings instead of calling the cloud, labelled as replay. |

## 8. Non-goals

- Accounts beyond anonymous sign-in
- Payments
- Team sharing
- Legal advice
- Audio
- Scanned PDFs
- More than one photo per call
- Any language other than English in v1
