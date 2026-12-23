// SPDX-License-Identifier: MIT
// Pure, local grammar. Unknown words, contradictory labels and incomplete
// measurements must never be silently dropped or guessed.
(() => {
  'use strict';

  const fail = (message) => ({ type: 'error', message });
  const controls = {
    confirm: /^(확인|확정|맞습니다|확인해줘|입력확인|적용)$/,
    cancel: /^(취소|아니|아니요|아니야|취소해|취소해줘)$/,
    undo: /^(되돌리기|되돌려|되돌려줘|실행취소|직전입력취소|방금입력취소|무르기)$/,
    undoTooth:
      /^(?:마지막|직전|방금|한)(?:한)?(?:치아|개|개치아|세칸)(?:만)?(?:취소|되돌리기|되돌려|지워)(?:줘|주세요)?$/,
    undoBatch:
      /^(?:방금|직전|마지막)?(?:한)?(?:묶음|범위|일괄입력)(?:전체)?(?:취소|되돌리기|되돌려)(?:줘|주세요)?$/,
    repeat: /^(다시|반복|다시읽기|다시읽어|다시말해|다시들려|한번더)(줘|주세요)?$/,
    status:
      /^(진행|진행상황|진행상태|현재위치|현재상태|어디까지|어디까지했어|몇번이야|다음위치|남은칸|지금하고있는건가|지금몇번이야|어디까지입력했어|몇칸남았어|다음몇번이야|남은칸알려줘)$/,
    check:
      /^(잘|내말|내목소리|제말|제목소리)?(들려|들리니|들려요|들리세요|들리나요|듣고있어|듣고있니|듣고있나요)$/,
    stop: /^(그만|멈춰|멈춤|정지|중지|듣기중지|음성중지|마이크꺼|그만듣기|그만들어)$/,
  };
  const digit = {
    영: '0',
    공: '0',
    일: '1',
    이: '2',
    삼: '3',
    사: '4',
    오: '5',
    육: '6',
    칠: '7',
    팔: '8',
    구: '9',
  };
  const native = {
    한: '1',
    하나: '1',
    둘: '2',
    두: '2',
    셋: '3',
    세: '3',
    넷: '4',
    네: '4',
    다섯: '5',
    여섯: '6',
    일곱: '7',
    여덟: '8',
    아홉: '9',
  };
  const nativeTens = { 열: 10, 스물: 20, 서른: 30, 마흔: 40 };
  const asDigits = (token) => token.replace(/[영공일이삼사오육칠팔구]/g, (c) => digit[c]);
  function integer(token) {
    if (Object.hasOwn(native, token)) return +native[token];
    const t = asDigits(token);
    if (/^(?:0|[1-9][0-9]?)$/.test(t)) return +t;
    const units = /^([1-9]?)십([1-9]?)$/.exec(t);
    if (units) return Number(units[1] || 1) * 10 + Number(units[2] || 0);
    return NaN;
  }
  function toothNumber(token) {
    const compact = token.replace(/\s/g, '');
    const t = /^(열|스물|서른|마흔)(.+)$/.exec(compact);
    return t ? nativeTens[t[1]] + Number(native[t[2]]) : integer(compact);
  }
  const toothOK = (t) => Number.isInteger(t) && /^[1-4][1-7]$/.test(String(t));
  const surfaces = [
    ['B', /^(?:협\s*(?:측|면|쪽)|순\s*측|볼\s*쪽|B)/],
    ['P', /^(?:구개\s*(?:측|면|쪽)|입천장\s*쪽|P)/],
    ['L', /^(?:설\s*(?:측|면)|설칙(?=으로)|혀\s*쪽|L)/],
  ];
  const measures = [
    ['PD', /^(?:P\s*D|피\s*디|치주낭(?:\s*깊이)?)/],
    ['GR', /^(?:G\s*R|지\s*알|(?:치은|잇몸)\s*퇴축)/],
    ['BOP', /^(?:B\s*O\s*P|비\s*오\s*피|출혈|블리딩)/],
  ];
  const places = [
    ['M', /^근\s*심/],
    ['Mid', /^(?:중앙|중간|가운데)/],
    ['D', /^원\s*심/],
  ];
  const first = (list, text) => list.find(([, re]) => re.test(text));
  function readSites(source) {
    const sites = [];
    let rest = source;
    while (true) {
      const item = first(places, rest);
      if (!item) break;
      sites.push(item[0]);
      rest = rest.replace(item[1], '').trim();
      const next = rest.replace(/^(?:[·•ᆞ,와과]|하고|이랑|랑)\s*/, '');
      if (first(places, next)) rest = next;
    }
    return { sites, rest };
  }

  // A transcriber can run digits together, split on arbitrary boundaries, or
  // punctuate them like a phone number. Never strip unknown Korean words.
  function streamValues(source, measure) {
    let t = source
      .trim()
      .replace(/^자\s+/, '')
      .replace(/(?:^|\s)(?:자\s*)?(?:그\s*)?다음(?:에|은|으로)?\s+/g, ' ')
      .replace(/([0-9영공일이삼사오육칠팔구])\s*자\s*그\s*다음에\s*/g, '$1 ')
      .replace(/([0-9영공일이삼사오육칠팔구])\s*그\s*다음에\s*/g, '$1 ')
      .trim();
    // Periods between whole triplets can be sentence boundaries. Leave a
    // single decimal in place for the standard validation path to reject.
    t = t.replace(/([0-9영공일이삼사오육칠팔구]{3})[.。](?=\s*[0-9영공일이삼사오육칠팔구]{3})/g, '$1 ');
    if (/[.。]\s+/.test(t)) {
      const sections = t.split(/[.。]\s+/);
      if (
        sections.every((part) => {
          const digits = asDigits(part.replace(/[\s,·]/g, ''));
          return /^\d+$/.test(digits) && digits.length % 3 === 0;
        })
      )
        t = sections.join(' ');
    }
    if (/\d{3,}-\d{3,}/.test(t)) t = t.replace(/(\d{3,})-(?=\d{3,})/g, '$1 ');
    if (!t || /^[·•ᆞ,\/]|[·•ᆞ,\/]$|[·•ᆞ,\/]\s*[·•ᆞ,\/]/.test(t)) return [];
    const parts = t.split(/[\s·•ᆞ,\/]+/);
    const pieces = parts.map((w) => {
      if (Object.hasOwn(native, w)) return native[w];
      const packed = asDigits(w.replace(/하나|둘|셋|넷|다섯|여섯|일곱|여덟|아홉/g, (key) => native[key]));
      // Mixed Korean and numeric results such as '둘13', '2둘3', '3하나2'.
      return packed;
    });
    if (pieces.every((w) => /^\d+$/.test(w))) {
      // Explicit double-digit values in a triple are whole numbers, e.g. 10 2 3.
      // In a dictated stream never silently turn 88 or 99 into two readings.
      if (measure !== 'BOP' && parts.some((w) => /^(88|99)$/.test(w))) return [];
      // In digit mode "22 33 12" denotes two triples, never 22, 33, 12.
      // A PD token ending in zero cannot be two individual PD readings.
      // Other two-digit readings can use an explicit site, e.g. "근심 12".
      if (
        measure === 'PD' &&
        parts.length % 3 === 0 &&
        parts.every((w) => /^\d{1,2}$/.test(w)) &&
        parts.some((w) => /^[1-9]0$/.test(w))
      )
        return numbers(t, measure, 0);
      return Array.from(pieces.join(''), Number);
    }
    return numbers(t, measure, 0);
  }

  function numbers(text, measure, siteCount) {
    // Speech recognition sometimes inserts phone-number punctuation.
    // Do not conflate a GR minus sign with a separator.
    if (!siteCount && /^\d{3}(?:-\d{3}){1,3}$/.test(text)) text = text.replace(/-/g, ' ');
    const negative = /(?:마이너스|음수|−|-)\s*/g;
    let t = text.replace(negative, '-');
    // A single decimal point can mean a fraction. Only accept a dotted
    // triple of digits, or the binary pair spoken in an incomplete BOP entry.
    if (t.includes('.')) {
      if (
        !/^[0-9]\s*\.\s*[0-9]\s*\.\s*[0-9]$/.test(t) &&
        !(measure === 'BOP' && /^[01]\s*\.\s*[01]$/.test(t))
      )
        return [];
      t = t.replace(/\./g, ' ');
    }
    if (!t || /^[·•ᆞ,\/]|[·•ᆞ,\/]$|[·•ᆞ,\/]\s*[·•ᆞ,\/]/.test(t)) return [];
    t = t.replace(/[·•ᆞ,\/]/g, ' ').trim();
    const packed = asDigits(t);
    if (!siteCount && /^(?:[0-9]{3}){1,4}$/.test(packed)) return Array.from(packed, Number);
    if (measure === 'BOP' && /^[01]{2,3}$/.test(packed)) return Array.from(packed, Number);
    const parts = t.split(/\s+/);
    if (!siteCount && parts.length <= 4 && parts.every((x) => /^[0-9]{3}$/.test(asDigits(x)))) {
      return Array.from(parts.map(asDigits).join(''), Number);
    }
    return parts.map((token) => {
      if (!token.startsWith('-')) return integer(token);
      const n = integer(token.slice(1));
      return n > 0 ? -n : NaN;
    });
  }

  // Look for a whole-tooth status or a fill instruction before splitting
  // multiple numbered teeth into independent triplets. No keyword searches
  // may write data: both the dental address and the entire predicate must match.
  const toothWord =
    /^(?:치아)?([0-9영공일이삼사오육칠팔구십]{1,5}|(?:열|스물|서른|마흔)(?:하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱))(?:번|번치아)?$/;
  const badSpan = () =>
    fail('시작과 끝 치아를 같은 악에서 지정해 주세요. 예를 들어 14번부터 11번까지 전부 다 일.');
  function status(s) {
    s = s.replace(/(번(?:은|는|에는|에)?)[,.。](?=치아|치|이|결측)/, '$1');
    const part =
      /^(?:치아)?([0-9영공일이삼사오육칠팔구십]{1,5}|(?:열|스물|서른|마흔)(?:하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱))번(?:은|는|에|에는|의)?(.+)$/.exec(
        s,
      );
    if (!part) return null;
    const [, t, what] = part;
    const tooth = toothNumber(t);
    const absent =
      /^(?:(?:치아|이|치|치아자체)(?:가|는|은)?(?:아예)?(?:없(?:어|어요|다|음|습니다|는거야|는걸로|네요)|빠졌(?:어|어요|다|습니다))|(?:치아)?결측(?:치|이야|이에요|입니다|으로(?:해줘|해주세요|표시|등록|입력|처리)(?:해줘|해주세요)?)?)$/.test(
        what,
      );
    const restore =
      /^(?:치아)?결측(?:치)?(?:표시)?(?:(?:해제|취소)(?:해줘|해주세요)?|풀어(?:줘|주세요))$/.test(what);
    if (!absent && !restore) return null;
    if (!toothOK(tooth)) return fail('치아 번호를 다시 말씀해 주세요.');
    return { tooth, code: restore ? 0 : 88 };
  }
  function scalar(t, measure) {
    t = t
      .replace(/^(?:전부다|모두다|전체다|다같이|모두|전부|전체|다)(?:같이|동일하게)?/, '')
      .replace(/(?:(?:으)?로)?(?:(?:입력|기록|설정|채워|넣어)(?:해)?|해)?(?:줘|주세요)$/, '')
      .replace(/(?:으로|로|입니다|이야)$/, '');
    if (!t) return null;
    if (measure === 'BOP' && /^(?:없음|없어|없어요|있음|있어|있어요)$/.test(t))
      return t.startsWith('없') ? 0 : 1;
    const minus = /^(?:마이너스|음수|−|-)/.test(t);
    const token = t.replace(/^(?:마이너스|음수|−|-)/, '');
    // Avoid treating an ambiguous "4일" / "일일" or a partial
    // triplet as a large repeated measurement.
    if (
      !/^(?:[0-9]{1,2}|[영공일이삼사오육칠팔구]|[일이삼사오육칠팔구]?십[일이삼사오육칠팔구]?)$/.test(token) &&
      !Object.hasOwn(native, token)
    )
      return NaN;
    const n = integer(token) * (minus ? -1 : 1);
    if (minus && n === 0) return NaN;
    return n;
  }
  function valueFor(fill, text) {
    const value = scalar(text, fill.measure);
    // Some recognizers turn "다 일" into an unrelated word or date.
    // Never assume a value. Keep only the unambiguous range and ask once.
    if (/^(?:전부|모두|전체)(?:다)?(?:파일|타일|[0-9]일)$/.test(text)) return { ...fill, value: null };
    if (value === null) return { ...fill, value: null };
    if (!Number.isInteger(value)) return fail('범위에 넣을 숫자 하나만 말씀해 주세요.');
    if (fill.measure === 'BOP' && ![0, 1].includes(value)) return fail('출혈은 0 또는 1로 말씀해 주세요.');
    if (value < (fill.measure === 'PD' ? 1 : -9) || value > 98 || value === 88)
      return fail('범위의 측정값을 확인해 주세요. 88과 99는 치아 상태 코드입니다.');
    return { ...fill, value };
  }
  // A one-tooth fill can be split over two recognition results. Do not
  // normalize the inner surface or choose a quadrant until the FDI is known.
  function locateFill(fill, jaw, provided) {
    const { tooth, end } = fill;
    if (jaw && (jaw === '상악') !== tooth < 30) return fail('치아 번호와 악을 확인해 주세요.');
    if (!toothOK(tooth) || !toothOK(end) || tooth < 30 !== end < 30) return badSpan();
    if (tooth < 30 && fill.surface === 'L') return { ...fill, surface: 'P' };
    if (tooth >= 30 && fill.surface === 'P')
      return fail(provided ? '하악은 설측 또는 협측입니다.' : '하악의 설측 또는 협측을 지정해 주세요.');
    return fill;
  }
  function interval(text, ctx) {
    let s = text;
    const replace = /^(?:수정|정정)/.test(s);
    if (replace) s = s.replace(/^(?:수정|정정)/, '');
    if (!/(?:까지|전부|모두|전체|(?:번|측|GR|BOP|PD|출혈)다(?!시|음)|번[~∼～–—-])/.test(s)) return null;
    if (s.length > 160) return badSpan();
    // Common speech variants describe the measurement before or after the teeth.
    // Keep the two endpoints separate, including optional sites.
    let surface,
      measure,
      jaw,
      conflict = false;
    function labels(input) {
      let rest = input;
      while (rest) {
        const arch = /^(상악|하악)/.exec(rest);
        if (arch) {
          if (jaw && jaw !== arch[1]) conflict = true;
          jaw = arch[1];
          rest = rest.slice(2);
          continue;
        }
        const m = first(measures, rest);
        const f = m ? null : first(surfaces, rest);
        if (!m && !f) break;
        const [v, re] = m || f;
        if (m) {
          if (measure && measure !== v) conflict = true;
          measure = v;
        } else {
          if (surface && surface !== v) conflict = true;
          surface = v;
        }
        rest = rest.replace(re, '').replace(/^(?:으로|은|는|을|를)/, '');
      }
      return rest;
    }
    function endpoint(source, single = false) {
      let a = labels(source);
      let place;
      if (single) {
        // A numberless command applies only to the displayed next tooth.
        // "한번" / "1번" could be a damaged address. Never guess a tooth.
        const current = /^(?:(?:지금|현재|이번|이)치아|지금이|현재이)(?:은|는|의)?/.exec(a);
        const unclear = !current && /^(?:한|하나|[1-7일이삼사오육칠])번(?:은|는|의)?/.exec(a);
        if (unclear || current) a = labels(a.slice((unclear || current)[0].length));
        if (!a && !jaw && (unclear || current || measure || surface)) {
          return { tooth: !unclear && toothOK(ctx?.tooth) ? ctx.tooth : null };
        }
        if (unclear || current) return null;
      }
      // Without 번, 구 in 구개측 starts the surface and is not a ninth digit.
      const token =
        /^(?:치아)?(?:(?:[0-9영공일이삼사오육칠팔십]|구(?!개)){1,5}|(?:열|스물|서른|마흔)(?:하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱))(?:번(?:치아)?)?/.exec(
          a,
        );
      if (!token) return null;
      const match = toothWord.exec(token[0]);
      const tooth = match ? toothNumber(match[1]) : NaN;
      if (!toothOK(tooth)) return null;
      a = labels(a.slice(token[0].length).replace(/^(?:은|는|의)/, ''));
      const p = first(places, a);
      if (p) {
        place = p[0];
        a = labels(a.replace(p[1], ''));
      }
      return a ? null : { tooth, place };
    }
    let a, b, tail;
    const range = /^(.+?)(?:부터|에서|[~∼～–—]|번-)(.+?)까지(.*)$/.exec(s);
    const short = /^(.+?번)[~∼～–—-](.+?번)(.*)$/.exec(s);
    const until = /^(.+?)까지(.*)$/.exec(s);
    const single = /^(.+?)(전부.*|모두.*|전체.*)$/.exec(s) || /^(.+?(?:번|측|GR|BOP|PD|출혈))(다.+)$/.exec(s);
    if (range || short) {
      const [, left, right, rest] = range || short;
      a = endpoint(left);
      b = endpoint(right);
      tail = rest;
    } else if (until && ctx?.tooth) {
      a = { tooth: ctx.tooth };
      b = endpoint(until[1]);
      tail = until[2];
    } else if (single) {
      a = endpoint(single[1], true);
      if (!a || a.place) return fail('치아 번호와 면을 확인해 주세요. 예를 들어 17번 지알 협측 전부 다 일.');
      b = a;
      tail = single[2];
    } else return badSpan();
    if (!a || !b) return badSpan();
    tail = labels(tail.replace(/^(?:는|를|에)/, ''));
    let each;
    const pick = first(places, tail);
    if (pick) {
      if (a.place || b.place) return fail('시작과 끝 위치 또는 공통 위치 중 하나만 말씀하세요.');
      each = pick[0];
      tail = labels(tail.replace(pick[1], '').replace(/^(?:만|을|은|는)/, ''));
    }
    tail = tail.replace(
      /^(전부다|모두다|전부|모두|전체|다)(?=협측|구개측|설측|피디|출혈|지알|PD|GR|BOP)/,
      '',
    );
    tail = labels(tail);
    if (conflict) return fail('같은 면과 측정 항목에서만 한 번에 입력할 수 있습니다.');
    const provided = !!surface;
    surface = surface || ctx?.surface || 'B';
    measure = measure || ctx?.measure || 'PD';
    if (!['B', 'P', 'L'].includes(surface) || !['PD', 'GR', 'BOP'].includes(measure)) return badSpan();
    const fill = valueFor(
      { tooth: a.tooth, end: b.tooth, fromSite: a.place, toSite: b.place, each, surface, measure, replace },
      tail,
    );
    if (fill.type === 'error') return fill;
    if (fill.tooth === null) return { ...fill, needsTooth: true, jaw, provided };
    return locateFill(fill, jaw, provided);
  }

  // Spelling variations from Korean dictation. Only relocate a measurement
  // named at the very end. All other tokens must still match the grammar.
  const clinicalTerms = (text) =>
    text
      .normalize('NFKC')
      .toUpperCase()
      .replace(/(?:비\s*오\s*피|B\s*\.?\s*O\s*\.?\s*P|비\s*오\s*P)/g, 'BOP')
      .replace(/(?:지\s*알|지\s*아르|지\s*R|G\s*\.?\s*R)/g, 'GR')
      .replace(/(?:피\s*디|P\s*\.?\s*D)/g, 'PD');
  function orderMeasure(text) {
    const raw = clinicalTerms(text).trim();
    const match =
      /^(.+?)(BOP|출혈|GR|치은\s*퇴축|잇몸\s*퇴축|PD)(?:\s*(?:으로|로|에|으로서))?(?:\s*(?:입력|기록|넣어|해)(?:\s*해)?\s*(?:줘|주세요)?)?\s*([.!。]*)$/.exec(
        raw,
      );
    if (!match) return raw;
    const body = match[1].replace(/[\s,]+$/, '');
    if (!body || /(?:없|결측|빠졌)/.test(body)) return raw;
    return match[2] + ' ' + body + match[3];
  }
  // Some mobile recognizers finalize "한번" separately. Retain only this
  // narrow address fragment, never a reading or a replacement permission.
  function toothFragment(raw, prior = '') {
    const clean = (word) =>
      clinicalTerms(word)
        .replace(/\s/g, '')
        .replace(/[,，.。!]+$/, '');
    const text = clean(raw);
    const suffix = /^(?:협측|구개측|설측|PD|GR|BOP|출혈){0,2}(?:(?:전부|모두|전체|다(?!시|음)).*)?$/;
    const joined = prior && text && suffix.test(text) ? prior + ' ' + raw : raw;
    const hold =
      /^(?:한|하나|[1-7일이삼사오육칠])번(?:은|는|의)?(?:협측|구개측|설측|PD|GR|BOP|출혈){0,2}$/.test(
        clean(joined),
      );
    return { joined, hold };
  }
  function separateCommand(raw, ctx) {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 360) return null;
    const line = clinicalTerms(raw).trim();
    const s = line.replace(/[\s,.。!？?·，]/g, '');
    if (
      /^(?:다시)?(?:어디|몇번)(?:서|에서)?부터(?:해야(?:돼|해|되죠)|하면(?:돼|되니|될까)|하지|했지|할까|야|인가요|야해|할까요)$/.test(
        s,
      )
    )
      return { type: 'status' };
    const mode =
      /^(?:자|이제|그럼|다음은|이번엔|다음|그다음은)?(BOP|출혈|GR|치은퇴축|잇몸퇴축|PD)(?:으로|로|를|을|은|는)?(?:모드|입력|기록|시작|전환|바꿔|부를|불러|측정|하자|할|갈){0,3}(?:해|해줘|해주세요|게|께|게요|께요|줘|요)?$/.exec(
        s,
      );
    if (mode && !/[?？]/.test(line)) return { type: 'measureMode', measure: first(measures, mode[1])[0] };
    if (/^(?:다시입력|재입력|수정)(?:끝|종료|중단)$/.test(s)) return { type: 'endRestart' };
    if (!ctx?.awaitRestart && !/(?:다시|새로|처음부터|부를|불러|할께|할게|재입력|시작하자|틀렸)/.test(s))
      return null;
    if (/^(?:다시|다시(?:읽|들려|말해|불러줘|말씀).*)$/.test(s)) return null;
    if (/[?？]/.test(line)) return null;
    // A strong self-repair marker discards the abandoned words in THIS
    // recognition result, never values previously written to the chart.
    let phrase = line;
    let explicit = false;
    const reset =
      /(?:아\s*니(?:야)?|아|어|음|잠깐|자)?[\s,，.。!]*(?:다시\s*(?:하자|하죠|합시다|할게요?|할께요?|할래|할래요|하겠습니다|해보자|시작하자)|(?:잘못\s*불렀어|틀렸어))[\s,，.。!]*/g;
    const markers = [...line.matchAll(reset)].filter(
      (match) =>
        !/(?:번|부터|에서|처음|측|몇번|어디)$/.test(line.slice(0, match.index).replace(/[\s,.。]/g, '')),
    );
    if (markers.length) {
      const last = markers.at(-1);
      phrase = line.slice(last.index + last[0].length);
      explicit = true;
    }
    let a = phrase
      .replace(/[\s,.。!·，]/g, '')
      .replace(
        /^(?:(?:아니야|아니|아|어(?!디)|자|음|잠깐만|잠깐|실수로|그럼|이제|그냥|저기|다시한번|다시한번만|그러면|미안|미안해))+/,
        '',
      );
    const question =
      /^(?:다시|새로)?(?:(?:몇번|어디)(?:에서|서)?부터)?(?:다시|새로)?(?:(?:입력|시작|기록)?(?:하자|할게요?|할께요?|할래요?|할거야|하겠습니다|해보자|할게요?|부를게요?|부를께요?|부르자|불러줄게요?|불러줄께요?|불러볼게요?|불러볼께요?|불러드릴게요?|불러드릴께요?|부르겠습니다|하죠|합시다|해줘|해요|해|시작|재입력))?$/.test(
        a,
      );
    if ((explicit && !a) || (question && /(?:다시|부를|불러|몇번|어디|재입력|새로)/.test(a)))
      return { type: 'askRestart' };
    if (!a || (!explicit && !ctx?.awaitRestart && !/(?:부터|다시|새로|재입력)/.test(a))) return null;
    const start = a.replace(/^(?:그럼|다시|새로|재입력)+/, '');
    const target =
      /^((?:(?:상악|하악|협측|구개측|설측|BOP|출혈|GR|PD)){0,3})(처음|(?:치아)?(?:[0-9영공일이삼사오육칠팔구십]{1,5}|(?:열|스물|서른|마흔)(?:하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱)))(번)?((?:협측|구개측|설측|BOP|출혈|GR|PD){0,2})(?:에서부터|부터|에서)?(.*)$/.exec(
        start,
      );
    if (!target) return null;
    const [, front, number, unit, back, suffix] = target;
    if (!unit && !ctx?.awaitRestart && !explicit && number !== '처음' && !start.includes('부터')) return null;
    const ending =
      /^(?:(?:다시|새로|재입력)(?:한번)?)?(?:(?:입력|시작|기록)?(?:하자|할게요?|할께요?|할래요?|할거야|하겠습니다|해보자|부를게요?|부를께요?|부르자|불러줄게요?|불러줄께요?|불러볼게요?|불러볼께요?|불러드릴게요?|불러드릴께요?|부르겠습니다|하죠|합시다|해줘|해요|해|시작|재입력))?([0-9영공일이삼사오육칠팔구하나둘셋넷다섯여섯일곱여덟아홉]*)$/.exec(
        suffix,
      );
    if (!ending) return null;
    const compactDigits = ending[1];
    if (
      !explicit &&
      !ctx?.awaitRestart &&
      !/(?:다시|새로|재입력|처음부터)/.test(a) &&
      !suffix.replace(compactDigits, '')
    )
      return null;
    const firstTooth = number === '처음';
    const tooth = firstTooth ? 17 : toothNumber(number.replace(/^치아/, ''));
    if (!toothOK(tooth)) return fail('다시 입력할 치아 번호를 확인해 주세요.');
    let surface, measure;
    let rest = front + back;
    if (/^(?:상악|하악)/.test(rest)) {
      if (rest.startsWith('상악') !== tooth < 30) return fail('치아 번호와 악을 확인하세요.');
      rest = rest.slice(2);
    }
    while (rest) {
      const m = first(measures, rest),
        f = m ? null : first(surfaces, rest);
      if ((!m && !f) || (m && measure) || (f && surface)) return fail('한 항목과 한 면만 말씀해 주세요.');
      if (m) measure = m[0];
      else surface = f[0];
      rest = rest.replace((m || f)[1], '');
    }
    surface ||= firstTooth ? 'B' : ctx?.surface || 'B';
    measure ||= ctx?.measure || 'PD';
    if (tooth < 30 && surface === 'L') surface = 'P';
    if (tooth >= 30 && surface === 'P') return fail('하악은 설측 또는 협측입니다.');
    // Retain punctuation and digit spacing for the numeric validator.
    let run = '';
    if (compactDigits) {
      let n = compactDigits.length,
        i = phrase.length;
      while (i > 0 && n > 0) {
        i--;
        if (!/[\s,.。!·，]/.test(phrase[i])) n--;
      }
      run = phrase.slice(i);
      if (!run || n !== 0 || /\d[.。]\d/.test(run)) return fail('다시 입력할 값을 확인해 주세요.');
    }
    return { type: 'restart', tooth, surface, measure, firstTooth, run };
  }

  function instruction(raw, ctx = {}) {
    if (typeof raw !== 'string' || raw.length > 320) return null;
    const t = raw.normalize('NFKC').toUpperCase().trim();
    if (
      !/(?:없|빠졌|결\s*측|까\s*지|전\s*부|모\s*두|전\s*체|(?:번|측|GR|BOP|PD|출혈)\s*다(?!시|음)|번\s*[~∼～–—-])/.test(
        t,
      )
    )
      return null;
    if (/[?？]/.test(t)) return fail('입력하려면 치아 번호와 명령을 말씀해 주세요.');
    if (/(?:전\s*부|모\s*두|전\s*체|다)\s*(?:다\s*)?(?:마이너스|음수|−|-)?\s*\d+\s+\d/.test(t))
      return fail('세 칸에 넣을 숫자 하나만 말씀해 주세요.');
    let s = t
      .replace(/[\s]+/g, '')
      .replace(/[.!。]+$/, '')
      .replace(/^(?:그리고|그다음에|그다음|다음에|이어서|자|다시)[,.]?/, '');
    // A bare "전부 다 일" is unambiguous immediately after a spoken
    // position. The default cursor on a new chart is not such a position.
    if (ctx.justPositioned && toothOK(ctx.tooth) && /^(?:전부|모두|전체)/.test(s)) s = ctx.tooth + '번' + s;
    // The recognizer may also deliver the false start and its correction
    // together. Only repair an unresolved tooth, never replace a valid one.
    const repair =
      /^(.+?)[,。.]*(?:아[,。.]*)?(?:아니야|아니|정정)[,。.]*(.+번(?:이요|입니다|이에요|이야|요)?)$/.exec(s);
    if (repair) {
      const pending = interval(repair[1], ctx);
      if (pending?.needsTooth && pending.value !== null)
        return finishInstruction({ type: 'instruction', fill: pending }, repair[2]);
    }
    // Repeated start anchor, e.g. "22번은, 22번부터 …". Different
    // numbers do not collapse.
    s = s.replace(/^(\d{2}번)(?:은|는)?[,。]?(?=\1(?:부터|에서))/, '');
    const statusOnly = status(s);
    if (statusOnly)
      return statusOnly.type === 'error' ? statusOnly : { type: 'instruction', mark: statusOnly };
    // A missing-tooth declaration and a range can be dictated in a single turn.
    // Both are validated before any chart cell is touched.
    let mark = null;
    if (/(?:없|결측|빠졌)/.test(s) && /(?:부터|에서|까지)/.test(s)) {
      const join = s.match(
        /^(.+?(?:없(?:어요|어|다|음|습니다)|결측(?:치|이야|입니다)?|빠졌(?:어요|어|다)))[,.。]*(?:그리고|그다음에|그다음|이어서|다음에)?[,.。]*(.+)$/,
      );
      if (join) {
        mark = status(join[1]);
        if (mark?.type === 'error') return mark;
        if (mark) s = join[2];
      }
    }
    if (!mark && s.includes('까지')) {
      const reverse = s.match(
        /^(.+?까지.+?)(?:[,.。]+(?:그리고|그다음에|이어서)?|그리고|그다음에|이어서)(.+)$/,
      );
      if (reverse) {
        const found = status(reverse[2]);
        if (found?.type === 'error') return found;
        if (found) {
          mark = found;
          s = reverse[1];
        }
      }
    }
    s = s.replace(
      /(부터|에서|까지|전부다|전부|모두|치아|번(?:은|는|의)?|측|PD|BOP|GR|출혈)(?:,|[.。](?![0-9]))/g,
      '$1',
    );
    const fill = interval(s, ctx);
    if (!fill) return null;
    if (fill.type === 'error') return fill;
    return { type: 'instruction', fill, ...(mark ? { mark } : {}) };
  }
  function finishInstruction(action, raw) {
    const s = raw
      .normalize('NFKC')
      .trim()
      .replace(/[.!。]+$/, '')
      .replace(/\s/g, '');
    if (action.fill.needsTooth) {
      // If the last word of an unfinished phrase arrives by itself, keep
      // that value too. A two-digit answer is reserved for the address.
      if (
        action.fill.value === null &&
        /^(?:다)?(?:마이너스|음수|−|-)?(?:\d|[영공일이삼사오육칠팔구]|하나|둘|셋|넷)$/.test(s)
      ) {
        const fill = valueFor(action.fill, s);
        if (fill.type !== 'error') return { ...action, fill };
      }
      const number = s
        .replace(/^(?:아니야|아니|아|어|음)[,，.。]?/, '')
        .replace(/^(?:잘못말했어|잘못불렀어|정정할게|정정|다시)[,，.。]?/, '')
        .replace(/(번)(?:이요|입니다|이에요|이야|요|으로(?:해줘|해주세요)?)$/, '$1');
      const token = toothWord.exec(number);
      const tooth = token ? toothNumber(token[1]) : NaN;
      if (!toothOK(tooth)) return fail('두 자리 치아 번호만 말씀하거나 취소하세요.');
      const { needsTooth, jaw, provided, ...rest } = action.fill;
      const fill = locateFill({ ...rest, tooth, end: tooth }, jaw, provided);
      return fill.type === 'error' ? fill : { ...action, fill };
    }
    const fill = valueFor(action.fill, s);
    if (fill.type === 'error' || fill.value === null) return fail('입력할 숫자 하나를 말하거나 취소하세요.');
    return { ...action, fill };
  }

  function parse(raw, context = {}) {
    const rapid = !!context?.rapid;
    if (rapid && (typeof raw !== 'string' || raw.length > 1600))
      return fail('발화가 너무 깁니다. 나누어 불러 주세요.');
    if (!rapid && (typeof raw !== 'string' || raw.length > 140))
      return fail('한 번에 최대 네 치아까지 말씀해 주세요.');
    let s = orderMeasure(raw)
      .normalize('NFKC')
      .toUpperCase()
      .trim()
      .replace(/[.!?。]+$/, '')
      .trim();
    if (!s) return fail('잘 듣지 못했습니다. 다시 말씀해 주세요.');
    const command = s.replace(/\s/g, '');
    for (const [type, re] of Object.entries(controls)) if (re.test(command)) return { type };
    const specific = instruction(orderMeasure(raw), context);
    if (specific) return specific;
    s = s
      .replace(/(번)\s*(?:은|는)\s*(?=출혈|비\s*오\s*피|BOP|협측|구개측|설측|PD|GR|피디|지알)/, '$1 ')
      .replace(/(출혈|BOP)\s*(?:이|은)\s*(?=없|있)/, '$1 ');
    // Keep conversational wrappers outside the grammar for control commands.
    s = s
      .replace(/^(?:그\s*)?다음(?:에|은|으로)?\s*/, '')
      .replace(/^다시\s+(?=\d{3}(?:-\d{3}){0,3}$)/, '')
      .replace(/(?:입력\s*)?해\s*(?:줘|주세요)$/, '')
      .trim()
      .replace(/([가-힣A-Z])\s*,\s*(?=[가-힣A-Z0-9])/g, '$1 ');

    if (rapid) {
      s = s.replace(/(번|측|쪽|면|피디|지알|출혈|BOP|PD|GR)[.。](?=\s)/g, '$1');
      s = s
        .replace(/^자\s+/, '')
        .replace(/^(?:다시)\s+(?=[0-9영공일이삼사오육칠팔구])/, '')
        .replace(/(번|측|쪽|면|피디|지알|출혈|BOP|PD|GR)\s*(?:부터|에서|시작|자(?=\s))\s*/, '$1 ')
        .trim();
    }
    let tooth,
      measure,
      surface,
      sites = [];
    const duplicate = () => fail('치아 번호, 측정 항목과 면은 각각 한 번만 말씀해 주세요.');
    const badSites = () => fail('근심, 중앙, 원심 중 해당 위치를 겹치지 않게 말씀해 주세요.');
    while (s) {
      const t =
        /^(?:치아\s*)?([0-9영공일이삼사오육칠팔구십\s]{1,10}|(?:열|스물|서른|마흔)\s*(?:하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱))\s*번(?:\s*치아)?/.exec(
          s,
        );
      const short =
        /^(?:치아\s*)?([1-4][1-7]|[일이삼사]?십\s*[일이삼사오육칠]|[일이삼사][일이삼사오육칠]|(?:열|스물|서른|마흔)\s*(?:하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱))\s*[,，]?\s*/.exec(
          s,
        );
      const rest = short ? s.slice(short[0].length) : '';
      const toothMatch =
        t ||
        (short && (first(surfaces, rest) || first(places, rest) || first(measures, rest)) ? short : null);
      if (toothMatch) {
        if (tooth !== undefined) return duplicate();
        tooth = toothNumber(toothMatch[1]);
        s = s
          .slice(toothMatch[0].length)
          .trim()
          .replace(
            /^(?:은|는|의)\s*(?=근\s*심|원\s*심|중앙|중간|가운데|협\s*측|구개\s*측|설\s*측|BOP|PD|GR|출혈)/,
            '',
          );
        continue;
      }
      const m = first(measures, s);
      if (m) {
        if (measure) return duplicate();
        measure = m[0];
        s = s
          .replace(m[1], '')
          .trim()
          .replace(/^(?:으로|로|은|는|를|에)\s*/, '');
        continue;
      }
      const side = first(surfaces, s);
      if (side) {
        if (surface) return duplicate();
        surface = side[0];
        s = s
          .replace(side[1], '')
          .trim()
          .replace(/^(?:으로|은|에)\s*/, '');
        continue;
      }
      if (first(places, s)) {
        if (sites.length) return badSites();
        const list = readSites(s);
        sites = list.sites;
        if (new Set(sites).size !== sites.length) return badSites();
        s = list.rest.replace(/^(?:에|은|는|으로)\s*/, '');
        continue;
      }
      break;
    }
    if (
      tooth === undefined &&
      !measure &&
      !surface &&
      sites.length &&
      context?.awaitSites &&
      /^(?:입니다|이에요|이야|요)?$/.test(s)
    )
      return { type: 'sites', sites };

    const continuation = tooth === undefined && !measure && !surface && !sites.length;
    if (continuation) {
      if (context?.awaitSites && !rapid) return badSites();
      tooth = context?.tooth;
      measure = context?.measure;
      surface = context?.surface;
    } else {
      // A new tooth may retain a previously selected measure and side.
      if (rapid) tooth ??= context?.tooth;
      measure ||= context?.measure || 'PD';
      surface ||= context?.surface;
    }
    if (!toothOK(tooth)) return fail('치아 번호를 확인해 주세요. 예를 들어 17번 협측, 이 이 삼.');
    if (!['B', 'P', 'L'].includes(surface)) return fail('협측, 구개측 또는 설측을 말씀해 주세요.');
    if (tooth < 30 && surface === 'L') surface = 'P';
    if (tooth >= 30 && surface === 'P') return fail('하악은 설측 또는 협측입니다.');
    if (!['PD', 'GR', 'BOP'].includes(measure)) return fail('측정 항목을 확인해 주세요.');
    if (
      tooth !== undefined &&
      !continuation &&
      /^(?:(?:입력한|입력된)?(?:값|수치|기록)(?:을|이)?)?(?:다시)?(?:읽어|알려|불러|얼마야|몇이야)(?:줘|주세요)?$/.test(
        s.replace(/\s/g, ''),
      )
    ) {
      return { type: 'read', tooth, surface, measure, sites };
    }
    if (rapid && !s && !sites.length && !continuation) return { type: 'position', tooth, surface, measure };
    let values;
    if (measure === 'BOP' && ((sites.length && !s) || /^(?:없음|없어|없어요|있음|있어|있어요)$/.test(s))) {
      values = Array(sites.length || 3).fill(s.startsWith('없') ? 0 : 1);
    } else {
      values = rapid && !sites.length ? streamValues(s, measure) : numbers(s, measure, sites.length);
    }
    if (!values.length || values.length > (rapid ? 168 : 12) || values.some((n) => !Number.isInteger(n))) {
      return fail('값을 확인하지 못했습니다. 숫자를 각각 끊어 말씀해 주세요.');
    }
    if (measure === 'BOP' && sites.length > 1 && values.length === 1)
      values = Array(sites.length).fill(values[0]);
    if (sites.length && sites.length !== values.length) return fail('위치와 숫자의 개수가 다릅니다.');
    if (!rapid && !sites.length && values.length % 3 && !(measure === 'BOP' && values.length < 3)) {
      return fail('세 값을 모두 말씀하시거나 측정 위치를 지정해 주세요.');
    }
    if (measure === 'BOP' && values.some((n) => n !== 0 && n !== 1))
      return fail('출혈은 0 또는 1로 말씀해 주세요.');
    if (
      measure !== 'BOP' &&
      values.some((n) => n < (measure === 'GR' ? -9 : 1) || n > 99 || n === 88 || n === 99)
    ) {
      return fail('측정값을 확인해 주세요. 88과 99는 치아 상태 코드입니다.');
    }
    return { type: 'entry', tooth, surface, measure, values, sites };
  }
  function rapid(raw, context = {}) {
    if (typeof raw !== 'string' || raw.length > 1600) return fail('발화가 너무 깁니다. 나누어 불러 주세요.');
    const bare = raw
      .normalize('NFKC')
      .replace(/[.!?。]+\s*$/, '')
      .replace(/\s/g, '');
    for (const [type, re] of Object.entries(controls)) if (re.test(bare)) return { type };
    const special = separateCommand(raw, context);
    if (special) return special;
    const specific = instruction(orderMeasure(raw), context);
    if (specific) return specific;
    let text = raw.normalize('NFKC').trim();
    const correct =
      /^(?:수정|정정)\s*/.test(text) || /^(?:치아\s*)?[0-9가-힣]{1,6}\s*번\s*(?:수정|정정)/.test(text);
    if (correct) {
      text = text.replace(/^(?:수정|정정)\s*/, '').replace(/(번)\s*(수정|정정)\s*/, '$1 ');
      if (
        !/번/.test(text) &&
        !/^\s*(?:[1-4][1-7]|[일이삼사]?십[일이삼사오육칠])\s*(?:근심|원심|협측|설측|구개측|중앙|가운데|중간)/.test(
          text,
        )
      )
        return fail('수정할 치아 번호를 함께 불러 주세요.');
    }
    // A caller may name each tooth explicitly. The planner will verify that
    // these anchors agree with the chart route before writing any cells.
    const split =
      /(?:\s+|[,，]\s*)(?=(?:치아\s*)?(?:\d{2}|[일이삼사]?십[일이삼사오육칠]|[일이삼사][일이삼사오육칠])\s*번)/g;
    const chunks = (text.match(/번/g) || []).length > 1 ? text.split(split) : [text];
    let here = { ...context, rapid: true };
    if (chunks.length === 1) {
      const result = parse(text, here);
      if (!correct) return result;
      if (
        result.type !== 'entry' ||
        result.values.length > 3 ||
        (!result.sites.length && result.values.length !== 3)
      )
        return fail('수정할 치아 한 개의 세 값이나 위치와 값을 말씀해 주세요.');
      return { ...result, correct: true };
    }
    if (correct || chunks.length > 56) return fail('한 번에 한 치아만 수정할 수 있습니다.');
    const entries = [];
    for (const chunk of chunks) {
      const entry = parse(chunk, here);
      if (entry.type !== 'entry' || entry.sites.length || entry.values.length % 3)
        return fail('각 치아 번호 다음에 세 값씩 불러 주세요.');
      entries.push(entry);
      here = { ...entry, rapid: true, awaitSites: false };
    }
    return { type: 'batch', entries };
  }
  globalThis.PerioCommands = Object.freeze({
    parse,
    rapid,
    finishInstruction,
    separateCommand,
    toothFragment,
  });
})();
