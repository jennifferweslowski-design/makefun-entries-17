"""Daily life with an AI assistant, in one line of at most 140 characters."""

MEMORY = "my coffee order, my deadlines, and my ex's birthday"
DOUBT = "if I really meant to type 'teh' just now"

line = f"My assistant remembers {MEMORY}, yet still asks {DOUBT}."
assert len(line) <= 140, len(line)
print(line)
