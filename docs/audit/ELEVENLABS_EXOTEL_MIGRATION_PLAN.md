# ELEVENLABS_EXOTEL_MIGRATION_PLAN

Facts below come from official pages fetched on 2026-11-21 (URLs in brackets). Anything not on a page I read is listed as **Unknown**. Pricing pages carried promotional banners that I could not reconcile with the date, so confirm all prices with the vendors.

## 1. Recommendation

**Do not commit yet. Run a time-boxed proof of concept behind a provider interface, and keep Twilio+Gemini working.** The two vendors are individually credible for India. But the Exotel↔ElevenLabs SIP pairing is not documented on any page I read, Indic language quality inside ElevenLabs *agents* is ambiguous, and the compliance features NALAM needs (zero retention, India residency, a BAA) are Enterprise-only and restrict other features.

## 2. Verified capabilities

| Area | ElevenLabs Agents | Exotel |
| --- | --- | --- |
| Outbound over SIP | `POST /v1/convai/sip-trunk/outbound-call` with `agent_id`, `agent_phone_number_id`, `to_number`, optional `conversation_initiation_client_data.dynamic_variables`, `telephony_call_config.ringing_timeout_secs` (default 60) [api-reference/sip-trunk/outbound-call] | vSIP trunk: your SIP to Exotel to PSTN. Dial `sip:<number>@pstn.in4.exotel.com:5070;transport=tcp` (or 443 TLS). TCP/TLS only. **UDP and registration auth not supported** [support vSIP master guide, labelled Alpha] |
| SIP transport/codecs | TCP/TLS (UDP "experimental"). PCMU/PCMA/G.722. TLS ≥1.2 [sip-trunking] | TCP 5070 or TLS 443 (SRTP). PCMA primary, PCMU listed |
| Alternative path | n/a | AgentStream: a WebSocket "Voicebot" applet streaming PCM linear16 at 8/16/24 kHz, bidirectional, 60-minute max session [agentstream/websocket-protocol]. This is the closest analogue to NALAM's current Twilio Media Stream design |
| Languages | Eleven v4/v3 list all seven Indic languages. `multilingual_v2` and Flash v2.5 list only hi, ta. Agent-level model unclear (see MULTILINGUAL) | Marketing: "30+ languages" |
| Tools | Webhook tools called on your server, with secret or auth connection. Client, MCP and system tools also exist [customization/tools]. Timeouts **unknown** | n/a |
| Extraction | Data collection and analysis; post-call webhooks `post_call_transcription`, `post_call_audio`, `call_initiation_failure`. Signature header `elevenlabs-signature`, verified through the SDK. HMAC details undocumented. Retries off by default; up to 5 when enabled; must return 200 [workflows/post-call-webhooks] | n/a |
| Campaigns | Replace batch calling. Retries (`max_total_calls` default 6, max 30), calling windows, callbacks. Default concurrency = lower of 50% of workspace or 70% of agent limit [phone-numbers/campaigns] | Campaign scheduling and throttling features mentioned. Details not read |
| Rate / concurrency | Plan concurrency: Free 4, Starter 6, Creator 10, Pro 20, Scale 30, Business 40. Enterprise "elevated" with no figure. Burst $0.16/min vs $0.08/min extra minutes [pricing/agents] | vSIP default **200 calls per minute** per trunk (burstable on request). Media servers "3000 concurrent calls". Per-account concurrency **unknown** |
| Price | $0.08/min extra minutes. LLM billed separately. Telephony "included" on ElevenLabs plans, but carrier fees (Exotel) are extra | **Not published** (pricing page had no rates) |
| Residency / privacy | India isolated environment is **Enterprise-only**, and "processing may nevertheless occur outside the selected location". Default storage is the US [data-residency] | "India-resident media and storage" claimed on the product page. AWS region unnamed [security, gen-ai-voice-agents] |
| Health data | HIPAA BAA is Enterprise-only and needs Zero Retention Mode (ZRM). ZRM disables campaigns and batch calls, and limits LLM choices [legal/hipaa, campaigns, batch-calls] | Page lists SOC 2 Type II, ISO 27001, HIPAA, GDPR (scope per plan unverified) |
| Compliance | The campaigns page puts calling compliance on you | TRAI FAQ summary: commercial calls 9–21 IST, DND/NCPR blocked for promotional, "penalties on the sender". KYC and CAF needed. SIP activation by emailing sales [developer.exotel.com/docs/faqs/trai-regulations] |

## 3. Key tensions

1. **ZRM vs campaigns.** A health product wanting residency and a BAA gets ZRM, which then disables ElevenLabs' own Campaigns and batch features. NALAM would have to do dialling and retries itself, which argues for a NALAM-owned queue anyway.
2. **Residency.** "Data in India" is not clean on the ElevenLabs side (processing caveat, Enterprise-only).
3. **Interop is unproven.** No page I read documents ElevenLabs↔Exotel. Exotel's own docs point to a partner guide on `docs.exotel.com` that I did not read. Exotel also says SIP over UDP is unsupported, which is compatible with ElevenLabs TCP/TLS.
4. **Control.** NALAM's current design keeps all conversation logic in a prompt plus audited tools. A hosted agent platform moves orchestration, ASR, LLM routing and some analytics out of NALAM's code. Quality and failure modes become less inspectable.

## 4. Reusable vs replaced

| Reuse | Replace / change |
| --- | --- |
| Supabase DB, RLS, dashboard, tool logic (`health-tools.ts`), consent rules, clusters, purge, tests | `outbound-call` (Exotel/ElevenLabs API), `media-stream` (removed if SIP-native, kept if AgentStream), `call-status` and `recording-callback` (new webhook shapes), `process-call` (use ElevenLabs transcript and analysis or keep own), `download-recording`, and the hang-up logic |
| Tool endpoints can be exposed as ElevenLabs webhook tools | A new auth model: ElevenLabs tool calls would carry a shared secret instead of the in-process service key, so each tool must verify the caller and derive `callId` safely |

## 5. Safe migration plan

0. **Pre-work (provider-agnostic):** fix the bugs in `BUG_AND_RISK_REPORT.md` and introduce a `TelephonyProvider` + `VoiceAgentProvider` interface. Add a `provider` and `provider_call_id` column on `calls`.
1. **Vendor confirmations** (Unknowns below), plus Exotel KYC (weeks, per Exotel's own timeline of 1–2 weeks standard and 4–6 regulated).
2. **PoC, no real patients:** one Exotel trunk, one ElevenLabs agent, staff test phones, 3 languages. Measure the language matrix, latency, CPS and cost per completed call.
3. **Shadow/parallel:** same cohort type on both stacks, compare completion, extraction accuracy and red-flag recall.
4. **Gradual cutover** per language and region behind a feature flag. Keep Twilio+Gemini as the rollback until the new path meets agreed gates.
5. Decommission the old path only after a stable period. The request said not to delete it, and it is not deleted.

## 6. Unknowns to confirm with vendors

- ElevenLabs: the agent TTS/ASR model and language list for each of the seven languages. Enterprise concurrency numbers and CPS. Tool timeout limits. Exact webhook HMAC scheme. ZRM details. India-region processing. Whether ElevenLabs supports an Exotel trunk officially.
- Exotel: per-account concurrency and CPS (only per-minute rate limit found), per-minute price, caller-ID/number-series rules for health calls, DLT requirements for voice, recording retention and storage region, SIP activation timeline.
- Both: DPDP processor terms, sub-processors (which LLM sees the audio), breach SLAs.

## 7. Cost model (illustrative only, to be replaced by quotes)
ElevenLabs minutes ($0.08 for overage on a plan) + LLM tokens + Exotel carrier minutes (unpublished) + retained Supabase. No total can be given honestly yet.
