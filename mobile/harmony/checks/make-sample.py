"""Prepare an optional, locally synthesised Mandarin fixture for the Harmony debug build."""
from pathlib import Path
import subprocess
import tempfile
import wave

root = Path(__file__).resolve().parents[1]
target = root / "entry/src/main/resources/rawfile/question.pcm"
with tempfile.TemporaryDirectory() as temp:
    source = Path(temp) / "question.aiff"
    wav = Path(temp) / "question.wav"
    subprocess.run(["/usr/bin/say", "-v", "Tingting", "-o", source, "十七加二十八等于多少？"], check=True)
    subprocess.run(["/usr/bin/afconvert", source, wav, "-f", "WAVE", "-d", "LEI16@16000", "-c", "1"], check=True)
    with wave.open(str(wav), "rb") as stream:
        if (stream.getnchannels(), stream.getsampwidth(), stream.getframerate()) != (1, 2, 16000):
            raise ValueError("Expected mono 16 kHz PCM16")
        samples = stream.readframes(stream.getnframes())
        if not any(samples):
            raise ValueError("No audio data")
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("xb") as out:
        out.write(samples + bytes(48000))
    print("Created optional test audio", target.relative_to(root))
