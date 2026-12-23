// SPDX-License-Identifier: MIT
// Browser adapter. Only finalized transcripts cross into the chart.
// No chart, identifier or microphone recording is uploaded by this page.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const emit = (kind, id = 0, value = '') => window.receive?.(kind, id, value);
  const notice = (text) => emit('notice', 0, text);
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synthesizer = window.speechSynthesis;
  // Older Android Chrome can expose partial hypotheses as final slots
  // during dictation. Avoid requesting those previews on that path.
  const android = navigator.userAgentData?.platform === 'Android' || /Android/i.test(navigator.userAgent);
  const chromeVersion = Number(/Chrome\/(\d+)/.exec(navigator.userAgent)?.[1]);
  const usePreviews = !(android && chromeVersion > 0 && chromeVersion <= 153);
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('compatOption').hidden = !ios;
  const capable = !!(Speech && window.isSecureContext);
  const privacy = $('voicePanel');
  const options = { langs: ['ko-KR'], processLocally: true };
  let agreed = false,
    localReady = false,
    localChosen = false,
    dirty = false,
    run = null,
    spoken = null;
  let voiceList = [];
  function refreshVoices() {
    try {
      voiceList = (synthesizer?.getVoices?.() || []).filter((v) => /^ko(?:[_-]|$)/i.test(v.lang));
    } catch {}
  }
  refreshVoices();
  synthesizer?.addEventListener?.('voiceschanged', refreshVoices);
  const noSupport =
    '이 브라우저에서 한국어 음성 인식을 시작할 수 없습니다. 아이폰·아이패드에서는 Safari로, 갤럭시탭에서는 Chrome으로 직접 열어 보세요. 명령 입력란의 키보드 받아쓰기도 가능합니다.';
  const speechFailure =
    '답변 소리가 나오지 않았습니다. 기기 소리를 확인한 뒤 ‘다시 듣기’를 누르세요. 입력한 값은 유지됩니다.';
  const problem = {
    'not-allowed':
      '마이크 또는 음성 인식 권한이 꺼져 있습니다. 이 사이트에 권한을 허용하세요. 아이폰·아이패드에서는 Siri 설정도 확인하세요.',
    'service-not-allowed':
      '기기의 음성 인식 서비스를 사용할 수 없습니다. Siri 또는 Google 음성 입력과 한국어 설정을 확인하세요.',
    'audio-capture': '마이크를 열 수 없습니다. 다른 앱의 통화나 녹음을 끝내고 다시 시작하세요.',
    'language-not-supported':
      '이 브라우저에서 한국어 인식을 지원하지 않습니다. 한국어 음성 팩이나 키보드 받아쓰기를 사용하세요.',
  };
  const generic = '인식이 중단됐습니다. 마지막 값을 대조한 뒤 음성 시작을 다시 누르세요.';
  async function checkLocal() {
    let availability = 'unavailable';
    try {
      if (capable && 'processLocally' in Speech.prototype && typeof Speech.available === 'function') {
        availability = await Speech.available(options);
      }
    } catch {}
    localReady = availability === 'available';
    $('localOption').hidden = !localReady;
    if (localReady && !localChosen) $('deviceOnly').checked = true;
    $('installKo').hidden = !(
      ['downloading', 'downloadable'].includes(availability) && typeof Speech.install === 'function'
    );
    if (!capable) $('speechSupport').textContent = noSupport;
    else if (localReady)
      $('speechSupport').textContent =
        '한국어를 기기에서 인식할 수 있습니다. 기기 내 인식을 선택하면 실패해도 온라인 인식으로 전환하지 않습니다.';
    else
      $('speechSupport').textContent =
        '이 브라우저는 기기 안에서만 한국어를 인식하는지 확인할 수 없습니다. 아래 안내를 읽고 시작하세요.';
    $('useVoice').disabled = !capable;
  }
  if (capable) void checkLocal();
  $('deviceOnly').onchange = () => {
    localChosen = true;
    agreed = false;
  };
  $('installKo').onclick = async () => {
    $('installKo').disabled = true;
    try {
      const done = await Speech.install(options);
      await checkLocal();
      if (!done || !localReady)
        $('speechSupport').textContent = '설치가 완료되지 않았습니다. 나중에 음성 설정에서 다시 확인하세요.';
    } catch {
      $('speechSupport').textContent = '기기 내 한국어 설치를 시작할 수 없습니다.';
    } finally {
      $('installKo').disabled = false;
    }
  };
  // Unlock WebKit speech in the user's tap, before the first asynchronous
  // recognition result. The empty utterance has no chart data or sound.
  let primed = false,
    iosReleased = false;
  function prepareOutput() {
    if (!$('systemNumbers').checked) window.PerioDigits?.activate();
    if (
      !ios ||
      primed ||
      (!$('systemNumbers').checked && $('duplex').checked && window.PerioDigits?.canPlay([1])) ||
      !synthesizer ||
      !window.SpeechSynthesisUtterance ||
      spoken
    )
      return;
    try {
      const initial = new SpeechSynthesisUtterance('');
      initial.lang = 'ko-KR';
      initial.volume = 0;
      if (synthesizer.paused) synthesizer.resume();
      synthesizer.speak(initial);
      synthesizer.cancel();
      primed = true;
    } catch {}
  }
  for (const id of ['useVoice', 'repeat', 'sample', 'mute']) {
    $(id).addEventListener('click', prepareOutput, true);
  }
  $('line').addEventListener('submit', prepareOutput, true);
  function showSettings() {
    if (!privacy.open) privacy.showModal();
    void checkLocal();
  }
  $('showVoiceSettings').addEventListener('click', showSettings);
  $('noVoice').onclick = () => privacy.close();
  $('useVoice').onclick = () => {
    if (!capable) return;
    agreed = true;
    privacy.close();
    $('listen').click();
  };
  function prepare() {
    if (!agreed || !capable) {
      showSettings();
      return false;
    }
    prepareOutput();
    return true;
  }
  // A single user tap owns one session, even if the platform closes its
  // recognizer between results. A fresh recognizer has a fresh result list.
  const micStatus = (session, text, active = false) => {
    if (run === session) emit('mic', session.id, { text, active });
  };
  function listening(session) {
    if (!session.ready || session.hold) return;
    micStatus(
      session,
      session.compat
        ? '듣는 중 · 호환'
        : session.duplex
          ? '듣는 중 · 동시'
          : session.rapid
            ? '듣는 중 · 연속'
            : '듣는 중',
      true,
    );
  }
  function detach(session, abort = true) {
    clearTimeout(session.watch);
    clearTimeout(session.drain);
    clearTimeout(session.health);
    clearTimeout(session.partialTimer);
    const engine = session.engine;
    session.engine = null;
    session.ready = false;
    session.speaker?.clearStart();
    if (!engine) return;
    engine.onend = engine.onresult = engine.onerror = engine.onstart = null;
    engine.onspeechstart = engine.onaudioend = engine.onnomatch = null;
    if (abort) {
      try {
        engine.abort();
      } catch {}
    }
  }
  function closeRecognizer() {
    const session = run;
    run = null;
    if (!session) return;
    clearTimeout(session.timer);
    clearTimeout(session.readTimer);
    session.cancelPrime?.();
    if (ios && session.everStarted) iosReleased = true;
    detach(session);
    session.lock?.release().catch(() => {});
  }
  function failed(session, message) {
    if (run !== session) return;
    closeRecognizer();
    emit('error', session.id, message);
  }
  async function keepAwake(session) {
    // Screen locks are optional and only kept for this foreground session.
    if (!navigator.wakeLock) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (run === session && !document.hidden) session.lock = lock;
      else await lock.release();
    } catch {}
  }
  function startRecognition(request) {
    closeRecognizer();
    if (!agreed || !capable) {
      emit('error', request.id, noSupport);
      return;
    }
    if (ios && request.recover) $('iosCompat').checked = true;
    const session = {
      ...request,
      compat: ios && $('iosCompat').checked,
      speaker: request.duplex && !request.headphones ? PerioLiveInput.speaker() : null,
      engine: null,
      index: 0,
      retries: 0,
      captureErrors: 0,
      local: $('deviceOnly').checked,
      ready: false,
      hold: false,
      draining: false,
      nextRead: null,
    };
    run = session;
    startEngine(session);
  }
  // On iOS, an engine can say it started but provide no input after a
  // former engine released audio. Only prime at real session boundaries,
  // never between numeric answers on a live continuous microphone.
  function startEngine(session) {
    if (run !== session || session.hold || session.engine || session.cancelPrime) return;
    if (document.hidden) return emit('background');
    const warm = ios && (session.compat || iosReleased || session.everStarted);
    if (!warm || !synthesizer || !window.SpeechSynthesisUtterance || spoken?.utterance) {
      recognize(session);
      return;
    }
    let timer, tone;
    const finish = (cancel = false) => {
      if (!session.cancelPrime) return;
      session.cancelPrime = null;
      clearTimeout(timer);
      if (tone) tone.onend = tone.onerror = null;
      if (cancel && !spoken?.utterance) {
        try {
          synthesizer.cancel();
        } catch {}
      }
      if (run === session && !session.hold) recognize(session);
    };
    session.cancelPrime = () => finish(true);
    try {
      tone = new SpeechSynthesisUtterance('음');
      tone.lang = 'ko-KR';
      tone.volume = 0;
      tone.rate = 2;
      tone.onend = tone.onerror = () => finish();
      timer = setTimeout(() => finish(true), 1400);
      if (synthesizer.paused) synthesizer.resume();
      synthesizer.speak(tone);
    } catch {
      finish();
    }
  }
  function reconnect(session, reason = '', delay = 0) {
    if (run !== session || session.hold) return;
    clearTimeout(session.timer);
    if (document.hidden) return emit('background');
    const base = reason === 'network' ? 600 : reason === 'audio-capture' ? 450 : 110;
    const wait = delay || Math.min(5000, base * 2 ** Math.min(session.retries, 6));
    const state =
      reason === 'network' ? '네트워크 재연결 중' : session.retries > 3 ? '자동 재시도 중' : '듣기 준비 중';
    micStatus(session, state);
    session.timer = setTimeout(() => startEngine(session), wait);
  }
  function recognize(session) {
    if (run !== session || session.engine || session.hold) return;
    if (document.hidden) return emit('background');
    let engine;
    try {
      engine = new Speech();
      session.engine = engine;
      engine.lang = 'ko-KR';
      engine.continuous = !session.compat;
      engine.interimResults = usePreviews;
      engine.maxAlternatives = 1;
      if (session.local) {
        if (!('processLocally' in engine)) throw Error();
        engine.processLocally = true;
        if (engine.processLocally !== true) throw Error();
      }
    } catch {
      failed(session, session.local ? '기기 내 인식을 시작할 수 없어 듣기를 멈췄습니다.' : noSupport);
      return;
    }
    const active = () => run === session && session.engine === engine;
    const input = PerioLiveInput.results(ios || android);
    let started = 0,
      received = false;
    const finish = (reason = '') => {
      if (!active()) return;
      const draining = session.draining;
      session.draining = false;
      // Terminal errors and natural end have already released their engine.
      // Explicitly abort only a session that has genuinely stopped responding.
      detach(session, ['awaiting-final', 'timeout', 'unresponsive', 'audio-ended'].includes(reason));
      if (draining && session.nextRead) {
        holdAndRead(session);
        return;
      }
      const healthy =
        received || (started && performance.now() - started >= 1500 && (!reason || reason === 'no-speech'));
      session.retries = healthy ? 0 : session.retries + 1;
      reconnect(session, reason);
    };
    // Silence is normal between teeth. Aborting an otherwise healthy iPhone
    // recognizer here can make its successor go deaf. Show a recovery path.
    const watchSilence = () => {
      if (!ios || !active()) return;
      clearTimeout(session.health);
      if (!session.duplex && !session.compat) {
        session.health = setTimeout(() => finish('unresponsive'), 18000);
        return;
      }
      if (session.waiting) {
        session.waiting = false;
        listening(session);
      }
      session.health = setTimeout(() => {
        if (!active() || session.hold) return;
        session.waiting = true;
        micStatus(session, '입력 대기 · 안 되면 복구', true);
      }, 7500);
    };
    engine.onstart = () => {
      if (!active()) return;
      started = performance.now();
      clearTimeout(session.watch);
      session.ready = true;
      if (ios) {
        iosReleased = false;
        if (session.duplex) window.PerioDigits?.resume();
      }
      watchSilence();
      session.everStarted = true;
      if (!session.lockRequested) {
        session.lockRequested = true;
        void keepAwake(session);
      }
      listening(session);
    };
    engine.onspeechstart = () => {
      if (!active()) return;
      input.speechStart();
      session.speaker?.start();
      watchSilence();
      clearTimeout(session.partialTimer);
      postpone(session, 3500);
    };
    engine.onresult = (event) => {
      if (!active()) return;
      const result = input.read(event);
      if (!result) return;
      watchSilence();
      clearTimeout(session.partialTimer);
      for (const text of result.finals) {
        if (!active()) return;
        received = true;
        session.captureErrors = 0;
        session.retries = 0;
        postpone(session);
        const echo = session.speaker?.match(text);
        if (echo) emit('overlap', session.id, echo);
        else emit('segment', session.id, { index: ++session.index, text });
      }
      if (!active()) return;
      if (result.partial) {
        session.speaker?.start();
        postpone(session, 3500);
        emit('partial', session.id, result.partial);
        // Only the stop-and-read option needs to drain the microphone.
        // Never treat interim text as a confirmed measurement.
        if (ios && !session.duplex && !session.compat && engine.stop) {
          session.partialTimer = setTimeout(() => {
            if (!active() || session.draining) return;
            clearTimeout(session.watch);
            session.watch = setTimeout(() => finish('awaiting-final'), 2000);
            try {
              engine.stop();
            } catch {
              finish('awaiting-final');
            }
          }, 1800);
        }
      } else if (result.finals.length) postpone(session);
    };
    engine.onerror = (event) => {
      if (!active()) return;
      const reason = event.error;
      // A service still releasing the audio device after TTS may report
      // a capture error. Never re-request a denied permission.
      const busyMic = reason === 'audio-capture' && session.everStarted && ++session.captureErrors <= 3;
      if (
        busyMic ||
        ['no-speech', 'no-match', 'aborted', 'network', 'busy', 'service-busy'].includes(reason)
      ) {
        finish(reason);
        return;
      }
      const message = problem[reason] || generic;
      failed(session, session.local ? '기기 내 인식 중지 · ' + message : message);
    };
    engine.onend = () => finish();
    // Some Android services end audio capture before dispatching the last
    // result, or omit the terminal end event. Give the last result time.
    engine.onaudioend = engine.onnomatch = () => {
      if (!active() || session.draining) return;
      clearTimeout(session.watch);
      session.watch = setTimeout(() => finish('audio-ended'), 1800);
    };
    session.watch = setTimeout(
      () => {
        if (!active()) return;
        if (session.everStarted) finish('timeout');
        else failed(session, '마이크가 시작되지 않았습니다. 음성 설정과 브라우저 권한을 확인하세요.');
      },
      session.everStarted ? 5500 : 20000,
    );
    try {
      engine.start();
    } catch (e) {
      if (e.name === 'InvalidStateError' || e.name === 'AbortError') finish('busy');
      else failed(session, e.name === 'NotAllowedError' ? problem['not-allowed'] : generic);
    }
  }
  // Only used in review mode or when the user opts out of simultaneous
  // listening. A new recognition result then extends the pause before audio.
  function postpone(session, delay = session.rapid ? 1150 : 350) {
    if (!session.nextRead || session.hold) return;
    clearTimeout(session.readTimer);
    // A late final while draining belongs to the user: process it, then
    // rearm instead of starting playback over the new utterance.
    session.draining = false;
    session.readTimer = setTimeout(() => {
      if (run !== session || !session.nextRead || session.hold) return;
      const engine = session.engine;
      if (!engine?.stop || !session.ready) return holdAndRead(session);
      session.draining = true;
      micStatus(session, '답변 준비 중');
      clearTimeout(session.drain);
      session.drain = setTimeout(() => {
        if (run !== session || session.engine !== engine) return;
        if (session.draining && session.nextRead) holdAndRead(session);
        else {
          detach(session);
          reconnect(session);
        }
      }, 1000);
      try {
        engine.stop();
      } catch {
        holdAndRead(session);
      }
    }, delay);
  }
  function holdAndRead(session) {
    if (run !== session || !session.nextRead) return;
    clearTimeout(session.timer);
    clearTimeout(session.readTimer);
    session.draining = false;
    session.hold = true;
    detach(session);
    const item = session.nextRead;
    session.nextRead = null;
    micStatus(session, '답변 중 · 자동 재개');
    play(item);
  }
  function resume() {
    if (!run || !run.hold || spoken || run.nextRead) return;
    run.hold = false;
    reconnect(run, '', ios ? 300 : 160);
  }
  function quiet() {
    if (run) {
      clearTimeout(run.readTimer);
      run.nextRead = null;
      run.draining = false;
    }
    const prior = spoken;
    spoken = null;
    prior?.endOutput?.(false);
    if (prior?.scheduled) {
      clearTimeout(prior.scheduled);
      return;
    }
    if (!prior) return;
    if (prior.cancelDigits) {
      prior.cancelDigits();
      return;
    }
    clearTimeout(prior.timer);
    clearInterval(prior.poll);
    prior.utterance.onstart = prior.utterance.onend = prior.utterance.onerror = null;
    try {
      synthesizer.cancel();
    } catch {}
  }
  const useDigits = (numbers) => !$('systemNumbers').checked && window.PerioDigits?.canPlay(numbers);
  function speak(item) {
    if (run && !run.duplex && !run.hold) {
      run.nextRead = item;
      postpone(run);
      return;
    }
    if (run?.duplex && useDigits(item.numbers)) {
      // Coalesce finals emitted in the same burst. The microphone keeps
      // ownership of its engine even if the playback queue backs up.
      const record = { id: item.id };
      spoken = record;
      record.scheduled = setTimeout(() => {
        if (spoken !== record) return;
        spoken = null;
        play(item);
      }, 45);
      return;
    }
    play(item);
  }
  function play(item) {
    if (useDigits(item.numbers)) {
      Object.assign(item, emit('gatherNumbers', item.id));
      if (useDigits(item.numbers)) {
        const record = { id: item.id };
        spoken = record;
        record.cancelDigits = PerioDigits.play(
          item.numbers,
          item.offset,
          (ok) => {
            if (spoken !== record) return;
            record.endOutput?.(ok);
            spoken = null;
            if (ok) emit('spoken', item.id);
            else playSystem(item);
          },
          (duration) => {
            if (spoken === record) record.endOutput = run?.speaker?.output(item.numbers, duration);
          },
        );
        return;
      }
    }
    playSystem(item);
  }
  function playSystem(item) {
    if (!synthesizer || !window.SpeechSynthesisUtterance) {
      emit('readoutFailed', item.id, speechFailure);
      return;
    }
    try {
      refreshVoices();
      const utterance = new SpeechSynthesisUtterance(item.text);
      utterance.lang = 'ko-KR';
      const voice = voiceList.find((v) => v.localService) || voiceList[0];
      if (voice) utterance.voice = voice;
      // Korean numerals are spelled out separately by the chart. Avoid
      // sending a numeric token that a synthesizer might read as hundreds.
      utterance.rate = item.quick && !ios ? 1.12 : 1;
      utterance.volume = 1;
      const record = { utterance, id: item.id };
      spoken = record;
      const finish = (ok) => {
        if (spoken !== record) return;
        clearTimeout(record.timer);
        clearInterval(record.poll);
        record.endOutput?.(ok);
        if (!ok) {
          primed = false;
          quiet();
        } else spoken = null;
        emit(ok ? 'spoken' : 'readoutFailed', record.id, ok ? '' : speechFailure);
      };
      // If the TTS service forgets the end event, resume after two idle
      // checks. The timeout also handles an utterance that never starts.
      utterance.onstart = () => {
        if (spoken !== record || record.poll) return;
        record.endOutput = run?.speaker?.output(
          item.numbers,
          item.numbers?.length ? item.numbers.length * 350 : Math.max(600, item.text.length * 200),
          item.text,
        );
        clearTimeout(record.timer);
        record.timer = setTimeout(() => finish(false), Math.min(55000, 4000 + item.text.length * 320));
        let idle = 0;
        record.poll = setInterval(() => {
          if (synthesizer.speaking === false && synthesizer.pending === false) {
            if (++idle >= 2) finish(true);
          } else idle = 0;
        }, 250);
      };
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      record.timer = setTimeout(() => finish(false), ios ? 2500 : 4500);
      if (synthesizer.paused) synthesizer.resume();
      synthesizer.speak(utterance);
    } catch {
      primed = false;
      quiet();
      emit('readoutFailed', item.id, speechFailure);
    }
  }
  function download(blob, extension) {
    const now = new Date();
    const stamp = [
      now.getFullYear(),
      now.getMonth() + 1,
      now.getDate(),
      now.getHours(),
      now.getMinutes(),
      now.getSeconds(),
    ]
      .map((n) => String(n).padStart(2, '0'))
      .join('');
    const ref = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = 'PerioVoice-' + stamp + '.' + extension;
    link.href = ref;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(ref), 60000);
  }
  $('openFile').onchange = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const before = revision;
    try {
      if (file.size > 524288) throw Error();
      const text = await file.text();
      if (revision !== before) {
        notice('편집한 차트를 유지했습니다. 파일을 다시 선택하세요.');
        return;
      }
      emit('load', 0, text);
    } catch {
      notice('파일을 열지 못했습니다. Perio Voice 차트 JSON을 선택하세요.');
    }
  };
  let revision = 0;
  const postMessage = (item) => {
    switch (item.kind) {
      case 'dirty':
        dirty = !!item.value;
        revision++;
        break;
      case 'stop':
        closeRecognizer();
        quiet();
        break;
      case 'listen':
        startRecognition(item);
        break;
      case 'speak':
        speak(item);
        break;
      case 'resume':
        resume();
        break;
      case 'quiet':
        quiet();
        resume();
        break;
      case 'open':
        $('openFile').click();
        break;
      case 'save':
        try {
          download(new Blob([item.text], { type: 'application/json' }), 'json');
          emit('downloaded', 0, item.text);
        } catch {
          notice('파일 다운로드를 시작하지 못했습니다. 브라우저의 다운로드 설정을 확인하세요.');
        }
        break;
      case 'xlsx':
        try {
          download(PerioWorkbook.encode(item.headers, item.row), 'xlsx');
          notice('엑셀 다운로드를 요청했습니다. 빈칸을 구분하려면 JSON도 저장하세요.');
        } catch {
          notice('엑셀을 내보내지 못했습니다. 입력값을 대조하세요.');
        }
        break;
    }
  };
  window.PerioWeb = Object.freeze({ postMessage, prepare });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) emit('background');
  });
  window.addEventListener('pagehide', () => {
    primed = false;
    emit('background');
  });
  window.addEventListener('beforeunload', (event) => {
    if (dirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  navigator.mediaDevices?.addEventListener?.('devicechange', () => {
    if (run?.headphones) emit('routeChanged');
  });
})();
