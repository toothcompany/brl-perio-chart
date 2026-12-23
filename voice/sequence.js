// SPDX-License-Identifier: MIT
// Plan a complete utterance against one snapshot. Do not mutate any field here.
(() => {
  'use strict';
  const address = (f) => ({ tooth: +f.dataset.tooth, surface: f.dataset.pos[0], measure: f.dataset.measure });
  const same = (a, b) =>
    !!(a && b && a.tooth === b.tooth && a.surface === b.surface && a.measure === b.measure);
  const describe = (field, value) => ({ id: field.id, old: field.value, value: String(value) });
  const fail = (message) => ({ type: 'error', message });
  function plan(command, fields, resume, eligible = null) {
    const entries = command.type === 'batch' ? command.entries : [command];
    const groups = [];
    let next = null;
    for (const entry of entries) {
      const { tooth, sites, values, measure } = entry;
      if (groups.length && !same(next, entry))
        return fail('치아 순서가 맞지 않아 이번 묶음은 입력하지 않았습니다.');
      const start = fields.findIndex((f) => same(address(f), entry));
      if (start < 0) return fail(tooth + '번은 결측 또는 임플란트로 잠겨 있거나 위치가 맞지 않습니다.');
      if (command.type === 'position') return { type: 'position', target: address(fields[start]) };
      const specified = !!sites.length;
      const span = specified ? 3 : Math.ceil(values.length / 3) * 3;
      if (start + span > fields.length)
        return fail(measure + '의 남은 칸보다 값이 많습니다. 이번 묶음은 입력하지 않았습니다.');
      if (!specified && values.length % 3) {
        if (entries.length !== 1) return fail('치아마다 세 값씩 불러 주세요.');
        // Do not shift the tail of a row if one number was lost in recognition.
        return {
          type: 'pending',
          entry,
          missing: 3 - (values.length % 3),
          fields: fields.slice(start, start + values.length),
        };
      }
      for (let j = 0; j < span; j += 3) {
        const group = fields.slice(start + j, start + j + 3),
          loc = address(group[0]);
        const digits = specified ? values : values.slice(j, j + 3);
        const picked = specified
          ? sites.map((site) => group.find((f) => f.dataset.pos.slice(1) === site))
          : group;
        if (picked.length !== digits.length || picked.some((f) => !f || f.disabled))
          return fail('위치와 숫자의 개수를 다시 확인해 주세요.');
        const cells = picked.map((field, i) => describe(field, digits[i]));
        if (!command.correct && cells.some((c) => c.old !== '' && c.old !== c.value && !eligible?.has(c.id)))
          return fail(
            loc.tooth +
              '번에 다른 값이 있습니다. 이번 묶음은 그대로 두었습니다. 바꾸려면 수정과 번호를 먼저 말씀하세요.',
          );
        groups.push({ loc, sites, digits, cells });
      }
      next = fields[start + span] ? address(fields[start + span]) : null;
    }
    if (!groups.length) return fail('입력할 값이 없습니다.');
    if (command.correct && (groups.length !== 1 || groups[0].cells.every((c) => !c.old)))
      return fail('수정할 값이 없습니다. 치아 번호와 값을 말씀해 주세요.');
    return { type: 'write', groups, target: command.correct ? resume : next, correct: !!command.correct };
  }
  // An interval is a slice of the actual arch. Integer ranges would fill
  // nonexistent FDI teeth at the midline or reverse the palatal sequence.
  function instruction(command, route, resume) {
    const { mark, fill } = command;
    // A focused BOP or GR fill during another track is an aside, just
    // like a named single-site entry. Its undo must restore that same track.
    const isolated = !!(
      fill &&
      !mark &&
      fill.tooth === fill.end &&
      fill.measure !== 'PD' &&
      resume &&
      fill.measure !== resume.measure
    );
    const state = Grid.snapshot(),
      groups = [],
      skipped = [];
    const blocked = (f) => Object.hasOwn(state.locks, f.dataset.tooth);
    let target = resume,
      held = 0,
      already = false,
      located = 0;
    if (mark) {
      const { tooth, code } = mark;
      const prior = state.locks[tooth] || 0;
      if (prior === 99) return fail(tooth + '번은 임플란트로 표시되어 있어 변경하지 않았습니다.');
      if (prior !== code) {
        const values = code ? state.values : state.suspended || {};
        held = Object.keys(values).filter((k) => Number(k.split('_')[1]) === tooth).length;
        Grid.changeLock(state, tooth, code);
        groups.push({ mark: { tooth, code, prior }, cells: [], resume });
        if (code && resume?.tooth === tooth) {
          const fields = route(resume.measure, true);
          const i = fields.findIndex((f) => same(address(f), resume));
          const candidate = i >= 0 ? fields.slice(i).find((f) => !blocked(f)) : undefined;
          target = candidate ? address(candidate) : null;
        }
      } else already = true;
    }
    if (fill) {
      if (fill.needsTooth) return fail('치아 번호를 먼저 말씀해 주세요.');
      if (!Number.isInteger(fill.value)) return fail('범위에 넣을 숫자 하나를 말씀해 주세요.');
      const fields = route(fill.measure, true);
      const left = fields.findIndex((f) => same(address(f), fill));
      const right = fields.findIndex((f) => same(address(f), { ...fill, tooth: fill.end }));
      if (left < 0 || right < 0 || fill.tooth < 30 !== fill.end < 30)
        return fail('치아 번호와 면을 확인하세요.');
      const forward = right >= left;
      const index = (i, p, fallback) =>
        p
          ? fields.findIndex((f, j) => j >= i && j < i + 3 && f.dataset.pos.substring(1) === p)
          : i + fallback;
      const start = index(left, fill.fromSite, forward ? 0 : 2);
      const end = index(right, fill.toSite, forward ? 2 : 0);
      if (start < 0 || end < 0) return fail('범위의 시작과 끝 위치를 확인해 주세요.');
      for (let i = Math.min(left, right); i <= Math.max(left, right); i += 3) {
        const loc = address(fields[i]);
        if (blocked(fields[i])) {
          skipped.push(loc.tooth);
          continue;
        }
        const selected = fields
          .slice(i, i + 3)
          .filter(
            (f, idx) =>
              i + idx >= Math.min(start, end) &&
              i + idx <= Math.max(start, end) &&
              (!fill.each || f.dataset.pos.substring(1) === fill.each),
          );
        if (!selected.length) continue;
        const cells = selected.map((f) => ({
          id: f.id,
          old: state.values[f.id] ?? '',
          value: String(fill.value),
        }));
        if (!fill.replace && cells.some((c) => c.old !== '' && c.old !== c.value))
          return fail(
            loc.tooth + '번에 다른 값이 있어 이번 명령은 적용하지 않았습니다. 바꾸려면 수정부터 말씀하세요.',
          );
        for (const c of cells) state.values[c.id] = c.value;
        groups.push({ loc, cells, resume: fill.replace || isolated ? target : loc });
        located += cells.length;
      }
      if (!located && fill.tooth === fill.end && skipped.length)
        return fail(
          fill.tooth +
            '번은 ' +
            (state.locks[fill.tooth] === 88 ? '결측' : '임플란트') +
            '입니다. 기록하지 않았습니다.',
        );
      if (!located) return fail('선택한 범위에 입력 가능한 치아가 없어 이번 명령을 적용하지 않았습니다.');
      if (!fill.replace && !isolated) {
        const following = fields.slice(Math.max(left, right) + 3).find((f) => !blocked(f));
        target = following ? address(following) : null;
      }
    }
    return { type: 'instruction', state, groups, skipped, located, already, held, target, isolated };
  }

  function revert(groups) {
    const state = Grid.snapshot();
    // Verify on a private snapshot. A mismatch leaves the live chart intact.
    for (const item of [...groups].reverse()) {
      if (item.mark) {
        const { tooth, code, prior } = item.mark;
        if ((state.locks[tooth] || 0) !== code) throw Error('치아 상태 변경');
        Grid.changeLock(state, tooth, prior);
      } else {
        for (const c of item.cells) {
          if (state.values[c.id] !== c.value) throw Error('측정값 변경');
          if (c.old === '') delete state.values[c.id];
          else state.values[c.id] = c.old;
        }
      }
    }
    Grid.load(state);
  }

  globalThis.PerioSequence = Object.freeze({ address, same, plan, instruction, revert });
})();
