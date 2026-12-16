# Retlex Adaptive Speech Intelligence

Web Speech, Vosk and Gnani provide transcripts. The original parser and matcher still run immediately in Speech & Scan. With Intelligence v2 enabled, deterministic routing handles explicit customer details, and a separate worker examines unresolved product candidates. If the model or an offset is unavailable, the card stays in review.

## Verified model scope

| | Entity model | Candidate role model |
| --- | --- | --- |
| Version | retlex-retail-v2.1 | retlex-retail-candidate-v1 |
| Architecture | Hashed word and subword embeddings, width 32, three-token local projection, single self-attention layer, feed-forward layer, token and pooled intent heads | Same compact architecture, initialized from the entity checkpoint and fine-tuned on a new intent head |
| Export | 145,300 parameters and 195,477-byte INT8 JSON | 145,300 parameters and 195,501-byte INT8 JSON |
| Training | CPU PyTorch. 25,000 synthetic transcripts, 630 validation and 1,050 held-out examples. The final checkpoint was trained from scratch. A separate MiniLM-distilled candidate was evaluated. | CPU PyTorch. 2,072 unique synthetic annotated transcripts with marked candidate spans. No third-party checkpoint. |
| Outputs | 13 token tags with offsets and seven utterance intent scores | Conversation, customer, instruction, quantity, product, uncertain and reference scores |
| Input | One current hold, up to 64 transcript tokens | Same hold with the unresolved span marked. Candidates outside the context window stay reviewable. |

The entity INT8 model scored 82.5% entity token micro-F1 and 36.0% exact tags on its synthetic holdout. It assigned product tags to fragments of ordinary Hindi conversation. In a separate 42-example handwritten text replay, the candidate model classified 31 roles correctly. At the conservative dismissal threshold, it suppressed 5 of 16 conversational examples, 0 of 12 product examples, and 0 of 14 other examples. These counts describe a small text test and do not establish a population error rate.

Only an unresolved card with aligned transcript offsets and an unchanged card ID/revision can be dismissed. Exact catalogue/knowledge matches and existing product evidence protect candidates. The worker suppresses high-confidence conversational spans. Other uncertain roles stay available for review unless deterministic validation resolves them before billing. Gnani changes use the same per-card identity checks. A late response cannot recreate a dismissed card by updating it.

Explicit grammar detects names and addresses, strips leading and trailing name verbs, and routes phone digits separately from quantities. Phone context for two holds is temporary, expires in 20 seconds and is invalidated by a new draft edit. Existing draft values are preserved. Normal corrections still send the requested clip to the existing recognition endpoint. No recordings or full transcripts are added to the learning store. Diagnostics are local and transient.

A saved bill can store a short original product transcription and verified product ID in device memory, scoped to shop, signed-in user and provider. One confirmation creates tentative evidence. Repeated confirmations can rank a compatible in-stock candidate. Explicit size, quantity/unit and manual choices take precedence. This is adaptation to recurring transcription outcomes. The text models receive no audio and have no accent or speaker model.

## Local benchmark

Run node --import tsx scripts/retlex-v2/benchmark-conversation.ts. On a Windows development host with 750 catalogue fixture rows and 160 iterations, original parse plus match p50/p95 was 9.93/18.07 ms. Routing plus parse and match was 6.17/17.60 ms. Explicit routing took 0.08/0.17 ms, entity inference took 0.28/0.53 ms and one candidate decision took 0.51/1.10 ms. The inputs include conversation that reduces matching work. These figures exclude microphone capture, cold asset downloads, Android CPU and memory, and Gnani network time.

## Future native and acoustic work

Keep the recognition provider adapter upstream of billing. A future native adapter emits the same provider, utterance ID, segment ID, finality, alternatives and timestamp data as the browser adapter. Migrate short product preferences to Android storage within the same shop/user and provider scopes. Keep the recognizer replaceable while exercising the same parser and draft coordinator.

- Compare native Android recognition with and without catalogue biasing hints on devices and recognizers that support them. Biasing is a vocabulary test independent of acoustic training. [Android RecognizerIntent](https://developer.android.com/reference/android/speech/RecognizerIntent)
- Compare Retlex's existing offline Vosk Hindi grammar for catalogue vocabulary and unknown-name retention. Check for false substitutions from an overly narrow grammar. [Vosk](https://github.com/alphacep/vosk-api)
- Benchmark a compatible Hindi/Hinglish streaming CTC or Zipformer checkpoint with sherpa-onnx on Android. Validate the training data and base-model license, then measure quantized size, latency and accuracy before attempting speaker adaptation. [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)

A separate future experiment can collect a short, intentional product correction clip only after informed opt-in and per-clip confirmation. Disable it by default. Provide playback, delete and opt-out controls, and a short expiration period. Reject clips that may include customer details, third-party speech, background conversations, multiple speakers, clipping or a mismatched label. When isolation is uncertain, discard the recording. A consented record would contain a random sample ID, pseudonymous shop/user scope, a verified catalogue ID, corrected word fragment, recording and recognizer metadata, and quality and consent status. Centralized upload or reuse requires separate approval. This release adds no audio retention or collection.

A reproducible training run will version consent, labels, alignment, rejection reasons and manifests. Split by speaker and store. Compare an unchanged baseline, catalogue biasing, and small acoustic adaptations such as low-rank fine-tuning. Score word and product error, false adds, false suppressions and device resource use, then repeat after INT8 export. Roll out models by version with an explicit rollback pointer. Keep audio capture, native conversion and replacement of the normal recognizer outside this release.
