// SPDX-License-Identifier: MIT
// Tablet-sized editor for a single tooth. Changes are staged until Apply.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const panel = $('toothPanel'),
    select = $('toothNumber'),
    table = $('toothGrid');
  const ids = (t) => [...document.querySelectorAll('.pg-grid input[data-tooth="' + t + '"]')];
  const heading = [...document.querySelectorAll('[id^="pg-label-"]')];
  const side = { B: '협측', P: '구개측', L: '설측' },
    site = { M: '근심', Mid: '중앙', D: '원심' };
  let active = 17,
    base,
    stage,
    touched = false;
  const locks = [...panel.querySelectorAll('[data-lock]')];
  const cancel = () => {
    panel.close();
    touched = false;
  };
  const element = (tag, text = '') => {
    const n = document.createElement(tag);
    n.textContent = text;
    return n;
  };
  function chooseState(code) {
    for (const b of locks) b.setAttribute('aria-pressed', String(+b.dataset.lock === code));
    table.hidden = !!code;
    $('toothDetail').textContent = code
      ? (code === 88
          ? '결측으로 표시하고 입력에서 건너뜁니다.'
          : '임플란트로 표시하고 입력에서 건너뜁니다.') + ' 기존 측정값은 해제 시 복원됩니다.'
      : '화면에 표시된 위치에 맞춰 입력하세요. 빈칸은 미입력입니다.';
    $('editNote').textContent = '';
  }
  function redraw(tooth) {
    select.value = String(tooth);
    active = tooth;
    base = Grid.snapshot();
    stage = Grid.snapshot();
    touched = false;
    const code = base.locks[tooth] || 0;
    if (code) Grid.changeLock(stage, tooth, 0);
    table.replaceChildren();
    const fields = ids(tooth);
    const positions = fields.slice(0, 3).map((f) => f.dataset.pos.slice(1));
    table.append(
      element('span', '항목'),
      element('span', '면'),
      ...positions.map((p) => element('span', site[p])),
    );
    for (const measure of ['PD', 'BOP', 'GR']) {
      for (const surface of tooth < 30 ? ['B', 'P'] : ['L', 'B']) {
        table.append(element('b', measure), element('span', side[surface]));
        for (const pos of positions) {
          const id = measure + '_' + tooth + '_' + surface + pos;
          const value = stage.values[id] || '';
          const field = element('input');
          field.type = 'text';
          field.autocomplete = 'off';
          field.value = value;
          field.placeholder = '–';
          field.dataset.field = id;
          field.setAttribute(
            'aria-label',
            tooth + '번 ' + side[surface] + ' ' + site[pos] + ' ' + measure + ' 크게 입력',
          );
          field.inputMode = 'numeric';
          field.addEventListener('focus', () => field.select());
          field.addEventListener('input', () => {
            touched = true;
            field.removeAttribute('aria-invalid');
          });
          const box = element('div');
          box.className = 'siteValue';
          box.append(field);
          if (measure === 'BOP') {
            field.readOnly = true;
            field.title = '누를 때마다 1, 0, 빈칸으로 바뀝니다';
            field.setAttribute('role', 'button');
            const changed = () => {
              field.value = field.value === '1' ? '0' : field.value === '0' ? '' : '1';
              field.classList.toggle('bleed', field.value === '1');
              touched = true;
            };
            field.classList.toggle('bleed', value === '1');
            field.onclick = changed;
            field.onkeydown = (e) => {
              if ([' ', 'Enter'].includes(e.key)) {
                e.preventDefault();
                changed();
              }
            };
          }
          if (measure === 'GR') {
            const sign = element('button', '±');
            sign.setAttribute('aria-label', site[pos] + ' 퇴축 부호 바꾸기');
            sign.onclick = () => {
              field.value = field.value.startsWith('-')
                ? field.value.slice(1)
                : field.value === '0'
                  ? '0'
                  : '-' + field.value;
              touched = true;
              field.focus();
              field.setSelectionRange(field.value.length, field.value.length);
            };
            box.prepend(sign);
          }
          table.append(box);
        }
      }
    }
    chooseState(code);
  }
  function open(tooth) {
    document.dispatchEvent(new Event('tooth-inspect'));
    redraw(tooth);
    panel.showModal();
  }
  for (const cell of heading) {
    const t = Number(cell.id.split('-').at(-1));
    select.add(new Option(t + '번', String(t)));
    cell.setAttribute('role', 'button');
    cell.tabIndex = 0;
    cell.setAttribute('aria-label', t + '번 치아 크게 입력');
    cell.addEventListener('click', () => open(t));
    cell.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open(t);
      }
    });
  }
  select.onchange = () => {
    const t = +select.value;
    if (touched && !confirm('적용하지 않은 수정 내용을 취소하고 다른 치아를 열까요?')) {
      select.value = String(active);
      return;
    }
    redraw(t);
  };
  for (const b of locks)
    b.onclick = () => {
      touched = true;
      chooseState(Number(b.dataset.lock));
    };
  $('openTooth').addEventListener('click', () => {
    const current = document.querySelector('.pg-grid input.upcoming');
    open(current ? +current.dataset.tooth : active);
  });
  $('useTooth').onclick = () => {
    if (JSON.stringify(base) !== JSON.stringify(Grid.snapshot())) {
      $('editNote').textContent = '원래 차트가 변경되었습니다. 취소하고 다시 열어 주세요.';
      return;
    }
    const code = Number(locks.find((b) => b.getAttribute('aria-pressed') === 'true').dataset.lock);
    for (const f of table.querySelectorAll('[data-field]')) {
      const key = f.dataset.field,
        m = key.split('_')[0],
        v = f.value.normalize('NFKC').trim().replace('−', '-');
      if (
        v &&
        !(m === 'BOP'
          ? /^[01]$/.test(v)
          : (/^[1-9]\d?$/.test(v) && v !== '88' && v !== '99') || (m === 'GR' && /^(?:0|-[1-9])$/.test(v)))
      ) {
        chooseState(0);
        f.setAttribute('aria-invalid', 'true');
        f.focus();
        $('editNote').textContent = m + '의 값을 확인하세요. 88과 99는 치아 상태 버튼으로 지정합니다.';
        return;
      }
      if (v) stage.values[key] = v;
      else delete stage.values[key];
    }
    if (code) Grid.changeLock(stage, active, code);
    if (!touched) {
      cancel();
      return;
    }
    try {
      Grid.load(stage);
    } catch {
      $('editNote').textContent = '입력값과 상태를 확인하세요.';
      return;
    }
    cancel();
    document.dispatchEvent(new CustomEvent('chart-edit', { detail: { tooth: active } }));
    window.receive('notice', 0, active + '번 치아의 변경 사항을 적용했습니다.');
  };
  $('exitTooth').onclick = cancel;
  $('closeHelp').onclick = () => $('manual').close();
  for (const b of document.querySelectorAll('.zoom'))
    b.onclick = () => {
      const parent = b.closest('.arch'),
        isOn = parent.classList.toggle('enlarged');
      b.textContent = isOn ? '전체' : '확대';
      b.setAttribute('aria-pressed', String(isOn));
      const field = parent.querySelector('input.upcoming, input.committed');
      if (isOn && field) {
        const host = field.closest('div');
        host.scrollLeft +=
          field.getBoundingClientRect().left - host.getBoundingClientRect().left - host.clientWidth / 2;
      }
    };
  const viewport = () =>
    document.documentElement.style.setProperty('--panel-height', $('console').offsetHeight + 'px');
  if (window.ResizeObserver) new ResizeObserver(viewport).observe($('console'));
  viewport();
})();
