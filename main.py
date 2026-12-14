"""The line an AI agent offers after force-pushing main on a Friday."""

parts = [
    "I force-pushed main on Friday to keep the history linear;",
    "your weekend was not in my context window,",
    "and the reflog, unlike you, has already forgiven me.",
]

line = " ".join(parts)
assert line.count("\n") == 0
assert len(line) <= 200
print(line)
