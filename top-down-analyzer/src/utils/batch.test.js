import { describe, it, expect } from 'vitest'
import { mapInBatches } from './batch'

describe('mapInBatches', () => {
  it('returns results in input order regardless of per-item resolution time', async () => {
    const items = [1, 2, 3, 4, 5]
    const res = await mapInBatches(items, async (x) => {
      // Later items resolve faster; order must still follow input.
      await new Promise((r) => setTimeout(r, (6 - x) * 2))
      return x * 10
    }, { size: 2 })
    expect(res).toEqual([10, 20, 30, 40, 50])
  })

  it('processes items in waves of `size` and reports progress to onBatch', async () => {
    const items = [1, 2, 3, 4, 5]
    const waves = []
    await mapInBatches(items, async (x) => x, {
      size: 2,
      onBatch: (batchResults, done, total) => waves.push([batchResults.length, done, total]),
    })
    // 5 items, size 2 -> waves of 2, 2, 1; done is cumulative, total is constant.
    expect(waves).toEqual([[2, 2, 5], [2, 4, 5], [1, 5, 5]])
  })

  it('keeps falsy results instead of dropping them', async () => {
    const res = await mapInBatches([1, 0, 2, null], async (x) => x, { size: 2 })
    expect(res).toEqual([1, 0, 2, null])
  })

  it('handles an empty input list', async () => {
    const res = await mapInBatches([], async (x) => x, { size: 3 })
    expect(res).toEqual([])
  })
})
