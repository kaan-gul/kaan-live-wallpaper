// Jet sound synthesised with Web Audio, no recordings:
// twin-engine turbine whine, tearing exhaust, a sweeping air rush and a little rumble.

const { sin, cos, tanh, exp, min, max, random, PI } = Math;

// ---------------------------------------------------------------- source material

// Stereo noise that loops without a click: the end is crossfaded into the beginning.
function createNoise(ctx, seconds, kind) {
  const { sampleRate } = ctx;
  const length = seconds * sampleRate;
  const fade = sampleRate;
  const buffer = ctx.createBuffer(2, length, sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const output = buffer.getChannelData(channel);
    const samples = new Float32Array(length + fade);
    let brown = 0;
    for (let i = 0; i < samples.length; i++) {
      const white = random() * 2 - 1;
      brown = (brown + 0.02 * white) / 1.02;
      samples[i] = kind === 'brown' ? brown * 3.5 : white * 0.5;
    }
    output.set(samples.subarray(0, length));
    for (let i = 0; i < fade; i++) {
      const angle = ((i / fade) * PI) / 2;
      output[i] = samples[i] * sin(angle) + samples[length + i] * cos(angle);
    }
  }
  return buffer;
}

// Shock waves (instant rise, quick fall) arriving in random bursts, wrapped around the loop end.
function createCrackle(ctx, seconds) {
  const { sampleRate } = ctx;
  const length = seconds * sampleRate;
  const buffer = ctx.createBuffer(2, length, sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const output = buffer.getChannelData(channel);
    let time = 0;
    while (time < seconds) {
      const shocks = Math.floor(2 + random() * 9);
      const burstLevel = 0.35 + random() * 0.65;
      for (let shock = 0; shock < shocks; shock++) {
        time += 0.003 + random() * 0.016;
        const start = Math.floor(time * sampleRate);
        const duration = Math.floor((0.0012 + random() * 0.0035) * sampleRate);
        const level = burstLevel * (0.4 + random() * 0.6);
        for (let i = 0; i < duration * 3; i++) {
          const x = i / duration;
          const wave = x < 1 ? 1 - 1.7 * x : -0.7 * exp(-(x - 1) * 3);
          output[(start + i) % length] += level * wave;
        }
      }
      time += 0.01 + random() * random() * 0.22;
    }
  }
  return buffer;
}

// Clips harder on one side than on the other, which is what makes exhaust noise sound torn.
function createDistortionCurve() {
  return Float32Array.from({ length: 1025 }, (_, i) => {
    const x = i / 512 - 1;
    return x > 0 ? tanh(x * 6) : tanh(x * 2) * 0.55;
  });
}

// ---------------------------------------------------------------- signal graph

export function buildSound(ctx, destination) {
  const gain = (value) => new GainNode(ctx, { gain: value });
  const filter = (type, frequency, Q = 0.7, gainDb = 0) =>
    new BiquadFilterNode(ctx, { type, frequency, Q, gain: gainDb });
  const distortion = () => new WaveShaperNode(ctx, { curve: distortionCurve });
  const chain = (...nodes) => {
    nodes.reduce((from, to) => (from.connect(to), to));
    return nodes.at(-1);
  };
  const loop = (buffer, playbackRate = 1) => {
    const source = new AudioBufferSourceNode(ctx, { buffer, loop: true, playbackRate });
    source.start();
    return source;
  };
  // slow oscillator that makes a parameter wander
  const wander = (frequency, amount, param) => {
    const oscillator = new OscillatorNode(ctx, { frequency });
    chain(oscillator, gain(amount)).connect(param);
    oscillator.start();
  };

  const distortionCurve = createDistortionCurve();
  const brown = createNoise(ctx, 13, 'brown');
  const white = createNoise(ctx, 11, 'white');

  // everything > bus > limiter > master volume > stereo position
  const bus = gain(1);
  const limiter = new DynamicsCompressorNode(ctx, {
    threshold: -9,
    knee: 6,
    ratio: 5,
    attack: 0.006,
    release: 0.12,
  });
  const master = gain(0);
  const panner = new StereoPannerNode(ctx);
  chain(bus, filter('highpass', 38), gain(0.42), limiter, master, panner, destination);

  const rumble = gain(0.2);
  chain(loop(brown), filter('lowpass', 190), rumble, bus);

  // exhaust: mid-band noise whose level is torn up by faster noise, then distorted
  const roar = gain(0.5);
  const roarBand = filter('bandpass', 780, 0.4);
  const tear = gain(1);
  chain(loop(brown, 1.7), filter('bandpass', 24, 0.5), gain(17)).connect(tear.gain);
  chain(loop(white, 0.83), roarBand, tear, gain(2.6), distortion(), filter('highpass', 90), roar);

  const crackle = gain(0.5);
  chain(loop(createCrackle(ctx, 9)), filter('lowpass', 5200, 0.5), crackle, bus);

  // the part you would feel in your chest
  const punch = gain(0.4);
  chain(
    loop(brown, 1.37),
    filter('bandpass', 125, 0.7),
    gain(7),
    distortion(),
    filter('lowpass', 420),
    punch,
    bus,
  );

  const air = gain(0.1);
  const airBand = filter('bandpass', 3000, 0.5);
  chain(loop(white), airBand, air);

  // slow flanger over exhaust and air: the sweeping "whoosh" of a passing jet
  const flangerInput = gain(1);
  const flangerOutput = filter('lowpass', 4200, 0.5);
  roar.connect(flangerInput);
  air.connect(flangerInput);
  flangerInput.connect(flangerOutput);
  chain(flangerOutput, filter('highshelf', 5000, 0.7, -4), bus);
  for (const { delayTime, depth, rate, level } of [
    { delayTime: 0.0021, depth: 0.0015, rate: 0.047, level: 0.7 },
    { delayTime: 0.0052, depth: 0.0031, rate: 0.031, level: -0.4 },
  ]) {
    const delay = new DelayNode(ctx, { maxDelayTime: 0.02, delayTime });
    wander(rate, depth, delay.delayTime);
    chain(flangerInput, delay, gain(level), flangerOutput);
  }

  // turbines: every tone and hiss band follows the shared spool speed (in cents)
  const whine = gain(0.05);
  whine.connect(bus);
  const spool = new ConstantSourceNode(ctx, { offset: 0 });
  spool.start();
  wander(0.043, 28, spool.offset);
  wander(0.11, 9, spool.offset);
  const roughness = chain(loop(brown, 2.3), filter('lowpass', 60), gain(55));
  // two engines, slightly apart in speed and position
  for (const { speed, pan } of [
    { speed: 1, pan: -0.35 },
    { speed: 1.0085, pan: 0.35 },
  ]) {
    const engine = new StereoPannerNode(ctx, { pan });
    engine.connect(whine);
    for (const [frequency, level, type] of [
      [620, 0.22, 'sine'],
      [1240, 0.5, 'sine'],
      [2480, 0.34, 'sine'],
      [3515, 0.3, 'triangle'],
      [4960, 0.09, 'sine'],
    ]) {
      const tone = new OscillatorNode(ctx, { type, frequency: frequency * speed });
      spool.connect(tone.detune);
      roughness.connect(tone.detune);
      chain(tone, gain(level), engine);
      tone.start();
    }
    for (const [frequency, Q, level] of [
      [1240, 22, 3.2],
      [2480, 26, 2.8],
      [3515, 30, 2.4],
    ]) {
      const hiss = filter('bandpass', frequency * speed, Q);
      spool.connect(hiss.detune);
      chain(loop(white, speed), hiss, gain(level), engine);
    }
  }

  // unrelated slow rates, so the mix never settles into a pattern
  wander(0.13, 0.02, whine.gain);
  wander(0.037, 0.1, roar.gain);
  wander(0.171, 0.05, roar.gain);
  wander(0.071, 0.09, punch.gain);
  wander(0.097, 0.2, crackle.gain);
  wander(0.029, 0.035, air.gain);
  wander(0.061, 120, roarBand.frequency);
  wander(0.083, 500, airBand.frequency);

  return {
    // volume 0..100, burner 0..1.5, speed 0..3, turn 0..1, pan -1..1
    set({ volume, burner, speed, turn, pan }) {
      const now = ctx.currentTime;
      const glide = (param, value, seconds) => param.setTargetAtTime(value, now, seconds);
      const level = min(0.68, (max(0, volume) / 100) ** 1.6 * 0.8);
      master.gain.cancelScheduledValues(now);
      glide(master.gain, level, 0.6);
      // Every call also books a fade-out, so the sound dies by itself once the render loop is paused.
      master.gain.setTargetAtTime(0, now + 1.5, 0.25);
      glide(rumble.gain, 0.2 + burner * 0.25, 0.5);
      glide(roar.gain, 0.16 + burner * 0.22 + turn * 0.3, 0.3);
      glide(punch.gain, 0.1 + burner * 0.3 + turn * 0.2, 0.3);
      glide(crackle.gain, 0.3 + burner * 2 + turn * 0.8, 0.3);
      glide(air.gain, 0.08 + speed * 0.1 + turn * 0.14, 0.35);
      glide(whine.gain, 0.06 + speed * 0.03 + turn * 0.05, 0.5);
      glide(spool.offset, (speed - 1) * 90 + (burner - 0.6) * 120 + turn * 130, 0.9);
      glide(roarBand.frequency, 680 + burner * 170 + turn * 260, 0.35);
      glide(panner.pan, pan, 0.8);
    },
  };
}

// ---------------------------------------------------------------- called once per frame

const UPDATE_INTERVAL = 200; // ms
let context;
let jet;
let nextUpdate = 0;

export function updateSound({ volume, turn, ...rest }) {
  if (!context) {
    if (volume <= 0) return; // no audio at all until the user turns it on
    context = new AudioContext({ latencyHint: 'playback' });
    jet = buildSound(context, context.destination);
    addEventListener('pointerdown', () => context.resume()); // browsers need a click first, Lively does not
  }
  const now = performance.now();
  if (now < nextUpdate) return;
  nextUpdate = now + UPDATE_INTERVAL;
  if (volume > 0 || context.state === 'running') jet.set({ volume, turn: min(1, turn), ...rest });
}
