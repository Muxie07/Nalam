# Privacy and data handling

NALAM handles telephone numbers, call metadata, recordings, transcripts, and household health reports. Treat these as sensitive data and limit access to staff who need it for a defined health purpose.

## Consent

- Do not import or call a person without a recorded permission to be called.
- After identity confirmation, disclose that the assistant is automated and ask whether the call may be recorded. A clear no ends the call. An unclear response is not permission.
- Recording starts only after the spoken yes is persisted. The call remains unrecorded before that point.
- Household health data is collected only after explicit consent. Call, recording, and health-data permissions must not be treated as interchangeable.
- Explain a practical way to decline, withdraw, or request deletion in the reviewed citizen notice before launch.

## Purpose limitation and access

- Store only contact and area fields needed for outreach, exact-area advisory/facility lookup, and aggregate signal calculation.
- Do not add cross-call profiles, diagnosis labels, or inferred household facts.
- Use tenant `user_id` policies for operational records, keep service-role credentials server-side, and restrict operator accounts.
- Limit transcript and recording access to authenticated users with an operational need. The browser never receives Twilio credentials.
- Do not use sample seed data as current government guidance or as real citizen records.

## Retention and deletion

The default recording retention is 30 days and can be configured per workspace. Schedule `purge-old-recordings` at least daily. It deletes the media from Twilio before clearing NALAM's recording metadata. Reports and symptom records have no automated expiry in this build; define an approved retention period for those records before production use.

For a deletion request, operators should verify identity, locate the tenant-owned contact and its calls, delete Twilio recordings through the authenticated provider API, delete linked transcripts/reports/symptom records and call rows according to the approved retention policy, delete the contact if no longer needed, and log completion without copying the health content into the audit note. Confirm there are no exports or backups requiring separate expiry handling. The app does not yet implement a self-service erasure workflow.

## Security and operational controls

- Use HTTPS for dashboards, Twilio callbacks, and Supabase endpoints.
- Rotate keys through provider dashboards if exposed; never commit `.env` or service-role keys.
- Validate Twilio signatures on callbacks; set `PUBLIC_BASE_URL` to the exact public callback origin.
- Review access regularly and remove former operators promptly.
- Keep an incident process for misdirected calls, accidental disclosure, provider compromise, and deletion failures.
- Do not enable live mode until a qualified reviewer approves the consent notice, health wording, operator roles, retention period, and legal basis for processing.

This engineering document is not legal advice. Review the current [Digital Personal Data Protection Act, 2023](https://www.meity.gov.in/writereaddata/files/Digital%20Personal%20Data%20Protection%20Act%202023.pdf), the [Digital Personal Data Protection Rules, 2025](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf), commencement notifications, and other applicable health/telephony rules with counsel. Different provisions can commence on different dates; do not assume this application makes an organization compliant.
