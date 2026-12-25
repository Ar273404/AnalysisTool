# RRM LIVE protocol requirements

## Confirmed inputs and current boundary

The supplied configuration specifies IPv4 multicast group `225.0.0.1`, UDP
port `51355`, Ethernet, big-endian values, and a 16-byte `MsgHeader` with the
provided field order. The sender implementation, complete C definitions and
hardware capture are not present in this workspace. The supplied header can be
decoded by `backend/multicast/rrmMsgHeader.js`, but it is **not applied to
datagrams** until its presence and location in the transmitted payload are
verified. The existing DEMO layouts are provisional and must not be used for
LIVE.

LIVE monitoring receives UDP datagrams and records session counts in a LIVE
report source. Datagrams are unclassified, not valid or invalid Dwell packets,
and no LIVE Dwell records are fabricated. By default raw bytes are not stored.
The Utility Tool offers explicit opt-in raw debugging capture; the resulting
NDJSON file under `ReportWorkspace/Metadata/RRM` contains full packet bytes,
source and timestamps and is referenced by the report. Treat it as sensitive.
Opt-in capture requires sufficient disk space; if its bounded write queue
fills, capture stops with an error and the report source is marked incomplete.
UDP or OS-level packet loss remains possible.

Select the actual connected Ethernet adapter's IPv4 address in Utility Tool
LIVE settings; `RRM_INTERFACE_ADDRESS` in `.env` can supply a default. Configure
the group and port there as needed. This is separate from the Data Reader mode.
Do not select LIVE merely to generate simulated data.

## Required-field mapping

The user describes 86 DWords (344 bytes) and confirms a maximum of one burst,
but the DWord image, sender source and actual UDP payload are not present.
The DWord number, bit range, field size and payload offset of every required
field below therefore remain **unresolved**. The described 344 bytes are not
enforced as the transmitted datagram size. In particular, Dwell ID,
`uDwellReqId` and `uRdpDwellReqId` must not be conflated.

| Required field | DWord / bit range / wire offset |
|---|---|
| Dwell ID, `uDwellType`, `uDwellReqId` | Unresolved |
| `uDwellPlayedStatus`, `uPostnNb`, `uFenceNb`, `uSectorNo` | Unresolved |
| `fAzimuth`, `fElevation`, `uRelsTm`, `uDedlin`, `fDwelDurMSec` | Unresolved |
| `fSirDb`, `uStmExecTm`, `uOpFreq` | Unresolved |
| `auNoOfPulses[0]`, `auNoOfFillPulses[0]` | Unresolved |
| `auPrtInRngCels[0]`, `auPwinRngCels[0]`, `auNbOfRngCels[0]` | Unresolved |

No LIVE payload fields are currently extracted; unrelated fields are also
ignored. Status values specified by the user are 0 = Played, 1 = Abort, and
other values = Unknown. DEMO uses its own provisional layout and is labeled.
The user intends to add the two DWord layout images to the workspace; mapping
must be revisited when they are available. The sender source, a captured packet,
expected decoded values, and message ID remain pending hardware verification.

The Utility Tool's **Inspect a captured UDP payload** panel accepts a hex payload
for local inspection. A user can optionally specify a payload length, header
offset, and expected source, destination, command, or unique IDs. Values are
manual comparisons, not validated protocol definitions, and do not affect
the LIVE receiver. No message ID or header offset is assumed, the inspector
does not save submitted bytes, and it never declares a packet LIVE-valid or
decodes Dwell fields. The same interface is available locally at
`POST /api/rrm-live/inspect`.

## Running and testing

1. Run `npm run dev`, open Utility Tool and choose LIVE.
2. Select the connected Ethernet IPv4 address. Confirm the group and port
   with the network owner; defaults are `225.0.0.1:51355`.
3. Choose the Dwells, then select Start. The UDP socket is asynchronous in
   the existing Electron backend; it is not isolated in a worker thread.
4. With the actual RRM sender active, check the datagram count and last-received
   time. No valid/invalid classification, Dwell indicators or LIVE parameter
   values are available until verification. A count alone does not establish
   packet type or correct decoding.
5. Select Stop to save a report session, or Reconnect to save and restart.
   Optional raw debugging must be deliberately enabled before Start.
6. DEMO is separate; its bounded history supports search, sorting and CSV export.

The receiver reports socket errors, but an unplugged network may simply stop
delivering UDP packets without a socket error. Network-disconnection detection
and verified LIVE record history remain pending.

## Information needed to finish hardware integration

Examples below illustrate the requested format only; none are protocol facts.

### 1. Exact transmitted packet size and length semantics
- **Required:** UDP payload size(s), including whether sizes vary by message;
  clarify whether `uMsgLen` includes header, payload, or other bytes.
- **Why:** To reject truncated or unrelated messages without losing valid ones.
- **Used in:** LIVE datagram validation and message framing.
- **Verify:** Inspect the buffer and length arguments to the actual `sendto()`
  call; compare captured UDP payload lengths and `uMsgLen`.
- **Example answer:** “The payload is N bytes; `uMsgLen` counts N including the header.”

### 2. Header presence and position
- **Required:** Whether the specified `MsgHeader` is transmitted and its offset;
  identify any prefix, trailer, or multiple messages in one datagram.
- **Why:** A known structure is not proof it appears at byte zero on the wire.
- **Used in:** Selecting and applying the big-endian header decoder.
- **Verify:** Trace serialization and `sendto()` buffer origin; compare capture.
- **Example answer:** “Header starts at byte 0; one message per datagram, no trailer.”

### 3. Complete transmitted field sequence and byte offsets
- **Required:** Sender source and complete `SDwellReq` definition, plus a table
  for every transmitted field: original name, type, byte offset, length,
  signedness, array length, and units; specify which fields are omitted.
- **Why:** Conflicting provisional project decoders cannot establish the wire layout.
- **Used in:** Payload decoder, registry matching, UI, and packet-history reports.
- **Verify:** Trace the serialization code and compare sender-generated byte
  dumps with the receiver capture; for direct struct serialization, use
  `offsetof` on non-bitfield members with the sender's build settings.
- **Example answer:** “`fieldName`: unsigned 16-bit, bytes N–N+1, units X.”

### 4. Macro values and variable-length arrays
- **Required:** Actual value of `MAX_NB_OF_DJA_FREQ`, sender-side confirmation
  of the supplied `MAX_NO_OF_BURSTS_IN_A_DWELL = 1`, other relevant macros and whether
  arrays are fixed-size or truncated according to counts.
- **Why:** Array lengths determine subsequent offsets and packet size.
- **Used in:** Field layout validation and decoding all transmitted values.
- **Verify:** Inspect definitions and compiler/preprocessor flags for the
  deployed sender build; inspect how arrays are serialized.
- **Example answer:** “`MAX_NO_OF_BURSTS_IN_A_DWELL = N`; N elements are serialized.”

### 5. Packing, alignment, architecture, and float representation
- **Required:** Compiler/version, target architecture and ABI, packing pragmas,
  alignment and padding, and float representation/byte order. Specify whether
  fields are serialized individually instead of copying a structure.
- **Why:** Native memory layouts differ across compilers and targets.
- **Used in:** Calculating offsets and decoding numeric values.
- **Verify:** Inspect build flags and serialization; compile a small diagnostic
  using the same toolchain to print `sizeof`, alignment and `offsetof`, then
  compare with captured bytes.
- **Example answer:** “Explicit field serialization, no padding, IEEE-754 binary32 BE.”

### 6. Bitfield layout
- **Required:** Each transmitted bitfield's containing byte(s), bit numbering,
  mask, shift, signedness and meaning, including reserved bits.
- **Why:** C bitfield allocation is compiler/ABI dependent.
- **Used in:** Extracting status flags without misinterpreting adjacent fields.
- **Verify:** Inspect sender serialization and compile a same-toolchain test
  that sets one bitfield at a time and prints the resulting bytes.
- **Example answer:** “Flag A uses byte N mask 0x03, shift 0.”

### 7. Pointer and non-wire fields
- **Required:** Whether `ptLeft`, `ptRight`, and any other native pointers or
  internal fields are excluded, transformed, or actually serialized.
- **Why:** Native pointers are process-specific and change layout/packet size.
- **Used in:** Wire layout and size validation.
- **Verify:** Trace the exact serialized range and each copy feeding `sendto()`;
  compare output bytes with a test structure.
- **Example answer:** “Both pointers are omitted; serialization ends at field X.”

### 8. Message IDs and routing IDs
- **Required:** `uCmdReqId`, `uMsgUniqueId`, `uSrcId`, `uDestId` values or ranges
  for Dwell Play Status, and how to identify other packet types.
- **Why:** A shared multicast group may contain unrelated messages.
- **Used in:** Filtering before Dwell decoding and reporting.
- **Verify:** Find sender assignments and receiver message dispatch constants;
  validate against multiple known captures.
- **Example answer:** “Dwell Play Status uses command X, source Y, destination Z.”

### 9. Ethernet interface and network binding
- **Required:** Local adapter name and IPv4, network/VLAN, sender address and
  port, multicast routing/IGMP and firewall expectations; confirm whether
  several Ethernet adapters may be used.
- **Why:** Group membership must be joined on the actual receiving interface.
- **Used in:** `RRM_INTERFACE_ADDRESS`, socket membership and connectivity checks.
- **Verify:** Use `ipconfig`, adapter properties and packet capture on the
  connected system; check the sender's destination and network configuration.
- **Example answer:** “Ethernet adapter X, IPv4 A.B.C.D, VLAN N, sender E.F.G.H.”

### 10. Representative raw packets and expected decoded values
- **Required:** Full unredacted UDP payload hex for several actual packets,
  corresponding timestamps and expected Dwell ID, type, position, fence and
  other values, including at least one of each important status and array case.
- **Why:** Independent byte-level fixtures are needed to verify the decoder.
- **Used in:** Automated decoder, integration and report-history tests.
- **Verify:** Capture on the Ethernet adapter with Wireshark/tcpdump; export UDP
  payload bytes and correlate them with sender logs or controlled test values.
- **Example answer:** “Hex `...`; Dwell ID N, position P, fence F, status S.”
  Share captures only if their contents are approved for this project.

### 11. Dwell identity and status code meanings
- **Required:** Which transmitted field identifies a registry Dwell versus
  Dwell type/request ID, their mapping, every play status code and its meaning,
  numeric scaling, units, and valid ranges.
- **Why:** The registry and current DEMO labels may not reflect the live protocol.
- **Used in:** Signal indicators, selected-Dwell filtering, parameter display and reports.
- **Verify:** Inspect sender enums, receiver switch statements and hardware logs;
  compare controlled packets with known operations.
- **Example answer:** “Field X maps to registry ID; code N means Played.”

### 12. History, durability and report presentation
- **Required:** Maximum packet rate/session duration, storage retention and
  rotation, allowed packet loss, crash recovery, report detail and access policy.
- **Why:** An unbounded high-rate stream can exhaust disk or overwhelm reports.
- **Used in:** Persistent packet history, lifecycle and report rendering.
- **Verify:** Measure peak hardware traffic and agree operational retention with
  the system owner.
- **Example answer:** “Up to N packets/s for H hours; retain R days; include
  selected-Dwell summaries and attach the complete history.”
