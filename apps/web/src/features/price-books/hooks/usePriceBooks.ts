import {
  getPriceBook,
  getPriceBookRows,
  getPriceBooks,
  importPriceBook,
  type ImportPriceBookInput,
  type PriceBookDetailDto,
  type PriceBookRowsDto,
  type PriceBookRowsQueryParams,
  type PriceBookSummaryDto,
  previewPriceBookFile,
  queryKeys,
} from '@forethread/api-client';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';

/** The company's Price Books (FOR-420). */
export function usePriceBooks(): UseQueryResult<PriceBookSummaryDto[]> {
  return useQuery({ queryKey: queryKeys.priceBooks.list(), queryFn: () => getPriceBooks() });
}

export function usePriceBook(id: string): UseQueryResult<PriceBookDetailDto> {
  return useQuery({
    queryKey: queryKeys.priceBooks.detail(id),
    queryFn: () => getPriceBook(id),
    enabled: !!id,
  });
}

/** A page of a book's rows. The previous page stays on screen while the next loads. */
export function usePriceBookRows(
  id: string,
  params: PriceBookRowsQueryParams,
): UseQueryResult<PriceBookRowsDto> {
  return useQuery({
    queryKey: queryKeys.priceBooks.rows(id, params),
    queryFn: () => getPriceBookRows(id, params),
    enabled: !!id,
    placeholderData: keepPreviousData,
  });
}

/**
 * Read a file's columns, then import it. Errors are returned to the page (not
 * toasted) so it can show them next to the step that failed.
 */
export function usePriceBookImport() {
  const queryClient = useQueryClient();

  const preview = useMutation({
    mutationFn: (file: File) => previewPriceBookFile(file, { skipErrorHandler: true }),
  });

  const run = useMutation({
    mutationFn: (input: ImportPriceBookInput) => importPriceBook(input, { skipErrorHandler: true }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.priceBooks.all() });
    },
  });

  return { preview, run };
}
