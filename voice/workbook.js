// SPDX-License-Identifier: MIT
// BRL worksheet, 5 text fields and 504 numeric cells, built entirely in memory.
(() => {
  'use strict';
  const encodeText = new TextEncoder();
  const bytes = (s) => encodeText.encode(s);
  function crc32(view) {
    let n = 0xffffffff;
    for (const b of view) {
      n ^= b;
      for (let k = 0; k < 8; k++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    }
    return ~n >>> 0;
  }
  function dataBlock(...items) {
    const size = items.reduce((n, x) => n + (Array.isArray(x) ? 4 : 2), 0);
    const view = new DataView(new ArrayBuffer(size));
    let pos = 0;
    for (const x of items) {
      if (Array.isArray(x)) {
        view.setUint32(pos, x[0], true);
        pos += 4;
      } else {
        view.setUint16(pos, x, true);
        pos += 2;
      }
    }
    return view.buffer;
  }
  function storeZip(files) {
    const body = [],
      catalog = [];
    let offset = 0,
      directoryLength = 0;
    const entries = Object.entries(files);
    for (const [name, xml] of entries) {
      const path = bytes(name),
        content = bytes(xml),
        size = content.byteLength;
      const common = dataBlock(20, 0, 0, 0, 33, [crc32(content)], [size], [size], path.length, 0);
      const head = dataBlock([0x04034b50]);
      const central = dataBlock([0x02014b50], 20);
      const info = dataBlock(0, 0, 0, [0], [offset]);
      body.push(head, common, path, content);
      catalog.push(central, common, info, path);
      directoryLength += central.byteLength + common.byteLength + info.byteLength + path.length;
      offset += head.byteLength + common.byteLength + path.length + size;
    }
    const end = dataBlock([0x06054b50], 0, 0, entries.length, entries.length, [directoryLength], [offset], 0);
    return new Blob([...body, ...catalog, end], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }
  function column(n) {
    let label = '';
    while (n > 0) {
      n--;
      label = String.fromCharCode(65 + (n % 26)) + label;
      n = Math.floor(n / 26);
    }
    return label;
  }
  function inline(ref, value, style) {
    if (typeof value !== 'string' || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(value))
      throw Error('Invalid text');
    const safe = value
      .replace(/_(?=[xX][0-9a-fA-F]{4}_)/g, '_x005F_')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('\r', '&#13;');
    return (
      '<c r="' +
      ref +
      '" s="' +
      style +
      '" t="inlineStr"><is><t xml:space="preserve">' +
      safe +
      '</t></is></c>'
    );
  }
  function encode(headers, row) {
    const expected = Grid.headers();
    if (
      headers.length !== 509 ||
      row.length !== 509 ||
      !row[0].trim() ||
      headers.some((s, i) => s !== expected[i])
    )
      throw Error('Invalid layout');
    const codes = new Map();
    let heading = '',
      body = '';
    headers.forEach((name, i) => {
      const col = column(i + 1);
      heading += inline(col + '1', name, i < 5 ? 1 : 2 + Math.floor((i - 5) / 168));
      if (i < 5) {
        body += inline(col + '2', row[i], 0);
        return;
      }
      const [measure, tooth] = name.split('_');
      const n = row[i],
        code = n === 88 || n === 99 ? n : 0;
      if (
        !Number.isInteger(n) ||
        (!code && (measure === 'BOP' ? n !== 0 && n !== 1 : n > 98 || n < (measure === 'PD' ? 1 : -9)))
      )
        throw Error('Invalid cell');
      if (codes.has(tooth) && codes.get(tooth) !== code) throw Error('Inconsistent tooth status');
      codes.set(tooth, code);
      body += '<c r="' + col + '2" s="5" t="n"><v>' + n + '</v></c>';
    });
    return storeZip({
      ...parts,
      'xl/worksheets/sheet1.xml': baseSheet
        .replace('HEADING_CELLS', () => heading)
        .replace('DATA_CELLS', () => body),
    });
  }
  window.PerioWorkbook = Object.freeze({ encode });
  // Static OOXML structures shared with the native exporter.
  const parts = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n  <Default Extension="xml" ContentType="application/xml"/>\n  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>\n  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>\n  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>\n</Types>',
    '_rels/.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>\n</Relationships>',
    'xl/workbook.xml':
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">\n  <bookViews><workbookView activeTab="0"/></bookViews>\n  <sheets><sheet name="Perio" sheetId="1" r:id="rId1"/></sheets>\n</workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>\n  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>\n</Relationships>',
    'xl/styles.xml':
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">\n  <fonts count="2">\n    <font><sz val="11"/><name val="Calibri"/></font>\n    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>\n  </fonts>\n  <fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF223651"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF246366"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF205B92"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFA03944"/><bgColor indexed="64"/></patternFill></fill></fills>\n  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>\n  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>\n  <cellXfs count="6">\n    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>\n    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFill="1" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="4" borderId="0" xfId="0" applyFill="1" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="5" borderId="0" xfId="0" applyFill="1" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>\n    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>\n  </cellXfs>\n  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>\n</styleSheet>',
  };
  const baseSheet =
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">\n  <dimension ref="A1:SO2"/>\n  <sheetViews><sheetView workbookViewId="0" showGridLines="1">\n    <pane xSplit="5" ySplit="1" topLeftCell="F2" activePane="bottomRight" state="frozen"/>\n    <selection pane="topRight" activeCell="F1" sqref="F1"/>\n    <selection pane="bottomLeft" activeCell="A2" sqref="A2"/>\n    <selection pane="bottomRight" activeCell="F2" sqref="F2"/>\n  </sheetView></sheetViews>\n  <sheetFormatPr defaultRowHeight="17"/>\n  <cols>\n    <col min="1" max="3" width="18" customWidth="1"/>\n    <col min="4" max="5" width="15" customWidth="1"/>\n    <col min="6" max="509" width="18" customWidth="1"/>\n  </cols>\n  <sheetData>\n    <row r="1" ht="25" customHeight="1">HEADING_CELLS</row>\n    <row r="2" ht="21" customHeight="1">DATA_CELLS</row>\n  </sheetData>\n</worksheet>';
})();
