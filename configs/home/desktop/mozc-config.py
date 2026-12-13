"""Patch fields of mozc's config1.db in place.

config1.db is not sqlite: it is a serialized `mozc.config.Config` protobuf (see
src/protocol/config.proto upstream), and mozc ships no way to import or export
one. This script rewrites only the fields named on the command line and copies
every other byte through unchanged, so settings made in the "Mozc Settings"
dialog survive. Nothing is written when the values already match.

Usage: mozc-config.py PATH [FIELD=VALUE ...] [--rules RULES_JSON]

FIELD=VALUE sets a top-level varint field (e.g. 45=1 for punctuation_method).
RULES_JSON points to a JSON list of {"group": str, "preedit": int,
"conversion": int} objects describing the wanted mozc.config.Config
character_form_rules (field 54) entries. Only the groups listed there are
rewritten; other groups survive untouched.
"""

import json
import os
import sys


def read_varint(buf, i):
    shift = 0
    value = 0
    while True:
        byte = buf[i]
        i += 1
        value |= (byte & 0x7F) << shift
        if not byte & 0x80:
            return value, i
        shift += 7


def encode_varint(value):
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        out.append(byte | (0x80 if value else 0))
        if not value:
            return bytes(out)


def decode_rule(inner):
    group = None
    preedit = None
    conversion = None
    j = 0
    while j < len(inner):
        key, j = read_varint(inner, j)
        field, wire = key >> 3, key & 7
        if field == 1 and wire == 2:
            length, j = read_varint(inner, j)
            group = bytes(inner[j : j + length]).decode("utf-8")
            j += length
        elif field == 2 and wire == 0:
            preedit, j = read_varint(inner, j)
        elif field == 3 and wire == 0:
            conversion, j = read_varint(inner, j)
        elif wire == 0:
            _, j = read_varint(inner, j)
        elif wire == 2:
            length, j = read_varint(inner, j)
            j += length
        elif wire == 5:
            j += 4
        elif wire == 1:
            j += 8
        else:
            raise ValueError(f"unexpected wire type {wire}")
    return group, preedit, conversion


def encode_rule(group, preedit, conversion):
    group_bytes = group.encode("utf-8")
    out = bytearray()
    out += encode_varint((1 << 3) | 2)
    out += encode_varint(len(group_bytes))
    out += group_bytes
    out += encode_varint((2 << 3) | 0)
    out += encode_varint(preedit)
    out += encode_varint((3 << 3) | 0)
    out += encode_varint(conversion)
    inner = bytes(out)
    outer = bytearray()
    outer += encode_varint((54 << 3) | 2)
    outer += encode_varint(len(inner))
    outer += inner
    return bytes(outer)


args = sys.argv[2:]
want = {}
rules_path = None
i = 0
while i < len(args):
    if args[i] == "--rules" and i + 1 < len(args):
        rules_path = args[i + 1]
        i += 2
    elif args[i].startswith("--rules="):
        rules_path = args[i].partition("=")[2]
        i += 1
    else:
        key, _, value = args[i].rpartition("=")
        # rpartition keeps groups containing "=" (e.g. "<>=+-/*") intact.
        # Top-level varint fields are numeric; anything else is rejected
        # here and expected via --rules instead.
        want[int(key)] = int(value)
        i += 1

want_rules = {}
if rules_path is not None:
    with open(rules_path, encoding="utf-8") as f:
        for entry in json.load(f):
            want_rules[entry["group"]] = (entry["preedit"], entry["conversion"])

path = sys.argv[1]
data = open(path, "rb").read()

pieces = []  # (field number, raw bytes, varint value or decoded rule)
i = 0
while i < len(data):
    start = i
    key, i = read_varint(data, i)
    field, wire = key >> 3, key & 7
    if wire == 0:
        value, i = read_varint(data, i)
        pieces.append((field, data[start:i], value))
    elif wire == 2:
        length, i = read_varint(data, i)
        inner = data[i : i + length]
        i += length
        raw = data[start:i]
        if field == 54:
            try:
                group, preedit, conversion = decode_rule(inner)
            except (ValueError, IndexError, UnicodeDecodeError):
                group = None
                preedit = None
                conversion = None
            if group is None:
                pieces.append((field, raw, None))
            else:
                pieces.append((field, raw, (group, preedit, conversion)))
        else:
            pieces.append((field, raw, None))
    elif wire == 5:
        i += 4
        pieces.append((field, data[start:i], None))
    elif wire == 1:
        i += 8
        pieces.append((field, data[start:i], None))
    else:
        sys.exit(f"mozc-config: unexpected wire type {wire} for field {field}")

# Nothing is written when the values already match. Every varint field we set
# must be present exactly once, and every rule group we set must be present
# exactly once with the wanted values.
present = {field: value for field, _, value in pieces if field in want}
rule_counts = {}
rule_values = {}
for field, _, value in pieces:
    if field == 54 and isinstance(value, tuple):
        group = value[0]
        if group in want_rules:
            rule_counts[group] = rule_counts.get(group, 0) + 1
            rule_values[group] = (value[1], value[2])
if (
    present == want
    and sum(1 for f, _, _ in pieces if f in want) == len(want)
    and rule_values == want_rules
    and all(c == 1 for c in rule_counts.values())
    and len(rule_counts) == len(want_rules)
):
    sys.exit(0)

seen = set()
seen_rules = set()
out = bytearray()
for field, raw, value in pieces:
    if field in want:
        if field not in seen:
            seen.add(field)
            out += encode_varint(field << 3) + encode_varint(want[field])
    elif field == 54 and isinstance(value, tuple) and value[0] in want_rules:
        group = value[0]
        if group not in seen_rules:
            seen_rules.add(group)
            preedit, conversion = want_rules[group]
            out += encode_rule(group, preedit, conversion)
    else:
        out += raw
for field, value in want.items():
    if field not in seen:
        out += encode_varint(field << 3) + encode_varint(value)
for group, (preedit, conversion) in want_rules.items():
    if group not in seen_rules:
        out += encode_rule(group, preedit, conversion)

# Write beside the original so a crash mid-write cannot truncate the database.
tmp = path + ".tmp"
with open(tmp, "wb") as f:
    f.write(bytes(out))
os.chmod(tmp, 0o600)
os.replace(tmp, path)
summary = ", ".join(f"{k}={v}" for k, v in sorted(want.items()))
rule_summary = ", ".join(
    f"{g}={p},{c}" for g, (p, c) in sorted(want_rules.items())
)
print(f"mozc-config: set {summary} rules {rule_summary}")
