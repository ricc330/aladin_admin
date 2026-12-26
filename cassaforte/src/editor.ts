import './isolate.ts';
import { createUniver, defaultTheme, LocaleType, mergeLocales, type FUniver, type IWorkbookData } from '@univerjs/presets';
import { ALL_IMPLEMENTED_FUNCTIONS, UniverFormulaEnginePlugin } from '@univerjs/engine-formula';
import { UniverRenderEnginePlugin } from '@univerjs/engine-render';
import { UniverMobileUIPlugin } from '@univerjs/ui';
import { UniverDocsPlugin } from '@univerjs/docs';
import { UniverDocsMobileUIPlugin } from '@univerjs/docs-ui';
import { AFTER_CELL_EDIT, SheetInterceptorService, UniverSheetsPlugin } from '@univerjs/sheets';
import { UniverSheetsMobileUIPlugin } from '@univerjs/sheets-ui';
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula';
import { UniverSheetsFormulaMobileUIPlugin } from '@univerjs/sheets-formula-ui';
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt';
import { UniverSheetsNumfmtMobileUIPlugin } from '@univerjs/sheets-numfmt-ui';
import { UniverSheetsSortPlugin } from '@univerjs/sheets-sort';
import { UniverSheetsSortMobileUIPlugin } from '@univerjs/sheets-sort-ui';
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter';
import { UniverSheetsFilterMobileUIPlugin } from '@univerjs/sheets-filter-ui';
import { UniverFindReplaceMobileUIPlugin } from '@univerjs/find-replace';
import { UniverSheetsFindReplaceMobileUIPlugin } from '@univerjs/sheets-find-replace';
import { UniverDataValidationPlugin } from '@univerjs/data-validation';
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation';
import { UniverSheetsDataValidationMobileUIPlugin } from '@univerjs/sheets-data-validation-ui';
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/sheets-conditional-formatting';
import { UniverSheetsConditionalFormattingMobileUIPlugin } from '@univerjs/sheets-conditional-formatting-ui';

import '@univerjs/ui/facade';
import '@univerjs/docs-ui/facade';
import '@univerjs/engine-formula/facade';
import '@univerjs/sheets/facade';
import '@univerjs/sheets-ui/facade';
import '@univerjs/sheets-formula/facade';
import '@univerjs/sheets-numfmt/facade';

import '@univerjs/design/lib/index.css';
import '@univerjs/ui/lib/index.css';
import '@univerjs/docs-ui/lib/index.css';
import '@univerjs/sheets-ui/lib/index.css';
import '@univerjs/sheets-formula-ui/lib/index.css';
import '@univerjs/sheets-numfmt-ui/lib/index.css';
import '@univerjs/sheets-sort-ui/lib/index.css';
import '@univerjs/sheets-filter-ui/lib/index.css';
import '@univerjs/find-replace/lib/index.css';
import '@univerjs/sheets-data-validation-ui/lib/index.css';
import '@univerjs/sheets-conditional-formatting-ui/lib/index.css';

import design from '@univerjs/design/locale/it-IT';
import ui from '@univerjs/ui/locale/it-IT';
import docsUi from '@univerjs/docs-ui/locale/it-IT';
import formula from '@univerjs/engine-formula/locale/it-IT';
import sheets from '@univerjs/sheets/locale/it-IT';
import sheetsUi from '@univerjs/sheets-ui/locale/it-IT';
import sheetsFormula from '@univerjs/sheets-formula/locale/it-IT';
import sheetsFormulaUi from '@univerjs/sheets-formula-ui/locale/it-IT';
import numfmt from '@univerjs/sheets-numfmt/locale/it-IT';
import numfmtUi from '@univerjs/sheets-numfmt-ui/locale/it-IT';
import sortUi from '@univerjs/sheets-sort-ui/locale/it-IT';
import filter from '@univerjs/sheets-filter/locale/it-IT';
import filterUi from '@univerjs/sheets-filter-ui/locale/it-IT';
import find from '@univerjs/find-replace/locale/it-IT';
import dv from '@univerjs/data-validation/locale/it-IT';
import sdv from '@univerjs/sheets-data-validation/locale/it-IT';
import sdvUi from '@univerjs/sheets-data-validation-ui/locale/it-IT';
import cf from '@univerjs/sheets-conditional-formatting/locale/it-IT';
import cfUi from '@univerjs/sheets-conditional-formatting-ui/locale/it-IT';

import { toEngine } from './italian.ts';

const ENGLISH = new Set((ALL_IMPLEMENTED_FUNCTIONS as unknown as [unknown, string][]).map((f) => f[1]));
// Lo stesso verde bottiglia di style.css, in scala
const ACCENT = {
  50: '#eef6f1', 100: '#d6e9de', 200: '#afd4c0', 300: '#83cfae', 400: '#4a9c7c',
  500: '#2d7a5e', 600: '#1b5743', 700: '#164636', 800: '#11362a', 900: '#0c261d',
};
export type Workbook = NonNullable<ReturnType<FUniver['getActiveWorkbook']>>;

export interface Editor {
  workbook: Workbook;
  /** Tutto il contenuto. Con commit chiude prima la cella in modifica, per non perdere ciò che si stava scrivendo. */
  snapshot(commit: boolean): Promise<IWorkbookData>;
  dispose(): void;
}

export function openEditor(container: HTMLElement, data: Partial<IWorkbookData>, onChange: () => void): Editor {
  const { univer, univerAPI } = createUniver({
    locale: LocaleType.IT_IT,
    locales: {
      [LocaleType.IT_IT]: mergeLocales(design, ui, docsUi, formula, sheets, sheetsUi, sheetsFormula, sheetsFormulaUi,
        numfmt, numfmtUi, sortUi, filter, filterUi, find, dv, sdv, sdvUi, cf, cfUi),
    },
    theme: { ...defaultTheme, primary: ACCENT },
    darkMode: matchMedia('(prefers-color-scheme: dark)').matches,
    presets: [],
    plugins: [
      UniverRenderEnginePlugin,
      UniverFormulaEnginePlugin,
      [UniverMobileUIPlugin, { container }],
      UniverDocsPlugin,
      UniverDocsMobileUIPlugin,
      UniverSheetsPlugin,
      UniverSheetsMobileUIPlugin,
      UniverSheetsNumfmtPlugin,
      UniverSheetsNumfmtMobileUIPlugin,
      UniverSheetsFormulaPlugin,
      UniverSheetsFormulaMobileUIPlugin,
      UniverSheetsSortPlugin,
      UniverSheetsSortMobileUIPlugin,
      UniverSheetsFilterPlugin,
      UniverSheetsFilterMobileUIPlugin,
      UniverFindReplaceMobileUIPlugin,
      UniverSheetsFindReplaceMobileUIPlugin,
      UniverDataValidationPlugin,
      UniverSheetsDataValidationPlugin,
      UniverSheetsDataValidationMobileUIPlugin,
      UniverSheetsConditionalFormattingPlugin,
      UniverSheetsConditionalFormattingMobileUIPlugin,
    ],
  });

  const workbook = univerAPI.createWorkbook(data) as Workbook;
  workbook.setNumfmtLocal('it');

  univer.__getInjector().get(SheetInterceptorService).writeCellInterceptor.intercept(AFTER_CELL_EDIT, {
    priority: 1000,
    handler: (cell, _ctx, next) => {
      if (cell?.f) cell = { ...cell, f: toEngine(cell.f, (n) => ENGLISH.has(n)) };
      return next(cell);
    },
  });

  univerAPI.addEvent(univerAPI.Event.CommandExecuted, (e) => {
    if (e.type === univerAPI.Enum.CommandType.MUTATION) onChange();
  });

  return {
    workbook,
    async snapshot(commit) {
      if (commit && workbook.isCellEditing()) await workbook.endEditingAsync(true);
      return workbook.save();
    },
    dispose: () => univer.dispose(),
  };
}
