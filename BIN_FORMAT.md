# Data Reader recording formats

Each channel recording has a separate `.bin`, `.txt`, `.csv`, and `.json` file.
The `.bin` file is the original UDP payload bytes concatenated in receive order,
without headers, padding, or decoding. Packet boundaries and timestamps are
available in the corresponding CSV, JSON, and TXT logs; they cannot be recovered
from the raw binary stream alone.

CSV and JSON records include UTC receive time, channel and source/destination
metadata, packet size, and the original packet bytes as hexadecimal. Because no
channel-specific protocol definitions are currently included, sequence numbers
and decoded message fields are left empty and packets are marked as having an
unknown format.

Legacy recordings created by earlier application versions use a framed BIN
layout: an 8-byte signed big-endian timestamp in Unix milliseconds, a 4-byte
unsigned big-endian payload length, then the original payload. New recordings
use raw concatenated payloads as described above.
