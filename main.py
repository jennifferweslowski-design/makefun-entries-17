"""The alarm clock speaks for itself, in one line under 200 characters."""


class AlarmClock:
    def __init__(self, rings):
        self.rings = rings

    def excuse(self):
        times = ", ".join(self.rings[:-1]) + f", and {self.rings[-1]}"
        text = (
            f"I rang at {times}; after the third snooze I assumed "
            "we were basically married and let you sleep in."
        )
        assert len(text) <= 200, len(text)
        return text


if __name__ == "__main__":
    print(AlarmClock(["7:00", "7:09", "7:18"]).excuse())
