# Manifest Privacy Policy

Last updated: **December 25, 2026**

This Privacy Policy explains how Manifest collects, uses, shares, and stores personal information when you use our website, applications, APIs, account tools, AI-assisted features, messaging, collaboration, and related services (collectively, the "Service").

This document is intended to be product-ready and engineering-aligned, but it is not a substitute for legal advice.

## 1. Scope

This Privacy Policy applies to information we collect when you:

- visit Manifest websites or landing pages,
- create an account or use a guest session,
- use AI-assisted workspace features,
- submit forms, surveys, or support requests,
- interact with collaboration, messaging, or discovery features,
- or use our APIs and product integrations.

## 2. Information We Collect

We may collect the following categories of information.

### A. Information you provide directly

- account information such as email and profile details,
- startup notes, ideas, prompts, uploaded content, and generated workflow edits,
- collaboration and messaging content,
- contact form submissions,
- survey answers and product feedback,
- account-security inputs such as MFA enrollment data and recovery workflows,
- voice input, when you choose to dictate or talk to the voice assistant (see "Voice" below),
- reports you make about content or people, and the people you block,
- and support or operational communications.

### B. Product and technical usage information

Depending on your settings and our configuration, we may collect:

- session and authentication events,
- browser/device metadata,
- feature interaction data,
- page and route usage,
- performance telemetry such as web-vitals and long-task metrics,
- and product analytics events.

Optional analytics are controlled through our privacy preferences and consent mechanisms where required.

### C. Security and operational information

We may collect information needed to secure the Service, such as:

- IP address or an irreversible salted hash of IP data,
- session identifiers,
- user-agent data,
- audit and security logs,
- login, password reset, MFA, and session activity,
- and abuse-prevention or rate-limit signals.

### D. Guest session data

If you use Manifest without a full account, we may create a temporary guest identity and workspace. Guest data may be deleted, expired, or anonymized according to our retention rules.

## 3. How We Use Information

We use information to:

- provide, maintain, and improve the Service,
- authenticate users and secure accounts,
- generate and store requested AI-assisted outputs,
- power collaboration, messaging, publishing, and discovery workflows,
- respond to support and contact requests,
- measure product quality, onboarding, and reliability,
- enforce policies, prevent abuse, and comply with law,
- and communicate with you about your account, requested support, or product updates when you have allowed that communication.

## 4. AI and Automated Processing

Manifest uses AI and automation to help users create documents, structure ideas, surface suggestions, and operate startup workflows.

This means:

- your prompts and workspace inputs may be processed to generate outputs,
- automated systems may classify or summarize product activity,
- and generated outputs may be stored so they remain available in your workspace.

**Your own OpenAI key.** Manifest's AI features run on the OpenAI API key you add in Account → AI settings. When you use an AI feature, Manifest sends the content that feature needs (for example your idea text and related workspace content) to OpenAI using your key. OpenAI processes that request under your own agreement with OpenAI and its API data usage policies; Manifest does not use your content to train models. Manifest stores your key encrypted, uses it only for requests you start (or automations you approve), and you can remove it at any time. If you have neither added a key nor connected your own agent (below), AI features do not send your content to any AI provider.

**Your own agent.** If you set up Manifest's bridge on your computer and sign in to it, and you have not added a key, AI features run on your own agent (Claude Code or Codex) instead. Manifest sends the content the feature needs to the bridge on your computer, and your agent sends it to its provider (Anthropic or OpenAI) under your own agreement and settings with that provider. For this work the agent is not given access to your files. Manifest receives only the answer and the web pages it cites, and never your agent's sign-in. You can stop this at any time by removing the bridge or signing it out.

**Voice.** Voice features run only when you start them.

- *Dictation* (the microphone in a note) uses Apple's speech recognition. Your iPhone turns speech into text on the device when it can. Otherwise Apple processes the audio under Apple's own privacy policy. Manifest receives only the resulting text, which is saved in your note.
- *The voice assistant* (talking to Manifest) streams your microphone audio from the app to Manifest's servers, which relay it in real time to OpenAI's Realtime API with your own OpenAI key. OpenAI returns speech and text under your agreement with OpenAI. Manifest does not record or store the audio. When the conversation ends, Manifest saves its text transcript to your workspace (Conversations), and facts you ask it to remember go to your Memory. You can view and delete them, and they are erased with your account.

**Reports and blocks.** When you report a short, comment, idea, conversation or person, Manifest stores the report (what was reported, the reason, and who reported it) so our team can review it within 24 hours. When you block someone, Manifest stores the block so their content stays hidden from you.

**Mobile app.** The Manifest iPhone app keeps your sign-in tokens in the iOS Keychain. It has no advertising or analytics SDKs, does not track you across other companies' apps or websites, and does not access your contacts, location, or photo library.

You are responsible for reviewing generated outputs before relying on them. Do not submit sensitive information unless you are comfortable with it being processed for the requested workflow and protected under your own legal/compliance requirements.

## 5. Tracking, Cookies, and Consent

Manifest uses a combination of strictly necessary storage and optional analytics-related storage.

### Strictly necessary

These are used for:

- authentication and session continuity,
- security and abuse prevention,
- saving core privacy choices,
- and keeping the product operational.

### Optional analytics

Where enabled, optional analytics may be used to understand:

- onboarding and activation,
- feature usage,
- survey engagement,
- performance and reliability,
- and other product-improvement signals.

Optional analytics are disabled by default in our current privacy architecture until a user provides the relevant choice where required.

When Ora Agent Front reporting is configured, Manifest's Cloudflare edge sends Ora limited request events to show which automated agents and pages reach the site. Events can include the requested host and path, HTTP method and status, allowlisted attribution parameters (`utm_source`, `utm_medium`, `utm_campaign`, `ref`, and `source`), a referring site's origin, user-agent, country code, and response duration. If an Ora salt is configured, the edge creates a daily pseudonymous visitor value from the connecting IP address, user-agent, date, and salt. The raw IP address, cookies, and other query parameters are not sent to Ora. Ora receives these reports as a service provider for agent-traffic analytics.

### Privacy controls

Users can manage privacy choices through:

- the consent banner,
- account privacy settings,
- and related in-product privacy controls.

These preferences may include:

- product analytics on/off,
- communications preference,
- and a "Do Not Sell or Share My Personal Information" style opt-out.

For more implementation detail, see our internal engineering documentation for tracking and consent.

## 6. Legal Bases and Regional Rights

Depending on your location, we may process information under different legal bases, including:

- performance of a contract,
- legitimate interests,
- consent,
- and compliance with legal obligations.

### GDPR / UK GDPR

If you are in the EEA, UK, or similar jurisdictions, you may have rights to:

- access your personal data,
- request correction,
- request deletion,
- object to certain processing,
- restrict processing,
- request portability,
- and withdraw consent where processing relies on consent.

### California / CPRA

If you are a California resident, you may have rights to:

- know what personal information we collect and use,
- request deletion subject to legal exceptions,
- correct certain information,
- opt out of certain sale/sharing activity,
- and exercise these rights without unlawful discrimination.

Manifest currently provides product-level privacy controls and account-level data-management tools aligned with these principles, but specific legal workflows may still require operational support handling.

## 7. How We Share Information

We may share information:

- with infrastructure, hosting, analytics, communications, authentication, and AI service providers acting on our behalf,
- with other users when you intentionally publish, share, collaborate, or message through the platform,
- with professional advisers, auditors, or acquirers in connection with legitimate business operations,
- and when required by law, legal process, or to protect rights, safety, and platform integrity.

We do not say in this policy that we "sell" personal information in the ordinary commercial sense. However, some jurisdictions define "share" broadly, and our privacy controls are designed to support those opt-out expectations where relevant.

## 8. Founder, Investor, and Marketplace Context

If you use discovery, publishing, collaboration, investor-facing, or marketplace-like features:

- information you intentionally publish or share may be visible to other users,
- direct messages are stored by Open Media, the messaging service you link your account to, not by Manifest; Manifest reads and sends them through that link only while you use Messages,
- if you connected a mailbox in Open Media, Manifest shows that email in Messages next to your chats by reading it live from Open Media; replies you write in Manifest are sent by Open Media from your mailbox; Manifest does not store your email or messages,
- collaboration activity may be stored so the feature works,
- and startup-related profile/activity information may be surfaced as part of the product experience.

You are responsible for deciding what to disclose publicly or to other users.

## 9. Data Retention

We retain information for as long as needed to:

- provide the Service,
- maintain user workspaces and requested outputs,
- protect the platform,
- comply with legal obligations,
- resolve disputes,
- and enforce agreements.

Examples of retention-related behavior in the product may include:

- guest-workspace expiration windows,
- password-reset expiry windows,
- audit and security logging retention,
- retention of consent/audit records,
- and voice transcripts and moderation reports, which are kept until you delete them or your account (reports may be kept longer when needed to enforce our Terms or the law).

When data is no longer needed, we may delete, aggregate, or anonymize it.

## 10. Security

We use administrative, technical, and organizational measures designed to protect information, but no system is perfectly secure. You should use a strong password, enable MFA when available, and avoid sharing credentials.

## 11. Children

Manifest is not intended for children under 13, and you should not use the Service if doing so would violate age-related laws in your jurisdiction.

## 12. International Transfers

Your information may be processed in jurisdictions other than your own. Where required, we may rely on contractual, technical, and organizational measures intended to support lawful cross-border processing.

## 13. Changes to This Policy

We may update this Privacy Policy from time to time. If material changes are made, we may update the date above and provide notice through the Service or by other reasonable means.

## 14. Contact and Requests

If you have a privacy request or question, use the product's support/contact channels or other official contact methods provided by Manifest. If you are making a legal rights request, include enough information for us to verify and respond appropriately.

## 15. Data Subject Rights (GDPR / CCPA / CPRA)

You may exercise the following rights at any time. Authenticated requests are fulfilled within **30 calendar days**.

| Right | How |
|---|---|
| Access (Art. 15) | `GET /api/dsar/access` |
| Portability (Art. 20) | `GET /api/dsar/portability` |
| Rectification (Art. 16) | `POST /api/dsar/rectify` |
| Object / opt-out (Art. 21, CCPA §1798.120) | `POST /api/dsar/object` |
| Erasure (Art. 17, CCPA §1798.105) | `POST /api/dsar/erase` |
| Consent (cookies / analytics) | `GET|POST /api/privacy/consent` |

Erasure is irreversible: it crypto-shreds the per-tenant data-encryption key so no ciphertext can be recovered, and deletes residual rows in a single transaction. We return a tamper-evident **deletion certificate** (id, completion timestamp, SHA-256 of the counts summary, audit event id) so you have proof the request was honoured.

For requests that cannot be served programmatically (for example, a request from a non-account-holder data subject, or a request under HIPAA from a covered-entity customer), contact **privacy@manifest.example**. Our DPO can be reached at **dpo@manifest.example**.

We honour the **Global Privacy Control (`Sec-GPC`)** signal as a "do not sell or share" instruction.

## 16. Age gate

You must be at least 13 years old (16 in the EEA, UK and Switzerland) to create a Manifest account. The signup flow asks you to confirm your age. We do not knowingly collect personal data from children below those ages; if we learn we have, we will delete it without undue delay.

## 17. Program documents

For full transparency, the following documents are available:

- Trust Center: `docs/security/TRUST_CENTER.md` (machine-readable: `GET /api/trust-center`)
- Sub-processors: `docs/privacy/SUB_PROCESSORS.md`
- Record of Processing Activities (RoPA): `docs/privacy/ROPA.md`
- Data Protection Impact Assessment (DPIA): `docs/privacy/DPIA.md`
- Breach Notification Procedure: `docs/privacy/BREACH_NOTIFICATION.md`
- Data Retention Schedule: `docs/security/DATA_RETENTION.md`
- HIPAA Program: `docs/security/HIPAA_PROGRAM.md`
- DPA (template): `docs/legal/DPA_TEMPLATE.md`
- BAA (template): `docs/legal/BAA_TEMPLATE.md`
- SCC Annex (template): `docs/legal/SCC_ANNEX.md`
