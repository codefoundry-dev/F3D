import type {
  PriceBookDeleteRowsResultDto,
  PriceBookDetailDto,
  PriceBookFilePreviewDto,
  PriceBookImportDto,
  PriceBookImportMapping,
  PriceBookImportPreviewDto,
  PriceBookLookupDto,
  PriceBookLookupInput,
  PriceBookRowsDto,
  PriceBookRowView,
  PriceBookSummaryDto,
} from '@forethread/shared-types/client';
import { AxiosRequestConfig } from 'axios';

import { getApiClient } from '../client';

import { PRICE_BOOKS_PATHS } from './paths';

export type {
  PriceBookDeleteRowsResultDto,
  PriceBookDetailDto,
  PriceBookFilePreviewDto,
  PriceBookImportDto,
  PriceBookImportField,
  PriceBookImportMapping,
  PriceBookImportPreviewDto,
  PriceBookItemPriceDto,
  PriceBookLineStatus,
  PriceBookLookupDto,
  PriceBookLookupInput,
  PriceBookLookupTarget,
  PriceBookRowDto,
  PriceBookRowsDto,
  PriceBookRowView,
  PriceBookSkippedRowDto,
  PriceBookSkipReason,
  PriceBookSummaryDto,
  PriceBookTargetPricesDto,
} from '@forethread/shared-types/client';

/**
 * The Price Book prices of catalogue items from each vendor (and branch), for
 * filling RFQ and PO lines (FOR-422). Reads only.
 */
export async function lookupPriceBookPrices(
  input: PriceBookLookupInput,
  config?: AxiosRequestConfig,
): Promise<PriceBookLookupDto> {
  const { data } = await getApiClient().post<{ data: PriceBookLookupDto }>(
    PRICE_BOOKS_PATHS.LINE_PRICES,
    input,
    config,
  );
  return data.data;
}

/** A long price list takes a while to read and write. */
const PRICE_BOOK_IMPORT_TIMEOUT_MS = 5 * 60 * 1000;

/** The company's Price Books (FOR-420). */
export async function getPriceBooks(config?: AxiosRequestConfig): Promise<PriceBookSummaryDto[]> {
  const { data } = await getApiClient().get<{ data: PriceBookSummaryDto[] }>(
    PRICE_BOOKS_PATHS.ROOT,
    config,
  );
  return data.data;
}

export async function getPriceBook(
  id: string,
  config?: AxiosRequestConfig,
): Promise<PriceBookDetailDto> {
  const { data } = await getApiClient().get<{ data: PriceBookDetailDto }>(
    PRICE_BOOKS_PATHS.byId(id),
    config,
  );
  return data.data;
}

export interface PriceBookRowsQueryParams {
  view?: PriceBookRowView;
  search?: string;
  page?: number;
  limit?: number;
}

export async function getPriceBookRows(
  id: string,
  params?: PriceBookRowsQueryParams,
  config?: AxiosRequestConfig,
): Promise<PriceBookRowsDto> {
  const { data } = await getApiClient().get<{ data: PriceBookRowsDto }>(
    PRICE_BOOKS_PATHS.rows(id),
    { params, ...config },
  );
  return data.data;
}

/** Read a price list's columns and a suggested mapping. Nothing is saved. */
export async function previewPriceBookFile(
  file: File,
  config?: AxiosRequestConfig,
): Promise<PriceBookFilePreviewDto> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await getApiClient().post<{ data: PriceBookFilePreviewDto }>(
    PRICE_BOOKS_PATHS.FILE_PREVIEW,
    form,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: PRICE_BOOK_IMPORT_TIMEOUT_MS,
      ...config,
    },
  );
  return data.data;
}

export interface ImportPriceBookInput {
  file: File;
  vendorId: string;
  /** Empty for a vendor the company has recorded no branches of. */
  branchId: string;
  mapping: PriceBookImportMapping;
}

function importForm(input: ImportPriceBookInput): FormData {
  const form = new FormData();
  form.append('file', input.file);
  form.append('vendorId', input.vendorId);
  form.append('branchId', input.branchId);
  // Sent as one JSON string so it survives the multipart boundary as a value.
  form.append('mapping', JSON.stringify(input.mapping));
  return form;
}

/** Count what importing the price list would change (FOR-421). Nothing is saved. */
export async function previewPriceBookImport(
  input: ImportPriceBookInput,
  config?: AxiosRequestConfig,
): Promise<PriceBookImportPreviewDto> {
  const { data } = await getApiClient().post<{ data: PriceBookImportPreviewDto }>(
    PRICE_BOOKS_PATHS.IMPORT_PREVIEW,
    importForm(input),
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: PRICE_BOOK_IMPORT_TIMEOUT_MS,
      ...config,
    },
  );
  return data.data;
}

/** Delete rows of a Price Book by hand (FOR-421). */
export async function deletePriceBookRows(
  id: string,
  rowIds: string[],
  config?: AxiosRequestConfig,
): Promise<PriceBookDeleteRowsResultDto> {
  const { data } = await getApiClient().post<{ data: PriceBookDeleteRowsResultDto }>(
    PRICE_BOOKS_PATHS.deleteRows(id),
    { rowIds },
    config,
  );
  return data.data;
}

/** Import the price list into the company's Price Book for the vendor (and branch). */
export async function importPriceBook(
  input: ImportPriceBookInput,
  config?: AxiosRequestConfig,
): Promise<PriceBookImportDto> {
  const form = importForm(input);
  const { data } = await getApiClient().post<{ data: PriceBookImportDto }>(
    PRICE_BOOKS_PATHS.IMPORTS,
    form,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: PRICE_BOOK_IMPORT_TIMEOUT_MS,
      ...config,
    },
  );
  return data.data;
}
