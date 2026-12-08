"""
NALAM telephony noise-suppression evaluation (offline, no network, no API calls).

Builds noisy phone-line test clips from speech already on this machine, runs each candidate
noise-suppression method, and measures intelligibility (STOI), noise reduction, speech kept,
false / missed speech detection, delay and CPU cost.

Pipeline per clip (as in production):
  clean speech -> mix noise at a set SNR -> 300-3400 Hz phone band -> 8 kHz -> G.711 mu-law
  -> decode -> [candidate] -> 16 kHz (what Gemini receives) -> metrics against the clean clip
  passed through the same phone line without noise or processing.

Usage: python -I evaluate.py <out_dir> <rnnoise_model_path>
"""
import json
import os
import subprocess
import sys
import time
import wave

import numpy as np
from scipy.signal import butter, resample_poly, sosfilt, stft

FS = 8000
OUT, RNN_MODEL = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
RNG = np.random.default_rng(20261204)
LEAD_S = 2.0  # noise-only lead-in: the agent is speaking ("Hello?") while the gate learns

SAMPLES = 'C:/Users/Mufeed/Downloads/Nalam/voice-samples'
CALLER = 'C:/Users/Mufeed/AppData/Local/Temp/claude/bec808f1487127c0/12bbe34e-48c2-4962-a9fe-81cdf3d2a0a0/scratchpad/eval'
FEMALE = ['Leda', 'Aoede', 'Kore', 'Vindemiatrix', 'Sulafat', 'Despina', 'Achernar']
MALE = ['Charon', 'Puck', 'Achird', 'Umbriel', 'Zubenelgenubi', 'Algieba']
LANGS = ['telugu', 'kannada', 'malayalam', 'hindi']


# ---------- audio helpers ----------
def read_wav(path):
    with wave.open(path) as w:
        rate, n, ch = w.getframerate(), w.getnframes(), w.getnchannels()
        x = np.frombuffer(w.readframes(n), dtype=np.int16).astype(np.float64)
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    return x / 32768.0, rate


def to_rate(x, src, dst):
    g = np.gcd(src, dst)
    return resample_poly(x, dst // g, src // g)


def trim_silence(x, rate):
    frame = int(0.02 * rate)
    e = np.array([np.sqrt(np.mean(x[i:i + frame] ** 2) + 1e-12) for i in range(0, len(x) - frame, frame)])
    on = np.where(20 * np.log10(e + 1e-12) > 20 * np.log10(e.max()) - 35)[0]
    return x[on[0] * frame:(on[-1] + 1) * frame] if len(on) else x


def rms_db(x):
    return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12)


def scale_to(x, db):
    return x * 10 ** ((db - rms_db(x)) / 20)


PHONE_BAND = butter(4, [300, 3400], btype='bandpass', fs=FS, output='sos')


def mulaw_encode(x):
    s = np.clip(np.round(x * 32768), -32768, 32767).astype(np.int32)
    sign = np.where(s < 0, 0x80, 0)
    mag = np.minimum(np.abs(s), 32635) + 0x84
    exp = np.zeros_like(mag)
    for e in range(7, 0, -1):
        exp = np.where((exp == 0) & ((mag >> (e + 7)) & 1).astype(bool), e, exp)
    mant = (mag >> (exp + 3)) & 0x0F
    return (~(sign | (exp << 4) | mant)) & 0xFF


def mulaw_decode(b):
    v = (~b) & 0xFF
    sign, exp, mant = v & 0x80, (v >> 4) & 7, v & 0x0F
    mag = (((mant << 3) + 0x84) << exp) - 0x84
    return np.where(sign, -mag, mag).astype(np.float64) / 32768.0


def phone_line(x):
    """8 kHz input -> phone band -> mu-law round trip (what Twilio delivers)."""
    return mulaw_decode(mulaw_encode(sosfilt(PHONE_BAND, x)))


def write_wav(path, x, rate):
    with wave.open(path, 'wb') as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(rate)
        w.writeframes(np.clip(np.round(x * 32767), -32768, 32767).astype(np.int16).tobytes())


# ---------- speech corpus ----------
def corpus():
    clips = []
    for name in FEMALE + MALE:
        x, r = read_wav(f'{SAMPLES}/{name}.wav')
        clips.append(dict(id=f'voice-{name}', voice='female' if name in FEMALE else 'male',
                          lang='Tamil + English', x=trim_silence(to_rate(x, r, FS), FS)))
    files = sorted(f for f in os.listdir(f'{CALLER}/caller-audio') if f.endswith('.pcm'))
    for f in files[:10]:
        raw = np.fromfile(f'{CALLER}/caller-audio/{f}', dtype='<i2').astype(np.float64) / 32768.0
        clips.append(dict(id=f'caller-{f[:6]}', voice='male (caller TTS)', lang='Tamil',
                          x=trim_silence(to_rate(raw, 16000, FS), FS)))
    for lang in LANGS:
        x, r = read_wav(f'{CALLER}/gemini_default_{lang}.wav')
        x = to_rate(x, r, FS)
        # The first agent turn (after 1 s) in that language, about 6 s.
        clips.append(dict(id=f'lang-{lang}', voice='female (agent)', lang=lang.title(),
                          x=trim_silence(x[int(1.0 * FS):int(7.0 * FS)], FS)))
    for c in clips:
        c['x'] = scale_to(c['x'], -20)
    return clips


# ---------- synthetic noises (deterministic) ----------
def pink(n):
    w = RNG.standard_normal(n)
    f = np.fft.rfft(w)
    f[1:] /= np.sqrt(np.arange(1, len(f)))
    return np.fft.irfft(f, n)


def brown(n):
    b = np.cumsum(RNG.standard_normal(n))
    return sosfilt(butter(2, 20, btype='highpass', fs=FS, output='sos'), b)


def other_speech(clips, exclude, n, voices=1):
    pool = [c['x'] for c in clips if c['id'] != exclude]
    out = np.zeros(n)
    for v in range(voices):
        seq = np.concatenate([pool[(v * 5 + k) % len(pool)] for k in range(12)])
        start = int(RNG.integers(0, len(seq) - n))
        out += seq[start:start + n]
    return out


def noise(kind, n, clips, exclude):
    t = np.arange(n) / FS
    if kind == 'tv':  # someone talking on TV plus soft music chords
        music = sum(np.sin(2 * np.pi * f * t) for f in (220, 277, 330)) * (0.5 + 0.5 * np.sin(2 * np.pi * 0.3 * t))
        return other_speech(clips, exclude, n) + 0.05 * music
    if kind == 'traffic':  # engine rumble plus horn bursts
        horn = np.zeros(n)
        for s in RNG.uniform(0, n / FS - 0.6, size=max(1, int(n / FS / 3))):
            i = int(s * FS)
            seg = np.arange(int(0.45 * FS)) / FS
            horn[i:i + len(seg)] += np.sign(np.sin(2 * np.pi * 420 * seg)) + np.sign(np.sin(2 * np.pi * 530 * seg))
        return brown(n) / np.std(brown(n)) * 0.5 + 0.35 * horn
    if kind == 'fan':  # fan / AC: steady pink noise plus mains hum
        return pink(n) + 0.3 * sum(np.sin(2 * np.pi * h * 50 * t) / h for h in (1, 2, 3))
    if kind == 'babble':  # three other people talking
        return other_speech(clips, exclude, n, voices=3)
    raise ValueError(kind)


CONDITIONS = [  # (name, noise kind, SNR dB, speech level dBFS)
    ('clean', None, None, -20),
    ('tv_10dB', 'tv', 10, -20),
    ('tv_5dB', 'tv', 5, -20),
    ('traffic_5dB', 'traffic', 5, -20),
    ('fan_5dB', 'fan', 5, -20),
    ('babble_5dB', 'babble', 5, -20),
    ('quiet_voice_fan', 'fan', 8, -38),  # soft / elderly speaker far from the mic
]


def build(clip, cond):
    name, kind, snr, level = cond
    speech = scale_to(clip['x'], level)
    lead = int(LEAD_S * FS)
    clean = np.concatenate([np.zeros(lead), speech, np.zeros(int(0.5 * FS))])
    if kind is None:
        return clean, clean.copy()
    nz = noise(kind, len(clean), CLIPS, clip['id'])
    nz = scale_to(nz, level - snr)
    return clean, clean + nz


# ---------- candidates ----------
def ffmpeg(x8, filt):
    """Run an ffmpeg audio filter on 8 kHz mono float audio; returns 8 kHz output and CPU s."""
    raw = np.clip(np.round(x8 * 32767), -32768, 32767).astype('<i2').tobytes()
    p = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-f', 's16le', '-ar', '8000', '-ac', '1',
                        '-i', 'pipe:0', '-af', filt, '-f', 's16le', '-ar', '8000', '-ac', '1', 'pipe:1'],
                       input=raw, capture_output=True, check=True, cwd=os.path.dirname(RNN_MODEL))
    out = np.frombuffer(p.stdout, dtype='<i2').astype(np.float64) / 32768.0
    return out[:len(x8)] if len(out) >= len(x8) else np.pad(out, (0, len(x8) - len(out)))


def nalam_gate(x16):
    """Port of supabase/functions/_shared/noise-gate.ts (16 kHz, 20 ms frames).
    The agent is taken to be speaking during the noise-only lead-in, as in a real call."""
    ratio, min_rms, hold_frames, look, window, learn, open_frames, barge_ratio, barge_frames = 2.0, 350 / 32768, 30, 5, 400, 10, 2, 1.5, 8
    frame = 320
    bg, out, delay = [], np.zeros_like(x16), []
    loud_run = hold = 0
    cached, since = 0.0, 10 ** 9
    lead_frames = int(LEAD_S * 50)
    for k in range(len(x16) // frame):
        f = x16[k * frame:(k + 1) * frame]
        agent = k < lead_frames
        if since >= 10:
            level = np.sort(bg)[int(len(bg) * 0.9)] if len(bg) >= 10 else 0.0
            cached, since = max(min_rms, level * ratio), 0
        since += 1
        rms = np.sqrt(np.mean(f ** 2))
        loud = rms > cached
        counts = rms > cached * barge_ratio if agent else loud
        loud_run = loud_run + 1 if counts else 0
        if loud_run >= (barge_frames if agent else open_frames):
            hold = hold_frames
        elif hold > 0:
            hold -= 1
        learned = len(bg) >= learn
        if agent and (not learned or not loud):
            bg.append(rms)
            bg = bg[-window:]
        delay.append(f)
        if len(delay) > look:
            o = delay.pop(0)
            if hold > 0 and learned:
                out[(k - look) * frame:(k - look + 1) * frame] = o
    return out


def up16(x8):
    return to_rate(x8, FS, 16000)


CANDIDATES = {
    'none': lambda x8: up16(x8),
    'nalam_gate': lambda x8: nalam_gate(up16(x8)),
    'afftdn_mild': lambda x8: up16(ffmpeg(x8, 'afftdn=nr=12:nf=-40:tn=1')),
    'afftdn_strong': lambda x8: up16(ffmpeg(x8, 'afftdn=nr=24:nf=-40:tn=1')),
    'anlmdn': lambda x8: up16(ffmpeg(x8, 'anlmdn=s=0.0005')),
    'rnnoise': lambda x8: up16(ffmpeg(x8, f"aresample=48000,arnndn=m={os.path.basename(RNN_MODEL)},aresample=8000")),
    'rnnoise_mix70': lambda x8: up16(ffmpeg(x8, f"aresample=48000,arnndn=m={os.path.basename(RNN_MODEL)}:mix=0.7,aresample=8000")),
}


# ---------- metrics ----------
def thirdoct(fs, nfft, num_bands, min_freq):
    f = np.linspace(0, fs, nfft + 1)[:nfft // 2 + 1]
    k = np.arange(num_bands)
    cf = 2 ** (k / 3) * min_freq
    lo = min_freq * 2 ** ((2 * k - 1) / 6)
    hi = min_freq * 2 ** ((2 * k + 1) / 6)
    obm = np.zeros((num_bands, len(f)))
    for i in range(num_bands):
        a = np.argmin((f - lo[i]) ** 2)
        b = np.argmin((f - hi[i]) ** 2)
        obm[i, a:b] = 1
    return obm, cf


def stoi(clean, degraded, fs):
    """Short-Time Objective Intelligibility (Taal et al., 2011), 0..1, higher is better."""
    x, y = to_rate(clean, fs, 10000), to_rate(degraded, fs, 10000)
    n = min(len(x), len(y))
    x, y = x[:n], y[:n]
    N_FRAME, NFFT, NUMBAND, MINFREQ, N, BETA, DYN = 256, 512, 15, 150, 30, -15.0, 40
    win = np.hanning(N_FRAME + 2)[1:-1]
    frames = range(0, n - N_FRAME, N_FRAME // 2)
    xf = np.array([win * x[i:i + N_FRAME] for i in frames])
    yf = np.array([win * y[i:i + N_FRAME] for i in frames])
    e = 20 * np.log10(np.linalg.norm(xf, axis=1) + 1e-12)
    keep = e > e.max() - DYN
    xf, yf = xf[keep], yf[keep]
    if len(xf) < N:
        return float('nan')
    obm, _ = thirdoct(10000, NFFT, NUMBAND, MINFREQ)
    X = np.sqrt(obm @ (np.abs(np.fft.rfft(xf, NFFT)) ** 2).T)
    Y = np.sqrt(obm @ (np.abs(np.fft.rfft(yf, NFFT)) ** 2).T)
    clip = 10 ** (-BETA / 20)
    scores = []
    for m in range(N, X.shape[1] + 1):
        xs, ys = X[:, m - N:m], Y[:, m - N:m]
        alpha = np.sqrt(np.sum(xs ** 2, axis=1, keepdims=True) / (np.sum(ys ** 2, axis=1, keepdims=True) + 1e-12))
        yp = np.minimum(ys * alpha, xs * (1 + clip))
        xm = xs - xs.mean(axis=1, keepdims=True)
        ym = yp - yp.mean(axis=1, keepdims=True)
        num = np.sum(xm * ym, axis=1)
        den = np.linalg.norm(xm, axis=1) * np.linalg.norm(ym, axis=1) + 1e-12
        scores.append(np.mean(num / den))
    return float(np.mean(scores))


def frame_db(x, fs):
    f = int(0.02 * fs)
    return np.array([20 * np.log10(np.sqrt(np.mean(x[i:i + f] ** 2)) + 1e-9) for i in range(0, len(x) - f + 1, f)])


def measures(clean16, out16, noisy16, cond_level):
    ref = frame_db(clean16, 16000)
    out = frame_db(out16, 16000)
    noisy = frame_db(noisy16, 16000)
    n = min(len(ref), len(out), len(noisy))
    ref, out, noisy = ref[:n], out[:n], noisy[:n]
    speech = ref > cond_level - 20  # frames where the caller is really talking
    silence = ref < -80  # lead-in and gaps: only noise
    # Energy-based speech detector, as a stand-in for the voice model's own detector: a frame
    # counts as speech when it is within 18 dB of the loudest 5% of the processed clip.
    thr = np.percentile(out, 95) - 18
    detected = out > thr
    def lin(db):
        return 10 ** (db / 10)
    nr = 10 * np.log10(np.mean(lin(noisy[silence])) / (np.mean(lin(out[silence])) + 1e-12)) if silence.any() else float('nan')
    kept = 10 * np.log10(np.mean(lin(out[speech])) / (np.mean(lin(ref[speech])) + 1e-12))
    return dict(noise_reduction_db=nr, speech_level_change_db=kept,
                false_vad=float(np.mean(detected[silence])) if silence.any() else float('nan'),
                missed_speech=float(np.mean(~detected[speech])))


def delay_ms(a, b, fs):
    n = min(len(a), len(b))
    c = np.correlate(b[:n], a[:n], mode='full')[n - 1:n - 1 + int(0.3 * fs)]
    return 1000 * int(np.argmax(c)) / fs


# ---------- run ----------
CLIPS = corpus()
rows = []
examples = {'voice-Kore', 'caller-' + sorted(c['id'] for c in CLIPS if c['id'].startswith('caller-'))[0][7:]}
for clip in CLIPS:
    for cond in CONDITIONS:
        if clip['id'].startswith('lang-') and cond[0] not in ('clean', 'tv_5dB', 'fan_5dB'):
            continue
        clean, noisy = build(clip, cond)
        clean_line, noisy_line = phone_line(clean), phone_line(noisy)
        clean16, noisy16 = up16(clean_line), up16(noisy_line)
        for cand, fn in CANDIDATES.items():
            out16 = fn(noisy_line)
            lead = int(LEAD_S * 16000)  # score the caller's speech; the lead-in is the agent's turn
            m = measures(clean16, out16, noisy16, cond[3])
            rows.append(dict(clip=clip['id'], voice=clip['voice'], lang=clip['lang'], condition=cond[0], candidate=cand,
                             stoi=stoi(clean16[lead:], out16[lead:], 16000), **m))
            if clip['id'] in examples and cond[0] in ('tv_5dB', 'traffic_5dB', 'babble_5dB', 'quiet_voice_fan'):
                write_wav(f'{OUT}/{clip["id"]}__{cond[0]}__{cand}.wav', out16, 16000)
    print('done', clip['id'], flush=True)

# Delay and CPU on a 60 s noisy clip.
long_clean = np.concatenate([c['x'] for c in CLIPS[:10]])[:60 * FS]
long_noisy = phone_line(long_clean + scale_to(noise('fan', len(long_clean), CLIPS, ''), -25))
perf = {}
for cand, fn in CANDIDATES.items():
    t0 = time.perf_counter()
    if cand.startswith(('afftdn', 'anlmdn', 'rnnoise')):
        # Child-process CPU (ffmpeg), measured with the OS clock around the run.
        before = os.times()
        out = fn(long_noisy)
        after = os.times()
        cpu = (after.children_user - before.children_user) + (after.children_system - before.children_system)
    else:
        c0 = time.process_time()
        out = fn(long_noisy)
        cpu = time.process_time() - c0
    wall = time.perf_counter() - t0
    perf[cand] = dict(cpu_s_per_audio_min=cpu, wall_s=wall, delay_ms=delay_ms(up16(long_noisy), out, 16000))
    print('perf', cand, perf[cand], flush=True)

with open(f'{OUT}/results.json', 'w', encoding='utf-8') as f:
    json.dump(dict(rows=rows, perf=perf), f, ensure_ascii=False)
print('rows', len(rows))
