"""Makes the sound effects from scratch (needs numpy and ffmpeg)."""
import subprocess, sys
import numpy as np
SR = 44100
def t(d): return np.arange(int(SR * d)) / SR
def put(mix, at, x):
    i = int(at * SR); mix[i:i + len(x)] += x[:len(mix) - i]
def save(x, name):
    x = x / np.abs(x).max() * .8
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-b:a", "96k", name], input=x.astype("<f4").tobytes(), check=True)

# Mark: a bean landing on the table, then a small bright ding
mix = np.zeros(int(SR * .42)); x = t(.06)
put(mix, 0, .9 * np.sin(2 * np.pi * 230 * x * np.exp(-6 * x)) * np.exp(-70 * x))
put(mix, 0, .25 * np.random.default_rng(1).normal(size=len(x)) * np.exp(-220 * x))
for at, f in ((.045, 1046.5), (.11, 1568)):
    x = t(.3); put(mix, at, .4 * (np.sin(2 * np.pi * f * x) + .25 * np.sin(4 * np.pi * f * x)) * np.exp(-15 * x) * np.minimum(1, x / .004))
save(mix, "public/sounds/mark.mp3")

# Win: two trumpets in thirds over a guitarron, with maracas
def brass(f, d):
    x = t(d); ph = 2 * np.pi * f * x + .06 * np.sin(2 * np.pi * 5.6 * x) * np.minimum(1, x / .25)
    bright = np.minimum(1, x / .05)
    y = sum(np.sin(k * ph) / k ** 1.1 * (1 if k < 3 else bright) for k in range(1, 9) if f * k < 9000)
    return y * np.minimum(1, x / .015) * np.minimum(1, (d - x) / .05)
mix = np.zeros(int(SR * 2.1)); C, E, G, c, e, g = 523.25, 659.25, 783.99, 1046.5, 1318.5, 1568
for at, d, hi, lo in ((0, .13, G, E), (.15, .13, G, E), (.30, .13, G, E), (.45, .28, c, G), (.75, .13, G, E), (.90, 1.1, e, c)):
    put(mix, at, .3 * brass(hi, d)); put(mix, at, .22 * brass(lo, d))
for at, f in ((0, 130.8), (.45, 196), (.90, 130.8), (1.2, 196), (1.5, 130.8)):
    x = t(.4); put(mix, at, .7 * (np.sin(2 * np.pi * f * x) + .4 * np.sin(4 * np.pi * f * x)) * np.exp(-7 * x))
r = np.random.default_rng(2)
for k in range(13):
    x = t(.05); put(mix, k * .15, .16 * np.diff(r.normal(size=len(x) + 1)) * np.exp(-70 * x))
mix *= np.minimum(1, (2.1 - t(2.1)) / .25)
save(mix, "public/sounds/win.mp3")

rng = np.random.default_rng(7)
def lowpass(x, hz):  # smooth roll-off in the frequency domain
    f = np.fft.rfftfreq(len(x), 1 / SR); return np.fft.irfft(np.fft.rfft(x) / (1 + (f / hz) ** 4), len(x))
def highpass(x, hz): return x - lowpass(x, hz)
def room(x, d=.7, wet=.22):
    n = int(SR * d); h = rng.normal(size=n) * np.exp(-6 * np.arange(n) / n); h /= np.sqrt((h ** 2).sum())
    m = len(x) + n; return x + wet * np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(h, m), m)[:len(x)]

# Countdown: a drum hit for 3, 2 and 1
x = t(.35); mix = np.sin(2 * np.pi * (150 * x + 9 * (1 - np.exp(-30 * x)))) * np.exp(-11 * x)
mix += .5 * np.sin(2 * np.pi * 880 * x) * np.exp(-22 * x) + .25 * highpass(rng.normal(size=len(x)), 1500) * np.exp(-60 * x)
save(mix, "public/sounds/tick.mp3")

# Shuffle: split the deck, riffle, bridge, riffle, bridge, then square the deck on the table
sr = np.random.default_rng(11); mix = np.zeros(int(SR * 1.95))
def band_noise(d, lo, hi): return highpass(lowpass(sr.normal(size=int(SR * d)), hi), lo)
def snap(at, g, bright):                             # one card: a click, a papery body and a little thump of the deck
    x = t(.026); y = band_noise(.026, 900, 2600 + 3800 * bright)
    put(mix, at, g * (y / np.abs(y).max() * np.exp(-150 * x) + .35 * np.sin(2 * np.pi * (330 + 160 * bright) * x) * np.exp(-120 * x)))
def riffle(at, d, n=30):                             # cards fall slowly, then faster and faster
    for k in range(n): snap(at + d * (1 - (1 - k / n) ** 1.7) + sr.normal() * .0025, .55 + .45 * k / n + .15 * sr.random(), k / n)
def bridge(at, d=.2):                                # the soft purr when the arch falls flat
    x = t(d); y = band_noise(d, 500, 3200); y /= np.abs(y).max()
    put(mix, at, .75 * y * (.45 + .55 * np.sin(2 * np.pi * (70 * x + 90 * x ** 2)) ** 2) * np.sin(np.pi * x / d) ** .6)
def tap(at, g):
    x = t(.13); y = band_noise(.13, 60, 900); put(mix, at, g * (y / np.abs(y).max() + .8 * np.sin(2 * np.pi * 145 * x)) * np.exp(-42 * x))
tap(.0, .5); riffle(.06, .52); bridge(.62); riffle(.86, .46); bridge(1.35); tap(1.62, 1.0); tap(1.78, .8)
mix = np.tanh(1.9 * mix / np.abs(mix).max()); mix = mix + .1 * (room(mix, .25, .3) - mix)
save(mix, "public/sounds/shuffle.mp3")

# Party: fanfare, a softer stretch while the winner is announced, then the big finish
N = dict(zip("C Cs D Ds E F Fs G Gs A As B".split(), range(12)))
def hz(n): return 440 * 2 ** ((N[n[:-1]] + 12 * (int(n[-1]) + 1) - 69) / 12)
def pluck(f, d, bright=.5):
    n = int(SR / f); buf = rng.uniform(-1, 1, n); buf = bright * buf + (1 - bright) * np.roll(buf, 1); out = np.empty(int(SR * d))
    for i in range(0, len(out), n):
        out[i:i + n] = buf[:len(out) - i]; buf = .497 * (buf + np.roll(buf, 1))
    return out * np.minimum(1, (d - t(d)[:len(out)]) / .03)
D = 9.6; mel, band, crowd, boom = (np.zeros(int(SR * D)) for _ in range(4))
def duo(at, d, hi, lo): put(mel, at, .5 * brass(hz(hi), d)); put(mel, at + .006, .4 * brass(hz(lo) * 1.003, d))
def strum(at, chord, up=False):
    for i, n in enumerate(reversed(chord) if up else chord): put(band, at + .009 * i, .32 * pluck(hz(n), .22, .8))
def bass(at, n): put(band, at, 1.1 * pluck(hz(n), .5, .15)); x = t(.4); put(band, at, .55 * np.sin(2 * np.pi * hz(n) * x) * np.exp(-6 * x))
CH = {"C": ["G3", "C4", "E4", "G4", "C5"], "G": ["G3", "B3", "D4", "F4", "B4"], "F": ["A3", "C4", "F4", "A4", "C5"]}
B = {"C": ("C2", "G2"), "G": ("G2", "D2"), "F": ("F2", "C2")}
for at, d, hi, lo in ((0, .12, "G4", "E4"), (.15, .12, "G4", "E4"), (.3, .12, "G4", "E4"), (.45, .27, "C5", "G4"), (.75, .12, "E5", "C5"), (.9, .27, "G5", "E5"), (1.2, .12, "E5", "C5"), (1.35, 1.0, "G5", "E5")): duo(at, d, hi, lo)
for at in (0, .45, .9, 1.35): bass(at, "C2"); strum(at, CH["C"])
e8, T0 = .15, 2.4                                    # 6/8, one bar = .9 s
for bar, ch in enumerate(["C", "G", "C", "F", "G", "C"]):
    b = T0 + bar * .9; bass(b, B[ch][0]); bass(b + 3 * e8, B[ch][1])
    for k in (1, 2, 4, 5): strum(b + k * e8, CH[ch], k in (2, 5))
    for k in range(6): x = t(.05); put(band, b + k * e8, (.5 if k % 3 == 0 else .28) * highpass(rng.normal(size=len(x)), 4000) * np.exp(-75 * x))
full = T0 + 2.7
for k, d, hi, lo in ((0, 1, "A5", "F5"), (1, 1, "G5", "E5"), (2, 1, "A5", "F5"), (3, 2, "C6", "A5"), (5, 1, "A5", "F5"),
                     (6, 1, "G5", "D5"), (7, 1, "F5", "D5"), (8, 1, "D5", "B4"), (9, 1, "G5", "D5"), (10, 1, "A5", "F5"), (11, 1, "B5", "G5"),
                     (12, 1, "C6", "G5"), (13, 1, "G5", "E5"), (14, 1, "E5", "C5"), (15, 1, "G5", "E5")): duo(full + k * e8, d * e8 * .92, hi, lo)
end = full + 16 * e8
duo(end, 1.25, "C6", "G5"); put(mel, end, .35 * brass(hz("E5"), 1.25)); bass(end, "C2"); strum(end, CH["C"])
for at in (0, 1.35, full, end):                      # cymbals
    x = t(1.4); put(band, at, .5 * highpass(rng.normal(size=len(x)), 5000) * np.exp(-3.4 * x))
for _ in range(1500):                                # applause
    at = rng.uniform(.3, D - .1); x = t(.012); put(crowd, at, rng.uniform(.15, .6) * rng.normal(size=len(x)) * np.exp(-330 * x))
crowd = highpass(lowpass(crowd, 4200), 500)
for _ in range(34):                                  # people cheering
    at, d = rng.choice([rng.uniform(.4, 2.6), rng.uniform(4.6, D - 1.6)]), rng.uniform(.6, 1.4); x = t(d); u = x / d
    f = rng.uniform(260, 560) * (1 + .45 * np.sin(np.pi * u ** .7)) * (1 + .012 * np.sin(2 * np.pi * rng.uniform(5, 7) * x)); ph = 2 * np.pi * np.cumsum(f) / SR
    put(crowd, at, .13 * sum(np.sin(k * ph) / k for k in (1, 2, 3, 4)) * np.sin(np.pi * u) ** .6)
for at in (1.35, 1.9, 3.1, 5.0, 5.6, 6.3, 6.9, 7.5, 8.0, 8.4):                # fireworks: whistle, bang, crackle
    x = t(.55); put(boom, at - .55, .12 * np.sin(2 * np.pi * np.cumsum(900 + 1900 * (x / .55) ** 1.5) / SR) * (x / .55))
    x = t(.9); put(boom, at, 1.5 * lowpass(rng.normal(size=len(x)), 420) * np.exp(-6 * x))
    for _ in range(28): y = t(.01); put(boom, at + .15 + rng.exponential(.25), .3 * rng.random() * highpass(rng.normal(size=len(y)), 2500) * np.exp(-400 * y))
norm = lambda x: x / np.sqrt((x ** 2).mean())
x = t(D); duck = np.interp(x, [0, 2.3, 2.6, 4.9, 5.1, D], [1, 1, .55, .55, 1, 1])
# A drum roll and a bang lead into it. BANGS in public/fest.js lists these times plus the .8 s lead.
LEAD = .8; roll = np.zeros(int(SR * LEAD) + SR)
for k in range(26):
    x = t(.09); put(roll, k * LEAD / 26, (.15 + .85 * (k / 26) ** 1.6) * (np.sin(2 * np.pi * 185 * x) + .7 * highpass(rng.normal(size=len(x)), 1800)) * np.exp(-38 * x))
x = t(1.0); put(roll, LEAD, 2.6 * lowpass(rng.normal(size=len(x)), 380) * np.exp(-5 * x))
def lead(x): return np.concatenate([np.zeros(int(SR * LEAD)), x])
def side(wm, wb):
    y = lead(room(wm * norm(mel) + wb * norm(band), 1.0, .3) + .42 * norm(crowd) * (1 + .25 * rng.random()) + .62 * norm(boom)); y = np.tanh(y / 3.1 * lead_duck); y[:len(roll)] += .5 * roll / np.abs(roll).max(); return y
d = int(SR * LEAD); lead_duck = np.concatenate([np.ones(d), duck])
left, right = side(1.0, .5), side(.86, .62); crowd = np.roll(crowd, 900)
st = np.stack([left, right], 1) * np.minimum(1, (len(left) / SR - np.arange(len(left)) / SR) / 1.4)[:, None]
st = st / np.abs(st).max() * .64  # headroom, so the MP3 does not clip
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-b:a", "128k", "public/sounds/party.mp3"], input=st.astype("<f4").tobytes(), check=True)
