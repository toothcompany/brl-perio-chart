// SPDX-License-Identifier: MIT
// FDI order on screen differs from worksheet order and from the probing route.
(() => {
  'use strict';
  const arches = [
    {
      name: '상악',
      host: 'upperChart',
      teeth: [17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27],
      measures: ['BOP', 'GR', 'PD'],
      surfaces: ['B', 'P'],
    },
    {
      name: '하악',
      host: 'lowerChart',
      teeth: [47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37],
      measures: ['PD', 'GR', 'BOP'],
      surfaces: ['L', 'B'],
    },
  ];
  const sites = { M: '근심', Mid: '중앙', D: '원심' };
  const sides = { B: '협측', P: '구개측', L: '설측' };
  const directions = (tooth) => (tooth < 20 || tooth > 40 ? ['D', 'Mid', 'M'] : ['M', 'Mid', 'D']);
  const teeth = arches.flatMap((a) => a.teeth);
  const order = ['GR', 'PD', 'BOP'].flatMap((m) =>
    arches.flatMap((a) =>
      ['B', a === arches[0] ? 'P' : 'L'].flatMap((s) =>
        a.teeth.flatMap((t) => directions(t).map((d) => m + '_' + t + '_' + s + d)),
      ),
    ),
  );
  const headers = () => ['ID', 'Name', 'Examiner', 'Visit', 'ExamDate', ...order.map((id) => id + '_1')];
  const fields = new Map();
  const lines = [];
  const path = [];
  let locks = {},
    suspended = {},
    values = {};
  let editing = null;

  function valid(field, value) {
    if (typeof value !== 'string') return false;
    if (!value) return true;
    const measure = field.dataset.measure;
    if (measure === 'BOP') return value === '1' || value === '0';
    if (measure === 'GR' && /^(0|-[1-9])$/.test(value)) return true;
    return /^[1-9][0-9]?$/.test(value) && value !== '88' && value !== '99';
  }
  const locked = (tooth) => Object.hasOwn(locks, tooth);
  const toothFields = (t) => Array.from(fields.values()).filter((f) => Number(f.dataset.tooth) === t);
  const current = (f) => values[f.id] ?? '';
  function paint(f) {
    f.value = current(f);
    f.classList.toggle('active', f.dataset.measure === 'BOP' && f.value === '1');
    f.removeAttribute('aria-invalid');
  }
  function set(id, value) {
    const f = fields.get(id);
    if (!f || f.disabled || !valid(f, value)) throw new Error('입력 위치 또는 값을 확인해 주세요. ' + id);
    if (value === '') delete values[id];
    else values[id] = value;
    paint(f);
  }
  function row(meta) {
    if (!Array.isArray(meta) || meta.length !== 5) throw new Error('검사 기본 정보가 필요합니다.');
    const prefix = meta.slice();
    const visits = new Map([
      ['baseline', 'Baseline'],
      ['mid', 'Mid-point'],
      ['end', 'End-point'],
    ]);
    prefix[3] = visits.get(prefix[3]) || prefix[3] || 'Baseline';
    return prefix.concat(
      order.map((id) => {
        const { tooth, measure } = fields.get(id).dataset;
        if (locked(tooth)) return locks[tooth];
        if (Object.hasOwn(values, id)) return Number(values[id]);
        return measure === 'PD' ? '' : 0;
      }),
    );
  }
  function stats() {
    let total = 0,
      filled = 0;
    for (const f of fields.values()) {
      if (f.dataset.measure !== 'PD' || f.disabled) continue;
      total++;
      if (current(f)) filled++;
    }
    return { filled, total };
  }
  const snapshot = () => ({
    version: 1,
    locks: { ...locks },
    values: { ...values },
    ...(Object.keys(suspended).length ? { suspended: { ...suspended } } : {}),
  });
  // Project a lock change onto a copy of the chart. Inactive measurements
  // are never used as live chart values or exported in place of 88/99.
  function changeLock(state, tooth, code) {
    if (!teeth.includes(tooth) || ![0, 88, 99].includes(code)) throw Error('치아 상태를 확인하세요.');
    const held = state.suspended || {};
    const from = code ? state.values : held,
      to = code ? held : state.values;
    for (const f of toothFields(tooth)) {
      if (!Object.hasOwn(from, f.id)) continue;
      to[f.id] = from[f.id];
      delete from[f.id];
    }
    if (code) state.locks[tooth] = code;
    else delete state.locks[tooth];
    if (Object.keys(held).length) state.suspended = held;
    else delete state.suspended;
  }
  const plain = (obj) =>
    obj !== null &&
    typeof obj === 'object' &&
    !Array.isArray(obj) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(obj));
  function load(data) {
    const invalid = () => {
      throw new Error('차트 파일의 형식이나 값이 잘못되었습니다.');
    };
    if (
      !plain(data) ||
      data.version !== 1 ||
      !['locks,values,version', 'locks,suspended,values,version'].includes(
        Object.keys(data).sort().join(','),
      ) ||
      (Object.hasOwn(data, 'suspended') && !plain(data.suspended)) ||
      !plain(data.locks) ||
      !plain(data.values)
    )
      invalid();
    const nextLocks = { ...data.locks },
      nextValues = { ...data.values };
    for (const [key, code] of Object.entries(nextLocks)) {
      if (String(Number(key)) !== key || !teeth.includes(Number(key)) || ![88, 99].includes(code)) invalid();
    }
    for (const [id, v] of Object.entries(nextValues)) {
      const field = fields.get(id);
      if (!field || !v || !valid(field, v) || Object.hasOwn(nextLocks, field.dataset.tooth)) invalid();
    }
    const nextSuspended = { ...data.suspended };
    for (const [id, v] of Object.entries(nextSuspended)) {
      const field = fields.get(id);
      if (!field || !v || !valid(field, v) || !Object.hasOwn(nextLocks, field.dataset.tooth)) invalid();
    }
    endEdit();
    suspended = nextSuspended;
    locks = nextLocks;
    values = nextValues;
    for (const t of teeth) drawLock(t);
    for (const f of fields.values()) {
      f.classList.remove('preview', 'committed');
      paint(f);
    }
  }
  const clear = () => load({ version: 1, locks: {}, values: {} });
  function notify(detail) {
    document.dispatchEvent(new CustomEvent('chart-edit', { detail }));
  }
  function drawLock(t) {
    const code = locks[t] || 0;
    const description = code === 88 ? '결측' : code === 99 ? '임플란트' : '일반';
    const b = document.getElementById('pg-tooth-' + t);
    const header = document.getElementById('pg-label-' + t);
    b.dataset.code = header.dataset.code = String(code);
    b.setAttribute('aria-label', t + '번 ' + description);
    b.title = header.title = t + '번 ' + description;
    b.setAttribute('aria-pressed', String(code !== 0));
    for (const f of toothFields(t)) f.disabled = Boolean(code);
  }
  function cycle(t) {
    const group = toothFields(t);
    const code = !locked(t) ? 88 : locks[t] === 88 ? 99 : 0;
    if (
      code &&
      group.some(current) &&
      !window.confirm(
        t + '번을 결측으로 표시할까요? 기존 값은 차트 파일에 보관하고 결측을 해제하면 복원합니다.',
      )
    )
      return;
    const state = snapshot();
    changeLock(state, t, code);
    load(state);
    notify({ tooth: t, code });
  }
  function endEdit(commit = false) {
    if (!editing) return;
    const f = editing;
    editing = null;
    f.classList.remove('pg-edit');
    if (commit && f.value !== current(f) && valid(f, f.value)) manual(f, f.value, false);
    paint(f);
  }
  function edit(f) {
    endEdit();
    editing = f;
    f.classList.add('pg-edit');
    f.select();
  }
  function move(f, slots, step) {
    for (let i = slots.indexOf(f) + step; i >= 0 && i < slots.length; i += step) {
      if (!slots[i].disabled) {
        slots[i].focus();
        return true;
      }
    }
    return false;
  }
  function manual(f, v, advance) {
    if (!valid(f, v)) {
      paint(f);
      f.setAttribute('aria-invalid', 'true');
      f.select();
      return;
    }
    const changed = current(f) !== v;
    set(f.id, v);
    if (changed) {
      f.classList.remove('preview', 'committed');
      notify({ id: f.id, value: v });
    }
    if (advance) {
      endEdit();
      if (!move(f, path, 1)) f.select();
    }
  }
  function listen(f, line) {
    const bop = f.dataset.measure === 'BOP';
    const toggle = () => (current(f) === '1' ? '0' : '1');
    f.addEventListener('focus', () => {
      if (!bop) f.select();
    });
    f.addEventListener('blur', () => {
      if (editing === f) endEdit(true);
      paint(f);
    });
    f.addEventListener('click', () => {
      if (bop) manual(f, toggle(), false);
      else if (editing !== f) f.select();
    });
    if (!bop) {
      f.addEventListener('dblclick', () => edit(f));
      f.addEventListener('paste', (event) => {
        event.preventDefault();
        // Reject a long paste instead of accepting a truncated number.
        const text = event.clipboardData?.getData('text/plain').trim();
        if (text) manual(f, text, true);
      });
      f.addEventListener('input', () => {
        if (f.value === '-' && f.dataset.measure === 'GR') return;
        // A partial two-digit entry must not overwrite an existing finding.
        if (editing === f && /^[1-9]$/.test(f.value)) return;
        manual(f, f.value, Boolean(f.value) && (editing !== f || f.value.length === 2));
      });
    }
    f.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const key = e.key;
      if (!bop && key === 'F2') edit(f);
      else if (key === 'Tab' || key === 'Enter') {
        endEdit(true);
        if (!move(f, path, e.shiftKey ? -1 : 1) && key === 'Tab') return;
      } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
        if (editing === f) return;
        move(f, line, key === 'ArrowLeft' ? -1 : 1);
      } else if (key === 'ArrowUp' || key === 'ArrowDown') {
        const col = line.indexOf(f);
        move(
          f,
          lines.map((l) => l[col]),
          key === 'ArrowUp' ? -1 : 1,
        );
      } else if (bop && ['1', '0', ' ', '/'].includes(key)) {
        manual(f, key === '1' || key === '0' ? key : toggle(), true);
      } else if (bop && ['Delete', 'Backspace'].includes(key)) manual(f, '', false);
      else return;
      e.preventDefault();
    });
  }
  function makeTable(a) {
    const table = document.createElement('table');
    table.className = 'pg-grid';
    table.setAttribute('aria-label', a.name + ' 치주 검사');
    for (const m of a.measures) {
      const block = table.createTBody();
      for (const s of a.surfaces) {
        const line = [];
        const tr = block.insertRow();
        tr.innerHTML = '<th scope="row">' + m + '</th><th>' + s + '</th>';
        for (const t of a.teeth) {
          for (const d of directions(t)) {
            const f = document.createElement('input');
            f.type = 'text';
            f.id = [m, t, s + d].join('_');
            f.maxLength = 2;
            f.autocomplete = 'off';
            f.spellcheck = false;
            f.inputMode = 'numeric';
            Object.assign(f.dataset, { measure: m, tooth: t, pos: s + d });
            const label = t + '번 ' + sides[s] + ' ' + sites[d] + ' ' + m;
            f.setAttribute('aria-label', label);
            if (m === 'BOP') {
              f.readOnly = true;
              f.className = 'bop-input';
              f.title = label + ' · 클릭 또는 1/0';
            } else f.title = label + ' · 두 자리는 더블 클릭 또는 F2';
            tr.insertCell().append(f);
            fields.set(f.id, f);
            line.push(f);
            listen(f, line);
          }
        }
        tr.insertCell().textContent = s;
        lines.push(line);
        const reverse = s === 'P' || (a === arches[1] && s === 'B');
        path.push(...(reverse ? [...line].reverse() : line));
      }
    }
    const foot = table.createTFoot();
    const bar = foot.insertRow();
    const labels = foot.insertRow();
    for (const tr of [bar, labels]) tr.insertCell().colSpan = 2;
    for (const t of a.teeth) {
      const h = bar.insertCell();
      h.id = 'pg-label-' + t;
      h.textContent = t;
      h.colSpan = 3;
      for (const d of directions(t)) labels.insertCell().textContent = d === 'Mid' ? 'Mi' : d;
    }
    for (const tr of [bar, labels]) tr.insertCell();
    document.getElementById(a.host).replaceChildren(table);
  }
  function init() {
    if (fields.size) return;
    const panel = document.getElementById('exceptions');
    panel.replaceChildren();
    for (const a of arches) {
      makeTable(a);
      const strip = document.createElement('div');
      strip.className = 'pg-strip';
      strip.textContent = a.name;
      for (const t of a.teeth) {
        const b = document.createElement('button');
        b.id = 'pg-tooth-' + t;
        b.type = 'button';
        b.textContent = t;
        b.dataset.tooth = t;
        b.addEventListener('click', () => cycle(t));
        strip.append(b);
      }
      panel.append(strip);
    }
    const hint = document.createElement('div');
    hint.className = 'pg-hint';
    hint.textContent = '치아 번호를 누르면 결측(88) → 임플란트(99) → 일반 순으로 바뀝니다.';
    panel.append(hint);
    clear();
  }
  globalThis.Grid = Object.freeze({
    init,
    headers,
    row,
    locked,
    set,
    snapshot,
    load,
    clear,
    stats,
    changeLock,
  });
})();
