"""Invent a tiny holiday for today: a name and one way to celebrate."""

HOLIDAY_NAME = "Second Sock Day"
CELEBRATION = (
    "wear the mismatched pair from the drawer and formally forgive "
    "the dryer for every sock it ever kept"
)


def render() -> str:
    line = f"{HOLIDAY_NAME}: {CELEBRATION}."
    assert len(line) <= 140, len(line)
    return line


if __name__ == "__main__":
    print(render())
