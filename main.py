"""A phone battery at 3% delivers its verdict in 25 words or fewer."""

VERDICT = (
    "Three percent left, and you spent me flashlight-checking the fridge "
    "at 2 a.m. for cheese you finished on Tuesday."
)


def word_count(text):
    return len(text.replace("-", " ").split())


if __name__ == "__main__":
    assert word_count(VERDICT) <= 25, word_count(VERDICT)
    print(VERDICT)
