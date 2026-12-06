"""
Utilities for preparing user-facing script text for TTS inference.

The canvas should keep natural writing, but the model gets a cleaner spoken
form because punctuation markup and contractions can destabilize IndexTTS2.
"""

from __future__ import annotations

import re
import unicodedata


_PUNCTUATION_REPLACEMENTS = {
    "\u2018": "'",
    "\u2019": "'",
    "\u201a": "'",
    "\u201b": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u201e": '"',
    "\u201f": '"',
    "\u2032": "'",
    "\u2033": '"',
    "\u2013": ", ",
    "\u2014": ", ",
    "\u2212": "-",
    "\u2026": "...",
}


_CONTRACTION_REPLACEMENTS = {
    "i'm": "I am",
    "i'd": "I would",
    "i'll": "I will",
    "i've": "I have",
    "you're": "you are",
    "you'd": "you would",
    "you'll": "you will",
    "you've": "you have",
    "we're": "we are",
    "we'd": "we would",
    "we'll": "we will",
    "we've": "we have",
    "they're": "they are",
    "they'd": "they would",
    "they'll": "they will",
    "they've": "they have",
    "he's": "he is",
    "he'd": "he would",
    "he'll": "he will",
    "she's": "she is",
    "she'd": "she would",
    "she'll": "she will",
    "it's": "it is",
    "it'd": "it would",
    "it'll": "it will",
    "that's": "that is",
    "that'd": "that would",
    "that'll": "that will",
    "what's": "what is",
    "what're": "what are",
    "what'll": "what will",
    "where's": "where is",
    "where'd": "where did",
    "where'll": "where will",
    "who's": "who is",
    "who'd": "who would",
    "who'll": "who will",
    "here's": "here is",
    "there's": "there is",
    "there'd": "there would",
    "there'll": "there will",
    "let's": "let us",
    "can't": "cannot",
    "won't": "will not",
    "shan't": "shall not",
    "don't": "do not",
    "doesn't": "does not",
    "didn't": "did not",
    "isn't": "is not",
    "aren't": "are not",
    "wasn't": "was not",
    "weren't": "were not",
    "haven't": "have not",
    "hasn't": "has not",
    "hadn't": "had not",
    "wouldn't": "would not",
    "shouldn't": "should not",
    "couldn't": "could not",
    "mustn't": "must not",
    "mightn't": "might not",
    "needn't": "need not",
}


_CONTRACTION_PATTERN = re.compile(
    r"\b(" + "|".join(re.escape(key) for key in sorted(_CONTRACTION_REPLACEMENTS, key=len, reverse=True)) + r")\b",
    re.IGNORECASE,
)


def _match_case(replacement: str, source: str) -> str:
    if source.isupper():
        return replacement.upper()
    if source[:1].isupper() and replacement[:1].islower():
        return replacement[:1].upper() + replacement[1:]
    return replacement


def normalize_tts_spoken_text(text: str) -> str:
    """Return a model-friendly spoken variant of a script line."""

    value = unicodedata.normalize("NFKC", str(text or ""))
    for source, replacement in _PUNCTUATION_REPLACEMENTS.items():
        value = value.replace(source, replacement)

    value = re.sub(r"\s*--+\s*", ", ", value)
    value = re.sub(r"[*_`]+", "", value)
    value = value.replace('"', "")

    value = _CONTRACTION_PATTERN.sub(
        lambda match: _match_case(_CONTRACTION_REPLACEMENTS[match.group(0).lower()], match.group(0)),
        value,
    )

    value = re.sub(
        r"\bwill not (it|you|we|he|she|they)\b",
        r"will \1 not",
        value,
        flags=re.IGNORECASE,
    )

    # Generic fallback for contractions not listed above. Possessives become
    # plain words, which is usually more stable for TTS than stray apostrophes.
    value = re.sub(
        r"\b([A-Za-z]+)'s\s+(?=((?:already|still|not|just|really|so|too|very|being|been|going|getting|got|gonna)\b|[A-Za-z]+(?:ed|ing)\b))",
        r"\1 is ",
        value,
        flags=re.IGNORECASE,
    )
    generic_suffixes = [
        (r"\b([A-Za-z]+)'re\b", r"\1 are"),
        (r"\b([A-Za-z]+)'ve\b", r"\1 have"),
        (r"\b([A-Za-z]+)'ll\b", r"\1 will"),
        (r"\b([A-Za-z]+)'d\b", r"\1 would"),
        (r"\b([A-Za-z]+)n't\b", r"\1 not"),
    ]
    for pattern, replacement in generic_suffixes:
        value = re.sub(pattern, replacement, value, flags=re.IGNORECASE)

    value = re.sub(r"(?<=\w)'(?=\w)", "", value)
    value = re.sub(r"\s+", " ", value)
    value = re.sub(r"\s+([,.!?])", r"\1", value).strip()
    return value
