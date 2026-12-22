# Voice entry: options for later

Deferred (brief 11). Nothing here is built. Voice would post a `Suggestion` with `source: 'voice'` (reserved) that an editor reviews like any other.

Facts below are from 2026; check them again before building.

| Step | Option | Privacy | Feasibility |
|---|---|---|---|
| Speech to text | Browser Web Speech API | **Breaks the promise**: Chrome sends audio to Google, Safari uses Apple's service | Works widely, not in Firefox |
| | The same with `processLocally: true` | On the phone | Chrome 139+ on desktop only; few African languages |
| | Whisper or Moonshine through transformers.js | On the phone | 40 to 80 MB download. Perhaps 5 to 15 s for 30 s of audio on a mid-range Android (unmeasured). Weak Swahili at small sizes; no Kikuyu or Luo |
| Turning speech into people | Guided interview: one question a screen, each answer fills one field | On the phone, no model | Easy. **Start here** |
| | Small model on the phone | On the phone | 0.4 to 1 GB; risky on 3 to 4 GB iPhones; unreliable for polygamous families told freely |
| | Cloud model, opted into per recording, nothing retained | Leaves the phone for that recording | Best quality, including mixed languages |

Every option misspells names such as "Wanjirũ Njoroge", so the review step must show each name for confirmation and allow typing.

**Open question for the owner:** is cloud processing acceptable at all, given brief 1? We suggest yes, per recording, with explicit consent, and never by default. Before choosing, test Whisper-base and Moonshine on a mid-range Android and an iPhone 11 with real recordings of elders in Swahili and English.
