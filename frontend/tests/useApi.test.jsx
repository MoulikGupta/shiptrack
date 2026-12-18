import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useApi } from '../src/hooks/useApi';

describe('useApi', () => {
  it('reports loading, then data', async () => {
    const fetcher = vi.fn().mockResolvedValue({ data: [1] });
    const { result } = renderHook(() => useApi(fetcher));

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual({ data: [1] });
  });

  it('reports the error and fetches again on reload', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce({ data: [] });
    const { result } = renderHook(() => useApi(fetcher));

    await waitFor(() => expect(result.current.error?.message).toBe('down'));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.data).toEqual({ data: [] }));
    expect(result.current.error).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
