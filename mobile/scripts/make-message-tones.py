"""Synthesise the two message tones: a soft rising 'pop' when a message is sent and a
two-note glass chime when one arrives. Pure sine partials with short attacks and
exponential decays, so they read as gentle rather than electronic. Mono 16-bit 44.1 kHz WAV."""
import math, struct, sys, wave

RATE = 44100

def write(path, samples):
    peak = max(abs(s) for s in samples) or 1
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s / peak * 0.35)) * 32767)) for s in samples))

def envelope(t, attack, decay):
    rise = min(1.0, t / attack) if attack else 1.0
    rise = math.sin(rise * math.pi / 2) ** 2          # smooth start, no click
    return rise * math.exp(-t / decay)

def fade_tail(samples, ms=12):
    n = int(RATE * ms / 1000)
    for i in range(n):
        samples[-n + i] *= (1 - i / n) ** 2
    return samples

def sent():
    # 120 ms: pitch glides up 560 -> 900 Hz quickly (a 'bloop' upward), with a quiet octave.
    dur = 0.12; out = []; phase = 0.0
    for i in range(int(RATE * dur)):
        t = i / RATE
        f = 900 - 340 * math.exp(-t / 0.018)
        phase += 2 * math.pi * f / RATE
        s = math.sin(phase) + 0.18 * math.sin(2 * phase)
        out.append(s * envelope(t, 0.004, 0.045))
    return fade_tail(out)

def bell(t, f, decay):
    # A glass-like bell: fundamental plus a soft inharmonic partial that dies faster.
    return math.sin(2 * math.pi * f * t) + 0.22 * math.sin(2 * math.pi * f * 2.76 * t) * math.exp(-t / (decay * 0.35))

def received():
    # 280 ms: G5 then C6 (a rising fourth), 55 ms apart, ringing out briefly.
    dur = 0.28; out = []
    for i in range(int(RATE * dur)):
        t = i / RATE
        s = 0.75 * bell(t, 783.99, 0.06) * envelope(t, 0.003, 0.06)
        t2 = t - 0.055
        if t2 > 0:
            s += bell(t2, 1046.5, 0.08) * envelope(t2, 0.003, 0.08)
        out.append(s)
    return fade_tail(out, 30)

if __name__ == "__main__":
    folder = sys.argv[1]
    write(f"{folder}/message-sent.wav", sent())
    write(f"{folder}/message-received.wav", received())
