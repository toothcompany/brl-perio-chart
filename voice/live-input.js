// SPDX-License-Identifier: MIT
// Normalize recognizer events without depending on the lifetime of the
// playback queue. One instance per engine, not per tooth or utterance.
(() => {
  'use strict';

  const textOf = (result) => result?.[0]?.transcript?.trim() || '';
  function results(allowSlotReuse) {
    const delivered = new WeakSet();
    let count = 0,
      last = '',
      newTurn = false,
      singlePreview = false;
    function read(event) {
      if (delivered.has(event)) return null;
      delivered.add(event);
      const list = event.results;
      if (!list?.length) return null;
      const finals = [],
        parts = [];
      // Normally each new final gets its own immutable index. Some mobile
      // adapters return just their newest slot or a new provisional slot
      // at zero. Repeated snapshots of the same final are not new speech.
      if (allowSlotReuse && count && list.length === 1) {
        const first = list[0],
          text = textOf(first);
        if (!first.isFinal) {
          // Do not forget the immutable prefix just because an adapter
          // briefly sent only its newest interim. It can expand again.
          singlePreview = !!text;
          return text ? { finals, partial: text } : null;
        }
        if (text !== last || newTurn || singlePreview) count = 0;
      }
      singlePreview = false;
      while (count < list.length && list[count].isFinal) {
        const text = textOf(list[count++]);
        if (!text) continue;
        finals.push(text);
        last = text;
        newTurn = false;
      }
      for (let i = count; i < list.length; i++) {
        const text = textOf(list[i]);
        if (text && !list[i].isFinal) parts.push(text);
      }
      return finals.length || parts.length ? { finals, partial: parts.join(' ') } : null;
    }
    return {
      read,
      speechStart() {
        newTurn = true;
      },
    };
  }

  // Only inspect pure numeric speech. A command containing a tooth number,
  // position or chart action must never match the audio response.
  function numberStream(text) {
    if (
      !text ||
      /번|[측면쪽]|근심|원심|가운데|중앙|다음|다시|수정|확인|취소|출혈|피디|지알|GR|PD|BOP|[?？]/i.test(text)
    )
      return null;
    const item = PerioCommands.rapid(text, { tooth: 17, surface: 'B', measure: 'GR' });
    if (
      item.type !== 'entry' ||
      item.sites.length ||
      item.measure !== 'GR' ||
      item.tooth !== 17 ||
      item.surface !== 'B'
    )
      return null;
    return item.values;
  }

  // A synthesized question or echoed command can come back with punctuation,
  // spaces and tooth-number formatting changed. Compare the whole phrase.
  function phrase(text) {
    return text
      .toLowerCase()
      .replace(/[\s.,?·!…]/g, '')
      .replace(
        /([이삼사]?)십([일이삼사오육칠]?)번/g,
        (_, hi, lo) =>
          String((hi ? '영일이삼사'.indexOf(hi) : 1) * 10 + (lo ? '영일이삼사오육칠'.indexOf(lo) : 0)) + '번',
      )
      .replace(/pd/g, '피디')
      .replace(/gr/g, '지알')
      .replace(/bop/g, '비오피');
  }

  // Web Speech supplies text, not a speaker ID. Only flag matches timed to
  // audible output. Never silently deduplicate a repeated measurement.
  function speaker(now = () => performance.now()) {
    let recent = [],
      onset = null;
    function start() {
      if (onset === null) onset = now();
    }
    function output(values, duration, spokenText = '') {
      const begin = now();
      const sample = {
        values: values?.slice(),
        phrase: values ? null : phrase(spokenText),
        begin,
        end: begin + duration,
      };
      recent = recent.filter((r) => r.end > begin - 1600).slice(-3);
      recent.push(sample);
      return (ok) => {
        if (!ok) recent = recent.filter((r) => r !== sample);
        else sample.end = Math.min(now(), sample.end + 250);
      };
    }
    function match(text) {
      const at = now(),
        startTime = onset;
      onset = null;
      recent = recent.filter((r) => at <= r.end + 1250);
      if (!recent.length) return null;
      for (const sound of recent) {
        if (!sound.phrase || sound.phrase.length < 4 || at < sound.begin + 280) continue;
        if (startTime !== null && startTime < sound.begin - 45) continue;
        if (phrase(text) === sound.phrase) return { text };
      }
      const values = numberStream(text);
      if (!values?.length) return null;
      for (const sound of recent) {
        // If the caller already started before us, let their repetition
        // through. Neither a new final slot nor text equality alone proves echo.
        if (startTime !== null && startTime < sound.begin - 45) continue;
        if (!sound.values) continue;
        const n = sound.values.length;
        const step = (sound.end - sound.begin) / n;
        if (step < 100) continue;
        for (let pos = 0; pos < n; pos++) {
          const len = Math.min(n - pos, values.length);
          const begin = sound.begin + pos * step,
            end = begin + len * step;
          if (at < end - Math.min(160, step * 0.44) || at > end + 1250) continue;
          if (
            startTime === null
              ? at > end + 580
              : startTime > begin + Math.min(950, len * step + 350) || startTime < begin - 180
          )
            continue;
          // A caller can start a longer sequence with the same triplet.
          // A prefix match is insufficient evidence to withhold that sequence.
          if (len !== values.length) continue;
          if (!values.every((v, i) => v === sound.values[pos + i])) continue;
          if (len < 3 && values.length !== n && startTime === null) continue;
          return { text, values };
        }
      }
      return null;
    }
    return {
      start,
      output,
      match,
      clearStart() {
        onset = null;
      },
    };
  }
  globalThis.PerioLiveInput = Object.freeze({ results, speaker });
})();
