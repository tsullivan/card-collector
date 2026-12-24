// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { DataStatus } from './DataStatus.tsx'

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

afterEach(cleanup)

describe('DataStatus', () => {
  test('warns when the last check is over 48 hours old', () => {
    const { rerender } = render(<DataStatus sourceUpdatedAt={daysAgo(3)} checkedAt={daysAgo(1)} />)
    expect(screen.queryByText(/Not checked/)).toBeNull()
    rerender(<DataStatus sourceUpdatedAt={daysAgo(3)} checkedAt={daysAgo(3)} />)
    expect(screen.getByText(/Not checked in over 48 hours/)).toBeTruthy()
  })

  test('goes by the age of data that is downloaded by hand, and links to the download', () => {
    const manualDownload = { url: 'https://example.test/download/' }
    const { rerender } = render(
      <DataStatus sourceUpdatedAt={daysAgo(9)} checkedAt={daysAgo(9)} manualDownload={manualDownload} />,
    )
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByText(/Not checked/)).toBeNull()
    rerender(<DataStatus sourceUpdatedAt={daysAgo(31)} checkedAt={daysAgo(0)} manualDownload={manualDownload} />)
    expect(screen.getByRole('link').getAttribute('href')).toBe(manualDownload.url)
  })
})
