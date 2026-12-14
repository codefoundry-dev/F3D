import type {
  PriceBookDetailDto,
  PriceBookFilePreviewDto,
  PriceBookImportDto,
  PriceBookImportMapping,
  PriceBookRowsDto,
  PriceBookRowView,
  PriceBookSummaryDto,
} from '@forethread/shared-types/client';
import { AxiosRequestConfig } from 'axios';

import { getApiClient } from '../client';

import { PRICE_BOOKS_PATHS } from './paths';

export type {
  PriceBookDetailDto,
  PriceBookFilePreviewDto,
  PriceBookImportDto,
  PriceBookImportField,
  PriceBookImportMapping,
  PriceBookRowDto,
  PriceBookRowsDto,
  PriceBookRowView,
  PriceBookSkippedRowDto,
  PriceBookSkipReason,
  PriceBookSummaryDto,
} from '@forethread/shared-types/client';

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

/** Import the price list into the company's Price Book for the vendor (and branch). */
export async function importPriceBook(
  input: ImportPriceBookInput,
  config?: AxiosRequestConfig,
): Promise<PriceBookImportDto> {
  const form = new FormData();
  form.append('file', input.file);
  form.append('vendorId', input.vendorId);
  form.append('branchId', input.branchId);
  // Sent as one JSON string so it survives the multipart boundary as a value.
  form.append('mapping', JSON.stringify(input.mapping));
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
