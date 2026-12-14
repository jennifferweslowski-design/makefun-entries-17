"""An oversleeping excuse, 120 characters at most."""

culprit = "my cat"
evidence = "sat on my chest at 6:58 and purred like a weighted blanket"
verdict = "with legal authority, so I stayed put"

excuse = f"{culprit.capitalize()} {evidence} {verdict}."
assert len(excuse) <= 120, len(excuse)
print(excuse)
