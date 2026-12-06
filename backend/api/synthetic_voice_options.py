"""Shared OmniVoice UI-safe voice design options."""

OMNIVOICE_BASELINE_GENDERS = ("male", "female")
OMNIVOICE_BASELINE_AGES = ("teenager", "young adult", "middle-aged", "elderly")
OMNIVOICE_BASELINE_PITCHES = (
    "very low pitch",
    "low pitch",
    "moderate pitch",
    "high pitch",
    "very high pitch",
)
OMNIVOICE_BASELINE_STYLES = ("", "whisper")
OMNIVOICE_BASELINE_ENGLISH_ACCENTS = (
    "",
    "american accent",
    "australian accent",
    "british accent",
    "canadian accent",
    "indian accent",
)


def omnivoice_baseline_matrix_count() -> int:
    """Return the full UI-safe synthetic voice matrix count."""
    return (
        len(OMNIVOICE_BASELINE_GENDERS)
        * len(OMNIVOICE_BASELINE_AGES)
        * len(OMNIVOICE_BASELINE_PITCHES)
        * len(OMNIVOICE_BASELINE_STYLES)
        * len(OMNIVOICE_BASELINE_ENGLISH_ACCENTS)
    )


def omnivoice_baseline_voice_count(takes_per_combo: int = 1) -> int:
    """Return the full generated voice count for a take count per recipe."""
    return omnivoice_baseline_matrix_count() * max(1, int(takes_per_combo or 1))
