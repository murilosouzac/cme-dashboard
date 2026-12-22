import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAllSpaceWeather, SpaceWeatherFetchError } from '../api'

const endpoints = ['CME', 'CMEAnalysis', 'GST', 'FLR']
const emptyResults = () => endpoints.map(() => new Response('[]', { status: 200 }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('fetchAllSpaceWeather', () => {
  it('returns successful datasets, including a legitimate empty response', async () => {
    const responses = emptyResults()
    responses[0] = new Response('[{"activityID":"CME-1"}]', { status: 200 })
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(responses.shift())))

    const result = await fetchAllSpaceWeather({ startDate: '2026-01-01', endDate: '2026-01-02' })

    expect(result.cme).toEqual([{ activityID: 'CME-1' }])
    expect(result.cmeAnalysis).toEqual([])
    expect(result.errors).toEqual({})
  })

  it('exposes partial failures without hiding successful empty datasets', async () => {
    const responses = emptyResults()
    responses[1] = new Response('unavailable', { status: 503 })
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(responses.shift())))

    const result = await fetchAllSpaceWeather()

    expect(result.cme).toEqual([])
    expect(result.errors.cmeAnalysis).toContain('HTTP 503')
    expect(Object.keys(result.errors)).toEqual(['cmeAnalysis'])
  })

  it('rejects when every endpoint fails instead of returning four empty arrays', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('failed', { status: 500 })))

    await expect(fetchAllSpaceWeather()).rejects.toBeInstanceOf(SpaceWeatherFetchError)
  })

  it('treats network errors as failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))

    await expect(fetchAllSpaceWeather()).rejects.toMatchObject({
      errors: expect.objectContaining({ cme: expect.stringContaining('network error') }),
    })
  })

  it('treats invalid JSON and unexpected payloads as failures', async () => {
    const responses = emptyResults()
    responses[0] = new Response('{invalid', { status: 200 })
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(responses.shift())))

    const result = await fetchAllSpaceWeather()
    expect(result.errors.cme).toContain('network error or invalid response')
  })

  it('reports timeout errors without exposing request details', async () => {
    const timeout = new Error('timeout')
    timeout.name = 'TimeoutError'
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(timeout))

    await expect(fetchAllSpaceWeather()).rejects.toMatchObject({
      errors: expect.objectContaining({ cme: 'cme request timed out' }),
    })
  })
})
