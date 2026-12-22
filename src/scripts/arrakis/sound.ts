// All sound is made here with Web Audio: wind and rumble are filtered noise, the thump is a falling sine.
export class Desert {
  private ac?: AudioContext;
  private out!: GainNode;
  private rumbleGain!: GainNode;
  private windGain!: GainNode;
  private noise!: AudioBuffer;
  on = false;

  private init() {
    const ac = (this.ac = new AudioContext());
    this.out = new GainNode(ac, { gain: 0 });
    this.out.connect(new DynamicsCompressorNode(ac, { threshold: -16, ratio: 5 })).connect(ac.destination);
    this.noise = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = b * 3.5;
    }
    this.windGain = this.bed(420, 'bandpass', 0.55, 0.11);
    this.rumbleGain = this.bed(75, 'lowpass', 0, 0.3);
  }
  // A looping noise layer whose filter drifts slowly, so it never sounds like a loop.
  private bed(freq: number, type: BiquadFilterType, gain: number, rate: number) {
    const ac = this.ac!;
    const src = new AudioBufferSourceNode(ac, { buffer: this.noise, loop: true });
    const f = new BiquadFilterNode(ac, { type, frequency: freq, Q: 0.8 });
    const g = new GainNode(ac, { gain });
    const lfo = new OscillatorNode(ac, { frequency: rate });
    lfo.connect(new GainNode(ac, { gain: freq * 0.45 })).connect(f.frequency);
    src.connect(f).connect(g).connect(this.out);
    src.start();
    lfo.start();
    return g;
  }
  set(on: boolean) {
    this.on = on;
    if (on && !this.ac) this.init();
    if (!this.ac) return;
    if (on) this.ac.resume();
    this.out.gain.setTargetAtTime(on ? 0.9 : 0, this.ac.currentTime, 0.25);
  }
  thump() {
    if (!this.on || !this.ac) return;
    const t = this.ac.currentTime;
    const o = new OscillatorNode(this.ac, { frequency: 92 });
    const g = new GainNode(this.ac, { gain: 0 });
    o.frequency.exponentialRampToValueAtTime(34, t + 0.16);
    g.gain.setValueAtTime(0.95, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.55);
  }
  /** 0 = nothing, 1 = it is right under you. */
  rumble(v: number) {
    if (!this.ac) return;
    this.rumbleGain.gain.setTargetAtTime(v * 1.9, this.ac.currentTime, 0.12);
    this.windGain.gain.setTargetAtTime(0.55 + v * 0.35, this.ac.currentTime, 0.3);
  }
  roar(len = 3.4) {
    if (!this.on || !this.ac) return;
    const ac = this.ac;
    const t = ac.currentTime;
    const env = new GainNode(ac, { gain: 0 });
    env.gain.linearRampToValueAtTime(0.5, t + 0.5);
    env.gain.setTargetAtTime(0, t + len * 0.6, len * 0.16);
    const f = new BiquadFilterNode(ac, { type: 'lowpass', frequency: 260, Q: 5 });
    f.frequency.linearRampToValueAtTime(900, t + 0.9);
    f.frequency.linearRampToValueAtTime(150, t + len);
    f.connect(env).connect(this.out);
    for (const hz of [41, 43.5, 62, 87]) {
      const o = new OscillatorNode(ac, { type: 'sawtooth', frequency: hz });
      o.frequency.linearRampToValueAtTime(hz * 1.35, t + 0.8);
      o.frequency.linearRampToValueAtTime(hz * 0.6, t + len);
      o.connect(new GainNode(ac, { gain: 0.3 })).connect(f);
      o.start(t);
      o.stop(t + len);
    }
    const n = new AudioBufferSourceNode(ac, { buffer: this.noise, playbackRate: 1.7 });
    n.connect(new GainNode(ac, { gain: 1.6 })).connect(f);
    n.start(t, 0, len);
  }
}
