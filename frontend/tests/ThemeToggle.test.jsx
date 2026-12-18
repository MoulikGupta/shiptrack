import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '../src/theme/ThemeContext';
import ThemeToggle from '../src/components/ThemeToggle';

function renderToggle() {
  return render(
    <ThemeProvider>
      <ThemeToggle />
    </ThemeProvider>,
  );
}

describe('ThemeToggle', () => {
  it('switches the theme and remembers the choice', async () => {
    renderToggle();
    const button = screen.getByRole('button', { name: 'Dark mode' });

    await userEvent.click(button);

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('shiptrack.theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Light mode' })).toBeInTheDocument();
  });

  it('starts with the stored theme', () => {
    localStorage.setItem('shiptrack.theme', 'dark');
    renderToggle();

    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
