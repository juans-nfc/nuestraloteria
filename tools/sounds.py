"""Makes the two sound effects from scratch (needs numpy and ffmpeg)."""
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
