# Nostr Event Ingestion & Relay Engine

## 1. Overview
The Nostr Ingestion Engine connects directly to decentralized Nostr relays, discovers the author's preferred Outbox relays (NIP-65), queries author events across a configurable date range (typically the preceding 7 days), normalizes the payloads, and computes engagement scores.

---

## 2. Supported NIPs & Protocols

| NIP | Specification | Purpose in Nostr Newsletter |
|---|---|---|
| **NIP-01** | Basic protocol & kind definitions | Parsing Kind 0 (Metadata), Kind 1 (Short Text Notes) |
| **NIP-05** | DNS-based Nostr IDs | Creator identity badge & verification display |
| **NIP-07** | Browser extension API | Web client authentication & signing |
| **NIP-10** | Conventions for clients | Thread tracking, root reply differentiation |
| **NIP-19** | bech32-encoded entities | Decoding `npub`, `nprofile`, `nevent`, `naddr` inputs |
| **NIP-23** | Long-form Content | Parsing Kind 30023 articles (Title, Summary, Markdown, Image) |
| **NIP-46** | Nostr Connect / Bunker | Remote signer authentication |
| **NIP-47** | Nostr Wallet Connect (NWC) | Automated Lightning balance top-ups |
| **NIP-65** | Relay List Metadata | Outbox model relay discovery (Kind 10002) |
| **NIP-71 / 1063** | Video & Media Events | Parsing Kind 34235, Kind 34236, Kind 1063 video posts |
| **NIP-57 / 9735** | Lightning Zaps | Calculating top supporter leaderboards & zap highlights |
| **NIP-98** | HTTP Auth | Cryptographic API request signing |

---

## 3. Relay Discovery & Ingestion Flow

```text
Input: User npub (or nprofile / hex pubkey)
  │
  ├── 1. Decode bech32 npub -> 32-byte hex public key
  │
  ├── 2. Query bootstrap relays for Kind 10002 (Relay List Metadata)
  │      Bootstrap Relays:
  │      - wss://purplepag.es
  │      - wss://relay.damus.io
  │      - wss://nos.lol
  │      - wss://relay.primal.net
  │
  ├── 3. Extract Write (Outbox) Relays + Read Relays
  │
  ├── 4. Connect to Author's Outbox Relays + Fallbacks in parallel
  │      Filter: {
  │        authors: [pubkey],
  │        kinds: [1, 30023, 34235, 34236, 30004, 30005, 6],
  │        since: <start_timestamp>,
  │        until: <end_timestamp>
  │      }
  │
  ├── 5. In parallel, query Kind 9735 (Zaps) where #p = [pubkey]
  │
  └── 6. Normalize, deduplicate event IDs, resolve references, and return structured activity graph.
```

---

## 4. Event Normalization & Extraction Rules

### Kind 30023 (Long-Form Articles)
- Extract `title` tag -> Article Headline.
- Extract `summary` tag -> Article TL;DR.
- Extract `image` tag -> Hero banner URL.
- Extract `published_at` -> Publication date.
- Content body: Clean markdown, strip raw HTML tags.

### Kind 1 (Short Text Notes)
- Filter out spam / low-effort replies (prioritize root posts or threads created by the author).
- Resolve `nostr:npub1...` to `@display_name`.
- Resolve `nostr:nevent1...` to embedded note references.
- Extract image/video links from note content into media galleries.

### Kind 34235 / 34236 (Video Notes)
- Extract video URL, thumbnail `thumb` tag, title, and duration.

### Kind 9735 (Zaps)
- Parse invoice amount (millisats -> sats).
- Extract sender pubkey and zap message.
- Aggregate top supporters of the week for community shoutout section.
