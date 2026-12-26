// Importazione ed esportazione .xlsx, tutto sul telefono.
import './isolate.ts';
import ExcelJS from 'exceljs';
import {
  BooleanNumber, BorderStyleTypes, CellValueType, HorizontalAlign, VerticalAlign, WrapStrategy,
  type ICellData, type IStyleData, type IWorkbookData, type IWorksheetData,
} from '@univerjs/core';
import { NEW_EXCEL_FUNCTIONS } from '@univerjs/engine-formula';
import type { Workbook } from './editor.ts';
import { newId } from './crypto.ts';

const H = { left: HorizontalAlign.LEFT, center: HorizontalAlign.CENTER, right: HorizontalAlign.RIGHT, justify: HorizontalAlign.JUSTIFIED };
const V = { top: VerticalAlign.TOP, middle: VerticalAlign.MIDDLE, bottom: VerticalAlign.BOTTOM };
const B: Record<string, BorderStyleTypes> = {
  thin: BorderStyleTypes.THIN, hair: BorderStyleTypes.HAIR, dotted: BorderStyleTypes.DOTTED, dashed: BorderStyleTypes.DASHED,
  dashDot: BorderStyleTypes.DASH_DOT, dashDotDot: BorderStyleTypes.DASH_DOT_DOT, double: BorderStyleTypes.DOUBLE,
  medium: BorderStyleTypes.MEDIUM, mediumDashed: BorderStyleTypes.MEDIUM_DASHED, thick: BorderStyleTypes.THICK,
};
const SIDES = [['top', 't'], ['bottom', 'b'], ['left', 'l'], ['right', 'r']] as const;
const back = <T extends object>(map: T, value: unknown) =>
  (Object.entries(map).find(([, v]) => v === value)?.[0]) as keyof T | undefined;

// Tavolozza standard di Office, usata quando il file indica i colori per tema
const THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47'];
const PX_PER_CHAR = 7.5;
const PX_PER_PT = 4 / 3;
const DAY = 86400000;
const toSerial = (d: Date) => d.getTime() / DAY + 25569;

type Color = Partial<ExcelJS.Color> & { tint?: number };
function readColor(c?: Color): string | undefined {
  if (c?.argb) return `#${c.argb.slice(-6)}`;
  const base = c?.theme !== undefined ? THEME[c.theme] : undefined;
  if (!base) return undefined;
  const tint = c!.tint ?? 0;
  return '#' + [0, 2, 4].map((i) => {
    const n = parseInt(base.slice(i, i + 2), 16);
    return Math.round(tint < 0 ? n * (1 + tint) : n + (255 - n) * tint).toString(16).padStart(2, '0');
  }).join('');
}
function argb(rgb?: string | null | void): { argb: string } | undefined {
  if (!rgb) return undefined;
  const hex = /^#([0-9a-f]{6})$/i.exec(rgb)?.[1]
    ?? /^#([0-9a-f]{3})$/i.exec(rgb)?.[1].replace(/./g, '$&$&')
    ?? rgb.match(/\d+/g)?.slice(0, 3).map((n) => (+n).toString(16).padStart(2, '0')).join('');
  return hex?.length === 6 ? { argb: `FF${hex.toUpperCase()}` } : undefined;
}

function readStyle(c: ExcelJS.Cell): IStyleData | undefined {
  const s: IStyleData = {};
  const { font, fill, alignment: a, border, numFmt } = c;
  if (font) {
    if (font.name) s.ff = font.name;
    if (font.size) s.fs = font.size;
    if (font.bold) s.bl = BooleanNumber.TRUE;
    if (font.italic) s.it = BooleanNumber.TRUE;
    if (font.underline) s.ul = { s: BooleanNumber.TRUE };
    if (font.strike) s.st = { s: BooleanNumber.TRUE };
    const rgb = readColor(font.color);
    if (rgb && rgb !== '#000000') s.cl = { rgb };
  }
  if (fill?.type === 'pattern' && fill.pattern !== 'none') {
    const rgb = readColor(fill.fgColor);
    if (rgb) s.bg = { rgb };
  }
  if (a?.horizontal && a.horizontal in H) s.ht = H[a.horizontal as keyof typeof H];
  if (a?.vertical && a.vertical in V) s.vt = V[a.vertical as keyof typeof V];
  if (a?.wrapText) s.tb = WrapStrategy.WRAP;
  for (const [side, k] of SIDES) {
    const b = border?.[side];
    if (b?.style) (s.bd ??= {})[k] = { s: B[b.style] ?? BorderStyleTypes.THIN, cl: { rgb: readColor(b.color) ?? '#000000' } };
  }
  if (numFmt && numFmt !== 'General') s.n = { pattern: numFmt === 'mm-dd-yy' ? 'dd/mm/yyyy' : numFmt }; // la "data breve" di Excel segue la lingua
  return Object.keys(s).length ? s : undefined;
}

function readScalar(v: unknown): Pick<ICellData, 'v' | 't'> {
  if (v instanceof Date) return { v: toSerial(v), t: CellValueType.NUMBER };
  if (typeof v === 'number') return { v, t: CellValueType.NUMBER };
  if (typeof v === 'boolean') return { v: v ? 1 : 0, t: CellValueType.BOOLEAN };
  if (typeof v === 'string') return { v, t: CellValueType.STRING };
  if (v && typeof v === 'object' && 'error' in v) return { v: String(v.error), t: CellValueType.STRING };
  return {};
}

function readCell(c: ExcelJS.Cell): ICellData {
  const v = c.value;
  if (c.formula) return { f: '=' + c.formula.replace(/_xlfn\.|_xlws\.|_xlpm\./g, ''), ...readScalar(c.result) };
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('richText' in v) return readScalar(v.richText.map((r) => r.text).join(''));
    if ('hyperlink' in v) return readScalar(c.text);
  }
  return readScalar(v);
}

export async function importXlsx(file: File): Promise<Partial<IWorkbookData>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const sheets: Record<string, Partial<IWorksheetData>> = {};
  const sheetOrder: string[] = [];
  wb.eachSheet((ws) => {
    const id = newId();
    sheetOrder.push(id);
    const cellData: Record<number, Record<number, ICellData>> = {};
    const rowData: IWorksheetData['rowData'] = {};
    const columnData: IWorksheetData['columnData'] = {};
    ws.eachRow({ includeEmpty: true }, (row, r) => {
      if (row.height || row.hidden)
        rowData[r - 1] = { ...(row.height && { h: row.height * PX_PER_PT, ia: 0 }), hd: row.hidden ? 1 : 0 };
      row.eachCell({ includeEmpty: true }, (c, col) => {
        const s = readStyle(c);
        const slave = c.isMerged && c.master !== c;
        const cell = { ...(!slave && readCell(c)), ...(s && { s }) };
        if (Object.keys(cell).length) (cellData[r - 1] ??= {})[col - 1] = cell;
      });
    });
    ws.columns?.forEach((c, i) => {
      if (c.width || c.hidden) columnData[i] = { ...(c.width && { w: c.width * PX_PER_CHAR }), hd: c.hidden ? 1 : 0 };
    });
    const mergeData = ((ws.model as unknown as { merges?: string[] }).merges ?? []).map((ref) => {
      const [a, b] = ref.split(':').map((x) => ws.getCell(x));
      return { startRow: +a.row - 1, startColumn: +a.col - 1, endRow: +b.row - 1, endColumn: +b.col - 1 };
    });
    const view = ws.views?.[0];
    const x = view?.state === 'frozen' ? view.xSplit ?? 0 : 0;
    const y = view?.state === 'frozen' ? view.ySplit ?? 0 : 0;
    sheets[id] = {
      id, name: ws.name, cellData, rowData, columnData, mergeData,
      hidden: ws.state === 'visible' ? 0 : 1,
      rowCount: Math.max(200, ws.rowCount + 50), columnCount: Math.max(26, ws.columnCount + 5),
      freeze: { xSplit: x, ySplit: y, startRow: y || -1, startColumn: x || -1 },
    };
  });
  if (!sheetOrder.length) throw new Error('Il file non contiene fogli.');
  return { id: newId(), sheetOrder, sheets };
}

/** Excel vuole un prefisso davanti alle funzioni arrivate dopo il 2007. */
function toExcel(f: string): string {
  return f.slice(1).split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part
    : part.replace(/([A-Za-z_][\w.]*)(?=\()/g, (n) => {
      const up = n.toUpperCase();
      if (up === 'FILTER' || up === 'SORT') return `_xlfn._xlws.${up}`;
      return NEW_EXCEL_FUNCTIONS.has(up as never) ? `_xlfn.${up}` : n;
    }))).join('');
}

function writeStyle(c: ExcelJS.Cell, s: IStyleData) {
  const font: Partial<ExcelJS.Font> = {
    ...(s.ff && { name: s.ff }), ...(s.fs && { size: s.fs }), ...(s.bl && { bold: true }), ...(s.it && { italic: true }),
    ...(s.ul?.s && { underline: true }), ...(s.st?.s && { strike: true }),
    ...(argb(s.cl?.rgb) && { color: argb(s.cl?.rgb) }),
  };
  if (Object.keys(font).length) c.font = font;
  const bg = argb(s.bg?.rgb);
  if (bg) c.fill = { type: 'pattern', pattern: 'solid', fgColor: bg };
  if (s.ht || s.vt || s.tb) c.alignment = {
    horizontal: back(H, s.ht), vertical: back(V, s.vt), wrapText: s.tb === WrapStrategy.WRAP,
  };
  const border: Partial<ExcelJS.Borders> = {};
  for (const [side, k] of SIDES) {
    const b = s.bd?.[k];
    if (b?.s) border[side] = { style: (back(B, b.s) ?? 'thin') as ExcelJS.BorderStyle, color: argb(b.cl?.rgb) };
  }
  if (Object.keys(border).length) c.border = border;
  if (s.n?.pattern) c.numFmt = s.n.pattern;
}

export async function exportXlsx(book: Workbook): Promise<Blob> {
  const data = book.save();
  const wb = new ExcelJS.Workbook();
  for (const sheet of book.getSheets()) {
    const d = data.sheets[sheet.getSheetId()];
    const f = d.freeze;
    const ws = wb.addWorksheet(sheet.getSheetName(), {
      state: d.hidden ? 'hidden' : 'visible',
      views: f?.xSplit || f?.ySplit ? [{ state: 'frozen', xSplit: f.xSplit, ySplit: f.ySplit }] : [],
    });
    for (const [i, c] of Object.entries(d.columnData ?? {})) {
      if (c?.w) ws.getColumn(+i + 1).width = c.w / PX_PER_CHAR;
      if (c?.hd) ws.getColumn(+i + 1).hidden = true;
    }
    for (const [i, r] of Object.entries(d.rowData ?? {})) {
      if (r?.h && !r.ia) ws.getRow(+i + 1).height = r.h / PX_PER_PT;
      if (r?.hd) ws.getRow(+i + 1).hidden = true;
    }
    for (const [r, row] of Object.entries(d.cellData ?? {})) for (const [col, cell] of Object.entries(row ?? {}) as [string, ICellData][]) {
      if (!cell) continue;
      const c = ws.getCell(+r + 1, +col + 1);
      const v = cell.t === CellValueType.BOOLEAN ? !!cell.v : cell.v ?? cell.p?.body?.dataStream.replace(/\r\n$/, '');
      // Le formule condivise vanno chieste al foglio, che le sa ricostruire cella per cella
      const formula = cell.f || cell.si ? sheet.getRange(+r, +col).getFormula() : '';
      if (formula) c.value = { formula: toExcel(formula), result: v ?? undefined } as ExcelJS.CellFormulaValue;
      else if (v !== undefined) c.value = v;
      const s = typeof cell.s === 'string' ? data.styles[cell.s] : cell.s;
      if (s) writeStyle(c, s);
    }
    for (const m of d.mergeData ?? []) ws.mergeCells(m.startRow + 1, m.startColumn + 1, m.endRow + 1, m.endColumn + 1);
  }
  return new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
