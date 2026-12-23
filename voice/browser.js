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
    '이 브라우저에서 한국어 음성 인식을 시작할 수 없습니다. 아이패드 Safari 또는 갤럭시탭 Chrome에서 직접 열어 보세요. 명령 입력란의 키보드 받아쓰기도 가능합니다.';
  const speechFailure =
    '한국어 음성 답변을 재생할 수 없어 글자만 표시합니다. 기기의 한국어 음성과 소리 설정을 확인한 뒤 답변 끔을 다시 누르세요.';
  const problem = {
    'not-allowed':
      '마이크 또는 음성 인식 권한이 꺼져 있습니다. 이 사이트에 권한을 허용하세요. 아이패드에서는 Siri 설정도 확인하세요.',
    'service-not-allowed':
      '기기의 음성 인식 서비스를 사용할 수 없습니다. Siri 또는 Google 음성 입력과 한국어 설정을 확인하세요.',
    'audio-capture': '마이크를 열 수 없습니다. 다른 앱의 통화나 녹음을 끝내고 다시 시작하세요.',
    network: '음성 인식 서비스에 연결되지 않았습니다. 네트워크를 확인하거나 명령 입력란을 사용하세요.',
    'language-not-supported':
      '이 브라우저에서 한국어 인식을 지원하지 않습니다. 한국어 음성 팩이나 키보드 받아쓰기를 사용하세요.',
    aborted: '기기에서 듣기를 중단했습니다. 음성 시작을 다시 누르세요.',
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
    return true;
  }
  function closeRecognizer() {
    const session = run;
    run = null;
    if (!session) return;
    clearTimeout(session.timer);
    clearTimeout(session.limit);
    clearTimeout(session.flush);
    clearTimeout(session.watch);
    const recognition = session.engine;
    if (recognition) {
      recognition.onend = recognition.onresult = recognition.onerror = recognition.onstart = null;
      try {
        recognition.abort();
      } catch {}
    }
  }
  function failed(session, message) {
    if (run !== session) return;
    closeRecognizer();
    emit('error', session.id, message);
  }
  function armIdle(session) {
    clearTimeout(session.limit);
    session.limit = setTimeout(
      () => failed(session, '일정 시간 입력이 없어 듣기를 멈췄습니다. 음성 시작을 누르면 다시 듣습니다.'),
      75000,
    );
  }
  function startRecognition(request) {
    closeRecognizer();
    if (!agreed || !capable) {
      emit('error', request.id, noSupport);
      return;
    }
    const session = { ...request, engine: null, index: 0, empty: 0, local: $('deviceOnly').checked };
    run = session;
    armIdle(session);
    recognize(session);
  }
  function recognize(session) {
    if (run !== session) return;
    if (document.hidden) {
      failed(session, generic);
      return;
    }
    let engine;
    try {
      engine = new Speech();
      session.engine = engine;
      engine.lang = 'ko-KR';
      // Both mobile browsers may stop after one utterance. Recreate a short
      // engine per utterance, keeping the same listening-session id.
      engine.continuous = false;
      engine.interimResults = true;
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
    const finals = new Map();
    let ended = false,
      started = 0;
    const settle = () => {
      if (!active() || ended) return;
      ended = true;
      clearTimeout(session.flush);
      clearTimeout(session.watch);
      engine.onend = engine.onerror = engine.onresult = engine.onstart = null;
      try {
        engine.abort();
      } catch {}
      session.engine = null;
      const text = [...finals.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v)
        .join(' ')
        .trim();
      if (!text) {
        if (!started || performance.now() - started < 1000) session.empty++;
        else session.empty = 0;
        if (session.empty >= 2) {
          failed(
            session,
            '브라우저에서 자동으로 다시 듣기를 시작할 수 없습니다. 음성 시작을 눌러 이어서 입력하세요.',
          );
          return;
        }
        session.timer = setTimeout(() => recognize(session), 450);
        return;
      }
      session.empty = 0;
      if (session.live) {
        armIdle(session);
        emit('segment', session.id, { index: ++session.index, text });
        if (run === session) session.timer = setTimeout(() => recognize(session), 100);
      } else {
        closeRecognizer();
        emit('final', session.id, text);
      }
    };
    engine.onstart = () => {
      if (!active()) return;
      started = performance.now();
      clearTimeout(session.watch);
      emit('ready', session.id);
    };
    engine.onresult = (event) => {
      if (!active() || ended) return;
      const words = [];
      for (let i = 0; i < event.results.length; i++) {
        const hypothesis = event.results[i],
          piece = hypothesis[0]?.transcript?.trim() || '';
        if (hypothesis.isFinal && piece) finals.set(i, piece);
        if (piece) words.push(piece);
      }
      if (words.length) emit('partial', session.id, words.join(' '));
      if (finals.size) {
        clearTimeout(session.flush);
        // Handle browsers that send a final result without an end event.
        session.flush = setTimeout(settle, 370);
      }
    };
    engine.onerror = (event) => {
      if (!active() || ended) return;
      if (event.error === 'no-speech') {
        settle();
        return;
      }
      const message = problem[event.error] || generic;
      failed(session, session.local ? '기기 내 인식 중지 · ' + message : message);
    };
    engine.onend = () => {
      if (!active() || ended) return;
      clearTimeout(session.flush);
      session.flush = setTimeout(settle, finals.size ? 0 : 90);
    };
    session.watch = setTimeout(
      () => failed(session, '마이크가 시작되지 않았습니다. 음성 설정과 브라우저 권한을 확인하세요.'),
      20000,
    );
    try {
      engine.start();
    } catch (e) {
      failed(session, e.name === 'NotAllowedError' ? problem['not-allowed'] : generic);
    }
  }
  function quiet() {
    const prior = spoken;
    spoken = null;
    if (!prior) return;
    clearTimeout(prior.timer);
    prior.utterance.onend = prior.utterance.onerror = null;
    try {
      synthesizer.cancel();
    } catch {}
  }
  function speak(item) {
    if (!item.live) closeRecognizer();
    quiet();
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
      utterance.rate = item.quick ? 1.12 : 1;
      const record = { utterance, id: item.id };
      spoken = record;
      const finish = (ok) => {
        if (spoken !== record) return;
        clearTimeout(record.timer);
        if (!ok) quiet();
        else spoken = null;
        emit(ok ? 'spoken' : 'readoutFailed', record.id, ok ? '' : speechFailure);
      };
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      record.timer = setTimeout(() => finish(false), Math.min(55000, 4000 + item.text.length * 320));
      if (synthesizer.paused) synthesizer.resume();
      synthesizer.speak(utterance);
    } catch {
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
      case 'quiet':
        quiet();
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
  window.addEventListener('pagehide', () => emit('background'));
  window.addEventListener('beforeunload', (event) => {
    if (dirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  navigator.mediaDevices?.addEventListener?.('devicechange', () => {
    if (run?.live || spoken?.id < 0) emit('routeChanged');
  });
})();
