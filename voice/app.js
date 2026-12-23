// SPDX-License-Identifier: MIT
// Mic sessions and readbacks use separate tokens in hands-free mode.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const bridge = window.PerioWeb || window.webkit?.messageHandlers?.perio;
  const send = (kind, data = {}, id = serial) => bridge?.postMessage({ kind, id, ...data });
  const side = { B: '협측', P: '구개측', L: '설측' },
    site = { D: '원심', Mid: '중앙', M: '근심' };
  const label = { PD: '피디', GR: '지알', BOP: '출혈' };
  const korean = (n) =>
    n < 0
      ? '마이너스 ' + korean(-n)
      : n < 10
        ? '영일이삼사오육칠팔구'[n]
        : (n < 20 ? '' : korean(Math.floor(n / 10))) + '십' + (n % 10 ? korean(n % 10) : '');
  const names = ['code', 'name', 'examiner', 'visit', 'date'];
  const meta = () => names.map((n) => $(n).value.trim());
  let serial = 0,
    armed = false,
    muted = false,
    missed = null,
    draft = null,
    next = null,
    undo = null,
    dirty = false;
  let rangeRow = null,
    justPositioned = false;
  let awaitRestart = false,
    rewriting = null,
    tracks = {};
  let rapid = true,
    sequence = 0,
    history = [],
    voiceKey = 0,
    playing = null,
    queue = [],
    streamIndex = 0,
    overlap = null;
  const intro = '“이이삼, 삼이삼, 삼일이”처럼 이어서 불러 주세요.';
  const hint = '치아 번호와 면을 먼저 말하고, 세 값을 불러 주세요.';
  let answer = { text: '치아 번호와 면을 먼저 말하고, 세 값을 불러 주세요.' };
  const today = () =>
    new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const packet = () => JSON.stringify({ format: 'PerioVoice/1', meta: meta(), chart: Grid.snapshot() });
  const badge = (s, live = false) => {
    $('state').textContent = s;
    $('state').classList.toggle('live', live);
  };
  const note = (s = '') => {
    $('notice').textContent = s;
    $('notice').hidden = !s;
  };
  function changed(value = true) {
    dirty = value;
    $('dirty').textContent = value ? '저장 전' : '';
    send('dirty', { value });
  }
  function update() {
    if (next) tracks[next.measure] = { ...next };
    document.querySelectorAll('[data-track]').forEach((button) => {
      button.setAttribute(
        'aria-pressed',
        String((next?.measure || rangeRow?.measure || 'PD') === button.dataset.track),
      );
      button.disabled = !!draft;
    });
    $('restart').textContent = awaitRestart ? '시작 취소' : rewriting ? '재입력 종료' : '다시 시작';
    $('restart').setAttribute('aria-pressed', String(!!rewriting || awaitRestart));
    const { filled, total } = Grid.stats();
    $('count').textContent = filled + ' / ' + total;
    $('meter').max = total || 1;
    $('meter').value = filled;
    $('confirm').disabled = !draft?.cells;
    $('cancel').disabled = !draft;
    $('undo').disabled = (rapid ? !history.length : !undo) || !!draft;
    $('batchUndo').hidden =
      !rapid || !!draft || history.length < 2 || history.at(-1).batch !== history.at(-2).batch;
    const lastMark = history.at(-1)?.mark;
    $('undo').textContent = rapid
      ? lastMark
        ? lastMark.code
          ? '결측 취소'
          : '해제 취소'
        : '한 치아 취소'
      : '되돌리기';
    $('cancel').hidden = rapid && !draft;
    $('cancel').textContent = rapid ? '보류 취소' : '취소';
    $('confirm').hidden = rapid;
    $('rapid').setAttribute('aria-pressed', String(rapid));
    $('review').setAttribute('aria-pressed', String(!rapid));
    $('liveOption').hidden = !rapid;
    $('pdExample').hidden = $('bopExample').hidden = rapid;
    $('sample').hidden = !rapid;
    document.querySelectorAll('.pg-grid input.upcoming').forEach((f) => f.classList.remove('upcoming'));
    if (rapid && !draft && next) {
      trail(next.measure)
        .filter((f) => PerioSequence.same(PerioSequence.address(f), next))
        .forEach((f) => f.classList.add('upcoming'));
    }
    $('next').textContent = draft
      ? draft.cells
        ? '확인 대기'
        : draft.chooseSurface
          ? '면 대기'
          : draft.fragment || draft.waiting?.fill.needsTooth
            ? '치아 번호 대기'
            : draft.pending
              ? '숫자 대기'
              : '위치 대기'
      : next
        ? '다음　' + next.tooth + '번 ' + side[next.surface] + ' ' + next.measure
        : rapid
          ? '범위 기준　' + side[rangeRow?.surface || 'B'] + ' ' + (rangeRow?.measure || 'PD')
          : '';
    if (awaitRestart) $('next').textContent = '시작 번호 대기';
    else if (rewriting && !draft) $('next').textContent = $('next').textContent.replace('다음', '재입력');
    const codes = Object.values(Grid.snapshot().locks);
    const retained = Object.keys(Grid.snapshot().suspended || {}).length;
    $('locked').textContent =
      '결측 ' +
      codes.filter((v) => v === 88).length +
      '　임플란트 ' +
      codes.filter((v) => v === 99).length +
      (retained ? '　기존 값 ' + retained + '칸 보관' : '');
    $('micRecover').hidden = !armed;
    $('listenText').textContent = armed ? '음성 중지' : '음성 시작';
    $('listen').classList.toggle('on', armed);
    $('listen').setAttribute('aria-pressed', String(armed));
    $('repeat').classList.toggle('retry', !!missed);
    $('mute').setAttribute('aria-pressed', String(!muted));
    $('mute').textContent = muted ? '답변 끔' : '답변 켬';
    $('visitStatus').textContent =
      $('date').value.replaceAll('-', '.') + '　' + $('visit').selectedOptions[0].textContent;
    $('patientStatus').textContent = $('code').value.trim() ? 'ID 입력됨' : '연구 ID 미입력';
    $('content').classList.toggle('has-draft', !!draft);
  }
  function clearOverlap() {
    overlap = null;
    $('echoText').textContent = '';
    $('echoCheck').hidden = true;
  }
  function interrupt() {
    clearOverlap();
    queue = [];
    playing = null;
    streamIndex = 0;
    ++serial;
    send('stop');
    badge(armed ? '대기 중' : '마이크 꺼짐');
  }
  function stop() {
    justPositioned = false;
    rewriting = null;
    awaitRestart = false;
    armed = false;
    interrupt();
    update();
  }
  function startListening(recover = false) {
    // Start inside the tap gesture. The adapter owns all future reconnects.
    badge('듣기 준비 중');
    streamIndex = 0;
    const duplex = rapid && $('duplex').checked;
    send('listen', { rapid, duplex, headphones: duplex && $('headphones').checked, recover }, ++serial);
  }
  function pump() {
    if (playing) return;
    if (!queue.length) {
      if (armed) send('resume');
      else badge('마이크 꺼짐');
      return;
    }
    const item = queue.shift();
    const id = --voiceKey;
    playing = { ...item, id };
    if (!armed) badge('답변 중');
    send('speak', { text: item.text, quick: item.quick, numbers: item.numbers, offset: item.offset }, id);
  }
  function cancelPlayback() {
    queue = [];
    if (playing) send('quiet');
    playing = null;
    if (!armed) badge('마이크 꺼짐');
  }
  function reply(text, speech = text, remember = true, quick = false, numeric = false) {
    // A prompt for an incomplete reading is obsolete once it is complete.
    // Cancelling speech must never cancel listening or rewind the stream.
    if (!armed || playing?.prompt || (!quick && !playing?.numeric)) cancelPlayback();
    $('reply').textContent = text;
    $('reply').classList.toggle('compact', text.length > 52);
    $('reply').scrollTop = $('reply').scrollHeight;
    if (remember) answer = { text, speech, quick, numeric };
    update();
    const parts = (Array.isArray(speech) ? speech : [speech]).filter(Boolean);
    if (!muted) {
      for (const piece of parts) {
        const words = typeof piece === 'string' ? { text: piece } : piece;
        queue.push({ ...words, quick, numeric, prompt: !!draft && !numeric });
      }
    }
    pump();
  }
  function sayAgain() {
    cancelPlayback();
    reply(answer.text, answer.speech, true, answer.quick, answer.numeric);
  }
  function replayFromTap() {
    // A playback permission problem must not require another dictation or
    // a chart write. Replay the whole pending batch in the original order.
    const retry = missed;
    missed = null;
    if (retry) {
      muted = false;
      cancelPlayback();
      note();
      update();
      queue = retry;
      pump();
      return;
    }
    const quietMode = muted;
    muted = false;
    sayAgain();
    muted = quietMode;
    update();
  }
  function clearMarks() {
    document
      .querySelectorAll('.pg-grid input.preview,.pg-grid input.committed,.pg-grid input[placeholder]')
      .forEach((f) => {
        f.classList.remove('preview', 'committed');
        f.removeAttribute('placeholder');
      });
  }
  function discard() {
    draft = null;
    clearMarks();
  }
  function resetSession() {
    stop();
    discard();
    tracks = {};
    missed = null;
    undo = next = rangeRow = null;
    history = [];
    if (rapid && !Object.keys(Grid.snapshot().values).length) {
      const first = trail('PD')[0];
      if (first) next = PerioSequence.address(first);
    }
    $('cmd').value = '';
    $('heard').textContent = rapid
      ? next
        ? '숫자만 부르면 ' + next.tooth + '번 ' + side[next.surface] + ' PD부터 시작합니다'
        : '시작할 치아와 면을 말해 주세요'
      : '예시　17번 협측 이 이 삼';
    answer = { text: rapid && next ? intro : hint };
    $('reply').classList.remove('compact');
    $('reply').textContent = answer.text;
    update();
  }
  function ordered(tooth, surface, measure, all = false) {
    const table = tooth < 30 ? 'upperChart' : 'lowerChart';
    const cells = Array.from($(table).querySelectorAll('input')).filter(
      (f) => f.dataset.measure === measure && f.dataset.pos[0] === surface && (all || !f.disabled),
    );
    if (surface === 'P' || (surface === 'B' && tooth > 30)) cells.reverse();
    return cells;
  }
  function trail(measure, all = false) {
    return [
      [17, 'B'],
      [27, 'P'],
      [47, 'L'],
      [37, 'B'],
    ].flatMap(([t, s]) => ordered(t, s, measure, all));
  }
  function reveal(f) {
    const arch = f.closest('.arch');
    if (!arch) return;
    if (
      arch.getBoundingClientRect().bottom > innerHeight - 5 ||
      arch.getBoundingClientRect().top < $('console').getBoundingClientRect().bottom
    ) {
      const panel = $('console').getBoundingClientRect();
      const available = innerHeight - panel.height - 22;
      if (arch.getBoundingClientRect().height <= available) arch.scrollIntoView({ block: 'end' });
      else if (
        f.getBoundingClientRect().top < panel.bottom ||
        f.getBoundingClientRect().bottom > innerHeight - 10
      )
        window.scrollBy(0, f.getBoundingClientRect().top - panel.height - Math.max(20, available / 2));
    }
    const host = arch.querySelector('div[id]'),
      frame = host.getBoundingClientRect(),
      cell = f.getBoundingClientRect();
    if (cell.right > frame.right - 9 || cell.left < frame.left + 54)
      host.scrollLeft += cell.left - frame.left - frame.width / 2;
  }
  function numberPart(numbers, offset = 0) {
    const words = numbers.map((n, i) => (i === 0 ? '' : (offset + i) % 3 === 0 ? '. ' : ' ') + korean(n));
    return { numbers, offset, text: words.join('') + '.' };
  }
  function numberChunks(values, start = 0) {
    const chunks = [];
    for (let i = start; i < values.length; ) {
      const end = i + 15 - (i % 3);
      chunks.push(numberPart(values.slice(i, end), i % 3));
      i = end;
    }
    return chunks;
  }
  // Combine adjacent final results that arrived before playback began.
  // Use the chart's validated numbers, never re-parse their display text.
  function gatherNumbers(id) {
    if (playing?.id !== id || !playing.numbers) return;
    const numbers = [...playing.numbers];
    const offset = playing.offset;
    while (
      queue[0]?.numbers &&
      window.PerioDigits?.canPlay(queue[0].numbers) &&
      queue[0].offset === (offset + numbers.length) % 3 &&
      numbers.length + queue[0].numbers.length <= 15
    ) {
      numbers.push(...queue.shift().numbers);
    }
    const part = numberPart(numbers, offset);
    Object.assign(playing, part);
    if (
      !offset &&
      !queue.length &&
      answer.numeric &&
      numbers.length >= 3 &&
      numbers.length > answer.speech.reduce((n, x) => n + x.numbers.length, 0)
    )
      answer.speech = [part];
    return part;
  }
  function echo(groups, correct = false, sample = false, readCount = 0) {
    const written = [],
      sounds = [];
    let previous = '';
    for (const { loc, sites, digits } of groups) {
      const row = side[loc.surface] + ' ' + loc.measure;
      const place = loc.tooth + '번 ' + (previous === row ? '' : row + ' ');
      written.push(
        place +
          (sites.length ? sites.map((s, i) => site[s] + ' ' + digits[i]).join(' · ') : digits.join('·')),
      );
      previous = row;
      sounds.push(
        sites.length
          ? (loc.measure === 'PD'
              ? ''
              : korean(loc.tooth) +
                ' 번 ' +
                side[loc.surface] +
                ' ' +
                (loc.measure === 'BOP' ? '비오피' : '지알') +
                ', ') + sites.map((s, i) => site[s] + ' ' + korean(digits[i])).join(', ')
          : digits.map(korean).join(' '),
      );
    }
    const display = (sample ? '예시　' : correct ? '수정　' : '') + written.join('　');
    if (groups.every((g) => !g.sites.length)) {
      const digits = groups.flatMap((g) => g.digits);
      reply(display, numberChunks(digits, readCount), true, true, true);
      // Explicit repeat should include the whole completed reading, even
      // if the recognizer originally split it in the middle of a tooth.
      if (readCount) answer.speech = numberChunks(digits);
      return;
    }
    const chunks = [];
    for (let i = 0; i < sounds.length; i += 5) chunks.push(sounds.slice(i, i + 5).join('. ') + '.');
    reply(display, chunks, true, true);
  }

  // Focused BOP/GR readings do not interrupt a run in another measure.
  // Only an explicit restart can replace filled values in a run. Its
  // overwrite permission is limited to adjacent teeth already filled
  // on the selected row, ending at the first completely blank tooth.
  function routeAction(data) {
    if (data.type === 'askRestart') {
      cancelPlayback();
      discard();
      rewriting = null;
      awaitRestart = true;
      reply('몇 번부터 다시 부르시겠어요? 입력한 값은 그대로 있습니다.', '몇 번부터요?');
      return true;
    }
    if (data.type === 'endRestart' || (data.type === 'cancel' && awaitRestart && !draft)) {
      awaitRestart = false;
      rewriting = null;
      reply('다시 입력을 마쳤습니다.', '다시 입력 종료.');
      return true;
    }
    if (data.type === 'measureMode' || data.type === 'restart') {
      const mode = data.type === 'measureMode';
      if (mode && draft) {
        reply('보류된 값을 마치거나 취소한 뒤 항목을 바꾸세요.', undefined, false);
        return true;
      }
      const fields = trail(data.measure);
      if (!fields.length) {
        reply('입력할 수 있는 치아가 없습니다.');
        return true;
      }
      const remembered = tracks[data.measure];
      let loc = mode ? remembered : data;
      if (mode && (!loc || Grid.locked(loc.tooth))) {
        let f = fields[0];
        if (loc) {
          const all = trail(data.measure, true);
          const i = all.findIndex((e) => PerioSequence.same(PerioSequence.address(e), loc));
          if (i >= 0) f = all.slice(i).find((e) => !e.disabled) || f;
        }
        loc = PerioSequence.address(f);
      }
      if (data.firstTooth) loc = PerioSequence.address(fields[0]);
      const start = fields.findIndex((f) => PerioSequence.same(PerioSequence.address(f), loc));
      if (start < 0) {
        reply(loc.tooth + '번은 결측 또는 임플란트입니다. 다른 시작 번호를 말씀하세요.', undefined, false);
        return true;
      }
      const target = PerioSequence.address(fields[start]);
      let numbers;
      if (data.run) {
        numbers = PerioCommands.parse(data.run, { ...target, rapid });
        if (numbers.type !== 'entry' || numbers.sites.length || !PerioSequence.same(numbers, target)) {
          reply('다시 시작할 위치와 숫자를 확인하세요. 기록을 바꾸지 않았습니다.', undefined, false);
          return true;
        }
      }
      discard();
      cancelPlayback();
      awaitRestart = false;
      rewriting = null;
      next = rangeRow = target;
      if (!mode && rapid) {
        const eligible = new Set();
        for (let j = start; j < fields.length; j += 3) {
          const group = fields.slice(j, j + 3),
            where = PerioSequence.address(group[0]);
          if (
            where.surface !== target.surface ||
            where.tooth < 30 !== target.tooth < 30 ||
            !group.some((f) => f.value !== '')
          )
            break;
          group.forEach((f) => eligible.add(f.id));
        }
        if (eligible.size) rewriting = eligible;
      }
      if (numbers) {
        if (rapid) writeNow(numbers);
        else propose(numbers);
        return true;
      }
      const addr = target.tooth + '번 ' + side[target.surface] + ' ' + target.measure;
      const said =
        korean(target.tooth) +
        ' 번 ' +
        side[target.surface] +
        ' ' +
        (target.measure === 'BOP' ? '비오피' : label[target.measure]);
      reveal(fields[start]);
      reply(
        addr +
          '부터 ' +
          (mode ? '이어서' : '다시') +
          ' 부르세요.' +
          (rewriting ? ' 새로 부른 칸만 바뀝니다.' : ''),
        said + '부터.',
        true,
        true,
      );
      return true;
    }
    if (awaitRestart && !['cancel', 'stop', 'check', 'repeat', 'status'].includes(data.type)) {
      reply('다시 시작할 번호만 말하거나 취소하세요.', '몇 번부터요?', false);
      return true;
    }
    return false;
  }

  function writeNow(command, readCount = 0) {
    const entry = command.type === 'batch' ? command.entries[0] : command;
    const isolated = !!(
      entry.sites?.length &&
      entry.measure !== 'PD' &&
      next &&
      next.measure !== entry.measure
    );
    const eligible = rewriting && !command.correct && PerioSequence.same(next, entry) ? rewriting : null;
    const plan = PerioSequence.plan(command, trail(entry.measure), next, eligible);
    if (plan.type === 'error') {
      reply(plan.message);
      return;
    }
    if (plan.type === 'position') {
      justPositioned = true;
      rewriting = null;
      rangeRow = plan.target || entry;
      next = plan.target;
      clearMarks();
      const f = trail(next.measure).find((f) => PerioSequence.same(PerioSequence.address(f), next));
      reveal(f);
      reply(
        next.tooth + '번 ' + side[next.surface] + ' ' + next.measure + '부터 이어서 부르세요.',
        korean(next.tooth) + ' 번 ' + side[next.surface] + ' ' + label[next.measure] + '.',
      );
      return;
    }
    if (plan.type === 'pending') {
      draft = { entry, pending: true };
      clearMarks();
      plan.fields.forEach((f, i) => {
        f.classList.add('preview');
        if (!f.value) f.placeholder = String(entry.values[i]);
      });
      reveal(plan.fields.at(-1));
      if (['BOP', 'GR'].includes(entry.measure) && entry.values.length < 3) {
        draft.pending = false;
        const count = entry.values.length === 1 ? '한' : '두';
        reply(
          entry.tooth +
            '번 ' +
            label[entry.measure] +
            ' ' +
            entry.values.join('·') +
            '은 어느 ' +
            count +
            ' 칸인가요?',
          korean(entry.tooth) +
            ' 번 ' +
            label[entry.measure] +
            ', ' +
            entry.values.map(korean).join(', ') +
            '은 어느 ' +
            count +
            ' 칸인가요?',
        );
      } else {
        const rem = entry.values.slice(-(entry.values.length % 3));
        draft.readCount = entry.values.length;
        reply(
          '묶음 보류　' +
            entry.values.length +
            '개 들었습니다. 마지막 ' +
            rem.join('·') +
            ' 뒤에 ' +
            plan.missing +
            '개가 더 필요합니다. 마지막 세 칸을 다시 부르려면 “다시” 뒤에 세 값을 말하세요.',
          numberChunks(entry.values, readCount),
          true,
          true,
          true,
        );
      }
      return;
    }
    const snapshot = Grid.snapshot();
    try {
      for (const g of plan.groups) for (const c of g.cells) Grid.set(c.id, c.value);
    } catch {
      Grid.load(snapshot);
      discard();
      reply('숫자를 기록하지 못했습니다. 위치와 값을 다시 불러 주세요.');
      return;
    }
    const batch = ++sequence;
    for (const group of plan.groups)
      history.push({ cells: group.cells, resume: plan.correct || isolated ? next : group.loc, batch });
    trimHistory();
    if (!isolated) {
      rangeRow = plan.target || entry;
      next = plan.target;
      if (
        !plan.correct &&
        (!eligible ||
          !next ||
          !trail(next.measure).some(
            (f) => eligible.has(f.id) && PerioSequence.same(next, PerioSequence.address(f)),
          ))
      )
        rewriting = null;
    }
    discard();
    for (const g of plan.groups) for (const c of g.cells) $(c.id).classList.add('committed');
    reveal($(plan.groups.at(-1).cells.at(-1).id));
    changed();
    if (plan.correct) cancelPlayback();
    echo(plan.groups, plan.correct, false, readCount);
  }
  function commandDescription(data, plan) {
    const visual = [],
      audio = [];
    if (data.mark) {
      const { tooth, code } = data.mark;
      const action = code ? '결측' : '결측 해제';
      const kept = plan.held ? ' · 기존 ' + plan.held + '칸 ' + (code ? '보관' : '복원') : '';
      visual.push(tooth + '번 ' + (plan.already ? '이미 ' : '') + action + (code ? ' (88)' : '') + kept);
      audio.push(korean(tooth) + ' 번 ' + action + '.');
    }
    if (data.fill) {
      const { tooth, end, fromSite, toSite, each, surface, measure, value, replace } = data.fill;
      const position = (n, p, voice) => (voice ? korean(n) + ' 번' : n + '번') + (p ? ' ' + site[p] : '');
      const place = (voice) =>
        position(tooth, fromSite, voice) +
        (tooth !== end || toSite ? '부터 ' + position(end, toSite, voice) + '까지' : '') +
        (each ? ' ' + site[each] + '만' : '');
      const omitted = plan.skipped.length
        ? ' · ' + plan.skipped.map((t) => t + '번').join(', ') + ' 제외'
        : '';
      visual.push(
        (replace ? '수정　' : '') +
          place(false) +
          ' ' +
          side[surface] +
          ' ' +
          measure +
          '　' +
          plan.located +
          '칸 모두 ' +
          value +
          omitted,
      );
      const item = tooth === end && plan.located === 3 ? ' ' + label[measure] + ' ' + side[surface] : '';
      audio.push(place(true) + item + ', 모두 ' + (data.fill.spokenValue || korean(value)) + '.');
      if (plan.skipped.length) audio.push('잠긴 치아 ' + korean(plan.skipped.length) + ' 개 제외.');
    }
    return { display: visual.join('　/　'), spoken: audio.join(' ') };
  }
  function focusGroup(g) {
    const field = g.mark ? $('pg-label-' + g.mark.tooth) : $(g.cells[0].id);
    if (field) reveal(field);
  }
  function runInstruction(data, confirmed = false) {
    if (data.fill?.needsTooth || data.fill?.value === null) {
      draft = { waiting: data, entry: data.fill, pending: true };
      clearMarks();
      const a = data.fill;
      if (a.needsTooth) {
        const value = a.value === null ? '' : ' 모두 ' + a.value;
        reply(
          (a.replace ? '수정 · ' : '') +
            a.measure +
            ' ' +
            side[a.surface] +
            value +
            ' · 몇 번 치아인가요? 두 자리 번호만 말씀해 주세요.',
          label[a.measure] +
            ' ' +
            side[a.surface] +
            (a.value === null ? '' : ' 모두 ' + korean(a.value)) +
            ', 몇 번인가요?',
        );
        return;
      }
      reply(
        (data.mark ? data.mark.tooth + '번 상태 변경 보류 · ' : '') +
          a.tooth +
          (a.tooth === a.end ? '번 ' : '번부터 ' + a.end + '번까지 ') +
          side[a.surface] +
          ' ' +
          a.measure +
          '에 넣을 숫자를 말씀해 주세요.',
        '모두 몇으로 할까요?',
      );
      return;
    }
    const plan = PerioSequence.instruction(data, trail, next);
    if (plan.type === 'error') {
      reply(plan.message);
      return;
    }
    const { display, spoken } = commandDescription(data, plan);
    if (!plan.groups.length) {
      reply(display, spoken, true, true);
      return;
    }
    if (!rapid && !confirmed) {
      clearMarks();
      const cells = plan.groups.flatMap((g) => g.cells);
      draft = { action: data, entry: data.fill || data.mark, cells, target: plan.target };
      for (const c of cells) {
        const field = $(c.id);
        field.classList.add('preview');
        if (!field.value) field.placeholder = c.value;
      }
      if (data.mark)
        document
          .querySelectorAll('.pg-grid input[data-tooth="' + data.mark.tooth + '"]')
          .forEach((f) => f.classList.add('preview'));
      focusGroup(plan.groups.at(-1));
      reply(display + ' · 맞나요?', spoken + ' 맞나요?');
      return;
    }
    try {
      Grid.load(plan.state);
    } catch {
      discard();
      reply('치아 상태와 값을 확인해 주세요. 이번 명령을 반영하지 않았습니다.');
      return;
    }
    if (rapid) {
      const batch = ++sequence;
      for (const group of plan.groups) history.push({ ...group, batch });
      trimHistory();
    } else undo = { instruction: plan.groups, next };
    if (!plan.isolated) {
      rewriting = null;
      if (data.fill) rangeRow = data.fill;
    }
    next = plan.target;
    discard();
    for (const g of plan.groups) for (const c of g.cells) $(c.id).classList.add('committed');
    focusGroup(plan.groups.at(-1));
    changed();
    if (data.fill?.replace) cancelPlayback();
    reply(display, spoken, true, true);
  }
  function trimHistory() {
    while (history.length > 560) {
      const first = history[0].batch;
      history = history.filter((item) => item.batch !== first);
    }
  }

  function undoRapid(batch) {
    cancelPlayback();
    if (draft) {
      reply('보류한 값을 먼저 취소해 주세요.', undefined, false);
      return;
    }
    if (!history.length) {
      reply('되돌릴 입력이 없습니다.');
      return;
    }
    const recent = history.at(-1);
    const start = batch ? history.findIndex((group) => group.batch === recent.batch) : history.length - 1;
    const removed = history.slice(start);
    try {
      PerioSequence.revert(removed);
    } catch {
      history = [];
      reply('차트가 변경되어 되돌릴 수 없습니다.');
      return;
    }
    history.length = start;
    rewriting = null;
    next = removed[0].resume;
    clearMarks();
    focusGroup(removed[0]);
    changed();
    if (removed.length === 1 && removed[0].mark) {
      const { tooth, code } = removed[0].mark;
      const phrase = code ? '결측 취소' : '결측 복원';
      reply(tooth + '번 ' + phrase, korean(tooth) + ' 번 ' + phrase + '.');
      return;
    }
    reply(
      removed.length +
        '개 치아 입력을 취소했습니다.' +
        (next ? ' 다음은 ' + next.tooth + '번 ' + side[next.surface] + '입니다.' : ''),
      next ? '취소. 다음 ' + korean(next.tooth) + ' 번.' : '취소했습니다.',
    );
  }
  function acceptRapid(data, raw) {
    if (['undo', 'undoTooth', 'undoBatch'].includes(data.type)) {
      undoRapid(data.type === 'undoBatch');
      return true;
    }
    if (data.type === 'confirm') {
      if (draft) sayAgain();
      else reply('연속 입력은 확인 없이 바로 기록합니다.', '');
      return true;
    }
    if (data.type === 'cancel' && !draft && /^취소(?:해|해줘)?[.!?。]*$/.test(raw.replace(/\s/g, ''))) {
      undoRapid(false);
      return true;
    }
    if (data.type === 'sites' && draft) {
      if (draft.entry.values.length > 3) {
        reply('한 치아보다 많은 값이 보류 중입니다. 끝 숫자를 더 부르거나 취소해 주세요.', undefined, false);
        return true;
      }
      if (draft.entry.values.length !== data.sites.length) {
        reply('말씀하신 값과 위치의 개수가 다릅니다. 위치를 다시 말해 주세요.', undefined, false);
        return true;
      }
      const entry = { ...draft.entry, sites: data.sites };
      discard();
      writeNow(entry);
      return true;
    }
    if (!['batch', 'position', 'entry'].includes(data.type)) return false;
    const readCount = draft?.readCount || 0;
    if (draft) {
      if (
        data.type !== 'entry' ||
        data.correct ||
        data.sites.length ||
        !PerioSequence.same(draft.entry, data) ||
        /번|[측쪽면]|피디|지알|출혈|PD|GR|BOP/i.test(raw)
      ) {
        reply('보류한 묶음을 마치거나 취소한 뒤 다시 불러 주세요.', undefined, false);
        return true;
      }
      data = { ...draft.entry, values: [...draft.entry.values, ...data.values] };
      discard();
    }
    writeNow(data, readCount);
    return true;
  }

  function propose(entry) {
    const { tooth, surface, measure, values, sites } = entry;
    const where = tooth + '번 ' + side[surface],
      words = korean(tooth) + ' 번 ' + side[surface];
    if (Grid.locked(tooth)) {
      reply(where + '은 결측 또는 임플란트로 잠겨 있습니다.');
      return;
    }
    const row = ordered(tooth, surface, measure);
    const start = row.findIndex((f) => Number(f.dataset.tooth) === tooth);
    if (start < 0) {
      reply('치아 번호와 면을 다시 확인해 주세요.');
      return;
    }
    if (!sites.length && measure === 'BOP' && values.length < 3) {
      draft = { entry };
      const n = values.length === 2 ? '두' : '한';
      reply(
        where + ' 출혈 ' + values.join('·') + '은 어느 ' + n + ' 칸인가요?',
        words + ' 출혈, ' + values.map(korean).join(', ') + '은 어느 ' + n + ' 칸인가요?',
      );
      return;
    }
    if (sites.length && sites.length !== values.length) {
      reply('말씀하신 값과 위치의 개수가 다릅니다. 위치를 다시 말해 주세요.', undefined, false);
      return;
    }
    const group = sites.length
      ? sites.map((s) => $(measure + '_' + tooth + '_' + surface + s))
      : row.slice(start, start + values.length);
    if (group.length !== values.length || group.some((f) => !f || f.disabled)) {
      reply('이 줄의 남은 칸보다 값이 많습니다. 나누어 불러 주세요.');
      return;
    }
    const cells = group.map((f, i) => ({ id: f.id, old: f.value, value: String(values[i]) }));
    const following = row[start + (sites.length ? 3 : values.length)];
    const target = following ? { tooth: +following.dataset.tooth, surface, measure } : null;
    const changes = cells.some((c) => c.old !== '' && c.old !== c.value);
    draft = {
      entry,
      cells,
      target: sites.length && measure !== 'PD' && next && next.measure !== measure ? next : target,
    };
    clearMarks();
    group.forEach((f, i) => {
      f.classList.add('preview');
      if (!f.value) f.placeholder = cells[i].value;
    });
    const arch = group[0].closest('.arch');
    if (
      arch.getBoundingClientRect().bottom > innerHeight - 5 ||
      arch.getBoundingClientRect().top < $('console').getBoundingClientRect().bottom
    ) {
      const panel = $('console').getBoundingClientRect();
      const available = innerHeight - panel.height - 22;
      if (arch.getBoundingClientRect().height <= available) arch.scrollIntoView({ block: 'end' });
      else if (
        f.getBoundingClientRect().top < panel.bottom ||
        f.getBoundingClientRect().bottom > innerHeight - 10
      )
        window.scrollBy(0, f.getBoundingClientRect().top - panel.height - Math.max(20, available / 2));
    }
    let written = [],
      spoken = [];
    if (sites.length) {
      written = [
        where + ' ' + label[measure] + ' ' + sites.map((s, i) => site[s] + ' ' + values[i]).join(' · '),
      ];
      spoken = [
        words +
          ' ' +
          label[measure] +
          ', ' +
          sites.map((s, i) => site[s] + ' ' + korean(values[i])).join(', '),
      ];
    } else {
      for (let j = 0; j < group.length; j += 3) {
        const t = +group[j].dataset.tooth,
          digits = values.slice(j, j + 3);
        written.push(t + '번 ' + (j === 0 ? side[surface] + ' ' + measure + ' ' : '') + digits.join('·'));
        spoken.push(
          korean(t) +
            ' 번 ' +
            (j === 0 ? side[surface] + ' ' + label[measure] : '') +
            ', ' +
            digits.map(korean).join(', '),
        );
      }
    }
    reply(
      written.join('　') + (changes ? ' · 기존 값을 바꿀까요?' : ' · 맞나요?'),
      spoken.join('. ') + (changes ? '. 기존 값을 바꿀까요?' : '. 맞나요?'),
    );
  }
  function commit() {
    if (draft?.action) {
      const data = draft.action;
      discard();
      runInstruction(data, true);
      return;
    }
    if (!draft?.cells) {
      if (draft) sayAgain();
      else reply('확인할 입력이 없습니다.');
      return;
    }
    const { cells, target, entry } = draft;
    if (cells.some((c) => $(c.id).disabled || $(c.id).value !== c.old)) {
      discard();
      reply('차트가 변경되었습니다. 다시 불러 주세요.');
      return;
    }
    const snapshot = Grid.snapshot();
    try {
      cells.forEach((c) => Grid.set(c.id, c.value));
    } catch {
      Grid.load(snapshot);
      discard();
      reply('입력하지 못했습니다. 값을 다시 확인해 주세요.');
      return;
    }
    undo = { cells, next };
    next = target;
    discard();
    cells.forEach((c) => $(c.id).classList.add('committed'));
    changed();
    const lead = entry.tooth + '번' + (cells.length > 3 ? '부터 ' + cells.length / 3 + '개 치아' : '');
    const follow = next
      ? '다음은 ' + next.tooth + '번 ' + side[next.surface] + '입니다.'
      : '줄이 끝났습니다. 다음 치아와 면을 말해 주세요.';
    reply(
      lead + ' 입력 완료. ' + follow,
      next ? '입력 완료. 다음 ' + korean(next.tooth) + ' 번.' : '입력 완료. ' + follow,
    );
  }
  function restore() {
    if (draft) {
      reply('대기 중인 값을 먼저 취소해 주세요.', undefined, false);
      return;
    }
    if (!undo) {
      reply('되돌릴 음성 입력이 없습니다.');
      return;
    }
    if (undo.instruction) {
      try {
        PerioSequence.revert(undo.instruction);
      } catch {
        undo = null;
        reply('차트가 변경되어 되돌릴 수 없습니다.');
        return;
      }
      next = undo.next;
      undo = null;
      clearMarks();
      changed();
      reply('직전 명령을 되돌렸습니다.');
      return;
    }
    if (undo.cells.some((c) => $(c.id).disabled || $(c.id).value !== c.value)) {
      undo = null;
      reply('차트가 변경되어 되돌릴 수 없습니다.');
      return;
    }
    undo.cells.forEach((c) => Grid.set(c.id, c.old));
    next = undo.next;
    undo = null;
    clearMarks();
    changed();
    reply('직전 음성 입력을 되돌렸습니다.');
  }
  function readBack(query) {
    const { tooth, measure, surface, sites } = query;
    if (Grid.locked(tooth)) {
      const state = Grid.snapshot().locks[tooth] === 88 ? '결측' : '임플란트';
      reply(tooth + '번은 ' + state + '입니다.');
      return;
    }
    const entries = ordered(tooth, surface, measure)
      .filter((f) => Number(f.dataset.tooth) === tooth)
      .map((f) => ({ place: f.dataset.pos.substring(1), value: f.value }))
      .filter((e) => !sites.length || sites.includes(e.place));
    const verbal = entries
      .map((e) => site[e.place] + ' ' + (e.value === '' ? '빈칸' : korean(+e.value)))
      .join(', ');
    const display = entries.map((e) => site[e.place] + ' ' + (e.value || '빈칸')).join(' · ');
    reply(
      tooth + '번 ' + side[surface] + ' ' + measure + '　' + display,
      korean(tooth) + ' 번 ' + side[surface] + ' ' + label[measure] + '. ' + verbal + '.',
    );
  }
  // Resolve the location using the same arch direction and skipped teeth as
  // the eventual write. A preview never calls Grid.set, even for known digits.
  function askReading(entry) {
    const { tooth, surface, measure, sites, values } = entry;
    const fields = rapid ? trail(measure) : ordered(tooth, surface, measure);
    const start = fields.findIndex((f) => PerioSequence.same(PerioSequence.address(f), entry));
    if (start < 0) {
      reply(tooth + '번은 결측 또는 임플란트이거나 위치가 맞지 않습니다.');
      return;
    }
    const group = sites.length
      ? sites.map((place) => fields.slice(start, start + 3).find((f) => f.dataset.pos.slice(1) === place))
      : fields.slice(start, start + values.length);
    const missing = values.indexOf(null);
    if (group.length !== values.length || group.some((f) => !f || f.disabled) || missing < 0) {
      reply('남은 칸과 입력 위치를 확인해 주세요. 기록하지 않았습니다.');
      return;
    }
    const field = group[missing],
      loc = PerioSequence.address(field);
    const place = site[field.dataset.pos.slice(1)];
    const offset = sites.length ? 0 : missing - (missing % 3);
    const digits = values
      .slice(offset, offset + 3)
      .map((n) => (n === null ? '?' : n))
      .join('·');
    const address = loc.tooth + '번 ' + side[loc.surface] + ' ' + measure + ' ' + place;
    const ask = measure === 'BOP' ? '0 또는 1만 말씀해 주세요.' : '이 칸의 정수 하나만 말씀해 주세요.';
    draft = { entry, repair: true, pending: true, address, digits };
    clearMarks();
    group.forEach((f, i) => {
      f.classList.add('preview');
      if (!f.value) f.placeholder = String(values[i] ?? '?');
    });
    reveal(field);
    reply(
      address + '　' + digits + '　' + ask,
      korean(loc.tooth) +
        ' 번 ' +
        side[loc.surface] +
        ' ' +
        label[measure] +
        ' ' +
        place +
        ', ' +
        (measure === 'BOP' ? '영인가요, 일인가요?' : '몇인가요?'),
    );
  }
  function submit(raw) {
    if (overlap && /^(그대로|같은값|같은숫자)(입력|넣어|기록)(해줘|해)?$/.test(raw.replace(/[\s.!?,]/g, '')))
      raw = overlap.text;
    clearOverlap();
    note();
    const positioned = justPositioned;
    justPositioned = false;
    const piece =
      !awaitRestart && (!draft || draft.fragment) ? PerioCommands.toothFragment(raw, draft?.fragment) : null;
    raw = piece?.joined || raw;
    $('heard').textContent = '들은 말　' + raw;
    $('heard').scrollLeft = $('heard').scrollWidth;
    if (piece?.hold) {
      draft = {
        fragment: raw,
        entry: { surface: next?.surface || rangeRow?.surface, measure: next?.measure || rangeRow?.measure },
      };
      clearMarks();
      reply('치아 번호가 불분명합니다. 두 자리 번호를 말씀해 주세요.', '몇 번인가요?');
      return;
    }
    const context = draft
      ? { ...draft.entry, awaitSites: !draft.cells && !draft.fragment }
      : next || (rangeRow ? { surface: rangeRow.surface, measure: rangeRow.measure } : {});
    const requestContext = { ...context, awaitRestart, justPositioned: positioned };
    const data = rapid
      ? PerioCommands.rapid(raw, requestContext)
      : PerioCommands.separateCommand(raw, requestContext) || PerioCommands.parse(raw, context);
    // An observation is not a chart action. Preserve a pending fill and
    // the last spoken response, even during a restart or an active readback.
    if (data.type === 'aside') {
      justPositioned = positioned;
      $('heard').textContent += ' · 입력 없음';
      return;
    }
    if (routeAction(data)) return;
    if (!draft && data.surfaceChoice) {
      const entry = data.surfaceChoice;
      const { tooth, measure, values } = entry;
      if (Grid.locked(tooth)) {
        reply(tooth + '번은 결측 또는 임플란트입니다. 기록하지 않았습니다.');
        return;
      }
      const inside = tooth < 30 ? '구개측' : '설측';
      draft = { entry, chooseSurface: true };
      clearMarks();
      reply(
        tooth + '번 ' + measure + ' ' + values.join('·') + '　협측인가요, ' + inside + '인가요?',
        korean(tooth) + ' 번 ' + label[measure] + ', 협측인가요, ' + inside + '인가요?',
      );
      return;
    }
    if (
      draft?.chooseSurface &&
      !['cancel', 'stop', 'repeat', 'check', 'status', 'confirm'].includes(data.type)
    ) {
      const entry = PerioCommands.finishSurface(draft.entry, raw);
      if (entry.type === 'error') {
        reply(entry.message, undefined, false);
        return;
      }
      discard();
      if (rapid) writeNow(entry);
      else propose(entry);
      return;
    }
    if (rapid && draft?.entry?.values && !draft.cells && !draft.waiting && !draft.chooseSurface) {
      const revised = PerioCommands.pendingNumbers(draft.entry, raw, data.type === 'error');
      if (revised?.repair) {
        askReading(revised.repair);
        return;
      }
      if (revised?.type === 'entry') {
        const readCount = revised.repeatedBatch ? 0 : draft.readCount || 0;
        discard();
        writeNow(revised, readCount - (readCount % 3));
        return;
      }
    }
    if (!draft && data.retryFill) {
      runInstruction({ type: 'instruction', fill: data.retryFill });
      return;
    }
    if (!draft && data.repair) {
      askReading(data.repair);
      return;
    }
    // An explicit navigation command abandons only this unsaved preview.
    // A bare tooth number is not a measurement or a navigation request here.
    if (draft?.repair && rapid && data.type === 'position' && /(?:부터|에서|협측|구개측|설측)/.test(raw)) {
      if (Grid.locked(data.tooth)) {
        reply('결측 또는 임플란트로 표시된 치아입니다. 대기 중인 값을 유지합니다.', undefined, false);
        return;
      }
      discard();
      writeNow(data);
      return;
    }
    if (draft?.repair && !['cancel', 'stop', 'repeat', 'check', 'status', 'confirm'].includes(data.type)) {
      const entry = PerioCommands.finishReading(draft.entry, raw);
      if (entry.type === 'error') {
        reply(draft.address + '　' + draft.digits + '　' + entry.message, entry.message, false);
        return;
      }
      discard();
      if (rapid) writeNow(entry);
      else propose(entry);
      return;
    }
    if (draft?.fragment && !['cancel', 'stop', 'repeat', 'check'].includes(data.type)) {
      if (!data.tooth && !data.fill && !data.mark && data.type !== 'batch') {
        reply('두 자리 치아 번호를 말씀하거나 취소하세요.', '몇 번인가요?', false);
        return;
      }
      discard();
    }
    if (draft?.waiting && !['cancel', 'stop', 'repeat'].includes(data.type)) {
      const previous = draft.waiting;
      if (
        data.type === 'instruction' &&
        data.fill &&
        data.fill.value !== null &&
        !data.fill.needsTooth &&
        (previous.fill.needsTooth
          ? !data.mark &&
            data.fill.tooth === data.fill.end &&
            data.fill.measure === previous.fill.measure &&
            data.fill.surface === previous.fill.surface
          : data.fill.tooth === previous.fill.tooth && data.fill.end === previous.fill.end)
      ) {
        discard();
        runInstruction(data);
        return;
      }
      const filled = PerioCommands.finishInstruction(previous, raw);
      if (filled.type === 'error') {
        reply(filled.message, undefined, false);
        return;
      }
      discard();
      runInstruction(filled);
      return;
    }
    if (data.type === 'instruction') {
      if (draft) {
        reply('대기 중인 입력을 마치거나 취소한 뒤 다시 불러 주세요.', undefined, false);
        return;
      }
      runInstruction(data);
      return;
    }
    if (rapid && acceptRapid(data, raw)) return;
    switch (data.type) {
      case 'stop':
        stop();
        note('음성 입력을 중지했습니다.');
        return;
      case 'cancel': {
        cancelPlayback();
        const exists = !!draft;
        if (exists && rapid && !draft.waiting && !draft.fragment && !draft.repair && !draft.chooseSurface)
          next = { tooth: draft.entry.tooth, surface: draft.entry.surface, measure: draft.entry.measure };
        discard();
        reply(exists ? '대기 중인 입력을 취소했습니다.' : '취소할 입력이 없습니다.');
        return;
      }
      case 'confirm':
        commit();
        return;
      case 'undoTooth':
      case 'undoBatch':
      case 'undo':
        restore();
        return;
      case 'repeat':
        sayAgain();
        return;
      case 'check':
        if (draft) {
          sayAgain();
          return;
        }
        reply('네, 들려요. 치아 번호와 면을 말씀해 주세요.');
        return;
      case 'read':
        if (draft) {
          sayAgain();
          note(rapid ? '보류한 값을 마치거나 취소하세요.' : '대기 중인 값을 먼저 확인하거나 취소하세요.');
          return;
        }
        readBack(data);
        return;
      case 'status': {
        if (draft) {
          sayAgain();
          return;
        }
        const { filled, total } = Grid.stats();
        reply(
          '피디 ' +
            total +
            '칸 중 ' +
            filled +
            '칸 입력했고, ' +
            (total - filled) +
            '칸 남았습니다. ' +
            (draft
              ? '확인할 내용이 있습니다.'
              : next
                ? '다음은 ' + next.tooth + '번 ' + side[next.surface] + '입니다.'
                : ''),
          undefined,
          !draft,
        );
        return;
      }
      case 'sites':
        if (draft && !draft.cells) propose({ ...draft.entry, sites: data.sites });
        return;
      case 'entry':
        if (draft) {
          sayAgain();
          note('새 값을 입력하려면 현재 제안을 먼저 확인하거나 취소하세요.');
          return;
        }
        propose(data);
        return;
      default:
        if (draft) {
          note(data.message);
          sayAgain();
        } else reply(data.message || '다시 말씀해 주세요.');
    }
  }
  window.receive = (kind, id, value) => {
    if (kind === 'gatherNumbers') return gatherNumbers(id);
    if (kind === 'readoutFailed' && playing?.id === id) {
      missed = [playing, ...queue];
      playing = null;
      queue = [];
      update();
      note(value);
      pump();
      return;
    }
    if (kind === 'routeChanged') {
      stop();
      $('headphones').checked = false;
      note('오디오 기기가 변경되어 듣기를 중지했습니다. 이어폰과 마이크를 확인하세요.');
      return;
    }
    if (kind === 'background') {
      const active = armed;
      if (active) $('headphones').checked = false;
      stop();
      if (active) note('다른 창으로 이동해 마이크를 껐습니다.');
      return;
    }
    if (kind === 'load') {
      load(value);
      return;
    }
    if (kind === 'downloaded') {
      if (value === packet()) changed(false);
      note('차트 다운로드를 요청했습니다. 탭을 닫기 전에 파일이 저장됐는지 확인하세요.');
      return;
    }
    if (kind === 'saved') {
      if (value === packet()) changed(false);
      note('차트 파일을 저장했습니다.');
      return;
    }
    if (kind === 'notice') {
      note(value);
      return;
    }
    if (kind === 'spoken' || (kind === 'error' && playing && id === playing.id)) {
      if (!playing || playing.id !== id) return;
      if (missed) {
        missed = null;
        update();
      }
      playing = null;
      if (kind === 'error') {
        stop();
        note(value);
        return;
      }
      pump();
      return;
    }
    if (id !== serial) return;
    if (kind === 'overlap' && armed) {
      overlap = value;
      const heard = value.values ? value.values.join('·') : value.text;
      $('echoText').textContent = '답변과 겹쳐 보류　' + heard + '　직접 부르셨다면 “그대로 입력”';
      $('echoCheck').hidden = false;
      return;
    }
    if (kind === 'segment' && armed) {
      if (!Number.isInteger(value?.index) || value.index <= streamIndex) return;
      if (value.index !== streamIndex + 1) {
        stop();
        note('인식 결과가 누락되어 중지했습니다. 마지막 입력을 대조해 주세요.');
        return;
      }
      streamIndex = value.index;
      if (value.text?.trim()) submit(value.text.trim());
      return;
    }
    if (kind === 'mic' && armed) badge(value.text, value.active);
    if (kind === 'partial') {
      let prefix = '듣는 중';
      if (rapid && !draft && next) {
        const parsed = PerioCommands.rapid(value, next);
        if (parsed.type === 'entry' && !parsed.sites.length) {
          const n = parsed.values.length;
          prefix += '　' + Math.floor(n / 3) + '개 치아' + (n % 3 ? ' + ' + (n % 3) + '칸' : '');
        }
      }
      $('heard').textContent = prefix + '　' + value;
      $('heard').scrollLeft = $('heard').scrollWidth;
    }
    if (kind === 'error') {
      stop();
      note(value);
    }
  };
  function save(excel) {
    stop();
    if (draft) {
      note(
        rapid
          ? '보류한 값을 마저 부르거나 취소한 뒤 저장하세요.'
          : '대기 중인 값을 확인하거나 취소한 뒤 저장하세요.',
      );
      return;
    }
    if (meta().some((v) => /[\x00-\x1f]/.test(v))) {
      note('기본 정보의 탭이나 제어 문자를 지워 주세요.');
      return;
    }
    if (!excel) {
      send('save', { text: packet() });
      return;
    }
    if (!meta()[0]) {
      note('엑셀로 내보내려면 연구 ID가 필요합니다.');
      $('infoPane').open = true;
      $('code').focus();
      return;
    }
    const { filled, total } = Grid.stats();
    if (filled !== total || !total) {
      note('PD ' + (total - filled) + '칸이 비어 있습니다. 입력 중인 상태는 파일 저장으로 보관하세요.');
      [...document.querySelectorAll('input[data-measure="PD"]')]
        .find((f) => !f.disabled && !f.value)
        ?.focus();
      return;
    }
    send('xlsx', { headers: Grid.headers(), row: Grid.row(meta()) });
  }
  function load(text) {
    try {
      const d = JSON.parse(text),
        m = d.meta;
      const dateCheck = document.createElement('input');
      dateCheck.type = 'date';
      dateCheck.value = m?.[4] ?? '';
      if (
        d.format !== 'PerioVoice/1' ||
        !Array.isArray(m) ||
        m.length !== 5 ||
        m.some((v) => typeof v !== 'string' || v.length > 48 || /[\x00-\x1f]/.test(v) || v !== v.trim()) ||
        dateCheck.value !== m[4] ||
        !['baseline', 'mid', 'end'].includes(m[3]) ||
        (m[4] && !/^\d{4}-\d\d-\d\d$/.test(m[4]))
      )
        throw Error();
      Grid.load(d.chart);
      names.forEach((n, i) => ($(n).value = m[i]));
      resetSession();
      changed(false);
      note('파일을 열었습니다. 이어서 입력할 치아를 지정해 주세요.');
    } catch {
      note('파일 형식이나 측정값을 확인하세요. 기존 차트를 유지합니다.');
    }
  }
  function guardReplace() {
    return !(dirty || draft) || window.confirm('현재 차트를 닫을까요? 저장하지 않은 입력은 사라집니다.');
  }
  Grid.init();
  $('date').value = today();
  resetSession();
  function switchMode(target) {
    if (target === rapid) return;
    if (draft) {
      note('보류 중인 입력을 마치거나 취소한 뒤 모드를 바꾸세요.');
      return;
    }
    const resume = target || Object.keys(Grid.snapshot().values).length ? next : null;
    rapid = target;
    resetSession();
    if (resume) {
      next = resume;
      $('heard').textContent = '다음 위치　' + next.tooth + '번 ' + side[next.surface] + ' ' + next.measure;
      $('reply').textContent = rapid
        ? '세 값씩 이어서 부르세요. 숫자만 읽어 드립니다.'
        : '제안을 듣고 “확인” 또는 “취소”라고 말씀하세요.';
      answer = { text: $('reply').textContent };
    }
    update();
    note();
  }
  $('rapid').onclick = () => switchMode(true);
  $('review').onclick = () => switchMode(false);
  $('duplex').onchange = () => {
    stop();
    $('headphones').checked = false;
    $('headsetHint').hidden = $('headsetOption').hidden = !$('duplex').checked;
    note($('duplex').checked ? '답변하는 중에도 듣습니다.' : '답변을 마치면 자동으로 다시 듣습니다.');
  };
  $('headphones').onchange = $('iosCompat').onchange = () => {
    if (armed) stop();
  };
  $('keepEcho').onclick = () => {
    if (armed && overlap) submit(overlap.text);
  };
  $('skipEcho').onclick = clearOverlap;
  $('micRecover').onclick = () => {
    if (!armed || !window.PerioWeb?.prepare()) return;
    // Replace only the input engine. Preserve unfinished groups, pending
    // positions, undo history and all chart cells, including corrected ones.
    clearOverlap();
    cancelPlayback();
    note('마이크를 다시 연결합니다. 표시된 다음 위치부터 이어서 부르세요.');
    startListening(true);
  };
  $('sample').onclick = () => {
    if (draft) {
      note('보류 중인 값을 마치거나 취소하세요.');
      return;
    }
    stop();
    muted = false;
    $('heard').textContent = '연습용 음성 예시　·　차트에는 기록되지 않습니다';
    note();
    echo(
      [
        { loc: { tooth: 17, surface: 'B', measure: 'PD' }, digits: [2, 2, 3], sites: [] },
        { loc: { tooth: 16, surface: 'B', measure: 'PD' }, digits: [3, 2, 3], sites: [] },
        { loc: { tooth: 15, surface: 'B', measure: 'PD' }, digits: [3, 1, 2], sites: [] },
      ],
      false,
      true,
    );
  };
  $('listen').onclick = () => {
    if (armed) {
      stop();
      return;
    }
    if (window.PerioWeb && !PerioWeb.prepare()) return;
    interrupt();
    note();
    armed = true;
    update();
    startListening();
    if (armed && draft && !rapid) sayAgain();
  };
  $('mute').onclick = () => {
    muted = !muted;
    cancelPlayback();
    update();
    if (!muted) sayAgain();
  };
  for (const button of document.querySelectorAll('[data-track]'))
    button.onclick = () => submit(button.dataset.track + ' 모드');
  $('restart').onclick = () => submit(awaitRestart ? '취소' : rewriting ? '재입력 종료' : '아 다시 하자');
  $('batchUndo').onclick = () => submit('묶음 취소');
  $('repeat').onclick = replayFromTap;
  $('line').onsubmit = (e) => {
    e.preventDefault();
    const v = $('cmd').value.trim();
    if (v) {
      $('cmd').value = '';
      submit(v);
    }
  };
  for (const button of document.querySelectorAll('[data-example]'))
    button.onclick = () => submit(button.dataset.example);
  for (const [id, word] of Object.entries({ confirm: '확인', cancel: '취소', undo: '되돌리기' }))
    $(id).onclick = () => submit(word);
  $('new').onclick = () => {
    stop();
    if (!guardReplace()) return;
    Grid.clear();
    $('name').value = $('code').value = '';
    $('visit').value = 'baseline';
    $('date').value = today();
    resetSession();
    changed(false);
    note();
  };
  $('open').onclick = () => {
    stop();
    if (guardReplace()) send('open');
  };
  $('save').onclick = () => save(false);
  $('excel').onclick = () => save(true);
  $('infoPane').querySelector('summary').addEventListener('click', stop);
  for (const id of ['openTooth', 'showVoiceSettings']) {
    $(id).addEventListener('click', stop);
  }
  document.addEventListener('tooth-inspect', () => stop());
  $('help').onclick = () => {
    stop();
    $('manual').showModal();
  };
  function manualEdit(e) {
    const pending = !!draft;
    const field = e.detail?.id ? $(e.detail.id) : null;
    const previousRow = field ? PerioSequence.address(field) : next || rangeRow;
    resetSession();
    if (rapid && !next && previousRow) {
      rangeRow = previousRow;
      update();
    }
    changed();
    note(pending ? '수동 편집으로 대기 중인 음성 입력이 취소되었습니다.' : '');
  }
  document.addEventListener('chart-edit', manualEdit);
  $('info').addEventListener('input', manualEdit);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') stop();
    if (e.metaKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save(false);
    }
  });
  window.addEventListener('error', () => {
    stop();
    note('오류가 발생해 음성을 중지했습니다. 현재 입력값을 확인하세요.');
  });
})();
