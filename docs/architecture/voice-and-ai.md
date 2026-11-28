# Voice and AI: future options

Status: short note. Voice entry is deferred (BRIEF 11). Nothing here is in the MVP. This file records the options so the data model leaves room for them.

## What the MVP must already have

Voice output, when it comes, will be a `Suggestion` with `source: 'voice'` posted to the tree inbox (`domain-model.md` §4). An editor reviews and applies it like any other suggestion. No schema change is needed; the `voice` source value is reserved. Audio recordings can already be stored as `MediaAsset`s with `role: 'audio'`.

## Options for later

| Step | Option | Privacy | Feasibility (2026) |
|---|---|---|---|
| Speech to text | Browser Web Speech API, server mode | **Breaks E2EE**: Chrome sends audio to Google; Safari routes through Apple's speech service (no published guarantee of on-device processing) | Works everywhere it exists; Firefox lacks it |
| | Web Speech API with `processLocally: true` | On-device | Chrome 139+ on desktop only; Android and ChromeOS do not support it yet; language packs about 60 MB; few African languages |
| | Whisper or Moonshine via transformers.js (WebGPU, WASM fallback) | On-device | Whisper-tiny ~40 MB, base ~80 MB (8-bit). WebGPU is on by default in Chrome Android and in Safari on iOS 26 (iPhone 11 and later). Rough guess, unmeasured: base transcribes 30 s of audio in 5–15 s on a mid-range Android phone; WASM-only older iPhones are several times slower. Whisper's Swahili is weak at small sizes; Kikuyu, Luo and similar languages are unsupported |
| Turning speech into people and links | Guided interview: one question per screen ("What was your father's name?"), each answer fills one field | On-device, no LLM needed | Easy; fits BRIEF 5 (one task per screen). **Best first step** |
| | Small on-device LLM (WebLLM, Qwen2.5 0.5–1.5B, 0.4–1 GB download) | On-device | Feasible on 8 GB Android with WebGPU; risky on 3–4 GB iPhones (tab memory limits); extraction of complex polygamous families from free speech will be unreliable at this size |
| | Opt-in cloud model per recording (e.g. a Claude model under a zero-data-retention agreement, or Cloudflare Workers AI's Whisper) | Plaintext leaves the device for that recording only, with clear consent | Highest quality, including names and mixed-language speech |

Names are the hard part in every option. Any recogniser will misspell "Wanjirũ Njoroge". The review step must show each name for confirmation and allow typing it.

## Recommendation for when voice is picked up

1. Start with the **guided interview** using on-device speech to text (Whisper/Moonshine via transformers.js) where WebGPU exists, and typing elsewhere.
2. Offer free storytelling ("Tell me about your grandfather") with **opt-in cloud** processing per recording, never by default.
3. Measure before deciding: run Whisper-base and Moonshine on a mid-range Android phone and an iPhone 11 with real elder recordings in Swahili and English.

## Decisions needed (later, not now)

1. Whether opt-in cloud processing is acceptable at all under BRIEF 1. Recommendation: yes, per recording, with explicit consent, no retention, and the transcript saved only on the device.
