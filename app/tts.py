"""Shared naming helpers for pre-generated, locally served lesson audio."""

import hashlib
import json
import os
import re
import subprocess
import tempfile
import threading
import wave
from pathlib import Path

_GEORGIAN_TEXT = re.compile(r"[\u10A0-\u10FF]+(?:[\s.,;:!?·–—'-]+[\u10A0-\u10FF]+)*")


def normalise_speech(text):
    return re.sub(r"\s+", " ", str(text or "")).strip()


def audio_name(language, text):
    if language not in {"ka", "fr"}:
        raise ValueError("Langue audio inconnue")
    normalized = normalise_speech(text)
    digest = hashlib.sha256(f"{language}\0{normalized}".encode("utf-8")).hexdigest()
    return f"{digest}.wav"


_generation_lock = threading.Lock()
_voice_lock = threading.Lock()
_voices = {}
_known_cache = {"signature": None, "ka": set(), "fr": set()}


def is_known_audio_text(language, text, content_dir):
    """Limit on-demand synthesis to text already present in the site's content bank."""
    content_dir = Path(content_dir)
    files = sorted(content_dir.glob("*.json"))
    signature = tuple((path.name, path.stat().st_mtime_ns, path.stat().st_size) for path in files)
    with _voice_lock:
        if signature != _known_cache["signature"]:
            known = {"ka": set(), "fr": set()}

            def visit(value):
                if isinstance(value, str):
                    phrase = normalise_speech(value)
                    if phrase:
                        known["fr"].add(phrase)
                        known["ka"].update(normalise_speech(match.group(0)) for match in _GEORGIAN_TEXT.finditer(phrase))
                        if _GEORGIAN_TEXT.search(phrase):
                            known["ka"].add(phrase)
                elif isinstance(value, dict):
                    for child in value.values():
                        visit(child)
                elif isinstance(value, list):
                    for child in value:
                        visit(child)

            for path in files:
                try:
                    visit(json.loads(path.read_text(encoding="utf-8")))
                except (OSError, ValueError):
                    continue
            _known_cache.update({"signature": signature, **known})
        return normalise_speech(text) in _known_cache[language]


def _get_voice(language, voice_dir):
    model_name = "ka_GE-natia-medium.onnx" if language == "ka" else "fr_FR-siwis-medium.onnx"
    model = Path(os.environ.get("PIPER_KA_MODEL" if language == "ka" else "PIPER_FR_MODEL", Path(voice_dir) / model_name))
    if not model.is_file():
        return None
    cache_key = str(model)
    with _voice_lock:
        if cache_key not in _voices:
            try:
                from piper import PiperVoice
                _voices[cache_key] = PiperVoice.load(cache_key)
            except Exception:
                _voices[cache_key] = None
        return _voices[cache_key]


def ensure_audio_file(language, text, target, voice_dir):
    """Return a cached WAV, generating it once when a content item is first heard."""
    normalized = normalise_speech(text)
    target = Path(target)
    if target.is_file() and target.stat().st_size:
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    with _generation_lock:
        if target.is_file() and target.stat().st_size:
            return target
        with tempfile.NamedTemporaryFile(dir=target.parent, suffix=".wav", delete=False) as stream:
            temporary = Path(stream.name)
        try:
            voice = _get_voice(language, voice_dir)
            generated = False
            if voice is not None:
                try:
                    with wave.open(str(temporary), "wb") as wav_file:
                        voice.synthesize_wav(normalized, wav_file)
                    generated = temporary.stat().st_size > 44
                except Exception:
                    generated = False
            if not generated:
                espeak = os.environ.get("ESPEAK_NG_BIN", "espeak-ng")
                subprocess.run(
                    [espeak, "-v", language, "-s", "138", "-w", str(temporary), normalized],
                    check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=90,
                )
            if not temporary.is_file() or temporary.stat().st_size <= 44:
                raise RuntimeError("La synthèse n’a produit aucun extrait audio valide.")
            temporary.replace(target)
        finally:
            temporary.unlink(missing_ok=True)
    return target
