import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import GlobalSearch from '../src/components/GlobalSearch';

// Shows the current URL so tests can check where a search leads.
function CurrentUrl() {
  const location = useLocation();
  return <output aria-label="Current URL">{location.pathname + location.search}</output>;
}

function renderSearch() {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <GlobalSearch />
      <label>
        Other field
        <input />
      </label>
      <Routes>
        <Route path="*" element={<CurrentUrl />} />
      </Routes>
    </MemoryRouter>,
  );
}

const searchBox = () => screen.getByRole('searchbox', { name: 'Search shipments' });
const currentUrl = () => screen.getByRole('status', { name: 'Current URL' }).textContent;

describe('GlobalSearch', () => {
  it('pressing "/" focuses the search box without typing the slash', async () => {
    renderSearch();

    await userEvent.keyboard('/');

    expect(searchBox()).toHaveFocus();
    expect(searchBox()).toHaveValue('');
  });

  it('leaves "/" alone while another field is focused', async () => {
    renderSearch();
    const other = screen.getByRole('textbox', { name: 'Other field' });

    await userEvent.type(other, 'a/b');

    expect(other).toHaveFocus();
    expect(other).toHaveValue('a/b');
  });

  it('ignores Ctrl+/ so browser shortcuts keep working', async () => {
    renderSearch();

    await userEvent.keyboard('{Control>}/{/Control}');

    expect(searchBox()).not.toHaveFocus();
  });

  it('Enter opens the Shipments list filtered by the trimmed text', async () => {
    renderSearch();

    await userEvent.type(searchBox(), '  Jaipur & co {Enter}');

    expect(currentUrl()).toBe('/shipments?q=Jaipur+%26+co');
    expect(searchBox()).toHaveValue('');
  });

  it('Enter on an empty box opens the unfiltered list', async () => {
    renderSearch();

    await userEvent.type(searchBox(), '   {Enter}');

    expect(currentUrl()).toBe('/shipments');
  });

  it('Escape leaves the search box', async () => {
    renderSearch();
    await userEvent.keyboard('/');

    await userEvent.keyboard('{Escape}');

    expect(searchBox()).not.toHaveFocus();
  });
});
