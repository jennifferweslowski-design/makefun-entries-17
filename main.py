"""One deadpan, absurd sentence explaining why I am late."""

SCENE = "my elevator stopped on every floor"
CAUSE = "so a man in a bathrobe and one slipper could press the button"
TWIST = "for the floor we were already on, twice"

sentence = f"I was delayed because {SCENE} {CAUSE} {TWIST}."
assert sentence.endswith(".")
assert sentence.count(".") == 1
print(sentence)
