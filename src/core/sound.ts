import { smooth } from './math';

/** 画面と同じ時刻から決まる、音の強さ（0〜1） */
export interface Levels {
  /** エンジンや大気の低い響き */
  rumble: number;
  /** 突入や砂嵐の、高めの風 */
  wind: number;
  sea: number;
  /** 船と基地の機械の音 */
  hum: number;
  music: number;
}

/** a から b まで鳴り、前後の in/out 秒で立ち上がり、消える */
const span = (t: number, a: number, b: number, fadeIn = 1, fadeOut = 1) => smooth(t, a, a + fadeIn) * (1 - smooth(t, b - fadeOut, b));

export function levels(t: number): Levels {
  const entryMars = span(t, 241, 257, 5, 2);
  // 夜の海から見上げるあいだは、光だけが音もなく渡っていく
  const entryEarth = span(t, 484, 494.6, 5, 0.7);
  // 部屋の中では、嵐は壁ごしに遠く聞こえる
  const storm = span(t, 363, 380.5, 4, 1.5) * (1 - 0.72 * span(t, 371.2, 380.6, 0.6, 0.6));
  const engine = Math.max(
    0.85 * span(t, 61.5, 83, 2.5, 2),
    0.6 * span(t, 214, 229, 1, 1.5),
    0.9 * span(t, 256.4, 283.7, 1, 0.6),
    span(t, 405, 423, 0.5, 2),
  );
  const mars = span(t, 283, 406, 3, 2);
  return {
    rumble: Math.max(engine, entryMars, entryEarth, 0.45 * storm),
    wind: Math.max(0.6 * entryMars, 0.7 * entryEarth, 0.9 * storm, 0.13 * mars, 0.35 * span(t, 501, 516.5, 0.5, 0.5)),
    sea: Math.max(0.6 * span(t, 494.2, 501.3, 1, 0.8), span(t, 504, 541, 9, 0.5)),
    hum: Math.max(0.8 * span(t, 129.5, 145.5, 1, 1), 0.3 * span(t, 0, 130, 4, 3), 0.3 * span(t, 145, 242, 2, 3), 0.25 * span(t, 422, 485, 2, 3),
      // 無人ヘリコプター、温室の送風、氷を掘る機械
      0.16 * span(t, 300, 311, 1, 2), 0.22 * span(t, 312, 328, 1, 0.6), 0.5 * span(t, 328, 346, 1.2, 0.8),
      // 近づいてくる探査車
      0.5 * span(t, 355.8, 364, 6, 0.7),
      // 迎えの小舟
      0.3 * span(t, 522, 538.5, 6, 2)),
    music: 1 - 0.55 * Math.max(engine, entryMars, entryEarth) - 0.35 * storm,
  };
}

/** 場面ごとの和音（MIDI の音の高さ）と、切り替えの間隔（秒） */
const SECTIONS: { from: number; every: number; chords: number[][]; notes: number[] }[] = [
  { from: 0, every: 10, chords: [[38, 45, 54, 57, 64], [35, 42, 54, 57, 62], [31, 43, 50, 57, 62], [33, 45, 52, 59, 62]], notes: [74, 78, 81, 76, 83, 81] },
  { from: 60, every: 7, chords: [[33, 45, 52, 57, 61], [30, 42, 49, 57, 61], [38, 45, 50, 57, 66], [40, 47, 52, 56, 64]], notes: [73, 76, 81, 80] },
  // エンジンが止まり、船内が静かになる
  { from: 82, every: 7, chords: [[38, 50, 57, 61, 66], [43, 50, 55, 59, 66]], notes: [85, 90, 88, 81] },
  { from: 89, every: 11, chords: [[33, 45, 52, 57, 61]], notes: [81, 76] },
  { from: 100, every: 10, chords: [[36, 43, 52, 59, 62], [33, 45, 52, 55, 60], [29, 41, 48, 57, 64], [31, 43, 50, 57, 59]], notes: [76, 79, 83, 74, 88, 86] },
  // 個室の夜。オルゴールのような高い音
  { from: 145, every: 6, chords: [[41, 48, 55, 57, 64], [36, 43, 52, 55, 62]], notes: [84, 88, 91, 86, 84, 79] },
  { from: 157, every: 7, chords: [[33, 45, 52, 55, 60], [31, 43, 50, 57, 59]], notes: [76, 79, 83, 74] },
  { from: 170, every: 9, chords: [[33, 40, 48, 55, 59], [29, 41, 48, 55, 57], [38, 45, 50, 53, 60], [28, 40, 47, 52, 59]], notes: [72, 76, 71, 79] },
  { from: 230, every: 8, chords: [[26, 38, 45, 50, 53], [34, 41, 46, 50, 57], [31, 38, 46, 50, 55], [33, 40, 45, 49, 52]], notes: [69, 74] },
  { from: 283, every: 11, chords: [[29, 41, 48, 52, 57], [36, 43, 52, 55, 59], [26, 38, 45, 53, 60], [34, 41, 50, 53, 57]], notes: [72, 76, 81, 79, 84, 77] },
  { from: 364, every: 8, chords: [[25, 37, 44, 49, 52], [33, 40, 45, 49, 56]], notes: [68] },
  { from: 371.5, every: 4.25, chords: [[38, 45, 50, 54, 57], [43, 47, 50, 55, 59]], notes: [74, 78, 81] },
  { from: 380, every: 10, chords: [[29, 41, 48, 52, 57], [24, 36, 48, 55, 64], [34, 41, 50, 57, 60]], notes: [76, 81, 84, 79] },
  { from: 400, every: 8, chords: [[31, 43, 50, 55, 59], [28, 40, 47, 55, 59], [36, 43, 48, 55, 64], [38, 45, 50, 54, 62]], notes: [74, 79, 83, 86] },
  { from: 450, every: 9, chords: [[31, 43, 50, 57, 59], [36, 43, 52, 55, 62], [28, 40, 47, 55, 62], [38, 45, 50, 57, 62]], notes: [74, 79, 83, 81] },
  { from: 484, every: 8, chords: [[28, 40, 47, 52, 55], [26, 38, 45, 50, 57]], notes: [71] },
  { from: 494.5, every: 6.5, chords: [[33, 45, 52, 59, 64]], notes: [76, 83, 88] },
  { from: 501, every: 9, chords: [[31, 43, 50, 59, 62], [36, 43, 52, 59, 64], [38, 45, 54, 57, 64], [31, 43, 50, 55, 59]], notes: [79, 83, 86, 91, 88, 81] },
];

/** 時刻に合う和音と、小さな旋律の音 */
export function harmony(t: number): { chord: number[]; key: string; notes: number[] } {
  let i = SECTIONS.length - 1;
  while (i > 0 && t < SECTIONS[i]!.from) i--;
  const s = SECTIONS[i]!;
  const n = Math.floor((t - s.from) / s.every);
  return { chord: s.chords[n % s.chords.length]!, key: `${i}-${n}`, notes: s.notes };
}

/** 1回だけ鳴る音。[時刻, 種類] */
const HITS: readonly (readonly [number, 'thump' | 'clunk' | 'splash'])[] = [[283.4, 'thump'], [438.4, 'clunk'], [442.2, 'clunk'], [474.2, 'clunk'], [502.6, 'thump'], [516, 'splash']];

/** 談話室の弦楽器が鳴る時間 */
const GUITAR = [371.8, 379.4] as const;

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  rumble: GainNode;
  rumbleTone: BiquadFilterNode;
  wind: GainNode;
  windTone: BiquadFilterNode;
  sea: GainNode;
  hum: GainNode;
  music: GainNode;
  bus: AudioNode;
  voices: OscillatorNode[][];
  noise: AudioBuffer;
}

/** 効果音と音楽。録音素材は使わず、すべてその場で合成する */
export class Sound {
  enabled = false;
  private g: Graph | null = null;
  private chordKey = '';
  private lastNote = -1;
  private lastPluck = -1;
  private last = 0;

  toggle(): void {
    this.enabled = !this.enabled;
    if (this.enabled) {
      try {
        // iPhone で消音スイッチが入っていても、利用者が自分で音を出したときは鳴らす
        const session = (navigator as { audioSession?: { type: string } }).audioSession;
        if (session) session.type = 'playback';
        this.g ??= this.build();
      } catch (e) {
        console.error(e);
        this.enabled = false;
        return;
      }
      void this.g.ctx.resume();
    } else if (this.g) {
      this.g.master.gain.setTargetAtTime(0, this.g.ctx.currentTime, 0.08);
    }
  }

  /** 電話や別のアプリで止められた音を、再生の操作に合わせて起こす */
  wake(): void {
    if (this.enabled && this.g && this.g.ctx.state !== 'running') void this.g.ctx.resume().catch(() => {});
  }

  private build(): Graph {
    const ctx = new AudioContext({ latencyHint: 'playback' });
    const gain = (v: number, to: AudioNode) => {
      const n = ctx.createGain();
      n.gain.value = v;
      n.connect(to);
      return n;
    };
    const filter = (type: BiquadFilterType, f: number, q: number, to: AudioNode) => {
      const n = ctx.createBiquadFilter();
      n.type = type;
      n.frequency.value = f;
      n.Q.value = q;
      n.connect(to);
      return n;
    };
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -12;
    limit.ratio.value = 8;
    limit.connect(ctx.destination);
    const master = gain(0, limit);

    // 残響
    const sec = 4.2;
    const ir = ctx.createBuffer(2, Math.floor(sec * ctx.sampleRate), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const u = i / d.length;
        lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.45 * u);
        d[i] = lp * (1 - u) ** 3.2;
      }
    }
    const hall = ctx.createConvolver();
    hall.buffer = ir;
    hall.connect(gain(0.55, master));

    // 低音を多く含む雑音
    const noise = ctx.createBuffer(2, ctx.sampleRate * 7, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = noise.getChannelData(c);
      let b = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        b = (b + 0.02 * w) / 1.02;
        d[i] = b * 3 + w * 0.05;
      }
      // つなぎ目で音が切れないように重ねる
      const n = Math.floor(ctx.sampleRate * 0.5);
      for (let i = 0; i < n; i++) d[i] = d[i]! * (i / n) + d[d.length - n + i]! * (1 - i / n);
    }
    const loop = (to: AudioNode, rate: number) => {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      s.loop = true;
      s.loopEnd = 6.5;
      s.playbackRate.value = rate;
      s.connect(to);
      s.start();
    };
    const rumble = gain(0, master);
    const rumbleTone = filter('lowpass', 180, 0.4, rumble);
    loop(rumbleTone, 0.8);
    const wind = gain(0, master);
    wind.connect(hall);
    const windTone = filter('bandpass', 520, 0.7, wind);
    loop(windTone, 1.3);
    const sea = gain(0, master);
    loop(filter('lowpass', 1500, 0.2, filter('highpass', 120, 0.3, sea)), 1);

    const hum = gain(0, master);
    const humTone = filter('lowpass', 420, 0.5, hum);
    for (const [f, v] of [[55, 0.12], [110.4, 0.08], [165.3, 0.05], [220.7, 0.035]] as const) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      o.connect(gain(v, humTone));
      o.start();
    }

    const music = gain(0, master);
    music.connect(hall);
    const bus = filter('lowpass', 1900, 0.3, music);
    const voices = [0, 1, 2, 3, 4].map((i) => [-5, 5].map((cents, k) => {
      const o = ctx.createOscillator();
      o.type = i < 2 ? 'triangle' : 'sawtooth';
      o.detune.value = cents + i;
      o.frequency.value = hz(50);
      const pan = ctx.createStereoPanner();
      pan.pan.value = (k ? 1 : -1) * 0.18 * i;
      pan.connect(bus);
      o.connect(gain(i < 2 ? 0.05 : 0.036, pan));
      o.start();
      return o;
    }));
    return { ctx, master, rumble, rumbleTone, wind, windTone, sea, hum, music, bus, voices, noise };
  }

  /** 毎フレーム呼ぶ。止めている間は音も止まる */
  update(t: number, playing: boolean): void {
    const { g } = this;
    if (!g || !this.enabled) return;
    const now = g.ctx.currentTime;
    const set = (p: AudioParam, v: number, tc = 0.25) => p.setTargetAtTime(v, now, tc);
    set(g.master.gain, playing ? 1.7 : 0, playing ? 0.5 : 0.15);
    const from = this.last;
    this.last = t;
    if (!playing) return;
    const l = levels(t);
    const gust = 0.72 + 0.28 * Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1);
    set(g.rumble.gain, l.rumble * 0.62);
    set(g.rumbleTone.frequency, 150 + 520 * l.rumble);
    set(g.wind.gain, l.wind * gust * 0.55);
    set(g.windTone.frequency, 380 + 420 * gust * (0.4 + l.wind));
    set(g.sea.gain, l.sea * (0.1 + 0.1 * (0.5 + 0.5 * Math.sin(t * 0.72)) ** 2));
    set(g.hum.gain, l.hum * 0.36);
    set(g.music.gain, l.music * 0.5, 1);

    const h = harmony(t);
    if (h.key !== this.chordKey) {
      this.chordKey = h.key;
      g.voices.forEach((pair, i) => pair.forEach((o) => set(o.frequency, hz(h.chord[i]!), 0.35 + i * 0.12)));
    }
    // 鈴のような音を、時刻から決まる場所でまばらに鳴らす
    const beat = Math.floor(t / 2.5);
    if (beat !== this.lastNote) {
      this.lastNote = beat;
      const r = Math.abs(Math.sin(beat * 12.9898) * 43758.5453) % 1;
      if (r < 0.62 && l.music > 0.6) this.bell(hz(h.notes[Math.floor(r * 97) % h.notes.length]!), 0.07 + 0.06 * ((r * 13) % 1), now);
    }
    // 談話室の弦楽器。和音を1音ずつ爪弾く
    const pluck = t >= GUITAR[0] && t < GUITAR[1] ? Math.floor((t - GUITAR[0]) / 0.36) : -1;
    if (pluck !== this.lastPluck) {
      this.lastPluck = pluck;
      if (pluck >= 0) this.pluck(hz(h.chord[[0, 2, 3, 4, 3, 2][pluck % 6]!]! + (pluck % 6 ? 12 : 0)), pluck % 6 ? 0.1 : 0.15, now);
    }
    if (t > from && t - from < 0.5) for (const [at, kind] of HITS) if (from < at && t >= at) this.hit(kind, now);
  }

  private pluck(f: number, v: number, now: number): void {
    const { ctx, music } = this.g!;
    const o = ctx.createOscillator(), e = ctx.createGain(), low = ctx.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.value = f;
    low.type = 'lowpass';
    low.frequency.setValueAtTime(f * 7, now);
    low.frequency.exponentialRampToValueAtTime(f * 1.6, now + 0.5);
    e.gain.setValueAtTime(0, now);
    e.gain.linearRampToValueAtTime(v, now + 0.006);
    e.gain.exponentialRampToValueAtTime(1e-4, now + 1.5);
    o.connect(low).connect(e).connect(music);
    o.start(now);
    o.stop(now + 1.5);
  }

  private bell(f: number, v: number, now: number): void {
    const { ctx, music } = this.g!;
    for (const [k, a, d] of [[1, 1, 3.4], [2.01, 0.28, 1.7], [3.98, 0.1, 0.7]] as const) {
      const o = ctx.createOscillator(), e = ctx.createGain();
      o.frequency.value = f * k;
      e.gain.setValueAtTime(0, now);
      e.gain.linearRampToValueAtTime(v * a, now + 0.02);
      e.gain.exponentialRampToValueAtTime(1e-4, now + d);
      o.connect(e).connect(music);
      o.start(now);
      o.stop(now + d);
    }
  }

  private drive: { osc: OscillatorNode; gain: GainNode } | null = null;

  /** 運転する乗り物のモーター。pace は 0〜1 の速さ、null で止める。base は止まっているときの音の高さ */
  motor(pace: number | null, base = 52): void {
    if (!this.g || (pace === null && !this.drive)) return;
    const { ctx, master } = this.g, now = ctx.currentTime;
    if (!this.drive) {
      const osc = ctx.createOscillator(), gain = ctx.createGain(), f = ctx.createBiquadFilter();
      osc.type = 'triangle';
      f.type = 'lowpass';
      f.frequency.value = 420;
      gain.gain.value = 0;
      osc.connect(f).connect(gain).connect(master);
      osc.start();
      this.drive = { osc, gain };
    }
    const on = pace !== null && this.enabled;
    this.drive.gain.gain.setTargetAtTime(on ? 0.05 + 0.1 * pace : 0, now, 0.15);
    if (pace !== null) this.drive.osc.frequency.setTargetAtTime(base + 74 * pace, now, 0.12);
  }

  /** 砂を踏む足音。宇宙服の中では、低くこもって聞こえる */
  foot(force: number): void {
    if (!this.g || !this.enabled) return;
    const { ctx, master, noise } = this.g, now = ctx.currentTime, len = 0.14 + 0.16 * force;
    const e = ctx.createGain(), f = ctx.createBiquadFilter(), s = ctx.createBufferSource();
    e.gain.setValueAtTime(0, now);
    e.gain.linearRampToValueAtTime(0.42 * force, now + 0.018);
    e.gain.exponentialRampToValueAtTime(1e-4, now + len);
    f.type = 'lowpass';
    f.frequency.value = 330 + 120 * Math.random();
    s.buffer = noise;
    s.connect(f).connect(e).connect(master);
    s.start(now, Math.random());
    s.stop(now + len);
  }

  private hit(kind: 'thump' | 'clunk' | 'splash', now: number): void {
    const { ctx, master, noise } = this.g!;
    const e = ctx.createGain();
    e.connect(master);
    const [peak, len, cut] = kind === 'splash' ? [0.9, 2.6, 2600] : kind === 'thump' ? [0.8, 0.9, 160] : [0.26, 0.5, 700];
    e.gain.setValueAtTime(0, now);
    e.gain.linearRampToValueAtTime(peak, now + 0.02);
    e.gain.exponentialRampToValueAtTime(1e-4, now + len);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cut, now);
    f.frequency.exponentialRampToValueAtTime(cut * 0.3, now + len);
    f.connect(e);
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.connect(f);
    s.start(now, 1);
    s.stop(now + len);
    if (kind === 'splash') return;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(kind === 'thump' ? 74 : 142, now);
    o.frequency.exponentialRampToValueAtTime(kind === 'thump' ? 34 : 96, now + len);
    o.connect(e);
    o.start(now);
    o.stop(now + len);
  }
}
