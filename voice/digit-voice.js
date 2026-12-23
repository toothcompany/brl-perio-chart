// SPDX-License-Identifier: MIT
// The audio has separate credits and terms in AUDIO.txt.
(() => {
  'use strict';
  // One static request for all sounds. No dictated value selects a URL.
  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  const rate = 24000;
  const starts = [0, 8425, 17456, 25273, 35327, 43464, 51126, 57975, 65769, 73448, 81060, 88698];
  let context = null,
    bank = null;
  async function preload() {
    const res = await fetch('numbers.wav?v=06', { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw Error();
    const wav = await res.arrayBuffer(),
      view = new DataView(wav);
    // The shipped mono 16-bit PCM file has a 44-byte header. Verify its
    // layout before using sample addresses, independent of hardware rate.
    if (
      wav.byteLength !== 44 + starts.at(-1) * 2 ||
      view.getUint32(0) !== 0x52494646 ||
      view.getUint32(8) !== 0x57415645 ||
      view.getUint32(36) !== 0x64617461 ||
      view.getUint16(20, true) !== 1 ||
      view.getUint16(22, true) !== 1 ||
      view.getUint32(24, true) !== rate ||
      view.getUint16(34, true) !== 16
    )
      throw Error();
    return Float32Array.from(new Int16Array(wav, 44), (v) => v / 32768);
  }
  if (AudioEngine) bank = preload().catch(() => null);
  function activate() {
    if (!AudioEngine) return;
    try {
      if (!context || context.state === 'closed') {
        context = new AudioEngine();
        const silent = context.createBufferSource();
        silent.buffer = context.createBuffer(1, 1, rate);
        silent.connect(context.destination);
        silent.onended = () => silent.disconnect();
        silent.start();
      }
      if (context.state !== 'running') context.resume().catch(() => {});
    } catch {
      context = null;
    }
  }
  const canPlay = (values) =>
    !!context &&
    !!bank &&
    Array.isArray(values) &&
    values.length > 0 &&
    values.every((n) => Number.isInteger(n) && n >= 0 && n <= 10);
  function makeBuffer(ctx, data, values, offset) {
    // Keep the short pauses inside one buffer. This makes the second
    // and subsequent digits independent of per-utterance browser events.
    const gaps = values.map((_, i) => (i === 0 ? 0 : (offset + i) % 3 === 0 ? 3168 : 288));
    const length = values.reduce((n, d, i) => n + gaps[i] + starts[d + 1] - starts[d], 0);
    const buffer = ctx.createBuffer(1, length, rate);
    const audio = buffer.getChannelData(0);
    let pos = 0;
    values.forEach((d, i) => {
      pos += gaps[i];
      const samples = data.subarray(starts[d], starts[d + 1]);
      audio.set(samples, pos);
      pos += samples.length;
    });
    return buffer;
  }
  function play(values, offset, finish, onStart) {
    const ctx = context;
    let node,
      timer,
      closed = false;
    function cancel() {
      closed = true;
      clearTimeout(timer);
      if (!node) return;
      node.onended = null;
      try {
        node.stop();
      } catch {}
      node.disconnect();
    }
    function done(ok) {
      if (closed) return;
      cancel();
      finish(ok);
    }
    timer = setTimeout(() => done(false), 1100);
    (async () => {
      const [data] = await Promise.all([bank, ctx.state === 'running' ? null : ctx.resume()]);
      if (closed) return;
      if (!data || ctx.state !== 'running') return done(false);
      node = ctx.createBufferSource();
      const buffer = makeBuffer(ctx, data, values, offset || 0);
      node.buffer = buffer;
      node.connect(ctx.destination);
      node.onended = () => done(true);
      node.start();
      onStart?.(buffer.duration * 1000);
      clearTimeout(timer);
      const start = ctx.currentTime;
      timer = setTimeout(
        () => done(ctx.currentTime - start >= buffer.duration - 0.03),
        buffer.duration * 1000 + 750,
      );
    })().catch(() => done(false));
    return cancel;
  }
  function resume() {
    if (context && ['interrupted', 'suspended'].includes(context.state)) {
      try {
        context.resume().catch(() => {});
      } catch {}
    }
  }
  window.PerioDigits = Object.freeze({ activate, canPlay, play, resume });
})();
