"""One believable excuse for being late, in a real commuter voice."""

EXCUSE = (
    "Sorry I'm late - the 8:12 bus sailed past my stop while the driver "
    "waved at someone, so I jogged two stops in work shoes, carrying coffee."
)


def main() -> None:
    assert "\n" not in EXCUSE
    assert len(EXCUSE) <= 200, len(EXCUSE)
    print(EXCUSE)


if __name__ == "__main__":
    main()
