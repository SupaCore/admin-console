import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { GlobalSearch } from './GlobalSearch'

function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname + location.search}</p>
}

function renderSearch() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <GlobalSearch roles={['admin']} />
      <LocationProbe />
      <Routes>
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('GlobalSearch (Wave 1 shell)', () => {
  it('jumps to a page by name', async () => {
    renderSearch()
    await userEvent.type(screen.getByRole('combobox'), 'treasury')
    await userEvent.click((await screen.findByText('Treasury')).closest('button') as HTMLElement)
    expect(screen.getByTestId('location')).toHaveTextContent('/treasury')
  })

  it('searches settlements by reference on Enter', async () => {
    renderSearch()
    await userEvent.type(screen.getByRole('combobox'), 'SC-88412{Enter}')
    expect(screen.getByTestId('location')).toHaveTextContent('/settlements?q=SC-88412')
  })

  it('opens a settlement directly from a pasted ID', async () => {
    renderSearch()
    const id = '11111111-1111-4111-8111-111111111111'
    await userEvent.type(screen.getByRole('combobox'), `${id}{Enter}`)
    expect(screen.getByTestId('location')).toHaveTextContent(`/settlements/${id}`)
  })
})
